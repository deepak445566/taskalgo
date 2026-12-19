/** Runs on Vercel before every build: checks the settings, then prepares the database. */
import { prepareDatabase } from "./environment";

async function main() {
  const missing = ["DATABASE_URL", "SESSION_SECRET", "GATEWAY_SECRET", "ADMIN_PASSWORD"].filter((name) => !process.env[name]);
  if (missing.length) throw new Error(`Please set ${missing.join(", ")} in the project settings on Vercel.`);
  // Changing tables needs a direct connection. Neon gives it under this name.
  process.env.DATABASE_URL = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
  await prepareDatabase();
  console.log("The database is ready.");
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
