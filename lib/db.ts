import { PrismaPg } from "@prisma/adapter-pg";
import { Prisma, PrismaClient } from "@/generated/prisma/client";

const globalStore = globalThis as unknown as { prisma?: PrismaClient };

export const db =
  globalStore.prisma ??
  new PrismaClient({
    adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
    transactionOptions: { timeout: 120_000, maxWait: 20_000 },
  });

// `next dev` reloads modules; keep one connection pool across reloads.
if (process.env.NODE_ENV !== "production") globalStore.prisma = db;

export type Tx = Prisma.TransactionClient;

const LOCKS = { seating: 1, sheets: 2, results: 3 } as const;

/**
 * Waits until no other transaction holds the same lock, and keeps it until this
 * transaction ends. Used where a decision depends on many rows at once.
 */
export async function lock(tx: Tx, name: keyof typeof LOCKS) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(${LOCKS[name]}::bigint)`;
}

export const isUniqueViolation = (error: unknown) =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";

export function chunks<T>(items: T[], size = 1000): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}
