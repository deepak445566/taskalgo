/** Made-up data for trying the system out. The same seed always gives the same data. */
import { deflateSync } from "node:zlib";
import { randomUUID } from "node:crypto";
import { EXAM_FEE_PAISE, QUESTIONS, SHIFT_IDS } from "./config";
import { chunks, db } from "./db";
import { savePhoto } from "./files";
import { buildSeats } from "./seating";
import { hashPassword, newToken } from "./security";
import type { Keys } from "./scoring";

export const DEMO_PASSWORD = "demo1234";

/** mulberry32: a tiny repeatable random number generator. */
export function seeded(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const DISTRICTS = [
  "Amravana", "Bhadragiri", "Chandrapuri", "Devkota", "Eklingpur", "Falgunagar", "Girivraj", "Harshwadi",
  "Indrapal", "Jaladurg", "Kamalpur", "Lakshmitola", "Madhuvan", "Nilgarh", "Omkarnagar", "Padmasar",
  "Queensferry", "Rajatpur", "Shantigram", "Tarakeshpur", "Udaygiri", "Vasantpur", "Wadgaonkot", "Yashodhara",
  "Zorawarpur", "Ashwinpur", "Brahmakund", "Chitravati", "Dharmasthal", "Eshwarpet",
];
const FIRST = ["Aarav", "Diya", "Kabir", "Meera", "Rohan", "Sana", "Vikram", "Anita", "Imran", "Priya", "Arjun", "Kavya", "Joseph", "Nisha", "Harpreet", "Tara"];
const LAST = ["Sharma", "Khan", "Patil", "Reddy", "Das", "Singh", "Nair", "Gill", "Thomas", "Yadav", "Mehta", "Bose"];

/** A plain drawn face on a coloured background, as a PNG. */
export function demoPhoto(random: () => number, size = 96): Uint8Array {
  const background = [0, 1, 2].map(() => 120 + Math.floor(random() * 120));
  const rows: Buffer[] = [];
  for (let y = 0; y < size; y++) {
    const row = Buffer.alloc(1 + size * 3);
    for (let x = 0; x < size; x++) {
      const head = Math.hypot(x - size / 2, y - size * 0.38) < size * 0.2;
      const body = Math.hypot((x - size / 2) * 0.8, y - size * 1.02) < size * 0.36;
      (head ? [224, 182, 150] : body ? [52, 62, 92] : background).forEach((c, i) => (row[1 + x * 3 + i] = c));
    }
    rows.push(row);
  }
  const chunk = (type: string, data: Buffer) => {
    const content = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(content.length + 8);
    out.writeUInt32BE(data.length, 0);
    content.copy(out, 4);
    out.writeUInt32BE(crc32(content), content.length + 4);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(Buffer.concat(rows))),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

function crc32(data: Buffer) {
  let crc = ~0;
  for (const byte of data) {
    crc ^= byte;
    for (let k = 0; k < 8; k++) crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
  }
  return ~crc >>> 0;
}

/** Fills an empty database: exam, districts, centres, seats and confirmed candidates. */
export async function seedDemo({ candidates = 300, centres = 40, vacancies = 40, seed = 2026 } = {}) {
  const random = seeded(seed);
  const pick = <T,>(items: readonly T[]) => items[Math.floor(random() * items.length)];
  const day = (offset: number, time: string) => {
    const date = new Date(Date.now() + offset * 24 * 3600 * 1000).toISOString().slice(0, 10);
    return new Date(`${date}T${time}:00+05:30`);
  };

  await db.exam.create({ data: { id: 1, name: "Combined Recruitment Exam", vacancies } });
  await db.district.createMany({ data: DISTRICTS.map((name, i) => ({ id: i + 1, name })) });
  await db.shift.createMany({
    data: [
      { id: 1, label: "Shift 1 (Day 1, morning)", startsAt: day(21, "10:00") },
      { id: 2, label: "Shift 2 (Day 1, afternoon)", startsAt: day(21, "14:30") },
      { id: 3, label: "Shift 3 (Day 2, morning)", startsAt: day(22, "10:00") },
    ],
  });

  for (let i = 0; i < centres; i++) {
    const districtId = (i % DISTRICTS.length) + 1;
    const centre = await db.centre.create({
      data: { code: `C${String(i + 1).padStart(3, "0")}`, name: `${DISTRICTS[districtId - 1]} Public School ${Math.floor(i / DISTRICTS.length) + 1}`, districtId },
    });
    await db.seat.createMany({ data: buildSeats(centre.id, 4 + Math.floor(random() * 5), 2, 2) });
  }

  const passwordHash = await hashPassword(DEMO_PASSWORD);
  const photos = await Promise.all(Array.from({ length: 12 }, () => savePhoto(demoPhoto(random))));
  const start = Date.now() - 30 * 24 * 3600 * 1000;
  const applications = Array.from({ length: candidates }, (_, i) => {
    const prefs = new Set<number>();
    // Squaring makes the first districts popular, so 2nd and 3rd choices get used too.
    while (prefs.size < 3) prefs.add(1 + Math.floor(random() ** 2 * DISTRICTS.length));
    const roll = random();
    const status = i % 50 === 48 ? ("WAIVER_REVIEW" as const) : i % 50 === 49 ? ("PENDING_PAYMENT" as const) : ("CONFIRMED" as const);
    return {
      id: randomUUID(),
      number: `PH9${String(i + 1).padStart(9, "0")}`,
      name: `${pick(FIRST)} ${pick(LAST)}`,
      dob: new Date(Date.UTC(1988 + Math.floor(random() * 17), Math.floor(random() * 12), 1 + Math.floor(random() * 28))),
      mobile: `9${String(100000000 + i)}`,
      idNumber: `DEMO${String(i + 1).padStart(6, "0")}`,
      passwordHash,
      photoKey: photos[i % photos.length],
      districtPrefs: [...prefs],
      needsGroundFloor: roll < 0.05,
      needsScribe: roll > 0.03 && roll < 0.07,
      waiverReason: status === "WAIVER_REVIEW" ? "Family income below the limit" : null,
      status,
      appliedAt: new Date(start + i * 60_000),
    };
  });
  for (const part of chunks(applications)) await db.application.createMany({ data: part });

  const paid = applications
    .filter((a) => a.status === "CONFIRMED")
    .map((a) => ({ orderId: randomUUID(), chargeId: `ch_${newToken()}`, amountPaise: EXAM_FEE_PAISE, application: a }));
  for (const part of chunks(paid)) {
    await db.gatewayCharge.createMany({ data: part.map(({ orderId, chargeId, amountPaise }) => ({ orderId, chargeId, amountPaise })) });
    await db.payment.createMany({
      data: part.map(({ orderId, chargeId, amountPaise, application }) => ({
        id: orderId,
        reference: `fee:${application.id}`,
        purpose: "EXAM_FEE" as const,
        applicationId: application.id,
        amountPaise,
        chargeId,
        status: "PAID" as const,
        callbacks: 1,
        paidAt: application.appliedAt,
      })),
    });
  }
}

export function demoKeys(seed = 7): Keys {
  const random = seeded(seed);
  const letters = () => Array.from({ length: QUESTIONS }, () => "ABCD"[Math.floor(random() * 4)]);
  return Object.fromEntries(SHIFT_IDS.map((s) => [s, letters()]));
}

/**
 * The scanning hub: one sheet per seated candidate. Roughly 1 in 40 is unreadable and
 * 1 in 60 candidates did not come. The same candidates always get the same sheets.
 */
export async function demoSheets(keys: Keys) {
  const seats = await db.seat.findMany({
    where: { applicationId: { not: null } },
    select: { shiftId: true, application: { select: { number: true } } },
  });
  const lines = seats
    .map((s) => ({ shiftId: s.shiftId, number: s.application!.number }))
    .sort((a, b) => (a.number < b.number ? -1 : 1))
    .flatMap(({ shiftId, number }) => {
      const random = seeded(Number(number.slice(-9)));
      if (random() < 1 / 60) return [];
      const unreadable = random() < 1 / 40;
      const skill = 0.3 + random() * 0.6 - shiftId * 0.03; // Later shifts had a harder paper.
      const answers = keys[shiftId].map((right) => {
        const roll = random();
        if (roll < skill) return right[0] === "*" ? "A" : right[0];
        return roll > 0.92 ? "-" : "ABCD"[Math.floor(random() * 4)];
      });
      if (unreadable) answers[Math.floor(random() * QUESTIONS)] = "?";
      return [`S-${number.slice(2)},${number},${answers.join("")}`];
    });
  return ["sheetNo,applicationNo,answers", ...lines].join("\n");
}
