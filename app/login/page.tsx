import type { Metadata } from "next";
import Link from "next/link";
import { login } from "@/app/actions/candidate";
import { ActionForm } from "@/components/action-form";
import { Card, Field, PageTitle } from "@/components/ui";

export const metadata: Metadata = { title: "Log in" };

export default function LoginPage() {
  return (
    <div className="mx-auto max-w-md space-y-6">
      <PageTitle title="Log in to your application">Your fee, admit card, answers and result are here.</PageTitle>
      <Card>
        <ActionForm action={login} submit="Log in" wide className="space-y-5">
          <Field label="Application number" hint="It starts with PH. You got it when you applied.">
            <input name="number" required placeholder="PH..." autoComplete="username" autoCapitalize="characters" className="input" />
          </Field>
          <Field label="Password">
            <input name="password" type="password" required autoComplete="current-password" className="input" />
          </Field>
        </ActionForm>
      </Card>
      <p className="text-sm">Not applied yet? <Link href="/apply" className="link">Apply here</Link></p>
    </div>
  );
}
