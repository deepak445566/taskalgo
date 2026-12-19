import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { apply } from "@/app/actions/candidate";
import { ActionForm } from "@/components/action-form";
import { Card, Field, PageTitle, Steps } from "@/components/ui";
import { EXAM_FEE_PAISE } from "@/lib/config";
import { db } from "@/lib/db";
import { rupees } from "@/lib/format";

export const metadata: Metadata = { title: "Apply" };

const CHECKBOX = "flex cursor-pointer items-center gap-3 rounded-lg border border-line px-4 py-3 text-sm text-ink hover:border-slate-400 has-checked:border-brand has-checked:bg-brand-soft";

export default async function ApplyPage() {
  await connection();
  const [exam, districts] = await Promise.all([
    db.exam.findUniqueOrThrow({ where: { id: 1 } }),
    db.district.findMany({ orderBy: { name: "asc" } }),
  ]);
  if (!exam.applicationsOpen) {
    return (
      <div className="space-y-6">
        <PageTitle title="Applications are closed">You can still log in to your application.</PageTitle>
        <Link href="/login" className="button">Log in to my application</Link>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <PageTitle title="Apply for the exam">Fill this once. You get an application number to log in with.</PageTitle>
      <div className="grid items-start gap-5 lg:grid-cols-[1fr_20rem]">
        <ActionForm action={apply} submit="Submit application" className="space-y-5">
          <Card title="About you">
            <div className="grid gap-5 sm:grid-cols-2">
              <Field label="Full name" hint="In English letters, as on your ID">
                <input name="name" required maxLength={60} autoComplete="name" className="input" />
              </Field>
              <Field label="Date of birth">
                <input name="dob" type="date" required className="input" />
              </Field>
              <Field label="Mobile number" hint="Your admit card and result messages come here">
                <input name="mobile" required inputMode="numeric" maxLength={10} placeholder="10 digits" autoComplete="tel-national" className="input" />
              </Field>
              <Field label="ID number" hint="One application per ID. This is a demo: use a made-up number.">
                <input name="idNumber" required maxLength={20} className="input" />
              </Field>
              <Field label="Photo" hint="JPG or PNG, up to 2 MB">
                <input name="photo" type="file" required accept="image/jpeg,image/png" className="input" />
              </Field>
              <Field label="Choose a password" hint="At least 8 characters">
                <input name="password" type="password" required minLength={8} autoComplete="new-password" className="input" />
              </Field>
            </div>
          </Card>
          <Card title="Where do you want to take the exam?">
            <div className="grid gap-5 sm:grid-cols-3">
              {["1st choice", "2nd choice", "3rd choice"].map((label, i) => (
                <Field key={label} label={label}>
                  <select name={`district${i + 1}`} required defaultValue="" className="input">
                    <option value="" disabled>Choose a district</option>
                    {districts.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                  </select>
                </Field>
              ))}
            </div>
          </Card>
          <Card title="Arrangements you need">
            <div className="group grid gap-3">
              <label className={CHECKBOX}><input type="checkbox" name="needsGroundFloor" /> I need a ground-floor seat because of a disability</label>
              <label className={CHECKBOX}><input type="checkbox" name="needsScribe" /> I need a scribe to write for me</label>
              <label className={CHECKBOX}><input type="checkbox" name="wantsWaiver" /> I am asking for a fee waiver</label>
              <div className="hidden pt-2 group-has-[[name=wantsWaiver]:checked]:block">
                <Field label="Reason for the fee waiver" hint="The board checks it before you pay anything.">
                  <input name="waiverReason" maxLength={200} className="input" />
                </Field>
              </div>
            </div>
          </Card>
        </ActionForm>
        <div className="lg:sticky lg:top-6">
          <Card title="What happens next">
            <Steps
              steps={[
                { title: "You get an application number", detail: "Write it down. You log in with it.", state: "todo" },
                { title: `You pay ${rupees(EXAM_FEE_PAISE)}`, detail: "If you asked for a waiver, wait for the board's answer first.", state: "todo" },
                { title: "You get your admit card", detail: "We send you a message when it is ready.", state: "todo" },
              ]}
            />
          </Card>
        </div>
      </div>
    </div>
  );
}
