import type { ReactNode } from "react";
import { Icon } from "./icon";

export function Card({ title, children, aside }: { title?: ReactNode; children: ReactNode; aside?: ReactNode }) {
  return (
    <section className="min-w-0 rounded-xl border border-line bg-white p-5 sm:p-6">
      {title && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-xl leading-tight font-semibold">{title}</h2>
          {aside}
        </div>
      )}
      {children}
    </section>
  );
}

const TONES = {
  green: "bg-emerald-50 text-emerald-800",
  amber: "bg-amber-100 text-amber-900",
  red: "bg-red-50 text-red-800",
  grey: "bg-slate-100 text-slate-700",
};

export function Badge({ tone = "grey", children }: { tone?: keyof typeof TONES; children: ReactNode }) {
  return <span className={`inline-block rounded-full px-2.5 py-1 text-xs leading-4 font-semibold ${TONES[tone]}`}>{children}</span>;
}

const NOTICES = {
  green: ["border-emerald-200 bg-emerald-50 text-emerald-900", "check"],
  amber: ["border-amber-300 bg-amber-50 text-amber-950", "alert"],
  red: ["border-red-200 bg-red-50 text-red-900", "alert"],
} as const;

export function Notice({ tone, children }: { tone: keyof typeof NOTICES; children: ReactNode }) {
  const [colours, icon] = NOTICES[tone];
  return (
    <div className={`flex gap-3 rounded-lg border p-4 text-sm ${colours}`}>
      <Icon name={icon} className="mt-0.5 size-4" />
      <div className="min-w-0">{children}</div>
    </div>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="label">
      {label}
      {children}
      {hint && <span className="mt-1.5 block text-xs font-normal text-slate-500">{hint}</span>}
    </label>
  );
}

export function Facts({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="divide-y divide-line/70 text-sm">
      {items.map(([label, value]) => (
        <div key={label} className="flex justify-between gap-6 py-2 first:pt-0 last:pb-0">
          <dt className="text-slate-500">{label}</dt>
          <dd className="max-w-[65%] shrink-0 text-right font-medium break-words text-ink tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** A few numbers side by side. */
export function Stats({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-line bg-line sm:grid-cols-4">
      {items.map(([label, value]) => (
        <div key={label} className="flex flex-col-reverse justify-end bg-white px-5 py-4">
          <dt className="text-sm text-slate-500">{label}</dt>
          <dd className="font-display text-3xl leading-tight font-semibold text-ink tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function PageTitle({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div>
      <h1 className="text-3xl leading-tight font-semibold sm:text-4xl">{title}</h1>
      {children && <p className="mt-1.5 max-w-2xl text-slate-600">{children}</p>}
    </div>
  );
}

export const TableBox = ({ children }: { children: ReactNode }) => <div className="overflow-x-auto">{children}</div>;

export type Step = { title: string; detail: ReactNode; state: "done" | "now" | "todo" };

const BUBBLES = {
  done: "border-brand bg-brand text-white",
  now: "border-2 border-brand bg-white text-brand",
  todo: "border-bubble bg-white text-slate-400",
};
const SPOKEN = { done: "Done", now: "Now", todo: "Later" };

/** The big answer bubble in front of a step: filled in once the step is done. */
export function StepBubble({ state, number }: { state: Step["state"]; number: number }) {
  return (
    <span className={`relative z-10 grid size-8 shrink-0 place-items-center rounded-full border text-sm font-semibold tabular-nums ${BUBBLES[state]}`}>
      <span className="sr-only">{SPOKEN[state]}: </span>
      {state === "done" ? <Icon name="check" /> : number}
    </span>
  );
}

/** Steps in order. `across` puts them side by side when there is room. */
export function Steps({ steps, across }: { steps: Step[]; across?: boolean }) {
  return (
    <ol className={across ? "md:grid md:grid-cols-5" : ""}>
      {steps.map((step, i) => (
        <li key={step.title} className={`group relative flex gap-4 pb-5 last:pb-0 ${across ? "md:flex-col md:gap-3 md:pb-0" : ""}`}>
          <span
            aria-hidden="true"
            className={`absolute top-0 bottom-0 left-4 w-px -translate-x-1/2 group-last:hidden ${step.state === "done" ? "bg-brand" : "bg-line"} ${across ? "md:top-4 md:right-0 md:bottom-auto md:left-0 md:h-px md:w-auto md:translate-x-0" : ""}`}
          />
          <StepBubble state={step.state} number={i + 1} />
          <div className="min-w-0 pt-1 md:pr-4">
            <p className={`leading-tight font-semibold ${step.state === "todo" ? "text-slate-500" : "text-ink"}`}>{step.title}</p>
            <p className="mt-1 text-sm text-slate-600">{step.detail}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}

/** Shown while a page is loading: the rough shape of what comes. */
export function Skeleton() {
  return (
    <div role="status" className="animate-pulse space-y-6">
      <span className="sr-only">Loading...</span>
      <div className="h-10 w-64 max-w-full rounded-lg bg-line" />
      <div className="h-28 rounded-xl bg-line/70" />
      <div className="h-64 rounded-xl bg-line/70" />
    </div>
  );
}
