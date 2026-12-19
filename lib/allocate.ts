/**
 * Decides who sits where. Pure: the same input always gives the same output, in
 * whatever order the input arrives. No clock, no randomness, no database.
 *
 * Rules
 * 1. Candidates with an accessibility need are seated first, the hardest to seat first.
 * 2. Inside a group: everybody's 1st district choice, then 2nd, then 3rd. Inside one
 *    round, earlier application time wins.
 * 3. If all three districts are full, any district with a suitable seat is used.
 * 4. A candidate who needs a ground-floor or scribe seat is never given another kind.
 *    If none is left they are reported in `unplaced`.
 */
export type Applicant = {
  id: string;
  number: string;
  prefs: number[];
  needsGroundFloor: boolean;
  needsScribe: boolean;
  appliedAt: number;
  /** When a candidate is moved: try to keep the shift they already have. */
  keepShift?: number;
};

export type FreeSeat = {
  id: number;
  districtId: number;
  centreId: number;
  shiftId: number;
  seatNo: number;
  groundFloor: boolean;
  scribe: boolean;
};

export type Placement = { applicationId: string; seatId: number };

// Seat kinds: 0 = ordinary, 1 = ground floor, 2 = scribe, 3 = both.
const kindOf = (ground: boolean, scribe: boolean) => (ground ? 1 : 0) + (scribe ? 2 : 0);

// For each need: which seat kinds are acceptable, least scarce first.
const ACCEPTABLE: Record<number, number[]> = { 0: [0, 2, 1, 3], 1: [1, 3], 2: [2, 3], 3: [3] };
const GROUP_ORDER = [3, 2, 1, 0];

const bySeat = (a: FreeSeat, b: FreeSeat) =>
  a.seatNo - b.seatNo || a.centreId - b.centreId || a.shiftId - b.shiftId;

const byTurn = (a: Applicant, b: Applicant) =>
  a.appliedAt - b.appliedAt || (a.number < b.number ? -1 : a.number > b.number ? 1 : 0);

class SeatPool {
  private queues = new Map<string, { seats: FreeSeat[]; next: number }>();
  readonly districts: number[];
  private readonly shifts: number[];

  constructor(seats: FreeSeat[]) {
    for (const seat of [...seats].sort(bySeat)) {
      const key = this.key(seat.districtId, kindOf(seat.groundFloor, seat.scribe), seat.shiftId);
      const queue = this.queues.get(key);
      if (queue) queue.seats.push(seat);
      else this.queues.set(key, { seats: [seat], next: 0 });
    }
    const unique = (values: number[]) => [...new Set(values)].sort((a, b) => a - b);
    this.districts = unique(seats.map((s) => s.districtId));
    this.shifts = unique(seats.map((s) => s.shiftId));
  }

  private key(district: number, kind: number, shift: number) {
    return `${district}|${kind}|${shift}`;
  }

  take(district: number, kinds: number[], keepShift?: number): FreeSeat | null {
    if (keepShift !== undefined) {
      const sameShift = this.takeFrom(district, kinds, [keepShift]);
      if (sameShift) return sameShift;
    }
    return this.takeFrom(district, kinds, this.shifts);
  }

  private takeFrom(district: number, kinds: number[], shifts: number[]): FreeSeat | null {
    for (const kind of kinds) {
      let best: { seats: FreeSeat[]; next: number } | null = null;
      for (const shift of shifts) {
        const queue = this.queues.get(this.key(district, kind, shift));
        if (!queue || queue.next >= queue.seats.length) continue;
        if (!best || bySeat(queue.seats[queue.next], best.seats[best.next]) < 0) best = queue;
      }
      if (best) return best.seats[best.next++];
    }
    return null;
  }
}

export function allocate(applicants: Applicant[], seats: FreeSeat[]) {
  const pool = new SeatPool(seats);
  const placements: Placement[] = [];
  const unplaced: string[] = [];

  for (const need of GROUP_ORDER) {
    const kinds = ACCEPTABLE[need];
    let waiting = applicants.filter((a) => kindOf(a.needsGroundFloor, a.needsScribe) === need).sort(byTurn);

    const seatRound = (districtsFor: (a: Applicant) => number[]) => {
      const left: Applicant[] = [];
      for (const applicant of waiting) {
        let seat: FreeSeat | null = null;
        for (const district of districtsFor(applicant)) {
          seat = pool.take(district, kinds, applicant.keepShift);
          if (seat) break;
        }
        if (seat) placements.push({ applicationId: applicant.id, seatId: seat.id });
        else left.push(applicant);
      }
      waiting = left;
    };

    for (const choice of [0, 1, 2]) seatRound((a) => a.prefs.slice(choice, choice + 1));
    seatRound(() => pool.districts);
    unplaced.push(...waiting.map((a) => a.id));
  }
  return { placements, unplaced };
}
