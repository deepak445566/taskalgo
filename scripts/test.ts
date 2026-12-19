/** `npm test`: runs every test against its own fresh database. */
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { loadEnvironment, migrate, startDatabase } from "./environment";

async function main() {
  loadEnvironment();
  if (process.env.LOCAL_POSTGRES !== "1") {
    throw new Error("The tests empty their database, so they only run with LOCAL_POSTGRES=1.");
  }
  const stopDatabase = await startDatabase();
  let status = 1;
  try {
    const url = new URL(process.env.DATABASE_URL!);
    url.pathname = "/parikshahub_test";
    await migrate(url.toString(), { reset: true });
    const wanted = process.argv.slice(2);
    const tests = wanted.length ? wanted : readdirSync("test").filter((f) => f.endsWith(".test.ts")).map((f) => `test/${f}`);
    status =
      spawnSync(process.execPath, ["--import", "tsx", "--test", "--test-concurrency=1", ...tests], {
        stdio: "inherit",
        env: { ...process.env, DATABASE_URL: url.toString() },
      }).status ?? 1;
  } finally {
    await stopDatabase();
  }
  process.exit(status);
}

void main();
