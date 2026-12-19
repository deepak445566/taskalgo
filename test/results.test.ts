import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { releaseCards } from "@/lib/cards";
import { db } from "@/lib/db";
import { demoKeys, demoSheets } from "@/lib/demo";
import { gatewayCharge } from "@/lib/gateway";
import { decideObjection, fileObjection } from "@/lib/objections";
import { settle } from "@/lib/payments";
import {
  announceResults, applyChanges, calculateResults, cancelSchedule, keyChanges, liveRevision, provisionalMarks,
  publishKey, resultHistory, scheduleResult, whatIsMissing,
} from "@/lib/results";
import { markSheet, type Keys } from "@/lib/scoring";
import { cancelCentre, runAllocation } from "@/lib/seating";
import { finalAnswers, importSheets, markRestAbsent, reviewSheet } from "@/lib/sheets";
import { drainQueue, refuses, resetDatabase } from "./helpers";

const keys = demoKeys();
let csv = "";

before(async () => {
  await resetDatabase({ candidates: 150, vacancies: 20 });
  await runAllocation();
  await releaseCards();
  csv = await demoSheets(keys);
});
after(() => db.$disconnect());

const payFor = async (payment: { id: string; amountPaise: number }) => {
  const charge = await gatewayCharge(payment.id, payment.amountPaise);
  return settle(payment.id, charge.chargeId, charge.amountPaise);
};

test("a broken upload saves nothing; sending it again, even twice at once, stores each sheet once", async () => {
  const lines = csv.split("\n");
  const brokenHalfway = [...lines.slice(0, 50), lines[50].slice(0, 15)].join("\n");
  await refuses(importSheets(brokenHalfway, "hub 1"), /Nothing was saved/);
  assert.equal(await db.sheet.count(), 0);

  const [a, b] = await Promise.all([importSheets(csv, "hub 1"), importSheets(csv, "hub 1 again")]);
  const total = lines.length - 1;
  assert.equal(a.accepted + a.review + b.accepted + b.review, total);
  assert.equal(a.duplicates + b.duplicates, total);
  assert.equal(await db.sheet.count(), total);
});

test("doubtful sheets are flagged with a reason and do not stop the others", async () => {
  const [first, second] = await db.sheet.findMany({ where: { status: "ACCEPTED" }, take: 2, orderBy: { sheetNo: "asc" } });
  const unseated = await db.application.findFirstOrThrow({ where: { seat: null } });
  const blank = "-".repeat(150);
  const result = await importSheets(
    [
      `X-1,PH0000000000,${blank}`,
      `X-2,${unseated.number},${blank}`,
      `X-3,${first.applicationNo},${blank}`,
      `${second.sheetNo},${second.applicationNo},${blank}`,
    ].join("\n"),
    "odd",
  );
  assert.deepEqual(result, { accepted: 0, review: 4, duplicates: 0 });
  const reasons = (await db.sheet.findMany({ where: { batch: "odd" } })).map((s) => s.reviewReason).sort();
  assert.deepEqual(reasons, ["NO_SEAT", "SECOND_SHEET", "SHEET_NUMBER_REUSED", "UNKNOWN_CANDIDATE"]);
  for (const sheet of await db.sheet.findMany({ where: { batch: "odd" } })) {
    await reviewSheet(sheet.id, { accept: false, applicationNo: "", answers: "", note: "Not a real sheet" });
  }
});

test("a sheet for an absent candidate is flagged, not counted; seats are frozen after the exam", async () => {
  const marked = await markRestAbsent();
  assert.ok(marked > 0);
  const absent = await db.application.findFirstOrThrow({ where: { absent: true }, include: { seat: true } });
  await importSheets(`LATE-1,${absent.number},${"A".repeat(150)}`, "late");
  const sheet = await db.sheet.findUniqueOrThrow({ where: { sheetNo: "LATE-1" } });
  assert.deepEqual([sheet.status, sheet.reviewReason, sheet.acceptedFor], ["REVIEW", "MARKED_ABSENT", null]);
  await reviewSheet(sheet.id, { accept: false, applicationNo: "", answers: "", note: "Wrong number on the sheet" });
  await refuses(runAllocation(), /no longer change/);
  await refuses(cancelCentre(absent.seat!.centreId, "late"), /no longer change/);
});

test("unreadable sheets wait for a person; the scanner's own reading is kept", async () => {
  const unreadable = await db.sheet.findMany({ where: { reviewReason: "UNREADABLE", status: "REVIEW" } });
  assert.ok(unreadable.length > 0);
  for (const sheet of unreadable) {
    const decision = { accept: true, applicationNo: sheet.applicationNo, note: "Read by eye" };
    await refuses(reviewSheet(sheet.id, { ...decision, answers: sheet.answers }), /150 characters/);
    await reviewSheet(sheet.id, { ...decision, answers: sheet.answers.replaceAll("?", "-") });
    const after = await db.sheet.findUniqueOrThrow({ where: { id: sheet.id } });
    assert.ok(after.answers.includes("?") && !finalAnswers(after).includes("?"));
  }
});

test("objections: refunded exactly once when upheld, never when rejected, and when paid too late", async () => {
  const takers = await db.application.findMany({ where: { sheets: { some: { status: "ACCEPTED" } } }, take: 4, orderBy: { number: "asc" } });
  const objection = { questionNo: 5, proposedAnswer: "B", reason: "The textbook says B on page 12" };
  await refuses(fileObjection(takers[0].id, objection), /closed/);
  await publishKey("PROVISIONAL", keys, "First key");

  const upheld = await fileObjection(takers[0].id, objection);
  assert.equal((await fileObjection(takers[0].id, objection)).id, upheld.id); // second click: same bill
  await refuses(decideObjection(upheld.objectionId!, true, "ok"), /already decided/); // not paid yet
  await payFor(upheld);
  await refuses(publishKey("FINAL", keys, "Final key"), /need a decision/);

  const decisions = await Promise.allSettled(Array.from({ length: 10 }, () => decideObjection(upheld.objectionId!, true, "Correct")));
  assert.equal(decisions.filter((d) => d.status === "fulfilled").length, 1);

  const rejected = await fileObjection(takers[1].id, objection);
  await payFor(rejected);
  await decideObjection(rejected.objectionId!, false, "The key is right");

  const paidLate = await fileObjection(takers[2].id, objection);
  await publishKey("FINAL", keys, "Final key");
  await payFor(paidLate);

  await drainQueue();
  const refunds = await db.refund.findMany();
  assert.deepEqual(refunds.map((r) => r.paymentId).sort(), [upheld.id, paidLate.id].sort());
  assert.ok(refunds.every((r) => r.status === "DONE" && r.amountPaise === 100_00));
  assert.equal(await db.gatewayRefund.count(), 2);
  await refuses(fileObjection(takers[3].id, objection), /closed/);
});

let revised: Keys;

test("a revised key always covers all three shifts; marks are traceable and correct", async () => {
  const fourAnswers = applyChanges(keys, "1:1=AC\n2:7=B\n3:9=AD\n2:40=DROP");
  revised = fourAnswers;
  assert.ok(keyChanges(keys, revised).every((c) => c.before !== c.after));
  assert.throws(() => applyChanges(keys, "4:1=A"), /not a valid change/);
  assert.throws(() => applyChanges(keys, "1:151=A"), /not a valid change/);
  await refuses(publishKey("FINAL", { "1": revised["1"], "2": revised["2"] }, "Oops"), /shift 3 is not complete/);
  await publishKey("FINAL", revised, "Two answers accepted, one question dropped");

  assert.deepEqual(await whatIsMissing(), []);
  const run = await calculateResults();
  const scores = await db.score.findMany({ where: { runId: run.id }, include: { sheet: true, run: true }, orderBy: { rank: "asc" } });
  assert.equal(scores.length, await db.sheet.count({ where: { status: "ACCEPTED" } }));
  assert.equal(new Set(scores.map((s) => s.applicationId)).size, scores.length);
  assert.deepEqual(scores.map((s) => s.rank), scores.map((_, i) => i + 1));
  assert.equal(scores.filter((s) => s.selected).length, 20);
  for (const score of scores) {
    const expected = markSheet(finalAnswers(score.sheet), revised[score.shiftId]);
    assert.equal(score.rawQuarters, expected.rawQuarters);
    assert.equal(score.sheet.acceptedFor, score.applicationId);
  }
  await assert.rejects(db.score.updateMany({ data: { rank: 1 } }), /cannot be changed/);
});

const noon = new Date(Date.now() + 3600_000);
const before1 = new Date(noon.getTime() - 1);

test("nobody sees a result before the announced minute, and everybody is told once after it", async () => {
  const revision = await scheduleResult(noon, "");
  assert.equal(revision.number, 1);
  const { applicationId } = await db.score.findFirstOrThrow({ where: { rank: 1 } });

  assert.equal((await resultHistory(applicationId, before1)).length, 0);
  assert.equal(await liveRevision(before1), null);
  assert.equal(await announceResults(before1), 0);
  assert.equal((await resultHistory(applicationId, noon))[0].run.scores[0].rank, 1);

  await Promise.all([announceResults(noon), announceResults(noon)]);
  await announceResults(noon);
  assert.equal(await db.notification.count({ where: { topic: "result:r1" } }), await db.application.count({ where: { seat: { isNot: null } } }));
  await refuses(cancelSchedule(noon), /already live/);
});

test("a correction is a new revision with a reason; the old one stays visible", async () => {
  const later = new Date(noon.getTime() + 24 * 3600_000);
  await refuses(scheduleResult(later, "Because", later), /already published/);
  await publishKey("FINAL", applyChanges(revised, "3:20=DROP\n3:21=DROP\n3:22=AB"), "Shift 3 had two misprinted questions");
  await refuses(scheduleResult(later, "x", later), /already published|changed after/);
  const run = await calculateResults();
  await refuses(scheduleResult(later, "  ", later), /needs a reason/);
  assert.equal((await scheduleResult(later, "Shift 3 had two misprinted questions", later)).number, 2);

  const first = new Map((await db.score.findMany({ where: { run: { revision: { number: 1 } } } })).map((s) => [s.applicationId, s.rawQuarters]));
  const scores = await db.score.findMany({ where: { runId: run.id, shiftId: 3 } });
  const { applicationId } = scores.find((s) => s.rawQuarters !== first.get(s.applicationId))!;
  const history = await resultHistory(applicationId, later);
  assert.deepEqual(history.map((h) => h.number), [2, 1]);
  assert.notEqual(history[0].run.scores[0].rawQuarters, history[1].run.scores[0].rawQuarters);
  assert.equal(history[0].reason, "Shift 3 had two misprinted questions");

  await announceResults(later);
  const [r1, r2] = await db.resultRevision.findMany({ orderBy: { number: "asc" } });
  const marks = async (runId: number) => new Map((await db.score.findMany({ where: { runId } })).map((s) => [s.applicationId, `${s.finalHundredths} ${s.rank} ${s.selected}`]));
  const [old, now] = [await marks(r1.runId), await marks(r2.runId)];
  const changed = [...now].filter(([id, m]) => old.get(id) !== m).length;
  assert.ok(changed > 0);
  assert.equal(await db.notification.count({ where: { topic: "result:r2" } }), changed);
});

test("calculating again from the stored sheets and key gives exactly the published list", async () => {
  const published = await db.score.findMany({ where: { run: { revision: { number: 2 } } }, orderBy: { rank: "asc" } });
  const again = await calculateResults();
  const rebuilt = await db.score.findMany({ where: { runId: again.id }, orderBy: { rank: "asc" } });
  const strip = (rows: typeof published) => rows.map(({ runId, ...rest }) => (void runId, rest));
  assert.deepEqual(strip(rebuilt), strip(published));
});

test("a late sheet after calculation blocks publishing until marks are calculated again", async () => {
  const absent = await db.application.findFirstOrThrow({ where: { absent: true } });
  await importSheets(`LATE-2,${absent.number},${"B".repeat(150)}`, "late");
  await refuses(scheduleResult(new Date(), "Late sheet", new Date(Date.now() + 48 * 3600_000)), /waiting for review/);
  const sheet = await db.sheet.findUniqueOrThrow({ where: { sheetNo: "LATE-2" } });
  await reviewSheet(sheet.id, { accept: true, applicationNo: absent.number, answers: sheet.answers, note: "Was present after all" });
  await refuses(scheduleResult(new Date(), "Late sheet", new Date(Date.now() + 48 * 3600_000)), /changed after the last calculation/);
});

test("provisional marks use the provisional key only", async () => {
  const sheet = await db.sheet.findFirstOrThrow({ where: { status: "ACCEPTED" } });
  const view = (await provisionalMarks(sheet.acceptedFor!))!;
  assert.equal(view.key.version, 1);
  assert.deepEqual(view.marks, markSheet(finalAnswers(sheet), keys[view.shiftId]));
});
