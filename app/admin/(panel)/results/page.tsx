import { calculate, schedule, unschedule } from "@/app/actions/admin";
import { ActionForm } from "@/components/action-form";
import { AutoRefresh } from "@/components/auto-refresh";
import { Badge, Card, Field, PageTitle, TableBox } from "@/components/ui";
import { SHIFT_IDS } from "@/lib/config";
import { db } from "@/lib/db";
import { dateTime, finalMarks, rawMarks } from "@/lib/format";
import { liveRevision, whatIsMissing } from "@/lib/results";
import type { Stats } from "@/lib/scoring";
import { requireAdmin } from "@/lib/session";

export default async function Results() {
  await requireAdmin();
  const now = new Date();
  const [missing, run, revisions, live] = await Promise.all([
    whatIsMissing(),
    db.scoreRun.findFirst({ orderBy: { id: "desc" }, include: { revision: true, _count: { select: { scores: true } } } }),
    db.resultRevision.findMany({ orderBy: { number: "desc" }, include: { run: true } }),
    liveRevision(now),
  ]);
  const waiting = revisions.find((r) => r.publishAt > now);
  const stats = run?.stats as Stats | undefined;
  const merit = live
    ? await db.score.findMany({
        where: { runId: live.runId },
        orderBy: { rank: "asc" },
        take: 50,
        include: { application: { select: { number: true, name: true } } },
      })
    : [];

  return (
    <div className="space-y-6">
      <PageTitle title="Results">Marks stay hidden from everybody, also from you, until the minute of publication.</PageTitle>
      <div className="grid gap-5 md:grid-cols-2">
        <Card title="Calculate">
          {missing.length > 0 ? (
            <div className="text-sm">
              <p className="font-semibold text-ink">This must be finished first:</p>
              <ul className="mt-2 space-y-2">{missing.map((m) => <li key={m} className="flex gap-3"><span className="bubble mt-px" />{m}</li>)}</ul>
            </div>
          ) : (
            <>
              <p className="mb-4 text-sm">Every sheet is accepted and the final key is published.</p>
              <ActionForm action={calculate} submit="Calculate final marks" />
            </>
          )}
          {run && stats && (
            <div className="mt-5 border-t border-line pt-5">
              <p className="mb-2 text-sm">Calculation {run.id}: {run._count.scores} candidates, key version {run.keyVersion}.</p>
              <table className="table">
                <thead><tr><th>Shift</th><th>Candidates</th><th>Average</th><th>Spread (SD)</th></tr></thead>
                <tbody>
                  {SHIFT_IDS.map((s) => (
                    <tr key={s}><td>{s}</td><td>{stats.shifts[s].count}</td><td>{stats.shifts[s].mean.toFixed(4)}</td><td>{stats.shifts[s].sd.toFixed(4)}</td></tr>
                  ))}
                  <tr><td>All</td><td>{stats.overall.count}</td><td>{stats.overall.mean.toFixed(4)}</td><td>{stats.overall.sd.toFixed(4)}</td></tr>
                </tbody>
              </table>
            </div>
          )}
        </Card>
        <Card title="Publish">
          {waiting ? (
            <div className="space-y-3 text-sm">
              <p>Revision {waiting.number} goes live on <strong>{dateTime(waiting.publishAt)}</strong>, for everybody at once.</p>
              <ActionForm action={unschedule} submit="Cancel this publication" light />
              <AutoRefresh seconds={5} />
            </div>
          ) : run && !run.revision ? (
            <ActionForm action={schedule} className="space-y-4">
              <Field label="Date and time (Indian time)"><input name="publishAt" type="datetime-local" className="input" /></Field>
              <Field label={live ? "Reason for the correction" : "Reason (optional the first time)"} hint={live ? "Every candidate will see this." : undefined}>
                <input name="reason" required={!!live} className="input" />
              </Field>
              <div className="flex flex-wrap gap-2">
                <button name="when" value="later" className="button">Publish at this time</button>
                <button name="when" value="now" className="button-light">Publish now</button>
              </div>
            </ActionForm>
          ) : (
            <p className="text-sm">
              {live ? "The latest calculation is live. To correct it, publish a new key version or accept a sheet, then calculate again." : "Calculate the marks first."}
            </p>
          )}
        </Card>
      </div>
      {revisions.length > 0 && (
        <Card title="Published versions">
          <TableBox>
            <table className="table table-stack">
              <thead><tr><th>Revision</th><th>Time</th><th>Key version</th><th>Reason</th><th>Status</th></tr></thead>
              <tbody>
                {revisions.map((r) => (
                  <tr key={r.number}>
                    <td data-label="Revision">{r.number}</td>
                    <td data-label="Time">{dateTime(r.publishAt)}</td>
                    <td data-label="Key version">{r.run.keyVersion}</td>
                    <td data-label="Reason">{r.reason}</td>
                    <td data-label="Status">{r.number === live?.number ? <Badge tone="green">Live</Badge> : r.publishAt > now ? <Badge tone="amber">Scheduled</Badge> : <Badge>Replaced</Badge>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableBox>
        </Card>
      )}
      {live && (
        <Card title={`Merit list, revision ${live.number} (first 50)`}>
          <p className="text-sm">Ordered by final marks, then fewer wrong answers, then earlier date of birth.</p>
          <TableBox>
            <table className="table table-stack mt-4">
              <thead><tr><th>Rank</th><th>Number</th><th>Name</th><th>Shift</th><th>Marks</th><th>Wrong</th><th>Final marks</th><th>Selection</th></tr></thead>
              <tbody>
                {merit.map((s) => (
                  <tr key={s.applicationId}>
                    <td data-label="Rank" className="font-semibold">{s.rank}</td>
                    <td data-label="Number" className="font-mono text-xs">{s.application.number}</td>
                    <td data-label="Name" className="font-medium">{s.application.name}</td>
                    <td data-label="Shift">{s.shiftId}</td>
                    <td data-label="Marks">{rawMarks(s.rawQuarters)}</td>
                    <td data-label="Wrong">{s.wrong}</td>
                    <td data-label="Final marks" className="font-semibold">{finalMarks(s.finalHundredths)}</td>
                    <td data-label="Selection">{s.selected ? <Badge tone="green">Selected</Badge> : "-"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableBox>
        </Card>
      )}
    </div>
  );
}
