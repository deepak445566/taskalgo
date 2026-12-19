import type { KeyKind } from "@/generated/prisma/client";
import { QUESTIONS, SHIFT_IDS, UserError } from "./config";
import { chunks, db, lock, type Tx } from "./db";
import { notify } from "./notify";
import { buildStats, byMerit, DROPPED, markSheet, normalise, questionQuarters, type Keys } from "./scoring";
import { sha256 } from "./security";
import { finalAnswers, noSheetYet } from "./sheets";

// ---------------------------------------------------------------- answer keys

export const latestKey = (tx: Tx = db) => tx.answerKey.findFirst({ orderBy: { version: "desc" } });

const asKeys = (json: unknown) => json as Keys;

/** "ABCD..." (150 letters) for each shift. */
export function parseKeyLetters(text: string, shiftId: number) {
  const letters = text.replace(/\s/g, "").toUpperCase();
  if (!new RegExp(`^[A-D]{${QUESTIONS}}$`).test(letters)) {
    throw new UserError(`Shift ${shiftId}: the key needs exactly ${QUESTIONS} letters, A to D. It has ${letters.length}.`);
  }
  return letters.split("");
}

/** One change per line: "1:12=B", "2:40=AC" (two correct answers) or "3:7=DROP". */
export function applyChanges(keys: Keys, text: string): Keys {
  const next = structuredClone(keys);
  const lines = text.split(/\r?\n/).map((l) => l.replace(/\s/g, "").toUpperCase()).filter(Boolean);
  for (const line of lines) {
    const match = /^([123]):(\d{1,3})=(DROP|[A-D]{1,4})$/.exec(line);
    const question = match ? Number(match[2]) : 0;
    if (!match || question < 1 || question > QUESTIONS) {
      throw new UserError(`"${line}" is not a valid change. Write it like 1:12=B, 2:40=AC or 3:7=DROP.`);
    }
    next[match[1]][question - 1] = match[3] === "DROP" ? DROPPED : [...new Set(match[3])].sort().join("");
  }
  return next;
}

export type KeyChange = { shiftId: number; question: number; before: string; after: string };

export function keyChanges(before: Keys, after: Keys): KeyChange[] {
  return SHIFT_IDS.flatMap((shiftId) =>
    after[shiftId].flatMap((value, i) =>
      value === before[shiftId][i] ? [] : [{ shiftId, question: i + 1, before: before[shiftId][i], after: value }],
    ),
  );
}

/** Saves one new version that covers all three shifts together. */
export async function publishKey(kind: KeyKind, keys: Keys, reason: string) {
  if (!reason.trim()) throw new UserError("Write why this key is being published.");
  for (const shift of SHIFT_IDS) {
    const key = keys[shift];
    if (key?.length !== QUESTIONS || !key.every((k) => k === DROPPED || /^[A-D]{1,4}$/.test(k))) {
      throw new UserError(`The key of shift ${shift} is not complete.`);
    }
  }
  return db.$transaction(async (tx) => {
    await lock(tx, "results");
    const latest = await latestKey(tx);
    if (kind === "PROVISIONAL" && latest?.kind === "FINAL") throw new UserError("The final key is already published.");
    if (kind === "FINAL") {
      if (!latest) throw new UserError("Publish the provisional key first.");
      const open = await tx.objection.count({ where: { status: "FILED" } });
      if (open) throw new UserError(`${open} paid objections still need a decision.`);
      await tx.objection.updateMany({ where: { status: "AWAITING_PAYMENT" }, data: { status: "EXPIRED" } });
    }
    return tx.answerKey.create({
      data: { version: (latest?.version ?? 0) + 1, kind, keys, reason: reason.trim() },
    });
  });
}

// ---------------------------------------------------------------- final marks

/** Everything that must be finished before final marks can be calculated. */
export async function whatIsMissing(tx: Tx = db) {
  const missing: string[] = [];
  if ((await latestKey(tx))?.kind !== "FINAL") missing.push("The final answer key is not published.");
  const inReview = await tx.sheet.count({ where: { status: "REVIEW" } });
  if (inReview) missing.push(`${inReview} answer sheets are waiting for review.`);
  const noSheet = await tx.application.count({ where: noSheetYet });
  if (noSheet) missing.push(`${noSheet} candidates have no answer sheet and are not marked absent.`);
  if (!(await tx.sheet.count({ where: { status: "ACCEPTED" } }))) missing.push("No answer sheet has been accepted.");
  return missing;
}

async function loadInputs(tx: Tx) {
  const key = (await latestKey(tx))!;
  const exam = await tx.exam.findUniqueOrThrow({ where: { id: 1 } });
  const sheets = await tx.sheet.findMany({
    where: { status: "ACCEPTED" },
    select: {
      id: true,
      answers: true,
      correctedAnswers: true,
      application: { select: { id: true, number: true, dob: true, appliedAt: true, seat: { select: { shiftId: true } } } },
    },
  });
  const lines = sheets.map((s) => `${s.application!.number}:${s.id}:${s.application!.seat!.shiftId}:${finalAnswers(s)}`).sort();
  const inputHash = sha256([`key ${key.version}`, `vacancies ${exam.vacancies}`, ...lines].join("\n"));
  return { key, exam, sheets, inputHash };
}

/** Marks every sheet, normalises and ranks, in one transaction: a crash leaves nothing behind. */
export async function calculateResults() {
  return db.$transaction(async (tx) => {
    await lock(tx, "sheets");
    await lock(tx, "results");
    const missing = await whatIsMissing(tx);
    if (missing.length) throw new UserError(missing.join(" "));
    const { key, exam, sheets, inputHash } = await loadInputs(tx);
    const keys = asKeys(key.keys);

    const marked = sheets.map((sheet) => {
      const application = sheet.application!;
      const shiftId = application.seat!.shiftId;
      return { application, sheetId: sheet.id, shiftId, ...markSheet(finalAnswers(sheet), keys[shiftId]) };
    });
    const stats = buildStats(marked);
    const ranked = marked
      .map((row) => ({
        ...row,
        finalHundredths: normalise(row.rawQuarters, row.shiftId, stats),
        dob: row.application.dob.getTime(),
        appliedAt: row.application.appliedAt.getTime(),
        number: row.application.number,
      }))
      .sort(byMerit);

    const run = await tx.scoreRun.create({ data: { keyVersion: key.version, inputHash, stats } });
    const scores = ranked.map((row, i) => ({
      runId: run.id,
      applicationId: row.application.id,
      sheetId: row.sheetId,
      shiftId: row.shiftId,
      correct: row.correct,
      wrong: row.wrong,
      blank: row.blank,
      dropped: row.dropped,
      rawQuarters: row.rawQuarters,
      finalHundredths: row.finalHundredths,
      rank: i + 1,
      selected: i < exam.vacancies,
    }));
    for (const part of chunks(scores)) await tx.score.createMany({ data: part });
    return run;
  });
}

// ---------------------------------------------------------------- publication

/** Fixes what will be published and when. Nothing is visible before `publishAt`. */
export async function scheduleResult(publishAt: Date, reason: string, now = new Date()) {
  if (publishAt < now) publishAt = now;
  return db.$transaction(async (tx) => {
    await lock(tx, "sheets");
    await lock(tx, "results");
    const missing = await whatIsMissing(tx);
    if (missing.length) throw new UserError(missing.join(" "));
    const run = await tx.scoreRun.findFirst({ orderBy: { id: "desc" }, include: { revision: true } });
    if (!run) throw new UserError("Calculate the final marks first.");
    if (run.revision) throw new UserError("These marks are already published or scheduled. Calculate again after a correction.");
    if (run.inputHash !== (await loadInputs(tx)).inputHash) {
      throw new UserError("Sheets or the key changed after the last calculation. Calculate again first.");
    }
    const last = await tx.resultRevision.findFirst({ orderBy: { number: "desc" } });
    if (last && last.publishAt > now) throw new UserError("Another result is already scheduled. Cancel it first.");
    if (last && !reason.trim()) throw new UserError("A correction needs a reason. Candidates will see it.");
    return tx.resultRevision.create({
      data: { number: (last?.number ?? 0) + 1, runId: run.id, publishAt, reason: reason.trim() || "First publication" },
    });
  });
}

/** Only possible before the announced minute. A published result is never deleted. */
export async function cancelSchedule(now = new Date()) {
  const { count } = await db.resultRevision.deleteMany({ where: { publishAt: { gt: now } } });
  if (!count) throw new UserError("Nothing is scheduled, or it is already live.");
}

export const liveRevision = (now = new Date()) =>
  db.resultRevision.findFirst({
    where: { publishAt: { lte: now } },
    orderBy: { number: "desc" },
    include: { run: true },
  });

/** Every revision this candidate may see now, newest first. */
export const resultHistory = (applicationId: string, now = new Date()) =>
  db.resultRevision.findMany({
    where: { publishAt: { lte: now } },
    orderBy: { number: "desc" },
    include: { run: { include: { key: true, scores: { where: { applicationId }, include: { sheet: true } } } } },
  });

/** Candidates whose marks, rank or selection differ between two runs. */
export async function changedCandidates(tx: Tx, beforeRun: number, afterRun: number) {
  return (
    await tx.$queryRaw<{ id: string }[]>`
      SELECT COALESCE(a."applicationId", b."applicationId") AS id
      FROM (SELECT * FROM "Score" WHERE "runId" = ${beforeRun}) b
      FULL JOIN (SELECT * FROM "Score" WHERE "runId" = ${afterRun}) a USING ("applicationId")
      WHERE (a."finalHundredths", a.rank, a.selected) IS DISTINCT FROM (b."finalHundredths", b.rank, b.selected)`
  ).map((r) => r.id);
}

/** The worker calls this every second. Each revision is announced once. */
export async function announceResults(now = new Date()) {
  const due = await db.resultRevision.findMany({
    where: { publishAt: { lte: now }, announcedAt: null },
    orderBy: { number: "asc" },
  });
  for (const revision of due) {
    await db.$transaction(async (tx) => {
      const { count } = await tx.resultRevision.updateMany({
        where: { number: revision.number, announcedAt: null },
        data: { announcedAt: now },
      });
      if (count === 0) return; // Another worker did it.
      if (revision.number === 1) {
        const everyone = await tx.application.findMany({ where: { seat: { isNot: null } }, select: { id: true } });
        await notify(tx, everyone.map((a) => a.id), "result:r1", "ParikshaHub: your result is out. Log in to see it.");
        return;
      }
      const previous = await tx.resultRevision.findUniqueOrThrow({ where: { number: revision.number - 1 } });
      await notify(
        tx,
        await changedCandidates(tx, previous.runId, revision.runId),
        `result:r${revision.number}`,
        `ParikshaHub: your result was corrected (revision ${revision.number}). Log in to see what changed and why.`,
      );
    });
  }
  return due.length;
}

/** What a candidate sees between the provisional key and the final result. */
export async function provisionalMarks(applicationId: string) {
  const key = await db.answerKey.findFirst({ where: { kind: "PROVISIONAL" }, orderBy: { version: "desc" } });
  if (!key) return null;
  const sheet = await db.sheet.findUnique({
    where: { acceptedFor: applicationId },
    include: { application: { include: { seat: true } } },
  });
  if (!sheet?.application?.seat) return null;
  const answers = finalAnswers(sheet);
  const shiftKey = asKeys(key.keys)[sheet.application.seat.shiftId];
  return { key, sheetNo: sheet.sheetNo, shiftId: sheet.application.seat.shiftId, answers, shiftKey, marks: markSheet(answers, shiftKey) };
}

/** Question by question: where a changed key changed this candidate's marks. */
export function explainKeyChange(answers: string, before: string[], after: string[]) {
  return after.flatMap((accepted, i) =>
    accepted === before[i]
      ? []
      : [
          {
            question: i + 1,
            answer: answers[i],
            before: before[i],
            after: accepted,
            quartersBefore: questionQuarters(answers[i], before[i]),
            quartersAfter: questionQuarters(answers[i], accepted),
          },
        ],
  );
}
