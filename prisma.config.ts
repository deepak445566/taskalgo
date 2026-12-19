import { existsSync } from "node:fs";
import { defineConfig } from "prisma/config";

// Scripts set DATABASE_URL themselves; this covers running `npx prisma ...` by hand.
if (!process.env.DATABASE_URL && existsSync(".env")) process.loadEnvFile(".env");

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  datasource: { url: process.env.DATABASE_URL ?? "" },
});
