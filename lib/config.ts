export const EXAM_FEE_PAISE = 500_00;
export const OBJECTION_FEE_PAISE = 100_00;
export const QUESTIONS = 150;
export const SHIFT_IDS = [1, 2, 3] as const;
export const MAX_PHOTO_BYTES = 2 * 1024 * 1024;

/** SMS vendor limit: 100 messages a second. */
export const SMS_PER_SECOND = 100;
/** How long to wait for a delivery receipt before trying another channel. */
export const RECEIPT_WAIT_MS = 10_000;

/** Vercel says itself which address it gave the app. */
export const appUrl = () => {
  const own = process.env.APP_URL || "http://localhost:3000";
  const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  return vercel && own.startsWith("http://localhost") ? `https://${vercel}` : own;
};

/** An error whose message is safe and useful to show to the user. */
export class UserError extends Error {}

export function secret(name: "SESSION_SECRET" | "GATEWAY_SECRET" | "ADMIN_PASSWORD") {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is missing. See "Settings" in README.md.`);
  return value;
}
