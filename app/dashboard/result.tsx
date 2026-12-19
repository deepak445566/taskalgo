import { Badge, Card, Facts, Notice, TableBox } from "@/components/ui";
import { db } from "@/lib/db";
import { dateTime, finalMarks, rawMarks, shownKey } from "@/lib/format";
import { explainKeyChange, resultHistory } from "@/lib/results";
import type { Keys, Stats } from "@/lib/scoring";
import { finalAnswers } from "@/lib/sheets";
import type { requireCandidate } from "@/lib/session";

const signed = (quarters: number) => `${quarters > 0 ? "+" : ""}${rawMarks(quarters)}`;

/** "C → D": the old value and the new one. */
const Now = () => <><span aria-hidden="true" className="text-slate-400">→</span><span className="sr-only">, now</span></>;

/** The published result, why the marks changed, and every earlier revision. */
export async function ResultSection({ me }: { me: Awaited<ReturnType<typeof requireCandidate>> }) {
  const history = await resultHistory(me.id);
  if (history.length === 0) return null;
  const [latest] = history;
  const score = latest.run.scores.at(0);
  const title = `Result, revision ${latest.number}`;

  if (!score) {
    const seat = await db.seat.findUnique({ where: { applicationId: me.id } });
    return (
      <Card title={title} aside={<Badge>{me.absent ? "Absent" : "Not in the result"}</Badge>}>
        <p className="text-sm">{seat ? "You are marked absent in the exam, so there are no marks for you." : "You did not have a seat in this exam."}</p>
      </Card>
    );
  }

  const stats = latest.run.stats as Stats;
  const shift = stats.shifts[score.shiftId];
  const provisional = await db.answerKey.findFirstOrThrow({ where: { kind: "PROVISIONAL" }, orderBy: { version: "desc" } });
  const shiftKey = (json: unknown) => (json as Keys)[score.shiftId];
  const changes = explainKeyChange(finalAnswers(score.sheet), shiftKey(provisional.keys), shiftKey(latest.run.key.keys));
  const difference = changes.reduce((sum, c) => sum + c.quartersAfter - c.quartersBefore, 0);

  return (
    <Card title={title} aside={<Badge tone={score.selected ? "green" : "grey"}>{score.selected ? "Selected" : "Not selected"}</Badge>}>
      <dl className="flex flex-wrap gap-x-12 gap-y-4">
        {[["Final marks", finalMarks(score.finalHundredths)], ["Rank", score.rank.toLocaleString("en-IN")]].map(([label, value]) => (
          <div key={label}>
            <dt className="text-sm text-slate-600">{label}</dt>
            <dd className="font-display text-6xl leading-none font-bold text-ink tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-6 border-t border-line pt-4">
        <Facts
          items={[
            ["Published", dateTime(latest.publishAt)],
            ["Correct / wrong / blank / dropped", `${score.correct} / ${score.wrong} / ${score.blank} / ${score.dropped}`],
            ["Calculated from", `sheet ${score.sheet.sheetNo}, key version ${latest.run.keyVersion}, calculation ${latest.runId}`],
          ]}
        />
      </div>

      {latest.number > 1 && (
        <div className="mt-5"><Notice tone="amber">This result was corrected. Reason: {latest.reason}</Notice></div>
      )}

      <details className="mt-6 border-t border-line pt-5" open>
        <summary className="cursor-pointer font-display text-lg font-semibold text-ink">Why are these marks different from my provisional marks?</summary>
        <ol className="mt-3 list-decimal space-y-4 pl-5 text-sm">
          <li>
            <strong>The answer key changed.</strong>{" "}
            {changes.length === 0
              ? "Not in your shift, so this changed nothing for you."
              : `${changes.length === 1 ? "1 question" : `${changes.length} questions`} changed in your shift. Effect on you: ${signed(difference)} marks. Your marks on the final key: ${rawMarks(score.rawQuarters)}.`}
            {changes.length > 0 && (
              <TableBox>
                <table className="table mt-2">
                  <thead><tr><th>Question</th><th>You</th><th>Key</th><th>Marks</th></tr></thead>
                  <tbody>
                    {changes.map((c) => (
                      <tr key={c.question}>
                        <td>{c.question}</td>
                        <td>{c.answer === "-" ? "blank" : c.answer}</td>
                        <td>{shownKey(c.before)} <Now /> {shownKey(c.after)}</td>
                        <td className="whitespace-nowrap">{signed(c.quartersBefore)} <Now /> {signed(c.quartersAfter)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableBox>
            )}
          </li>
          <li>
            <strong>The three shifts were balanced.</strong> Each shift had a different paper, so marks are adjusted for how hard yours was.
            <p className="mt-2 rounded-lg bg-brand-soft px-4 py-3 font-mono text-xs leading-relaxed text-ink">
              ({rawMarks(score.rawQuarters)} − {shift.mean.toFixed(4)}) ÷ {shift.sd.toFixed(4)} × {stats.overall.sd.toFixed(4)} + {stats.overall.mean.toFixed(4)} = {finalMarks(score.finalHundredths)}
            </p>
            <p className="mt-1 text-xs text-slate-500">(your marks − shift average) ÷ shift spread × overall spread + overall average</p>
          </li>
        </ol>
      </details>

      {history.length > 1 && (
        <div className="mt-6 border-t border-line pt-5">
          <h3 className="text-lg font-semibold">All published versions of your result</h3>
          <TableBox>
            <table className="table table-stack mt-1">
              <thead><tr><th>Revision</th><th>Published</th><th>Final marks</th><th>Rank</th><th>Selected</th><th>Reason</th></tr></thead>
              <tbody>
                {history.map((h) => {
                  const s = h.run.scores.at(0);
                  return (
                    <tr key={h.number}>
                      <td data-label="Revision">{h.number}</td>
                      <td data-label="Published">{dateTime(h.publishAt)}</td>
                      <td data-label="Final marks">{s ? finalMarks(s.finalHundredths) : "-"}</td>
                      <td data-label="Rank">{s?.rank ?? "-"}</td>
                      <td data-label="Selected">{s?.selected ? "Yes" : "No"}</td>
                      <td data-label="Reason">{h.reason}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </TableBox>
        </div>
      )}
    </Card>
  );
}
