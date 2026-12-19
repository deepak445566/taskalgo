/** Runs on Vercel before every build: checks the settings, then prepares the database. */
import { prepareDatabase } from "./environment";

async function main() {
  const missing = ["DATABASE_URL", "SESSION_SECRET", "GATEWAY_SECRET", "ADMIN_PASSWORD"].filter((name) => !process.env[name]);
  if (missing.length) throw new Error(`Please set ${missing.join(", ")} in the project settings on Vercel.`);
  // These belong to `npm run dev` on your own computer. They get here when the whole .env is pasted.
  delete process.env.LOCAL_POSTGRES;
  if (/@(localhost|127\.0\.0\.1)[:/]/.test(process.env.DATABASE_URL!)) {
    throw new Error(
      "DATABASE_URL points to your own computer, which Vercel cannot reach.\n" +
        "In the project on Vercel: delete DATABASE_URL under Settings > Environment Variables,\n" +
        "then create a Neon database under Storage and connect it. That sets the right one.",
    );
  }
  // Changing tables needs a direct connection. Neon gives it under this name.
  process.env.DATABASE_URL = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
  await prepareDatabase();
  console.log("The database is ready.");
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
