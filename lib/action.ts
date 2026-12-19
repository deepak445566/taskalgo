import { refresh } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { UserError } from "./config";

export type FormState = { error?: string; ok?: string };

/** Runs a form action and turns the outcome into a message for the form. */
export async function perform(work: () => Promise<string>): Promise<FormState> {
  try {
    const ok = await work();
    refresh();
    return { ok };
  } catch (error) {
    unstable_rethrow(error); // redirect() works by throwing
    if (error instanceof UserError) return { error: error.message };
    console.error(error);
    return { error: "Something went wrong on our side. Please try again." };
  }
}

export const text = (form: FormData, name: string) => String(form.get(name) ?? "").trim();

export async function fileBytes(form: FormData, name: string) {
  const file = form.get(name);
  return file instanceof File ? new Uint8Array(await file.arrayBuffer()) : new Uint8Array();
}
