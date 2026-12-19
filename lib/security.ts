import { createHash, createHmac, randomBytes, randomInt, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

const scryptAsync = promisify(scrypt) as (p: string, s: string, n: number) => Promise<Buffer>;

export async function hashPassword(password: string) {
  const salt = randomBytes(16).toString("hex");
  return `${salt}:${(await scryptAsync(password, salt, 32)).toString("hex")}`;
}

export async function checkPassword(password: string, stored: string) {
  const [salt, hash] = stored.split(":");
  return timingSafeEqual(await scryptAsync(password, salt, 32), Buffer.from(hash, "hex"));
}

export const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

export const sign = (text: string, key: string) => createHmac("sha256", key).update(text).digest("hex");

export function safeEqual(a: string, b: string) {
  // Hash first, so strings of different length can be compared too.
  return timingSafeEqual(Buffer.from(sha256(a)), Buffer.from(sha256(b)));
}

export const newApplicationNumber = () => `PH${randomInt(10 ** 9, 10 ** 10)}`;

export const newToken = () => randomBytes(16).toString("hex");
