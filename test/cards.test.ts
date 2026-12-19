import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { PDFDocument } from "pdf-lib";
import { updatePhoto } from "@/lib/applications";
import { cardFile, cardsAhead, generateCard, releaseCards, verifyCard } from "@/lib/cards";
import { db } from "@/lib/db";
import { readStored } from "@/lib/files";
import { claimJob, completeJob, retryDeadJobs } from "@/lib/jobs";
import { checkReceipt, notify, sendNotification } from "@/lib/notify";
import { runAllocation } from "@/lib/seating";
import { workOnce } from "@/lib/worker";
import { drainQueue, photo, resetDatabase } from "./helpers";

before(async () => {
  await resetDatabase({ candidates: 40 });
  await runAllocation();
});
after(() => db.$disconnect());

test("a worker dies halfway: the run still ends with one ready card for everybody", async () => {
  const issued = await releaseCards();
  assert.equal(issued, await db.seat.count({ where: { applicationId: { not: null } } }));
  assert.equal(await releaseCards(), 0); // pressing the button again adds nothing

  for (let i = 0; i < 10; i++) await workOnce();
  // This worker takes two jobs and dies: one before drawing, one after saving but before reporting.
  await claimJob();
  const second = (await claimJob())!;
  await generateCard(second.targetId);

  const later = new Date(Date.now() + 61_000); // the dead worker's locks have run out
  await drainQueue(later);
  const cards = await db.admitCard.findMany();
  assert.equal(cards.length, issued);
  assert.ok(cards.every((c) => c.status === "READY"));
  assert.equal(new Set(cards.map((c) => c.applicationId)).size, issued);
  const told = await db.notification.groupBy({ by: ["applicationId"], where: { topic: "admit-card:v1", channel: "SMS" }, _count: true });
  assert.equal(told.length, issued);
  assert.ok(told.every((t) => t._count === 1));
  assert.equal((await PDFDocument.load(await readStored(cardFile(cards[0].id)))).getPageCount(), 1);
});

test("a new photo replaces only that candidate's card, and goes before the bulk run", async () => {
  const [target, ...others] = await db.admitCard.findMany({ where: { status: "READY" }, orderBy: { id: "asc" } });
  await db.job.createMany({ data: others.map((c) => ({ type: "card", targetId: c.id, key: `bulk:${c.id}`, priority: 0 })) });

  await updatePhoto(target.applicationId, photo);
  assert.equal((await verifyCard(target.token)).valid, false);
  const replacement = await db.admitCard.findFirstOrThrow({ where: { applicationId: target.applicationId, status: "PENDING" } });
  assert.equal(replacement.version, 2);
  assert.equal(await cardsAhead(replacement.id), 0);
  const next = (await claimJob())!;
  assert.equal(next.targetId, replacement.id);
  await generateCard(next.targetId);
  await completeJob(next);

  assert.equal((await verifyCard(replacement.token)).valid, true);
  assert.equal(await db.admitCard.count({ where: { version: 2 } }), 1);
  await drainQueue();
});

test("a QR check shows no name and only the end of the application number", async () => {
  const card = await db.admitCard.findFirstOrThrow({ where: { status: "READY" }, include: { application: true } });
  const shown = JSON.stringify(await verifyCard(card.token));
  assert.ok(!shown.includes(card.application.name) && !shown.includes(card.application.number));
  assert.equal((await verifyCard("made-up")).valid, false);
});

test("a job that keeps failing is parked and does not block the ones behind it", async () => {
  await db.job.create({ data: { type: "card", targetId: "00000000-0000-0000-0000-000000000000", key: "poison", priority: 99 } });
  const card = await db.admitCard.findFirstOrThrow({ where: { status: "READY" } });
  await db.job.create({ data: { type: "card", targetId: card.id, key: "behind" } });
  await workOnce();
  await workOnce();
  assert.equal((await db.job.findUniqueOrThrow({ where: { key: "behind" } })).status, "DONE");
  await drainQueue();
  const poison = await db.job.findUniqueOrThrow({ where: { key: "poison" } });
  assert.equal(poison.status, "DEAD");
  assert.ok(poison.lastError);
  assert.equal(await retryDeadJobs(), 1);
  await db.job.delete({ where: { key: "poison" } });
});

test("lost SMS are found and sent by WhatsApp; nobody gets the same message twice on a channel", async () => {
  const everyone = (await db.application.findMany({ select: { id: true } })).map((a) => a.id);
  // Many topics, so that a 2% loss is certain to happen at least once.
  for (let i = 0; i < 12; i++) {
    const created = await db.$transaction((tx) => notify(tx, everyone, `news:${i}`, `News ${i}`));
    assert.equal(created, everyone.length);
    assert.equal(await db.$transaction((tx) => notify(tx, everyone, `news:${i}`, `News ${i}`)), 0);
  }
  // The same message handled by two workers at once, and once more afterwards.
  const { id } = await db.notification.findFirstOrThrow({ where: { topic: "news:0" } });
  await Promise.all([sendNotification(id), sendNotification(id)]);
  await sendNotification(id);
  await drainQueue();
  await checkReceipt(id);

  const lost = await db.vendorMessage.count({ where: { delivered: false } });
  assert.ok(lost > 0, "the simulated vendor lost nothing, so this test proves nothing");
  assert.equal(await db.notification.count({ where: { channel: "WHATSAPP" } }), lost);
  const reached = await db.notification.findMany({ where: { topic: { startsWith: "news:" }, status: "DELIVERED" } });
  assert.equal(new Set(reached.map((n) => `${n.applicationId} ${n.topic}`)).size, everyone.length * 12);
  assert.equal(reached.length, everyone.length * 12);
});
