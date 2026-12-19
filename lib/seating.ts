import { allocate, type Applicant, type FreeSeat } from "./allocate";
import { issueCards } from "./cards";
import { SHIFT_IDS, UserError } from "./config";
import { chunks, db, isUniqueViolation, lock, type Tx } from "./db";
import { PRIORITY } from "./jobs";
import { notify } from "./notify";
import { sha256 } from "./security";

const applicantFields = {
  id: true,
  number: true,
  districtPrefs: true,
  needsGroundFloor: true,
  needsScribe: true,
  appliedAt: true,
} as const;

type ApplicantRow = {
  id: string;
  number: string;
  districtPrefs: number[];
  needsGroundFloor: boolean;
  needsScribe: boolean;
  appliedAt: Date;
};

const toApplicant = ({ districtPrefs, appliedAt, ...rest }: ApplicantRow, keepShift?: number): Applicant => ({
  ...rest,
  prefs: districtPrefs,
  appliedAt: appliedAt.getTime(),
  keepShift,
});

async function freeSeats(tx: Tx): Promise<FreeSeat[]> {
  const seats = await tx.seat.findMany({
    where: { applicationId: null, centre: { active: true } },
    include: { centre: { select: { districtId: true } } },
  });
  return seats.map(({ centre, ...seat }) => ({ ...seat, districtId: centre.districtId }));
}

async function seatEveryone(tx: Tx, applicants: Applicant[]) {
  const { placements, unplaced } = allocate(applicants, await freeSeats(tx));
  for (const part of chunks(placements, 5000)) {
    const seatIds = part.map((p) => p.seatId);
    const applicationIds = part.map((p) => p.applicationId);
    const changed = await tx.$executeRaw`
      UPDATE "Seat" SET "applicationId" = v.application_id
      FROM unnest(${seatIds}::int[], ${applicationIds}::uuid[]) AS v(seat_id, application_id)
      WHERE "Seat".id = v.seat_id AND "Seat"."applicationId" IS NULL`;
    if (changed !== part.length) throw new Error("A seat was taken during allocation.");
  }
  return { seated: placements.length, unplaced };
}

/** A short code for the whole seating plan. Same plan, same code. */
export async function seatingFingerprint(tx: Tx = db) {
  const rows = await tx.$queryRaw<{ line: string }[]>`
    SELECT a.number || ':' || c.code || ':' || s."shiftId" || ':' || s."seatNo" AS line
    FROM "Seat" s
    JOIN "Application" a ON a.id = s."applicationId"
    JOIN "Centre" c ON c.id = s."centreId"
    ORDER BY a.number`;
  return sha256(rows.map((r) => r.line).join("\n")).slice(0, 12);
}

/** Seats are fixed once the exam has been taken. */
async function examNotTakenYet(tx: Tx) {
  await lock(tx, "sheets");
  if (await tx.sheet.count()) throw new UserError("Answer sheets have arrived, so seats can no longer change.");
}

/**
 * Before admit cards go out: seats everyone again from zero, which gives the same plan
 * for the same data. After that: only seats people who have no seat, so nobody who
 * already holds a card is moved.
 */
export async function runAllocation() {
  return db.$transaction(async (tx) => {
    await lock(tx, "seating");
    await examNotTakenYet(tx);
    const exam = await tx.exam.findUniqueOrThrow({ where: { id: 1 } });
    const fromZero = exam.cardsReleasedAt === null;
    if (fromZero) await tx.seat.updateMany({ where: { applicationId: { not: null } }, data: { applicationId: null } });
    const applicants = await tx.application.findMany({
      where: { status: "CONFIRMED", seat: null },
      select: applicantFields,
    });
    const result = await seatEveryone(tx, applicants.map((a) => toApplicant(a)));
    return { ...result, fromZero, fingerprint: await seatingFingerprint(tx) };
  });
}

/** Moves only this centre's candidates. Everybody else keeps their seat. */
export async function cancelCentre(centreId: number, reason: string) {
  if (!reason.trim()) throw new UserError("Write the reason for cancelling.");
  return db.$transaction(async (tx) => {
    await lock(tx, "seating");
    await examNotTakenYet(tx);
    const { count } = await tx.centre.updateMany({
      where: { id: centreId, active: true },
      data: { active: false, cancelReason: reason.trim() },
    });
    if (count === 0) throw new UserError("This centre is already cancelled.");

    const seats = await tx.seat.findMany({
      where: { centreId, applicationId: { not: null } },
      select: { shiftId: true, application: { select: applicantFields } },
    });
    const affected = seats.map((s) => toApplicant(s.application!, s.shiftId));
    await tx.seat.updateMany({ where: { centreId }, data: { applicationId: null } });
    const result = await seatEveryone(tx, affected);

    const exam = await tx.exam.findUniqueOrThrow({ where: { id: 1 } });
    if (exam.cardsReleasedAt) {
      // Cancels all old cards. Moved candidates get a new one; its "ready" message is
      // the one message they receive.
      await issueCards(tx, affected.map((a) => a.id), "Exam centre was cancelled", PRIORITY.urgent);
      await notify(
        tx,
        result.unplaced,
        `centre-cancelled:${centreId}`,
        "ParikshaHub: your exam centre was cancelled and your admit card is no longer valid. We are arranging a new centre.",
      );
    }
    return { moved: result.seated, unplaced: result.unplaced };
  });
}

export async function addCentre(input: {
  code: string;
  name: string;
  districtId: number;
  seats: number;
  groundFloor: number;
  scribe: number;
}) {
  const { code, name, districtId, seats, groundFloor, scribe } = input;
  const whole = (n: number) => Number.isInteger(n) && n >= 0;
  if (!/^[A-Z0-9-]{2,12}$/.test(code)) throw new UserError("The code needs 2 to 12 capital letters or digits.");
  if (!/^[A-Za-z0-9 .,'()-]{3,60}$/.test(name)) throw new UserError("Write the centre name in English letters.");
  if (!whole(seats) || seats < 1 || seats > 1200) throw new UserError("Seats must be between 1 and 1,200.");
  if (!whole(groundFloor) || groundFloor > seats) throw new UserError("Ground-floor seats cannot be more than all seats.");
  if (!whole(scribe) || scribe > seats) throw new UserError("Scribe seats cannot be more than all seats.");

  try {
    await db.$transaction(async (tx) => {
      await lock(tx, "seating");
      const centre = await tx.centre.create({ data: { code, name, districtId } });
      await tx.seat.createMany({ data: buildSeats(centre.id, seats, groundFloor, scribe) });
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw new UserError("A centre with this code already exists.");
    throw error;
  }
}

/**
 * Seats 1..groundFloor are on the ground floor. Scribe seats straddle that border, half
 * of them downstairs, so someone who needs both can be seated.
 */
export function buildSeats(centreId: number, seats: number, groundFloor: number, scribe: number) {
  const wanted = groundFloor - Math.ceil(scribe / 2) + 1;
  const firstScribe = Math.min(Math.max(1, wanted), seats - scribe + 1);
  return SHIFT_IDS.flatMap((shiftId) =>
    Array.from({ length: seats }, (_, i) => ({
      centreId,
      shiftId,
      seatNo: i + 1,
      groundFloor: i + 1 <= groundFloor,
      scribe: i + 1 >= firstScribe && i + 1 < firstScribe + scribe,
    })),
  );
}
