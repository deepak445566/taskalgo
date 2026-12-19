import { EXAM_FEE_PAISE, UserError } from "./config";
import { db, type Tx } from "./db";
import { callbackSignature, gatewayRefund, gatewayStatus, type Callback } from "./gateway";
import { enqueue, PRIORITY } from "./jobs";
import { notify } from "./notify";
import { safeEqual } from "./security";

/** One fee payment per application, however often the button is pressed. */
export async function feePayment(applicationId: string) {
  const application = await db.application.findUniqueOrThrow({ where: { id: applicationId } });
  const reference = `fee:${applicationId}`;
  if (application.status === "PENDING_PAYMENT") {
    await db.payment.createMany({
      data: [{ reference, purpose: "EXAM_FEE", applicationId, amountPaise: EXAM_FEE_PAISE }],
      skipDuplicates: true,
    });
  }
  const payment = await db.payment.findUnique({ where: { reference } });
  if (!payment) throw new UserError("There is no fee to pay on this application.");
  return payment;
}

/**
 * The only place where a payment becomes PAID. Callbacks, repeated callbacks, late
 * callbacks and status queries all end up here; only the first one has an effect.
 */
export async function settle(paymentId: string, chargeId: string, amountPaise: number, now = new Date()) {
  return db.$transaction(async (tx) => {
    const payment = await tx.payment.findUnique({ where: { id: paymentId } });
    if (!payment) throw new UserError("Unknown payment.");
    if (payment.amountPaise !== amountPaise) throw new UserError("The amount does not match the bill.");
    if (payment.chargeId && payment.chargeId !== chargeId) throw new UserError("This bill was paid by another charge.");

    const { count } = await tx.payment.updateMany({
      where: { id: paymentId, status: { not: "PAID" } },
      data: { status: "PAID", chargeId, paidAt: now },
    });
    if (count === 0) return "ALREADY_PAID" as const;

    if (payment.purpose === "EXAM_FEE") {
      await tx.application.update({ where: { id: payment.applicationId }, data: { status: "CONFIRMED" } });
      await notify(tx, [payment.applicationId], "fee-paid", "ParikshaHub: your fee is received and your application is confirmed.");
    } else {
      const filed = await tx.objection.updateMany({
        where: { id: payment.objectionId!, status: "AWAITING_PAYMENT" },
        data: { status: "FILED" },
      });
      // The window closed before the money arrived, so nobody will read this objection.
      if (filed.count === 0) await createRefund(tx, paymentId, "Paid after objections had closed");
    }
    return "PAID" as const;
  });
}

export async function handleCallback(body: string, signature: string) {
  if (!safeEqual(signature, callbackSignature(body))) throw new UserError("Bad signature.");
  const callback = JSON.parse(body) as Callback;
  await db.payment.updateMany({ where: { id: callback.orderId }, data: { callbacks: { increment: 1 } } });
  if (callback.status === "SUCCESS" && callback.chargeId) {
    return settle(callback.orderId, callback.chargeId, callback.amountPaise);
  }
  // A failure never overrides a success: only a PENDING payment can become FAILED.
  await db.payment.updateMany({ where: { id: callback.orderId, status: "PENDING" }, data: { status: "FAILED" } });
  return "FAILED" as const;
}

/** For when the callback never came: ask the gateway directly. */
export async function checkWithGateway(paymentId: string) {
  const charge = await gatewayStatus(paymentId);
  if (!charge) return "NOT_CHARGED" as const;
  return settle(paymentId, charge.chargeId, charge.amountPaise);
}

/** The worker runs this regularly, so a lost callback repairs itself. */
export async function reconcilePayments(olderThanMs = 30_000, now = new Date()) {
  const open = await db.payment.findMany({
    where: { status: { not: "PAID" }, createdAt: { lt: new Date(now.getTime() - olderThanMs) } },
    // Longest unchecked first, so every open payment gets its turn.
    orderBy: { checkedAt: { sort: "asc", nulls: "first" } },
    take: 200,
    select: { id: true },
  });
  await db.payment.updateMany({ where: { id: { in: open.map((p) => p.id) } }, data: { checkedAt: now } });
  let settled = 0;
  for (const { id } of open) if ((await checkWithGateway(id)) === "PAID") settled++;
  return settled;
}

/** Refund.paymentId is unique, so a second refund for the same payment cannot be saved. */
export async function createRefund(tx: Tx, paymentId: string, reason: string) {
  const payment = await tx.payment.findUniqueOrThrow({ where: { id: paymentId } });
  const [refund] = await tx.refund.createManyAndReturn({
    data: [{ paymentId, amountPaise: payment.amountPaise, reason }],
    skipDuplicates: true,
  });
  if (refund) await enqueue(tx, [{ type: "refund", targetId: refund.id, priority: PRIORITY.normal }]);
}

export async function sendRefund(refundId: string, now = new Date()) {
  const refund = await db.refund.findUniqueOrThrow({ where: { id: refundId }, include: { payment: true } });
  if (refund.status === "DONE") return;
  await gatewayRefund(refund.id, refund.payment.chargeId!, refund.amountPaise);
  await db.$transaction(async (tx) => {
    const { count } = await tx.refund.updateMany({
      where: { id: refundId, status: "QUEUED" },
      data: { status: "DONE", doneAt: now },
    });
    if (count) {
      await notify(tx, [refund.payment.applicationId], `refund:${refundId}`, "ParikshaHub: your objection fee of Rs 100 has been refunded.");
    }
  });
}
