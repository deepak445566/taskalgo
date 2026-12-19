import assert from "node:assert/strict";
import { test } from "node:test";
import { buildStats, byMerit, markSheet, normalise, type MeritRow } from "@/lib/scoring";

const pad = (start: string, filler: string) => start.padEnd(150, filler);
const key = (first: string[]) => [...first, ...Array(150 - first.length).fill("A")];

test("marks: correct +1, wrong -0.25, blank 0, dropped +1 for everyone, any of two answers accepted", () => {
  // Q1 right, Q2 wrong, Q3 blank, Q4 dropped (wrong answer), Q5 dropped (blank), Q6 and Q7 accept A or C.
  const marks = markSheet(pad("AB-B-AC", "-"), key(["A", "A", "A", "*", "*", "AC", "AC"]));
  assert.deepEqual(marks, { correct: 3, wrong: 1, blank: 144, dropped: 2, rawQuarters: 3 * 4 - 1 + 2 * 4 });
});

test("normalisation matches a calculation done by hand", () => {
  // Shift 1 raw: 10, 20 (mean 15, SD 5). Shift 2 raw: 30, 50 (mean 40, SD 10).
  // All: 10, 20, 30, 50 (mean 27.5, SD sqrt(218.75) = 14.790199...).
  const rows = [
    { shiftId: 1, rawQuarters: 40 },
    { shiftId: 1, rawQuarters: 80 },
    { shiftId: 2, rawQuarters: 120 },
    { shiftId: 2, rawQuarters: 200 },
  ];
  const stats = buildStats(rows);
  assert.deepEqual(stats.shifts[1], { count: 2, mean: 15, sd: 5 });
  assert.deepEqual(stats.shifts[2], { count: 2, mean: 40, sd: 10 });
  assert.equal(stats.overall.mean, 27.5);
  assert.deepEqual(rows.map((r) => normalise(r.rawQuarters, r.shiftId, stats)), [1271, 4229, 1271, 4229]);
});

test("normalisation does not depend on row order, and a shift with equal marks gets the overall mean", () => {
  const rows = Array.from({ length: 999 }, (_, i) => ({ shiftId: (i % 3) + 1, rawQuarters: (i * 7919) % 601 }));
  assert.deepEqual(buildStats(rows), buildStats([...rows].reverse()));
  const stats = buildStats([{ shiftId: 1, rawQuarters: 40 }, { shiftId: 1, rawQuarters: 40 }, { shiftId: 2, rawQuarters: 80 }]);
  assert.equal(normalise(40, 1, stats), 1333);
});

test("merit order: marks, then fewer wrong answers, then earlier date of birth", () => {
  const row = (number: string, finalHundredths: number, wrong: number, dob: number): MeritRow => ({ number, finalHundredths, wrong, dob, appliedAt: 0 });
  const sorted = [row("d", 5000, 9, 1), row("c", 7000, 3, 2000), row("b", 7000, 3, 1000), row("a", 7000, 2, 3000)].sort(byMerit);
  assert.deepEqual(sorted.map((r) => r.number), ["a", "b", "c", "d"]);
});
