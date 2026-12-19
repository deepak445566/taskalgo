import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { fakeGateway } from "@/app/actions/candidate";
import { ActionForm } from "@/components/action-form";
import { Card, PageTitle } from "@/components/ui";
import { db } from "@/lib/db";
import { rupees } from "@/lib/format";
import { requireCandidate } from "@/lib/session";

export const metadata: Metadata = { title: "Payment" };

const OUTCOMES = [
  ["success", "Pay", "Everything works."],
  ["twice", "Pay, and confirm twice", "The gateway sends the same confirmation two times."],
  ["timeout", "Pay, but time out", "The money is taken, but no confirmation comes."],
  ["failed", "Payment fails", "The bank refuses. No money is taken."],
];

export default async function GatewayPage({ params }: PageProps<"/gateway/[paymentId]">) {
  const me = await requireCandidate();
  const { paymentId } = await params;
  if (!/^[0-9a-f-]{36}$/.test(paymentId)) notFound();
  const payment = await db.payment.findFirst({ where: { id: paymentId, applicationId: me.id } });
  if (!payment) notFound();
  if (payment.status === "PAID") redirect("/dashboard");

  return (
    <div className="mx-auto max-w-lg space-y-6">
      <PageTitle title="Demo payment page">This is not a real bank. Choose how the payment should go.</PageTitle>
      <Card>
        <p className="text-sm text-slate-600">{payment.purpose === "EXAM_FEE" ? "Exam fee" : "Answer key objection"}</p>
        <p className="font-display text-5xl leading-tight font-semibold text-ink">{rupees(payment.amountPaise)}</p>
        <ActionForm action={fakeGateway.bind(null, payment.id)} className="mt-5 divide-y divide-line border-t border-line">
          {OUTCOMES.map(([value, label, explanation]) => (
            <div key={value} className="flex flex-col gap-3 py-4 last-of-type:pb-0 sm:flex-row sm:items-center sm:justify-between">
              <span className="text-sm text-slate-600">{explanation}</span>
              <button name="outcome" value={value} className={`${value === "success" ? "button" : "button-light"} shrink-0 sm:w-52`}>{label}</button>
            </div>
          ))}
        </ActionForm>
      </Card>
    </div>
  );
}
