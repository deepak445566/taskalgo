import Link from "next/link";
import { retryJobs, toggleApplications } from "@/app/actions/admin";
import { ActionForm } from "@/components/action-form";
import { Badge, Card, PageTitle, Stats, StepBubble, TableBox } from "@/components/ui";
import { db } from "@/lib/db";
import { liveRevision } from "@/lib/results";
import { requireAdmin } from "@/lib/session";
import { noSheetYet } from "@/lib/sheets";

export default async function Overview() {
  await requireAdmin();
  const exam = await db.exam.findUniqueOrThrow({ where: { id: 1 } });
  const [total, confirmed, waivers, seated, cardsWaiting, sheets, inReview, missing, key, objections, run, revision, jobs, dead] = await Promise.all([
    db.application.count(),
    db.application.count({ where: { status: "CONFIRMED" } }),
    db.application.count({ where: { status: "WAIVER_REVIEW" } }),
    db.seat.count({ where: { applicationId: { not: null } } }),
    db.admitCard.count({ where: { status: "PENDING" } }),
    db.sheet.count({ where: { status: "ACCEPTED" } }),
    db.sheet.count({ where: { status: "REVIEW" } }),
    db.application.count({ where: noSheetYet }),
    db.answerKey.findFirst({ orderBy: { version: "desc" } }),
    db.objection.count({ where: { status: "FILED" } }),
    db.scoreRun.findFirst({ orderBy: { id: "desc" } }),
    liveRevision(),
    db.job.groupBy({ by: ["status"], _count: true }),
    db.job.findMany({ where: { status: "DEAD" }, orderBy: { id: "desc" }, take: 10 }),
  ]);

  const steps: { href: string; title: string; state: string; done: boolean }[] = [
    { href: "/admin/applications", title: "Check fee waivers", state: waivers ? `${waivers} waiting` : "None waiting", done: waivers === 0 },
    { href: "/admin/centres", title: "Give every confirmed candidate a seat", state: `${seated} of ${confirmed} seated`, done: confirmed > 0 && seated === confirmed },
    { href: "/admin/centres", title: "Release admit cards", state: exam.cardsReleasedAt ? (cardsWaiting ? `${cardsWaiting} being made` : "All made") : "Not released", done: !!exam.cardsReleasedAt && cardsWaiting === 0 },
    { href: "/admin/sheets", title: "Upload and review answer sheets", state: `${sheets} accepted, ${inReview} to review, ${missing} missing`, done: sheets > 0 && inReview === 0 && missing === 0 },
    { href: "/admin/key", title: "Publish the provisional key", state: key ? "Published" : "Not published", done: !!key },
    { href: "/admin/objections", title: "Decide objections", state: `${objections} waiting`, done: !!key && objections === 0 },
    { href: "/admin/key", title: "Publish the final key", state: key?.kind === "FINAL" ? `Version ${key.version}` : "Not published", done: key?.kind === "FINAL" },
    { href: "/admin/results", title: "Calculate and publish the result", state: revision ? `Revision ${revision.number} is live` : run ? "Calculated, not live" : "Not calculated", done: !!revision },
  ];
  const next = steps.findIndex((step) => !step.done);
  const jobCount = (status: string) => jobs.find((j) => j.status === status)?._count ?? 0;

  return (
    <div className="space-y-6">
      <PageTitle title="Overview">The steps of the exam, in order.</PageTitle>
      <Stats
        items={[
          ["Applications", total.toLocaleString("en-IN")],
          ["Confirmed", confirmed.toLocaleString("en-IN")],
          ["Background jobs waiting", jobCount("QUEUED") + jobCount("RUNNING")],
          ["Jobs that failed for good", jobCount("DEAD")],
        ]}
      />
      <Card>
        <ol className="divide-y divide-line/70">
          {steps.map((step, i) => (
            <li key={step.title} className="flex items-center gap-4 py-3.5 first:pt-0 last:pb-0">
              <StepBubble state={step.done ? "done" : i === next ? "now" : "todo"} number={i + 1} />
              <div className="min-w-0 flex-1 sm:flex sm:items-center sm:justify-between sm:gap-4">
                <Link href={step.href} className="font-semibold text-ink hover:text-brand hover:underline">{step.title}</Link>
                <p className="text-sm text-slate-600 tabular-nums sm:text-right">{step.state}</p>
              </div>
              {i === next && <Link href={step.href} aria-label={`Open: ${step.title}`} className="button">Open</Link>}
            </li>
          ))}
        </ol>
      </Card>
      <Card title="New applications" aside={<Badge tone={exam.applicationsOpen ? "green" : "grey"}>{exam.applicationsOpen ? "Open" : "Closed"}</Badge>}>
        <p className="mb-4 text-sm">{exam.applicationsOpen ? "Candidates can apply on the website." : "The form on the website is closed. Earlier candidates can still log in."}</p>
        <ActionForm action={toggleApplications} submit={exam.applicationsOpen ? "Close applications" : "Open applications"} light />
      </Card>
      {dead.length > 0 && (
        <Card title="Jobs that failed five times">
          <TableBox>
            <table className="table">
              <thead><tr><th>Job</th><th>Last error</th></tr></thead>
              <tbody>{dead.map((j) => <tr key={j.id}><td className="font-mono text-xs">{j.key}</td><td>{j.lastError}</td></tr>)}</tbody>
            </table>
          </TableBox>
          <ActionForm action={retryJobs} submit="Try them again" light className="mt-3 space-y-2" />
        </Card>
      )}
    </div>
  );
}
