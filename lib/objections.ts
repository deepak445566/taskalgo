import { OBJECTION_FEE_PAISE, QUESTIONS, UserError } from "./config";
import { db, lock } from "./db";
import { createRefund } from "./payments";

/** Objections are open from the provisional key until the final key. */
export async function objectionsOpen() {
  const latest = await db.answerKey.findFirst({ orderBy: { version: "desc" } });
  return latest?.kind === "PROVISIONAL";
}

export async function fileObjection(
  applicationId: string,
  input: { questionNo: number; proposedAnswer: string; reason: string },
) {
  const { questionNo } = input;
  const proposedAnswer = input.proposedAnswer.trim().toUpperCase();
  const reason = input.reason.trim().slice(0, 500);
  if (!Number.isInteger(questionNo) || questionNo < 1 || questionNo > QUESTIONS) {
    throw new UserError(`The question number must be between 1 and ${QUESTIONS}.`);
  }
  if (!/^([A-D]|DROP)$/.test(proposedAnswer)) throw new UserError("Choose the answer you think is right.");
  if (reason.length < 10) throw new UserError("Explain your objection in at least 10 characters.");

  return db.$transaction(async (tx) => {
    // The same lock as publishing a key, so the window cannot close halfway through this.
    await lock(tx, "results");
    const latest = await tx.answerKey.findFirst({ orderBy: { version: "desc" } });
    if (latest?.kind !== "PROVISIONAL") throw new UserError("Objections are closed.");
    const seat = await tx.seat.findUnique({ where: { applicationId }, include: { application: true } });
    if (!seat || seat.application!.absent) throw new UserError("Only candidates who took the exam can object.");

    const existing = await tx.objection.findUnique({
      where: { applicationId_questionNo: { applicationId, questionNo } },
      include: { payment: true },
    });
    if (existing?.status === "AWAITING_PAYMENT") return existing.payment!; // Let them finish paying.
    if (existing) throw new UserError("You have already objected to this question.");

    const objection = await tx.objection.create({
      data: { applicationId, shiftId: seat.shiftId, questionNo, proposedAnswer, reason },
    });
    return tx.payment.create({
      data: {
        reference: `objection:${objection.id}`,
        purpose: "OBJECTION",
        applicationId,
        objectionId: objection.id,
        amountPaise: OBJECTION_FEE_PAISE,
      },
    });
  });
}

/** Upholding and refunding are one transaction: never one without the other. */
export async function decideObjection(objectionId: string, uphold: boolean, note: string, now = new Date()) {
  if (!note.trim()) throw new UserError("Write a short note that the candidate can read.");
  await db.$transaction(async (tx) => {
    const { count } = await tx.objection.updateMany({
      where: { id: objectionId, status: "FILED" },
      data: { status: uphold ? "UPHELD" : "REJECTED", decisionNote: note.trim(), decidedAt: now },
    });
    if (count === 0) throw new UserError("This objection was already decided.");
    if (!uphold) return;
    const payment = await tx.payment.findUniqueOrThrow({ where: { objectionId } });
    await createRefund(tx, payment.id, "Objection upheld");
  });
}
