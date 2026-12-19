"use server";

import { redirect } from "next/navigation";
import { fileBytes, perform, text, type FormState } from "@/lib/action";
import { createApplication, loginCandidate, updatePhoto } from "@/lib/applications";
import { UserError } from "@/lib/config";
import { db } from "@/lib/db";
import { gatewayCharge, signedCallback } from "@/lib/gateway";
import { fileObjection } from "@/lib/objections";
import { checkWithGateway, feePayment, handleCallback } from "@/lib/payments";
import { endSession, requireCandidate, startSession } from "@/lib/session";

export async function apply(_: FormState, form: FormData) {
  return perform(async () => {
    const application = await createApplication({
      name: text(form, "name"),
      dob: text(form, "dob"),
      mobile: text(form, "mobile"),
      idNumber: text(form, "idNumber").toUpperCase(),
      password: String(form.get("password") ?? ""),
      districtPrefs: ["district1", "district2", "district3"].map((name) => Number(text(form, name))),
      needsGroundFloor: form.has("needsGroundFloor"),
      needsScribe: form.has("needsScribe"),
      waiverReason: form.has("wantsWaiver") ? text(form, "waiverReason") || "No reason given" : "",
      photo: await fileBytes(form, "photo"),
    });
    await startSession("candidate", application.id);
    redirect("/dashboard?new=1");
  });
}

export async function login(_: FormState, form: FormData) {
  return perform(async () => {
    const application = await loginCandidate(text(form, "number"), String(form.get("password") ?? ""));
    await startSession("candidate", application.id);
    redirect("/dashboard");
  });
}

export async function logout() {
  await endSession("candidate");
  redirect("/");
}

export async function changePhoto(_: FormState, form: FormData) {
  return perform(async () => {
    const me = await requireCandidate();
    await updatePhoto(me.id, await fileBytes(form, "photo"));
    return "Your photo is updated.";
  });
}

export async function payFee() {
  return perform(async () => {
    const me = await requireCandidate();
    redirect(`/gateway/${(await feePayment(me.id)).id}`);
  });
}

export async function payObjection(_: FormState, form: FormData) {
  return perform(async () => {
    const me = await requireCandidate();
    const payment = await fileObjection(me.id, {
      questionNo: Number(text(form, "questionNo")),
      proposedAnswer: text(form, "proposedAnswer"),
      reason: text(form, "reason"),
    });
    redirect(`/gateway/${payment.id}`);
  });
}

async function myPayment(paymentId: string) {
  const me = await requireCandidate();
  const payment = await db.payment.findFirst({ where: { id: paymentId, applicationId: me.id } });
  if (!payment) throw new UserError("This is not your payment.");
  return payment;
}

export async function checkPayment(paymentId: string) {
  return perform(async () => {
    const payment = await myPayment(paymentId);
    return (await checkWithGateway(payment.id)) === "NOT_CHARGED"
      ? "The bank has not taken any money. You can pay now."
      : "Payment received.";
  });
}

/** The buttons of the fake payment page. `outcome` decides how the gateway misbehaves. */
export async function fakeGateway(paymentId: string, _: FormState, form: FormData) {
  return perform(async () => {
    const { id, amountPaise } = await myPayment(paymentId);
    const outcome = text(form, "outcome");
    if (outcome === "failed") {
      const { body, signature } = signedCallback({ orderId: id, amountPaise, status: "FAILED" });
      await handleCallback(body, signature);
    } else {
      const { chargeId } = await gatewayCharge(id, amountPaise);
      const { body, signature } = signedCallback({ orderId: id, chargeId, amountPaise, status: "SUCCESS" });
      const callbacks = outcome === "timeout" ? 0 : outcome === "twice" ? 2 : 1;
      for (let i = 0; i < callbacks; i++) await handleCallback(body, signature);
    }
    redirect("/dashboard");
  });
}
