import { publishFinalKey, publishProvisionalKey } from "@/app/actions/admin";
import { ActionForm } from "@/components/action-form";
import { Badge, Card, Field, PageTitle, TableBox } from "@/components/ui";
import { SHIFT_IDS } from "@/lib/config";
import { db } from "@/lib/db";
import { demoKeys } from "@/lib/demo";
import { dateTime, shownKey } from "@/lib/format";
import { keyChanges } from "@/lib/results";
import type { Keys } from "@/lib/scoring";
import { requireAdmin } from "@/lib/session";

export default async function KeyPage() {
  await requireAdmin();
  const [versions, upheld] = await Promise.all([
    db.answerKey.findMany({ orderBy: { version: "desc" } }),
    db.objection.findMany({ where: { status: "UPHELD" }, orderBy: [{ shiftId: "asc" }, { questionNo: "asc" }] }),
  ]);
  const latest = versions[0];
  const current = (latest?.keys as Keys | undefined) ?? demoKeys();
  const suggestions = [...new Set(upheld.map((o) => `${o.shiftId}:${o.questionNo}=${o.proposedAnswer}`))];

  return (
    <div className="space-y-6">
      <PageTitle title="Answer key">One version always contains all three shifts, so a change can never miss a shift.</PageTitle>
      {latest?.kind !== "FINAL" && (
        <Card title={latest ? "Publish a corrected provisional key" : "Publish the provisional key"}>
          <p className="mb-4 text-sm">
            150 letters for each shift. {latest ? "The boxes show the current key." : "The boxes are filled with the demo key, which matches the demo sheets. Publishing opens objections."}
          </p>
          <ActionForm key={latest?.version ?? 0} action={publishProvisionalKey} submit="Publish provisional key" light={!!latest} className="space-y-4">
            {SHIFT_IDS.map((s) => (
              <Field key={s} label={`Shift ${s}`}>
                <textarea name={`shift${s}`} required rows={2} spellCheck={false} defaultValue={current[s].join("")} className="input break-all font-mono" />
              </Field>
            ))}
            <Field label="Reason"><input name="reason" defaultValue={latest ? "" : "Provisional key"} required className="input" /></Field>
          </ActionForm>
        </Card>
      )}
      {latest && (
        <Card title={latest.kind === "FINAL" ? "Correct the final key" : "Publish the final key"}>
          <p className="mb-4 text-sm leading-relaxed">
            Write one change per line, as shift:question=answer. Leave it empty if nothing changes.
            Examples: <code>1:12=B</code> new answer, <code>2:40=AC</code> both accepted, <code>3:7=DROP</code> everyone gets the mark.
          </p>
          {/* Next.js keeps a page's form fields when you leave it. The key makes a fresh form when the suggestions change. */}
          <ActionForm
            key={`${latest.version} ${suggestions.join(" ")}`}
            action={publishFinalKey}
            submit="Publish final key for all shifts"
            confirm={latest.kind === "FINAL" ? "Publish a new key version? The result has to be calculated and published again." : "This closes objections. Publish the final key?"}
            className="space-y-4"
          >
            <Field label="Changes" hint={latest.kind === "PROVISIONAL" && suggestions.length ? "Filled in from the upheld objections. Check every line." : undefined}>
              <textarea name="changes" rows={5} spellCheck={false} defaultValue={latest.kind === "PROVISIONAL" ? suggestions.join("\n") : ""} className="input font-mono" />
            </Field>
            <Field label="Reason"><input name="reason" required placeholder="Why is this key being published?" className="input" /></Field>
          </ActionForm>
        </Card>
      )}
      {versions.map((v, i) => {
        const previous = versions[i + 1];
        const changes = previous ? keyChanges(previous.keys as Keys, v.keys as Keys) : [];
        return (
          <Card key={v.version} title={`Version ${v.version}`} aside={<Badge tone={v.kind === "FINAL" ? "green" : "amber"}>{v.kind === "FINAL" ? "Final" : "Provisional"}</Badge>}>
            <p className="text-sm">{dateTime(v.publishedAt)}. {v.reason}</p>
            {changes.length > 0 && (
              <TableBox>
                <table className="table mt-4">
                  <thead><tr><th>Shift</th><th>Question</th><th>Before</th><th>Now</th></tr></thead>
                  <tbody>
                    {changes.map((c) => (
                      <tr key={`${c.shiftId}-${c.question}`}><td>{c.shiftId}</td><td>{c.question}</td><td>{shownKey(c.before)}</td><td>{shownKey(c.after)}</td></tr>
                    ))}
                  </tbody>
                </table>
              </TableBox>
            )}
            {previous && changes.length === 0 && <p className="mt-2 text-sm">No answer changed from version {previous.version}.</p>}
          </Card>
        );
      })}
    </div>
  );
}
