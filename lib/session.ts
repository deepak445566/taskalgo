/** Who is logged in. The cookie is signed, so it cannot be changed by the browser. */
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { workAfterResponse } from "./background";
import { appUrl, secret } from "./config";
import { db } from "./db";
import { safeEqual, sign } from "./security";

type Role = "candidate" | "admin";
const HOURS = 12;

const signature = (role: Role, value: string) => sign(`${role}|${value}`, secret("SESSION_SECRET"));

export async function startSession(role: Role, id: string) {
  const value = `${id}.${Date.now() + HOURS * 3600_000}`;
  (await cookies()).set(role, `${value}.${signature(role, value)}`, {
    httpOnly: true,
    sameSite: "lax",
    secure: appUrl().startsWith("https:"),
    path: "/",
    maxAge: HOURS * 3600,
  });
}

export async function endSession(role: Role) {
  (await cookies()).delete(role);
}

async function sessionId(role: Role): Promise<string | null> {
  await connection(); // a login is checked for every real visit, never while prerendering
  const [id, expires, given] = ((await cookies()).get(role)?.value ?? "").split(".");
  if (!id || !expires || !given) return null;
  if (!safeEqual(given, signature(role, `${id}.${expires}`)) || Number(expires) < Date.now()) return null;
  return id;
}

/** The logged-in candidate's id, or null. For file routes, which answer 401 themselves. */
export const candidateId = () => sessionId("candidate");

/** Every candidate page and action starts with this, and reads only this person's rows. */
export async function requireCandidate() {
  const id = await sessionId("candidate");
  workAfterResponse();
  const candidate = id
    ? await db.application.findUnique({ where: { id }, omit: { passwordHash: true, idNumber: true } })
    : null;
  if (!candidate) redirect("/login");
  return candidate;
}

/** Every admin page and action starts with this. */
export async function requireAdmin() {
  if (!(await sessionId("admin"))) redirect("/admin/login");
  workAfterResponse();
}
