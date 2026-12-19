import { QUESTIONS, UserError } from "./config";
import { db, lock } from "./db";
import { sha256 } from "./security";

export const REVIEW_REASONS: Record<string, string> = {
  UNREADABLE: "The machine could not read every answer",
  UNKNOWN_CANDIDATE: "No candidate has this application number",
  NO_SEAT: "This candidate has no seat in the exam",
  MARKED_ABSENT: "This candidate is marked absent",
  SECOND_SHEET: "This candidate already has another sheet",
  SHEET_NUMBER_REUSED: "Another sheet with this number has different answers",
};

const READABLE = new RegExp(`^[A-D-]{${QUESTIONS}}$`);

type Row = { sheetNo: string; applicationNo: string; answers: string };

export function parseCsv(text: string): Row[] {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines[0]?.toLowerCase().startsWith("sheetno")) lines.shift();
  if (lines.length === 0) throw new UserError("The file has no sheets in it.");
  return lines.map((line, i) => {
    const cells = line.split(",").map((c) => c.trim());
    if (cells.length !== 3 || !/^[A-Za-z0-9-]{1,30}$/.test(cells[0])) {
      throw new UserError(`Row ${i + 1} is not "sheetNo,applicationNo,answers". Nothing was saved.`);
    }
    // Long or strange content is kept and sent to a person, so a sheet is never lost.
    return { sheetNo: cells[0], applicationNo: cells[1].toUpperCase().slice(0, 30), answers: cells[2].toUpperCase().slice(0, 500) };
  });
}

/**
 * Saves a whole batch or nothing, so a broken upload is simply sent again. A sheet that
 * is already stored is skipped. Anything doubtful goes to review; it does not stop the rest.
 */
export async function importSheets(csv: string, batch: string) {
  const rows = parseCsv(csv);
  return db.$transaction(async (tx) => {
    await lock(tx, "sheets");
    const hashes = new Map(rows.map((r) => [r, sha256(`${r.applicationNo}|${r.answers}`)]));
    const renamed = (row: Row) => `${row.sheetNo}~${hashes.get(row)!.slice(0, 8)}`;

    const stored = await tx.sheet.findMany({
      where: { sheetNo: { in: rows.flatMap((r) => [r.sheetNo, renamed(r)]) } },
      select: { sheetNo: true, contentHash: true },
    });
    const known = new Map(stored.map((s) => [s.sheetNo, s.contentHash]));
    const candidates = await tx.application.findMany({
      where: { number: { in: rows.map((r) => r.applicationNo) } },
      select: { id: true, number: true, absent: true, seat: { select: { id: true } } },
    });
    const byNumber = new Map(candidates.map((c) => [c.number, c]));
    const counted = new Set(
      (
        await tx.sheet.findMany({
          where: { acceptedFor: { in: candidates.map((c) => c.id) } },
          select: { acceptedFor: true },
        })
      ).map((s) => s.acceptedFor),
    );

    const result = { accepted: 0, review: 0, duplicates: 0 };
    const data = [];
    for (const row of rows) {
      const contentHash = hashes.get(row)!;
      let sheetNo = row.sheetNo;
      let reused = false;
      if (known.has(sheetNo) && known.get(sheetNo) !== contentHash) {
        sheetNo = renamed(row);
        reused = true;
      }
      if (known.has(sheetNo)) {
        result.duplicates++;
        continue;
      }
      known.set(sheetNo, contentHash);

      const candidate = byNumber.get(row.applicationNo);
      const reviewReason = reused
        ? "SHEET_NUMBER_REUSED"
        : !candidate
          ? "UNKNOWN_CANDIDATE"
          : !candidate.seat
            ? "NO_SEAT"
            : candidate.absent
              ? "MARKED_ABSENT"
              : counted.has(candidate.id)
                ? "SECOND_SHEET"
                : !READABLE.test(row.answers)
                  ? "UNREADABLE"
                  : null;
      if (reviewReason) result.review++;
      else {
        result.accepted++;
        counted.add(candidate!.id);
      }
      data.push({
        sheetNo,
        contentHash,
        applicationNo: row.applicationNo,
        applicationId: candidate?.id ?? null,
        answers: row.answers,
        status: reviewReason ? ("REVIEW" as const) : ("ACCEPTED" as const),
        reviewReason,
        acceptedFor: reviewReason ? null : candidate!.id,
        batch,
      });
    }
    for (let i = 0; i < data.length; i += 1000) await tx.sheet.createMany({ data: data.slice(i, i + 1000) });
    return result;
  });
}

/** A person accepts a flagged sheet (after correcting what the machine read) or rejects it. */
export async function reviewSheet(
  sheetId: string,
  decision: { accept: boolean; applicationNo: string; answers: string; note: string },
  now = new Date(),
) {
  const note = decision.note.trim();
  if (!note) throw new UserError("Write a short note about your decision.");
  await db.$transaction(async (tx) => {
    await lock(tx, "sheets");
    const sheet = await tx.sheet.findUnique({ where: { id: sheetId } });
    if (!sheet || sheet.status !== "REVIEW") throw new UserError("This sheet was already reviewed.");
    if (!decision.accept) {
      await tx.sheet.update({ where: { id: sheetId }, data: { status: "REJECTED", reviewNote: note, reviewedAt: now } });
      return;
    }

    const answers = decision.answers.trim().toUpperCase();
    if (!READABLE.test(answers)) {
      throw new UserError(`Answers must be exactly ${QUESTIONS} characters: A, B, C, D or - for blank.`);
    }
    const candidate = await tx.application.findUnique({
      where: { number: decision.applicationNo.trim().toUpperCase() },
      include: { seat: true },
    });
    if (!candidate?.seat) throw new UserError("No candidate with a seat has this application number.");

    await tx.sheet.updateMany({
      where: { acceptedFor: candidate.id },
      data: { status: "REJECTED", acceptedFor: null, reviewNote: `Replaced by sheet ${sheet.sheetNo}: ${note}`, reviewedAt: now },
    });
    await tx.sheet.update({
      where: { id: sheetId },
      data: {
        status: "ACCEPTED",
        acceptedFor: candidate.id,
        applicationId: candidate.id,
        correctedAnswers: answers === sheet.answers ? null : answers,
        reviewNote: note,
        reviewedAt: now,
      },
    });
    await tx.application.update({ where: { id: candidate.id }, data: { absent: false } });
  });
}

/** Seated candidates for whom nothing at all has arrived. */
export const noSheetYet = {
  seat: { isNot: null },
  absent: false,
  sheets: { none: { status: { in: ["ACCEPTED" as const, "REVIEW" as const] } } },
};

export async function markRestAbsent() {
  return db.$transaction(async (tx) => {
    await lock(tx, "sheets");
    return (await tx.application.updateMany({ where: noSheetYet, data: { absent: true } })).count;
  });
}

/** The answers that count: a reviewer's reading if there is one, else the scanner's. */
export const finalAnswers = (sheet: { answers: string; correctedAnswers: string | null }) =>
  sheet.correctedAnswers ?? sheet.answers;
