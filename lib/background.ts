import { after } from "next/server";
import { catchUp } from "./worker";

/** Must be shorter than `maxDuration` in app/layout.tsx. */
const BUDGET_MS = 45_000;
let busy = false;

/**
 * Vercel has no process that is always running. There, every visit also does waiting work
 * once its answer is sent, so nobody waits for it. Work that is cut off stays in the queue
 * for the next visit. Everywhere else scripts/worker.ts does this, and nothing happens here.
 */
export function workAfterResponse() {
  if (!process.env.VERCEL) return;
  after(async () => {
    if (busy) return;
    busy = true;
    try {
      await catchUp(BUDGET_MS);
    } catch (error) {
      console.error("[background]", error instanceof Error ? error.message : error);
    } finally {
      busy = false;
    }
  });
}
