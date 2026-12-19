import assert from "node:assert/strict";
import type { ApplicationForm } from "@/lib/applications";
import { createApplication } from "@/lib/applications";
import { UserError } from "@/lib/config";
import { db } from "@/lib/db";
import { demoPhoto, seeded, seedDemo } from "@/lib/demo";
import { gatewayCharge } from "@/lib/gateway";
import { feePayment, settle } from "@/lib/payments";
import { workOnce } from "@/lib/worker";

export async function resetDatabase(options?: Parameters<typeof seedDemo>[0]) {
  if (!process.env.DATABASE_URL?.endsWith("_test")) throw new Error("Refusing to empty a database that is not the test one.");
  const tables = await db.$queryRaw<{ name: string }[]>`
    SELECT quote_ident(tablename) AS name FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  await db.$executeRawUnsafe(`TRUNCATE ${tables.map((t) => t.name).join(", ")} RESTART IDENTITY CASCADE`);
  await seedDemo({ candidates: 0, ...options });
}

let people = 0;
export const photo = demoPhoto(seeded(1));

export const form = (changes: Partial<ApplicationForm> = {}): ApplicationForm => ({
  name: "Asha Verma",
  dob: "1999-05-17",
  mobile: "9876543210",
  idNumber: `TEST${String(++people).padStart(6, "0")}`,
  password: "correct-horse",
  districtPrefs: [1, 2, 3],
  needsGroundFloor: false,
  needsScribe: false,
  waiverReason: "",
  photo,
  ...changes,
});

/** Applies and pays. */
export async function confirmedCandidate(changes: Partial<ApplicationForm> = {}) {
  const application = await createApplication(form(changes));
  const payment = await feePayment(application.id);
  const charge = await gatewayCharge(payment.id, payment.amountPaise);
  await settle(payment.id, charge.chargeId, charge.amountPaise);
  return application;
}

/** Runs the queue until nothing is left, moving the clock forward whenever only delayed jobs remain. */
export async function drainQueue(now = new Date()) {
  for (;;) {
    while (await workOnce(now));
    if (!(await db.job.count({ where: { status: { in: ["QUEUED", "RUNNING"] } } }))) return;
    now = new Date(now.getTime() + 61_000);
  }
}

export const refuses = (promise: Promise<unknown>, message: RegExp) =>
  assert.rejects(promise, (error: unknown) => {
    assert.ok(error instanceof UserError, `expected a UserError, got: ${error}`);
    assert.match(error.message, message);
    return true;
  });
