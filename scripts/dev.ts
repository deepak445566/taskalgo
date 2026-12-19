/** `npm run dev` and `npm start`: database, tables, demo data, worker and website with one command. */
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, readdirSync, readFileSync, renameSync } from "node:fs";
import { createServer } from "node:net";
import { loadEnvironment, prepareDatabase, startDatabase } from "./environment";

/** The same check Next.js makes, but before we touch the database of an app that may be running. */
const portIsFree = (port: number) =>
  new Promise<boolean>((resolve) => {
    const probe = createServer();
    probe.once("error", () => resolve(false));
    probe.listen(port, () => probe.close(() => resolve(true)));
  });

/** Earlier versions kept photos and admit cards in a folder. Copies them into the database, once. */
async function copyOldFiles() {
  const folder = ".data/files";
  if (!existsSync(folder)) return;
  const { db } = await import("../lib/db");
  for (const kind of readdirSync(folder)) {
    for (const name of readdirSync(`${folder}/${kind}`)) {
      const data = new Uint8Array(readFileSync(`${folder}/${kind}/${name}`));
      await db.storedFile.createMany({ data: { key: `${kind}/${name}`, data }, skipDuplicates: true });
    }
  }
  await db.$disconnect();
  renameSync(folder, `${folder}-old`);
}

async function main() {
  const production = process.argv.includes("--production");
  loadEnvironment();
  // A hosting company chooses the port and says so in PORT.
  const port = process.env.PORT || new URL(process.env.APP_URL!).port || "3000";
  if (!(await portIsFree(Number(port)))) {
    console.error(
      `Port ${port} is already in use. ParikshaHub may be running in another terminal: try ${process.env.APP_URL}\n` +
        "If it is another program, close it, or change the port of APP_URL in .env.",
    );
    process.exit(1);
  }
  const stopDatabase = await startDatabase({ app: true });

  const children: ChildProcess[] = [];
  let stopping = false;
  const stop = (code: number) => {
    if (stopping) return;
    stopping = true;
    for (const child of children) child.kill();
    void stopDatabase().finally(() => process.exit(code));
  };
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.on(signal, () => stop(0));

  try {
    await prepareDatabase();
    await copyOldFiles();
    const { DEMO_PASSWORD } = await import("../lib/demo");

    // On a server the logs are stored and read by others, so the passwords stay out of them.
    if (process.env.LOCAL_POSTGRES === "1") console.log(`
  ParikshaHub      ${process.env.APP_URL}
  Admin login      ${process.env.APP_URL}/admin/login   password: ${process.env.ADMIN_PASSWORD}
  Candidate login  ${process.env.APP_URL}/login         number: PH9000000001   password: ${DEMO_PASSWORD}
`);

    const next = ["node_modules/next/dist/bin/next", production ? "start" : "dev", "-p", port];
    for (const args of [["--import", "tsx", "scripts/worker.ts"], next]) {
      const child = spawn(process.execPath, args, { stdio: "inherit", env: process.env });
      child.on("exit", (code) => stop(code ?? 0));
      children.push(child);
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    stop(1);
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
