import { randomUUID } from "node:crypto";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import QRCode from "qrcode";
import type { Prisma } from "@/generated/prisma/client";
import { appUrl } from "./config";
import { chunks, db, lock, type Tx } from "./db";
import { readStored, saveFile } from "./files";
import { dateTime } from "./format";
import { enqueue, PRIORITY } from "./jobs";
import { notify } from "./notify";
import { newToken } from "./security";

export const cardFile = (cardId: string) => `cards/${cardId}.pdf`;

/**
 * Cancels every earlier card of these candidates and queues a new one for those who
 * have a seat. The old QR code is invalid from the moment this transaction commits.
 */
export async function issueCards(tx: Tx, applicationIds: string[], reason: string, priority: number) {
  let issued = 0;
  for (const ids of chunks(applicationIds)) {
    // Lock the candidates, so two reissues for the same person cannot overlap.
    await tx.$queryRaw`SELECT id FROM "Application" WHERE id = ANY(${ids}::uuid[]) ORDER BY id FOR UPDATE`;
    await tx.admitCard.updateMany({
      where: { applicationId: { in: ids }, status: { not: "INVALID" } },
      data: { status: "INVALID", invalidReason: reason },
    });
    const versions = await tx.admitCard.groupBy({
      by: ["applicationId"],
      where: { applicationId: { in: ids } },
      _max: { version: true },
    });
    const lastVersion = new Map(versions.map((v) => [v.applicationId, v._max.version ?? 0]));
    const seats = await tx.seat.findMany({
      where: { applicationId: { in: ids } },
      include: { shift: true, application: true, centre: { include: { district: true } } },
      orderBy: { id: "asc" },
    });
    const cards = seats.map((seat) => ({
      id: randomUUID(),
      applicationId: seat.applicationId!,
      version: (lastVersion.get(seat.applicationId!) ?? 0) + 1,
      token: newToken(),
      centreName: seat.centre.name,
      districtName: seat.centre.district.name,
      shiftLabel: seat.shift.label,
      startsAt: seat.shift.startsAt,
      seatNo: seat.seatNo,
      photoKey: seat.application!.photoKey,
    }));
    await tx.admitCard.createMany({ data: cards });
    await enqueue(tx, cards.map((card) => ({ type: "card", targetId: card.id, priority })));
    issued += cards.length;
  }
  return issued;
}

/** Makes cards for every seated candidate who does not have one. Safe to press again. */
export async function releaseCards(now = new Date()) {
  return db.$transaction(async (tx) => {
    await lock(tx, "seating");
    await tx.exam.updateMany({ where: { id: 1, cardsReleasedAt: null }, data: { cardsReleasedAt: now } });
    const waiting = await tx.application.findMany({
      where: { seat: { isNot: null }, cards: { none: { status: { not: "INVALID" } } } },
      select: { id: true },
      orderBy: { number: "asc" },
    });
    return issueCards(tx, waiting.map((a) => a.id), "Replaced by a newer card", PRIORITY.bulk);
  });
}

/** Worker job. Running it twice for the same card gives the same file and one message. */
export async function generateCard(cardId: string, now = new Date()) {
  const card = await db.admitCard.findUniqueOrThrow({ where: { id: cardId }, include: { application: true } });
  if (card.status !== "PENDING") return; // Done already, or replaced while it was waiting.
  await saveFile(cardFile(card.id), await drawCard(card));
  await db.$transaction(async (tx) => {
    // If the card was replaced while we were drawing, it stays INVALID.
    const { count } = await tx.admitCard.updateMany({
      where: { id: cardId, status: "PENDING" },
      data: { status: "READY", readyAt: now },
    });
    if (count === 0) return;
    await notify(
      tx,
      [card.applicationId],
      `admit-card:v${card.version}`,
      card.version === 1
        ? "ParikshaHub: your admit card is ready. Log in to download it."
        : "ParikshaHub: you have a NEW admit card. Your old card is no longer valid. Log in to download it.",
    );
  });
}

type CardDetails = Prisma.AdmitCardGetPayload<{ include: { application: true } }>;

async function drawCard(card: CardDetails) {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([420, 595]);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const ink = rgb(0.07, 0.1, 0.21);
  const brand = rgb(0.14, 0.23, 0.62);
  const grey = rgb(0.4, 0.43, 0.5);

  page.drawRectangle({ x: 0, y: 525, width: 420, height: 70, color: brand });
  page.drawText("Saptagiri State Recruitment Board", { x: 28, y: 563, size: 15, font: bold, color: rgb(1, 1, 1) });
  page.drawText(`Admit card, version ${card.version}`, { x: 28, y: 542, size: 11, font: regular, color: rgb(1, 1, 1) });

  const photoBytes = await readStored(card.photoKey);
  const photo = card.photoKey.endsWith(".png") ? await pdf.embedPng(photoBytes) : await pdf.embedJpg(photoBytes);
  const size = photo.scaleToFit(100, 120);
  page.drawImage(photo, { x: 392 - size.width, y: 505 - size.height, ...size });

  const needs = [card.application.needsGroundFloor && "ground-floor seat", card.application.needsScribe && "scribe"];
  const lines: [string, string][] = [
    ["Name", card.application.name],
    ["Application number", card.application.number],
    ["Centre", card.centreName],
    ["District", card.districtName],
    ["Shift", card.shiftLabel],
    ["Exam starts", dateTime(card.startsAt)],
    ["Arrangements", needs.filter(Boolean).join(", ") || "none"],
  ];
  let y = 490;
  for (const [label, value] of lines) {
    page.drawText(label, { x: 28, y, size: 8, font: regular, color: grey });
    page.drawText(value, { x: 28, y: y - 14, size: 12, font: bold, color: ink, maxWidth: 240, lineHeight: 13 });
    y -= 36;
  }

  // The seat is what people look for on the exam day, so it is the biggest thing on the card.
  page.drawRectangle({ x: 292, y: 262, width: 100, height: 92, color: rgb(0.92, 0.93, 0.98) });
  page.drawText("Seat number", { x: 304, y: 334, size: 8, font: regular, color: grey });
  page.drawText(String(card.seatNo), { x: 304, y: 282, size: 40, font: bold, color: brand });

  const qr = await pdf.embedPng(await QRCode.toBuffer(`${appUrl()}/verify/${card.token}`, { width: 420, margin: 1 }));
  page.drawImage(qr, { x: 28, y: 40, width: 140, height: 140 });
  page.drawText("Scan to check that this card is still valid.", { x: 182, y: 120, size: 9, font: regular, color: ink });
  page.drawText("Bring this card and your photo ID.", { x: 182, y: 104, size: 9, font: regular, color: ink });
  return pdf.save();
}

/** What anyone who scans the QR code may see: no name, no photo, only part of the number. */
export async function verifyCard(token: string) {
  const card = await db.admitCard.findUnique({
    where: { token },
    include: { application: { select: { number: true } } },
  });
  if (!card) return { valid: false as const, reason: "This is not a ParikshaHub admit card." };
  if (card.status === "PENDING") return { valid: false as const, reason: "This card has not been issued yet." };
  if (card.status === "INVALID") return { valid: false as const, reason: card.invalidReason ?? "Replaced by a newer card" };
  return {
    valid: true as const,
    version: card.version,
    numberEnd: card.application.number.slice(-4),
    centre: `${card.centreName}, ${card.districtName}`,
    shift: card.shiftLabel,
    startsAt: card.startsAt,
    seatNo: card.seatNo,
  };
}

/** How many cards will be made before this one. */
export async function cardsAhead(cardId: string) {
  const job = await db.job.findUnique({ where: { key: `card:${cardId}` } });
  if (!job || job.status !== "QUEUED") return 0;
  return db.job.count({
    where: {
      type: "card",
      status: "QUEUED",
      OR: [{ priority: { gt: job.priority } }, { priority: job.priority, id: { lt: job.id } }],
    },
  });
}
