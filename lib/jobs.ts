/** A small work queue in PostgreSQL. */
import type { Job } from "@/generated/prisma/client";
import { chunks, db, type Tx } from "./db";

export const PRIORITY = { bulk: 0, normal: 5, urgent: 10 } as const;
const MAX_ATTEMPTS = 5;
const LOCK_MS = 60_000;

type NewJob = { type: string; targetId: string; priority?: number; runAfter?: Date };

/** Call inside the transaction that makes the work necessary: both are saved, or neither. */
export async function enqueue(tx: Tx, jobs: NewJob[]) {
  for (const part of chunks(jobs)) {
    await tx.job.createMany({
      data: part.map((job) => ({ ...job, key: `${job.type}:${job.targetId}` })),
      skipDuplicates: true,
    });
  }
}

/**
 * Takes the most urgent job that is ready. SKIP LOCKED lets several workers run side
 * by side. A job whose worker died becomes available again when its lock runs out.
 */
export async function claimJob(now = new Date()): Promise<Job | null> {
  const rows = await db.$queryRaw<Job[]>`
    UPDATE "Job"
    SET status = 'RUNNING', attempts = attempts + 1, "lockedUntil" = ${new Date(now.getTime() + LOCK_MS)}
    WHERE id = (
      SELECT id FROM "Job"
      WHERE (status = 'QUEUED' AND "runAfter" <= ${now}) OR (status = 'RUNNING' AND "lockedUntil" < ${now})
      ORDER BY priority DESC, id
      LIMIT 1
      FOR UPDATE SKIP LOCKED
    )
    RETURNING *`;
  return rows[0] ?? null;
}

export async function completeJob(job: Job) {
  await db.job.update({ where: { id: job.id }, data: { status: "DONE", lockedUntil: null, lastError: null } });
}

/** Tries again after 2, 4, 8, 16 seconds, then parks the job as DEAD for a person to look at. */
export async function failJob(job: Job, error: unknown, now = new Date()) {
  await db.job.update({
    where: { id: job.id },
    data: {
      status: job.attempts >= MAX_ATTEMPTS ? "DEAD" : "QUEUED",
      runAfter: new Date(now.getTime() + 2 ** job.attempts * 1000),
      lockedUntil: null,
      lastError: String(error instanceof Error ? error.message : error).slice(0, 500),
    },
  });
}

export async function retryDeadJobs() {
  const { count } = await db.job.updateMany({
    where: { status: "DEAD" },
    data: { status: "QUEUED", attempts: 0, runAfter: new Date() },
  });
  return count;
}
