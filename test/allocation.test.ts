import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { allocate, type Applicant, type FreeSeat } from "@/lib/allocate";
import { releaseCards, verifyCard } from "@/lib/cards";
import { db } from "@/lib/db";
import { seeded } from "@/lib/demo";
import { buildSeats, cancelCentre, runAllocation, seatingFingerprint } from "@/lib/seating";
import { drainQueue, refuses, resetDatabase } from "./helpers";

function randomExam(seed: number) {
  const random = seeded(seed);
  const int = (n: number) => Math.floor(random() * n);
  let id = 0;
  const seats: FreeSeat[] = Array.from({ length: 1 + int(8) }, (_, c) => {
    const size = 1 + int(12);
    const districtId = 1 + int(5);
    return buildSeats(c + 1, size, int(size + 1), int(size + 1)).map((s) => ({ ...s, id: ++id, districtId }));
  }).flat();
  const applicants: Applicant[] = Array.from({ length: int(250) }, (_, i) => ({
    id: `a${i}`,
    number: `N${i}`,
    prefs: [1, 2, 3, 4, 5].sort(() => random() - 0.5).slice(0, 3),
    needsGroundFloor: random() < 0.2,
    needsScribe: random() < 0.15,
    appliedAt: int(50),
  }));
  return { seats, applicants, random };
}

test("300 random exams: nobody shares a seat, every need is met, input order does not matter", () => {
  for (let seed = 1; seed <= 300; seed++) {
    const { seats, applicants, random } = randomExam(seed);
    const { placements, unplaced } = allocate(applicants, seats);
    const seatById = new Map(seats.map((s) => [s.id, s]));
    const person = new Map(applicants.map((a) => [a.id, a]));
    const context = `seed ${seed}`;

    assert.equal(new Set(placements.map((p) => p.seatId)).size, placements.length, context);
    assert.equal(new Set([...placements.map((p) => p.applicationId), ...unplaced]).size, applicants.length, context);
    assert.equal(placements.length + unplaced.length, applicants.length, context);
    for (const p of placements) {
      const [who, seat] = [person.get(p.applicationId)!, seatById.get(p.seatId)!];
      assert.ok(seat && (!who.needsGroundFloor || seat.groundFloor) && (!who.needsScribe || seat.scribe), context);
    }
    // Nobody is left out while a seat they could use is empty.
    const used = new Set(placements.map((p) => p.seatId));
    for (const id of unplaced) {
      const who = person.get(id)!;
      assert.ok(!seats.some((s) => !used.has(s.id) && (!who.needsGroundFloor || s.groundFloor) && (!who.needsScribe || s.scribe)), context);
    }
    const shuffled = allocate([...applicants].sort(() => random() - 0.5), [...seats].reverse());
    const sorted = (x: typeof placements) => [...x].sort((a, b) => a.seatId - b.seatId);
    assert.deepEqual(sorted(shuffled.placements), sorted(placements), context);
  }
});

test("a first choice beats an earlier application; inside a round the earlier application wins", () => {
  const seat = { id: 1, districtId: 1, centreId: 1, shiftId: 1, seatNo: 1, groundFloor: false, scribe: false };
  const person = (id: string, prefs: number[], appliedAt: number) => ({ id, number: id, prefs, appliedAt, needsGroundFloor: false, needsScribe: false });
  const winner = (people: Applicant[]) => allocate(people, [seat]).placements[0].applicationId;
  assert.equal(winner([person("early-2nd-choice", [2, 1, 3], 1), person("late-1st-choice", [1, 2, 3], 9)]), "late-1st-choice");
  assert.equal(winner([person("late", [1, 2, 3], 9), person("early", [1, 2, 3], 1)]), "early");
});

before(() => resetDatabase({ candidates: 300 }));
after(() => db.$disconnect());

const plan = async () =>
  new Map((await db.seat.findMany({ where: { applicationId: { not: null } } })).map((s) => [s.applicationId!, s]));

test("running the allocation again gives exactly the same plan", async () => {
  const first = await runAllocation();
  const planBefore = await plan();
  const second = await runAllocation();
  assert.equal(first.unplaced.length, 0);
  assert.equal(first.seated, await db.application.count({ where: { status: "CONFIRMED" } }));
  assert.equal(second.fingerprint, first.fingerprint);
  assert.deepEqual(await plan(), planBefore);
});

test("two allocations at the same moment do not disturb each other", async () => {
  const before = await seatingFingerprint();
  await Promise.all([runAllocation(), runAllocation(), runAllocation()]);
  assert.equal(await seatingFingerprint(), before);
});

test("the database itself refuses a second seat for a candidate", async () => {
  const [taken] = await db.seat.findMany({ where: { applicationId: { not: null } }, take: 1 });
  const empty = await db.seat.findFirstOrThrow({ where: { applicationId: null } });
  await assert.rejects(db.seat.update({ where: { id: empty.id }, data: { applicationId: taken.applicationId } }));
});

test("cancelling a centre moves only its candidates, replaces their cards and tells each once", async () => {
  await releaseCards();
  await drainQueue();
  const before = await plan();
  const centre = await db.centre.findFirstOrThrow({ where: { seats: { some: { applicationId: { not: null } } } } });
  const moved = [...before].filter(([, s]) => s.centreId === centre.id).map(([id]) => id);
  const oldCards = await db.admitCard.findMany({ where: { applicationId: { in: moved } } });
  const messagesBefore = await db.vendorMessage.count({ where: { channel: "SMS" } });

  const result = await cancelCentre(centre.id, "Building damaged by rain");
  assert.equal(result.moved + result.unplaced.length, moved.length);
  for (const card of oldCards) assert.equal((await verifyCard(card.token)).valid, false); // at once, before the worker runs
  await drainQueue();

  const after = await plan();
  for (const [id, seat] of before) {
    if (moved.includes(id)) assert.notEqual(after.get(id)?.centreId, centre.id);
    else assert.deepEqual(after.get(id), seat);
  }
  for (const id of moved) {
    const who = await db.application.findUniqueOrThrow({ where: { id } });
    const seat = after.get(id)!;
    assert.ok((!who.needsGroundFloor || seat.groundFloor) && (!who.needsScribe || seat.scribe));
    const live = await db.admitCard.findMany({ where: { applicationId: id, status: { not: "INVALID" } } });
    assert.equal(live.length, 1);
    assert.equal((await verifyCard(live[0].token)).valid, true);
  }
  assert.equal((await db.vendorMessage.count({ where: { channel: "SMS" } })) - messagesBefore, moved.length);
  await refuses(cancelCentre(centre.id, "again"), /already cancelled/);
});
