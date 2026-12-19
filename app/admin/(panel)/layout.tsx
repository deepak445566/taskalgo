import type { Metadata } from "next";
import { adminLogout } from "@/app/actions/admin";
import { NavLinks } from "@/components/nav";

export const metadata: Metadata = { title: "Admin" };

const PAGES: [string, string][] = [
  ["/admin", "Overview"],
  ["/admin/applications", "Applications"],
  ["/admin/centres", "Centres and admit cards"],
  ["/admin/sheets", "Answer sheets"],
  ["/admin/key", "Answer key"],
  ["/admin/objections", "Objections"],
  ["/admin/results", "Results"],
  ["/admin/messages", "Messages"],
];

/** Only the menu. Each page checks the login itself, because layouts are not re-run on navigation. */
export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid gap-6 lg:grid-cols-[12.5rem_minmax(0,1fr)] lg:gap-10">
      <nav aria-label="Admin" className="-mx-4 flex gap-1 overflow-x-auto px-4 pb-2 text-sm font-medium whitespace-nowrap sm:-mx-6 sm:px-6 lg:sticky lg:top-6 lg:mx-0 lg:flex-col lg:self-start lg:overflow-visible lg:p-0">
        <NavLinks links={PAGES} linkClass="rounded-lg px-3 py-2.5" activeClass="bg-brand text-white" idleClass="text-slate-600 hover:bg-brand-soft hover:text-brand" />
        <form action={adminLogout} className="lg:mt-4 lg:border-t lg:border-line lg:pt-4">
          <button className="w-full cursor-pointer rounded-lg px-3 py-2.5 text-left text-slate-600 hover:bg-brand-soft hover:text-brand">Log out</button>
        </form>
      </nav>
      <div className="min-w-0">{children}</div>
    </div>
  );
}
