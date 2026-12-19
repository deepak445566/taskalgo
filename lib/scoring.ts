/** The marking and normalisation arithmetic. Pure functions, whole numbers where possible. */
import { QUESTIONS, SHIFT_IDS } from "./config";

export const DROPPED = "*";
export const BLANK = "-";

/** Keys of all three shifts: { "1": ["A", "AC", "*", ...], "2": [...], "3": [...] } */
export type Keys = Record<string, string[]>;

export type Marked = { correct: number; wrong: number; blank: number; dropped: number; rawQuarters: number };

/** Quarter marks for one question: correct +4, wrong -1, blank 0, dropped +4 for everyone. */
export function questionQuarters(answer: string, accepted: string) {
  if (accepted === DROPPED) return 4;
  if (answer === BLANK) return 0;
  return accepted.includes(answer) ? 4 : -1;
}

export function markSheet(answers: string, key: string[]): Marked {
  if (answers.length !== QUESTIONS || key.length !== QUESTIONS) throw new Error("Sheet and key must have 150 answers.");
  const out: Marked = { correct: 0, wrong: 0, blank: 0, dropped: 0, rawQuarters: 0 };
  for (let i = 0; i < QUESTIONS; i++) {
    const quarters = questionQuarters(answers[i], key[i]);
    out.rawQuarters += quarters;
    if (key[i] === DROPPED) out.dropped++;
    else if (quarters === 4) out.correct++;
    else if (quarters === 0) out.blank++;
    else out.wrong++;
  }
  return out;
}

export type Spread = { count: number; mean: number; sd: number };
export type Stats = { overall: Spread; shifts: Record<string, Spread> };

/** Population mean and SD in marks. The sums are exact integers, so row order cannot matter. */
export function spread(quarters: number[]): Spread {
  if (quarters.length === 0) return { count: 0, mean: 0, sd: 0 };
  let sum = BigInt(0);
  let squares = BigInt(0);
  for (const q of quarters) {
    sum += BigInt(q);
    squares += BigInt(q) * BigInt(q);
  }
  const n = BigInt(quarters.length);
  return {
    count: quarters.length,
    mean: Number(sum) / quarters.length / 4,
    sd: Math.sqrt(Number(n * squares - sum * sum)) / quarters.length / 4,
  };
}

export function buildStats(rows: { shiftId: number; rawQuarters: number }[]): Stats {
  return {
    overall: spread(rows.map((r) => r.rawQuarters)),
    shifts: Object.fromEntries(
      SHIFT_IDS.map((s) => [s, spread(rows.filter((r) => r.shiftId === s).map((r) => r.rawQuarters))]),
    ),
  };
}

/** Half a hundredth always rounds away from zero; the tiny epsilon absorbs binary noise. */
const toHundredths = (marks: number) => Math.sign(marks) * Math.round(Math.abs(marks) * 100 + 1e-7) || 0;

/** normalised = (raw - shift mean) / shift SD * overall SD + overall mean, to 2 decimals. */
export function normalise(rawQuarters: number, shiftId: number, stats: Stats) {
  const shift = stats.shifts[shiftId];
  const { overall } = stats;
  // Everybody in the shift got the same marks: nobody is above or below its mean.
  if (shift.sd === 0) return toHundredths(overall.mean);
  return toHundredths(((rawQuarters / 4 - shift.mean) / shift.sd) * overall.sd + overall.mean);
}

export type MeritRow = { finalHundredths: number; wrong: number; dob: number; appliedAt: number; number: string };

/**
 * Higher marks, then fewer wrong answers, then earlier date of birth. The brief stops
 * there; a tie that is still left goes to the earlier application, so ranks are unique.
 */
export const byMerit = (a: MeritRow, b: MeritRow) =>
  b.finalHundredths - a.finalHundredths ||
  a.wrong - b.wrong ||
  a.dob - b.dob ||
  a.appliedAt - b.appliedAt ||
  (a.number < b.number ? -1 : a.number > b.number ? 1 : 0);
