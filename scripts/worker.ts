/** Background worker: admit cards, messages, refunds and the result announcement. */
import { loadEnvironment } from "./environment";

async function main() {
  loadEnvironment();
  const { workOnce } = await import("../lib/worker");
  const { announceResults } = await import("../lib/results");
  const { reconcilePayments } = await import("../lib/payments");

  let running = true;
  for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => (running = false));
  const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

  async function loop(step: () => Promise<unknown>, pauseMs: number) {
    while (running) {
      try {
        if (await step()) continue;
      } catch (error) {
        console.error("[worker]", error instanceof Error ? error.message : error);
      }
      await sleep(pauseMs);
    }
  }

  console.log("[worker] ready");
  await Promise.all([
    ...Array.from({ length: 4 }, () => loop(() => workOnce(), 500)),
    loop(async () => void (await announceResults()), 1000),
    loop(async () => void (await reconcilePayments()), 15_000),
  ]);
  process.exit(0);
}

void main();
