/** Shared by dev/worker/test scripts: the .env file and the local PostgreSQL. */
import { execFileSync, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { Client } from "pg";

const ROOT = process.cwd();
const PG_DATA = path.join(ROOT, ".data", "postgres");
const PG_LOG = path.join(ROOT, ".data", "postgres.log");

export const isThisComputer = (url: string) => ["localhost", "127.0.0.1"].includes(new URL(url).hostname);

const SETTINGS = ["DATABASE_URL", "APP_URL", "SESSION_SECRET", "GATEWAY_SECRET", "ADMIN_PASSWORD"];

/**
 * Creates .env with fresh random secrets the first time, then loads it.
 * A hosting company gives the settings itself, so there no file is made.
 */
export function loadEnvironment() {
  const file = path.join(ROOT, ".env");
  if (process.env.DATABASE_URL && !existsSync(file)) {
    const missing = SETTINGS.filter((name) => !process.env[name]);
    if (missing.length) throw new Error(`Please set ${missing.join(", ")}.`);
    return;
  }
  if (!existsSync(file)) {
    const secret = () => randomBytes(24).toString("hex");
    writeFileSync(
      file,
      [
        "# Created by `npm run dev`. Keep this file private.",
        `DATABASE_URL=postgresql://postgres:${secret()}@127.0.0.1:5433/parikshahub`,
        "# 1 = start the PostgreSQL that comes with npm. Set 0 to use your own server in DATABASE_URL.",
        "LOCAL_POSTGRES=1",
        "APP_URL=http://localhost:3000",
        `SESSION_SECRET=${secret()}`,
        `GATEWAY_SECRET=${secret()}`,
        `ADMIN_PASSWORD=${randomBytes(6).toString("hex")}`,
        "",
      ].join("\n"),
    );
    console.log("Created .env with new random passwords.");
  }
  process.loadEnvFile(file);
  if (process.env.LOCAL_POSTGRES === "1" && !isThisComputer(process.env.DATABASE_URL!)) {
    throw new Error(
      "DATABASE_URL in .env is a database on the internet, but LOCAL_POSTGRES=1 means the one on this computer.\n" +
        "Nothing was started, so the live data is safe. Put the local address back, or set LOCAL_POSTGRES=0.",
    );
  }
}

async function canConnect(url: string) {
  const client = new Client({ connectionString: url, connectionTimeoutMillis: 2000 });
  client.on("error", () => {});
  try {
    await client.connect();
    await client.end();
    return true;
  } catch {
    return false;
  }
}

const withDatabase = (url: string, database: string) => {
  const copy = new URL(url);
  copy.pathname = `/${database}`;
  return copy.toString();
};

async function binaries() {
  const platform = process.platform === "win32" ? "windows" : process.platform;
  return (await import(`@embedded-postgres/${platform}-${process.arch}`)) as {
    initdb: string;
    pg_ctl: string;
  };
}

const APP_LOCK = 20261219;

/**
 * True if no running `npm run dev` is using this PostgreSQL. The lock lives as long as
 * the returned connection, so it disappears by itself when a terminal is closed.
 */
async function claimApp(url: string) {
  const client = new Client({ connectionString: url });
  client.on("error", () => {}); // the server was stopped
  await client.connect();
  const { rows } = await client.query("SELECT pg_try_advisory_lock($1) AS free", [APP_LOCK]);
  if (!rows[0].free) await client.end();
  return rows[0].free as boolean;
}

/**
 * Starts the local PostgreSQL if needed and returns a function that stops it again.
 * With `app` (npm run dev) there can be only one: a second copy is refused before it
 * can do anything to the database of the first.
 */
export async function startDatabase({ app = false } = {}): Promise<() => Promise<void>> {
  if (process.env.LOCAL_POSTGRES !== "1") return async () => {};
  const url = withDatabase(process.env.DATABASE_URL!, "postgres");
  const { initdb, pg_ctl } = await binaries();
  const stop = async () => void spawnSync(pg_ctl, ["stop", "-D", PG_DATA, "-m", "fast"], { stdio: "ignore" });

  const wasRunning = await canConnect(url);
  if (!wasRunning) await startServer(url, initdb, pg_ctl);

  if (app) {
    if (!(await claimApp(url))) throw new Error(`ParikshaHub is already running in another terminal. Open ${process.env.APP_URL}`);
    return stop;
  }
  // The tests leave a server alone if it was there before, or if an app started using it.
  return async () => {
    if (!wasRunning && (await claimApp(url))) await stop();
  };
}

async function startServer(url: string, initdb: string, pg_ctl: string) {
  if (!existsSync(path.join(PG_DATA, "PG_VERSION"))) {
    console.log("Preparing PostgreSQL (first time only)...");
    mkdirSync(path.dirname(PG_DATA), { recursive: true });
    const passwordFile = path.join(ROOT, ".data", "pw.tmp");
    writeFileSync(passwordFile, decodeURIComponent(new URL(url).password));
    try {
      execFileSync(
        initdb,
        ["-D", PG_DATA, "-U", "postgres", "-A", "scram-sha-256", `--pwfile=${passwordFile}`, "-E", "UTF8", "--locale=C"],
        { stdio: "pipe" },
      );
    } finally {
      rmSync(passwordFile, { force: true });
    }
  }
  const started = spawnSync(
    pg_ctl,
    ["start", "-D", PG_DATA, "-l", PG_LOG, "-w", "-o", `-p ${new URL(url).port} -c listen_addresses=127.0.0.1`],
    { stdio: "ignore" },
  );
  if (started.status !== 0 || !(await canConnect(url))) {
    throw new Error(
      `PostgreSQL did not start, or the password in .env does not match .data/postgres. See ${PG_LOG}`,
    );
  }
}

/** Tables, and demo data if there is no exam yet. */
export async function prepareDatabase() {
  await migrate();
  const { db } = await import("../lib/db");
  const { seedDemo } = await import("../lib/demo");
  if ((await db.exam.count()) === 0) {
    console.log("Adding demo data...");
    await seedDemo();
  }
  await db.$disconnect();
}

/** Creates the database if it is missing and brings its tables up to date. */
export async function migrate(url = process.env.DATABASE_URL!, { reset = false } = {}) {
  if (process.env.LOCAL_POSTGRES === "1") {
    const name = new URL(url).pathname.slice(1);
    const client = new Client({ connectionString: withDatabase(url, "postgres") });
    await client.connect();
    if (reset) await client.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    const found = await client.query("SELECT 1 FROM pg_database WHERE datname = $1", [name]);
    if (!found.rowCount) await client.query(`CREATE DATABASE "${name}"`);
    await client.end();
  }
  execFileSync(process.execPath, ["node_modules/prisma/build/index.js", "migrate", "deploy"], {
    env: { ...process.env, DATABASE_URL: url },
    stdio: "pipe",
  });
}
