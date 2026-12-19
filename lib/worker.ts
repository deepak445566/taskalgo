import type { Job } from "@/generated/prisma/client";
import { generateCard } from "./cards";
import { SMS_PER_SECOND } from "./config";
import { db } from "./db";
import { claimJob, completeJob, failJob } from "./jobs";
import { checkReceipt, sendNotification } from "./notify";
import { reconcilePayments, sendRefund } from "./payments";
import { announceResults } from "./results";

const handlers: Record<string, (targetId: string, now: Date) => Promise<void>> = {
  card: generateCard,
  notify: sendNotification,
  receipt: checkReceipt,
  refund: sendRefund,
};

let nextSendAt = 0;
/** Never faster than the SMS vendor allows. Holds for one worker process. */
async function waitForSmsSlot() {
  const wait = nextSendAt - Date.now();
  nextSendAt = Math.max(nextSendAt, Date.now()) + 1000 / SMS_PER_SECOND;
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
}

/** Prisma errors are many lines long; the last one says what went wrong. */
const lastLine = (error: unknown) => String(error instanceof Error ? error.message : error).trim().split("\n").at(-1);

async function runJob(job: Job, now: Date) {
  try {
    const handler = handlers[job.type];
    if (!handler) throw new Error(`No handler for job type "${job.type}"`);
    if (job.type === "notify") await waitForSmsSlot();
    await handler(job.targetId, now);
    await completeJob(job);
  } catch (error) {
    console.error(`[worker] ${job.key} failed (attempt ${job.attempts}):`, lastLine(error));
    await failJob(job, error, now);
  }
}

/** Does one job. Returns false when there was nothing to do. */
export async function workOnce(now = new Date()) {
  const job = await claimJob(now);
  if (!job) return false;
  await runJob(job, now);
  return true;
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Does all the work there is, also what becomes due soon, such as checking a receipt. Stops when the time is up. */
export async function catchUp(budgetMs: number) {
  const end = Date.now() + budgetMs;
  await reconcilePayments();
  for (;;) {
    await announceResults();
    await Promise.all(Array.from({ length: 4 }, async () => { while (Date.now() < end && (await workOnce())); }));
    const next = await db.job.findFirst({ where: { status: "QUEUED" }, orderBy: { runAfter: "asc" } });
    if (!next || next.runAfter.getTime() > Math.min(end, Date.now() + 20_000)) return;
    await pause(Math.max(250, next.runAfter.getTime() - Date.now()));
  }
}
