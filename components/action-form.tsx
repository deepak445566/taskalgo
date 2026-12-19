"use client";

import { startTransition, useActionState, type ReactNode } from "react";
import type { FormState } from "@/lib/action";
import { Icon } from "./icon";

type Props = {
  action: (state: FormState, form: FormData) => Promise<FormState>;
  children?: ReactNode;
  /** Text of the submit button. Leave out when `children` has its own buttons. */
  submit?: string;
  light?: boolean;
  /** Make the submit button as wide as the form. */
  wide?: boolean;
  /** Ask this question before doing something that cannot be undone. */
  confirm?: string;
  className?: string;
};

/** A form that shows the server's answer. What the user typed stays when there is an error. */
export function ActionForm({ action, children, submit, light, wide, confirm, className }: Props) {
  const [state, run, pending] = useActionState(action, {});
  return (
    <form
      action={run}
      onSubmit={(event) => {
        event.preventDefault();
        if (confirm && !window.confirm(confirm)) return;
        const submitter = (event.nativeEvent as SubmitEvent).submitter;
        const data = new FormData(event.currentTarget, submitter);
        startTransition(() => run(data));
      }}
    >
      <fieldset disabled={pending} className={`min-w-0 ${className ?? "space-y-3"}`}>
        {children}
        {submit && (
          <button type="submit" className={`${light ? "button-light" : "button"} ${wide ? "w-full" : ""}`}>
            {pending ? "Please wait..." : submit}
          </button>
        )}
      </fieldset>
      <p role="status" className="mt-3 text-sm empty:hidden">
        {state.error && <span className="flex gap-2 font-medium text-red-700"><Icon name="alert" className="mt-0.5 size-4" />{state.error}</span>}
        {state.ok && <span className="flex gap-2 font-medium text-emerald-800"><Icon name="check" className="mt-0.5 size-4" />{state.ok}</span>}
      </p>
    </form>
  );
}
