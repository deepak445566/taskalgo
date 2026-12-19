"use server";

import { redirect } from "next/navigation";
import { fileBytes, perform, text, type FormState } from "@/lib/action";
import { decideWaiver } from "@/lib/applications";
import { releaseCards } from "@/lib/cards";
import { secret, SHIFT_IDS, UserError } from "@/lib/config";
import { db } from "@/lib/db";
import { demoKeys, demoSheets } from "@/lib/demo";
import { parseIst } from "@/lib/format";
import { retryDeadJobs } from "@/lib/jobs";
import { decideObjection } from "@/lib/objections";
import { applyChanges, calculateResults, cancelSchedule, latestKey, parseKeyLetters, publishKey, scheduleResult } from "@/lib/results";
import type { Keys } from "@/lib/scoring";
import { addCentre, cancelCentre, runAllocation } from "@/lib/seating";
import { safeEqual } from "@/lib/security";
import { endSession, requireAdmin, startSession } from "@/lib/session";
import { importSheets, markRestAbsent, reviewSheet } from "@/lib/sheets";

const number = (form: FormData, name: string) => (text(form, name) === "" ? NaN : Number(text(form, name)));

/** Every admin action goes through here, so none can forget to check the login. */
const asAdmin = (work: () => Promise<string>) =>
  perform(async () => {
    await requireAdmin();
    return work();
  });

export async function adminLogin(_: FormState, form: FormData) {
  return perform(async () => {
    if (!safeEqual(String(form.get("password") ?? ""), secret("ADMIN_PASSWORD"))) {
      await new Promise((resolve) => setTimeout(resolve, 800)); // slows down guessing
      throw new UserError("Wrong password.");
    }
    await startSession("admin", "admin");
    redirect("/admin");
  });
}

export async function adminLogout() {
  await endSession("admin");
  redirect("/");
}

export async function toggleApplications() {
  return asAdmin(async () => {
    const exam = await db.exam.findUniqueOrThrow({ where: { id: 1 } });
    await db.exam.update({ where: { id: 1 }, data: { applicationsOpen: !exam.applicationsOpen } });
    return exam.applicationsOpen ? "Applications are now closed." : "Applications are now open.";
  });
}

export async function retryJobs() {
  return asAdmin(async () => `${await retryDeadJobs()} jobs will be tried again.`);
}

export async function waiver(applicationId: string, approve: boolean) {
  return asAdmin(async () => {
    await decideWaiver(applicationId, approve);
    return approve ? "Waiver approved." : "Waiver refused.";
  });
}

export async function allocateSeats() {
  return asAdmin(async () => {
    const { seated, unplaced, fromZero, fingerprint } = await runAllocation();
    const left = unplaced.length ? ` ${unplaced.length} could not be seated: add a centre with suitable seats.` : "";
    return `${fromZero ? "Seated" : "Newly seated"}: ${seated}.${left} Plan code: ${fingerprint}.`;
  });
}

export async function releaseAdmitCards() {
  return asAdmin(async () => `${await releaseCards()} admit cards are being made.`);
}

export async function cancelOneCentre(centreId: number, _: FormState, form: FormData) {
  return asAdmin(async () => {
    const { moved, unplaced } = await cancelCentre(centreId, text(form, "reason"));
    return `Centre cancelled. ${moved} candidates moved${unplaced.length ? `, ${unplaced.length} still need a seat` : ""}.`;
  });
}

export async function createCentre(_: FormState, form: FormData) {
  return asAdmin(async () => {
    await addCentre({
      code: text(form, "code").toUpperCase(),
      name: text(form, "name"),
      districtId: number(form, "districtId"),
      seats: number(form, "seats"),
      groundFloor: number(form, "groundFloor"),
      scribe: number(form, "scribe"),
    });
    return "Centre added. Run the allocation to use its seats.";
  });
}

const summary = (r: { accepted: number; review: number; duplicates: number }) =>
  `${r.accepted} accepted, ${r.review} sent to review, ${r.duplicates} already here and skipped.`;

export async function uploadSheets(_: FormState, form: FormData) {
  return asAdmin(async () => {
    const file = form.get("file");
    const csv = new TextDecoder().decode(await fileBytes(form, "file"));
    return summary(await importSheets(csv, file instanceof File ? file.name.slice(0, 80) : "upload"));
  });
}

export async function uploadDemoSheets() {
  return asAdmin(async () => summary(await importSheets(await demoSheets(demoKeys()), "Demo scanning hub")));
}

export async function review(sheetId: string, _: FormState, form: FormData) {
  return asAdmin(async () => {
    const accept = text(form, "decision") === "accept";
    await reviewSheet(sheetId, {
      accept,
      applicationNo: text(form, "applicationNo"),
      answers: text(form, "answers"),
      note: text(form, "note"),
    });
    return accept ? "Sheet accepted." : "Sheet rejected.";
  });
}

export async function markAbsent() {
  return asAdmin(async () => `${await markRestAbsent()} candidates marked absent.`);
}

export async function publishProvisionalKey(_: FormState, form: FormData) {
  return asAdmin(async () => {
    const keys: Keys = Object.fromEntries(SHIFT_IDS.map((s) => [s, parseKeyLetters(text(form, `shift${s}`), s)]));
    const { version } = await publishKey("PROVISIONAL", keys, text(form, "reason") || "Provisional key");
    return `Provisional key published as version ${version}. Objections are open.`;
  });
}

export async function publishFinalKey(_: FormState, form: FormData) {
  return asAdmin(async () => {
    const latest = await latestKey();
    if (!latest) throw new UserError("Publish the provisional key first.");
    const keys = applyChanges(latest.keys as Keys, text(form, "changes"));
    const { version } = await publishKey("FINAL", keys, text(form, "reason"));
    return `Final key published as version ${version}, for all three shifts.`;
  });
}

export async function decide(objectionId: string, _: FormState, form: FormData) {
  return asAdmin(async () => {
    const uphold = text(form, "decision") === "uphold";
    await decideObjection(objectionId, uphold, text(form, "note"));
    return uphold ? "Upheld. The ₹100 is being refunded." : "Rejected.";
  });
}

export async function calculate() {
  return asAdmin(async () => `Calculation ${(await calculateResults()).id} is ready. Nobody can see it yet.`);
}

export async function schedule(_: FormState, form: FormData) {
  return asAdmin(async () => {
    const publishAt = text(form, "when") === "now" ? new Date() : parseIst(text(form, "publishAt"));
    if (!publishAt) throw new UserError("Choose the date and time of publication.");
    const { number: revision } = await scheduleResult(publishAt, text(form, "reason"));
    return `Revision ${revision} is set.`;
  });
}

export async function unschedule() {
  return asAdmin(async () => {
    await cancelSchedule();
    return "The scheduled publication is cancelled.";
  });
}
