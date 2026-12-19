import type { Metadata } from "next";
import { adminLogin } from "@/app/actions/admin";
import { ActionForm } from "@/components/action-form";
import { Card, Field, PageTitle } from "@/components/ui";

export const metadata: Metadata = { title: "Admin login" };

export default function AdminLoginPage() {
  return (
    <div className="mx-auto max-w-md space-y-6">
      <PageTitle title="Admin login">Only for the staff of the board.</PageTitle>
      <Card>
        <ActionForm action={adminLogin} submit="Log in" wide className="space-y-5">
          <Field label="Password" hint="ADMIN_PASSWORD in the settings of this app">
            <input name="password" type="password" required autoComplete="current-password" className="input" />
          </Field>
        </ActionForm>
      </Card>
    </div>
  );
}
