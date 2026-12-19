import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createApplication, decideWaiver, loginCandidate } from "@/lib/applications";
import { db } from "@/lib/db";
import { seeded } from "@/lib/demo";
import { gatewayCharge, signedCallback } from "@/lib/gateway";
import { checkWithGateway, feePayment, handleCallback, reconcilePayments, settle } from "@/lib/payments";
import { confirmedCandidate, form, refuses, resetDatabase } from "./helpers";

before(() => resetDatabase({ centres: 0 }));
after(() => db.$disconnect());

const status = async (id: string) => (await db.application.findUniqueOrThrow({ where: { id } })).status;
const messages = (applicationId: string, topic: string) => db.notification.count({ where: { applicationId, topic } });

async function successCallback(paymentId: string) {
  const charge = await gatewayCharge(paymentId, 500_00);
  return signedCallback({ orderId: paymentId, chargeId: charge.chargeId, amountPaise: charge.amountPaise, status: "SUCCESS" });
}

test("gateway times out, then the success callback comes twice", async () => {
  const application = await createApplication(form());
  const payment = await feePayment(application.id);
  const callback = await successCallback(payment.id); // charged, but no answer reached us
  assert.equal(await status(application.id), "PENDING_PAYMENT");

  assert.equal((await feePayment(application.id)).id, payment.id); // impatient second click: same bill
  assert.equal(await handleCallback(callback.body, callback.signature), "PAID");
  assert.equal(await handleCallback(callback.body, callback.signature), "ALREADY_PAID");

  assert.equal(await status(application.id), "CONFIRMED");
  assert.equal(await db.gatewayCharge.count({ where: { orderId: payment.id } }), 1);
  assert.equal(await messages(application.id, "fee-paid"), 1);
});

test("twenty clicks and twenty callbacks at the same moment: one bill, one charge, one confirmation", async () => {
  const application = await createApplication(form());
  const bills = await Promise.all(Array.from({ length: 20 }, () => feePayment(application.id)));
  assert.equal(new Set(bills.map((b) => b.id)).size, 1);
  const callback = await successCallback(bills[0].id);
  const answers = await Promise.all(Array.from({ length: 20 }, () => handleCallback(callback.body, callback.signature)));
  assert.equal(answers.filter((a) => a === "PAID").length, 1);
  assert.equal(await messages(application.id, "fee-paid"), 1);
});

test("a lost callback is repaired by asking the gateway", async () => {
  const application = await createApplication(form());
  const payment = await feePayment(application.id);
  assert.equal(await checkWithGateway(payment.id), "NOT_CHARGED");
  await gatewayCharge(payment.id, payment.amountPaise);
  await reconcilePayments(0, new Date(Date.now() + 1000));
  assert.equal(await status(application.id), "CONFIRMED");
});

test("a late 'failed' callback never overrides a success, and a success repairs an earlier failure", async () => {
  const application = await createApplication(form());
  const payment = await feePayment(application.id);
  const failed = signedCallback({ orderId: payment.id, amountPaise: payment.amountPaise, status: "FAILED" });
  await handleCallback(failed.body, failed.signature);
  const success = await successCallback(payment.id);
  await handleCallback(success.body, success.signature);
  await handleCallback(failed.body, failed.signature);
  assert.equal((await db.payment.findUniqueOrThrow({ where: { id: payment.id } })).status, "PAID");
});

test("forged callbacks and wrong amounts are refused", async () => {
  const application = await createApplication(form());
  const payment = await feePayment(application.id);
  const { body } = signedCallback({ orderId: payment.id, chargeId: "ch_fake", amountPaise: payment.amountPaise, status: "SUCCESS" });
  await refuses(handleCallback(body, "0".repeat(64)), /signature/);
  await refuses(settle(payment.id, "ch_small", 100), /amount/);
  assert.equal(await status(application.id), "PENDING_PAYMENT");
});

test("one person cannot apply twice, even with two submits at once", async () => {
  const twice = form();
  const results = await Promise.allSettled([createApplication(twice), createApplication(twice)]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  await refuses(createApplication(twice), /already exists/);
});

test("fee waiver: approved means no bill at all, refused means the normal fee", async () => {
  const approved = await createApplication(form({ waiverReason: "Low income" }));
  await refuses(feePayment(approved.id), /no fee/);
  await decideWaiver(approved.id, true);
  await refuses(feePayment(approved.id), /no fee/);
  assert.equal(await status(approved.id), "CONFIRMED");

  const refused = await createApplication(form({ waiverReason: "Low income" }));
  await decideWaiver(refused.id, false);
  assert.equal((await feePayment(refused.id)).amountPaise, 500_00);
  await refuses(decideWaiver(refused.id, true), /already decided/);
});

test("login: five wrong passwords lock the account for a while", async () => {
  const application = await confirmedCandidate();
  assert.equal((await loginCandidate(application.number, "correct-horse")).id, application.id);
  for (let i = 0; i < 5; i++) await refuses(loginCandidate(application.number, "wrong-password"), /Wrong/);
  await refuses(loginCandidate(application.number, "correct-horse"), /Too many/);
  await loginCandidate(application.number, "correct-horse", new Date(Date.now() + 16 * 60_000));
});

test("wrong form data is refused", async () => {
  await refuses(createApplication(form({ name: "राहुल" })), /English letters/);
  await refuses(createApplication(form({ dob: "2020-01-01" })), /18 years/);
  await refuses(createApplication(form({ districtPrefs: [1, 1, 2] })), /three different/);
  await refuses(createApplication(form({ photo: Buffer.from("<svg/>") })), /JPG or PNG/);
});

test("random order of clicks, charges, callbacks, failures and status checks never takes the fee twice", async () => {
  for (let seed = 1; seed <= 40; seed++) {
    const random = seeded(seed);
    const application = await createApplication(form());
    const payment = await feePayment(application.id);
    const actions = [
      () => feePayment(application.id),
      () => gatewayCharge(payment.id, payment.amountPaise),
      () => checkWithGateway(payment.id),
      async () => {
        const { body, signature } = await successCallback(payment.id);
        return handleCallback(body, signature);
      },
      () => {
        const { body, signature } = signedCallback({ orderId: payment.id, amountPaise: payment.amountPaise, status: "FAILED" });
        return handleCallback(body, signature);
      },
    ];
    for (let step = 0; step < 12; step++) {
      const next = () => actions[Math.floor(random() * actions.length)]();
      await (random() < 0.4 ? Promise.all([next(), next(), next()]) : next());
    }
    await checkWithGateway(payment.id);
    const charges = await db.gatewayCharge.count({ where: { orderId: payment.id } });
    const { status: paid } = await db.payment.findUniqueOrThrow({ where: { id: payment.id } });
    assert.ok(charges <= 1, `seed ${seed}`);
    assert.equal(paid === "PAID", charges === 1, `seed ${seed}`);
    assert.equal(await status(application.id), charges ? "CONFIRMED" : "PENDING_PAYMENT", `seed ${seed}`);
    assert.equal(await messages(application.id, "fee-paid"), charges, `seed ${seed}`);
  }
});
