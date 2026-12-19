/** SMS first; whoever it did not reach gets WhatsApp. */
import { RECEIPT_WAIT_MS } from "./config";
import { chunks, db, type Tx } from "./db";
import { enqueue, PRIORITY } from "./jobs";
import { vendorSend, vendorWasDelivered } from "./vendor";

/**
 * Queues one message per candidate. `topic` names the message, for example "result:r1".
 * Calling this again with the same topic creates nothing new.
 */
export async function notify(tx: Tx, applicationIds: string[], topic: string, body: string) {
  let created = 0;
  for (const part of chunks(applicationIds)) {
    const rows = await tx.notification.createManyAndReturn({
      data: part.map((applicationId) => ({ applicationId, topic, body, channel: "SMS" as const })),
      skipDuplicates: true,
      select: { id: true },
    });
    await enqueue(tx, rows.map((r) => ({ type: "notify", targetId: r.id, priority: PRIORITY.normal })));
    created += rows.length;
  }
  return created;
}

export async function sendNotification(id: string, now = new Date()) {
  const message = await db.notification.findUniqueOrThrow({
    where: { id },
    include: { application: { select: { mobile: true } } },
  });
  if (message.status !== "QUEUED") return;
  // If we crash after this line, the retry sends the same id and the vendor ignores it.
  await vendorSend({ id, channel: message.channel, mobile: message.application.mobile, body: message.body });
  await db.$transaction(async (tx) => {
    await tx.notification.updateMany({ where: { id, status: "QUEUED" }, data: { status: "SENT", sentAt: now } });
    await enqueue(tx, [
      { type: "receipt", targetId: id, priority: PRIORITY.normal, runAfter: new Date(now.getTime() + RECEIPT_WAIT_MS) },
    ]);
  });
}

/** The vendor never reports a lost message, so we ask for the receipt ourselves. */
export async function checkReceipt(id: string) {
  const delivered = await vendorWasDelivered(id);
  await db.$transaction(async (tx) => {
    const { count } = await tx.notification.updateMany({
      where: { id, status: "SENT" },
      data: { status: delivered ? "DELIVERED" : "UNDELIVERED" },
    });
    if (count === 0 || delivered) return;
    const { applicationId, topic, body, channel } = await tx.notification.findUniqueOrThrow({ where: { id } });
    if (channel !== "SMS") return; // Both channels failed: the admin page lists these for a phone call.
    const [backup] = await tx.notification.createManyAndReturn({
      data: [{ applicationId, topic, body, channel: "WHATSAPP" }],
      skipDuplicates: true,
      select: { id: true },
    });
    if (backup) await enqueue(tx, [{ type: "notify", targetId: backup.id, priority: PRIORITY.normal }]);
  });
}
