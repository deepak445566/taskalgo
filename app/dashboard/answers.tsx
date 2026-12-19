import { payObjection } from "@/app/actions/candidate";
import { ActionForm } from "@/components/action-form";
import { AnswerSheet } from "@/components/answer-sheet";
import { Badge, Card, Facts, Field, TableBox } from "@/components/ui";
import { OBJECTION_FEE_PAISE, QUESTIONS } from "@/lib/config";
import { db } from "@/lib/db";
import { rawMarks, rupees } from "@/lib/format";
import { objectionsOpen } from "@/lib/objections";
import { liveRevision, provisionalMarks } from "@/lib/results";
import type { requireCandidate } from "@/lib/session";

const STATUS = {
  AWAITING_PAYMENT: ["amber", "Not paid yet"],
  FILED: ["amber", "With the experts"],
  UPHELD: ["green", "Upheld"],
  REJECTED: ["red", "Rejected"],
  EXPIRED: ["grey", "Closed, was not paid in time"],
} as const;

/** After the exam: own answers, provisional marks and objections. */
export async function AnswersSection({ me }: { me: Awaited<ReturnType<typeof requireCandidate>> }) {
  const view = await provisionalMarks(me.id);
  if (!view) return null;
  const [open, revision, objections] = await Promise.all([
    objectionsOpen(),
    liveRevision(),
    db.objection.findMany({ where: { applicationId: me.id }, include: { payment: { include: { refund: true } } }, orderBy: { createdAt: "asc" } }),
  ]);

  return (
    <Card title="My answer sheet" aside={<Badge>Provisional key, version {view.key.version}</Badge>}>
      <p className="mb-4 text-sm">
        {revision
          ? "These were your marks on the provisional key. Your final marks are in the result above."
          : "These are not your final marks. The key can still change, and marks of the three shifts are balanced afterwards."}
      </p>
      <Facts
        items={[
          ["Sheet number", view.sheetNo],
          ["Provisional marks", `${rawMarks(view.marks.rawQuarters)} of ${QUESTIONS}`],
          ["Correct / wrong / blank", `${view.marks.correct} / ${view.marks.wrong} / ${view.marks.blank}`],
        ]}
      />
      <details className="mt-4">
        <summary className="link cursor-pointer text-sm">Show all {QUESTIONS} answers</summary>
        <AnswerSheet answers={view.answers} answerKey={view.shiftKey} />
      </details>

      {open && (
        <div className="mt-6 border-t border-line pt-5">
          <h3 className="text-lg font-semibold">Object to the answer key</h3>
          <p className="mt-1 text-sm">{rupees(OBJECTION_FEE_PAISE)} per question. You get it back if the experts agree with you.</p>
          <ActionForm action={payObjection} submit={`Continue to pay ${rupees(OBJECTION_FEE_PAISE)}`} className="mt-4 space-y-4">
            <div className="grid gap-4 sm:grid-cols-[8rem_12rem_1fr]">
              <Field label="Question"><input name="questionNo" type="number" min={1} max={QUESTIONS} required className="input" /></Field>
              <Field label="Right answer">
                <select name="proposedAnswer" required className="input">
                  {["A", "B", "C", "D"].map((a) => <option key={a}>{a}</option>)}
                  <option value="DROP">None, it is wrong</option>
                </select>
              </Field>
              <Field label="Why?"><input name="reason" required minLength={10} maxLength={500} className="input" /></Field>
            </div>
          </ActionForm>
        </div>
      )}

      {objections.length > 0 && (
        <TableBox>
          <table className="table table-stack mt-6">
            <thead><tr><th>Question</th><th>You say</th><th>Status</th><th>Experts&apos; note</th><th>Fee</th></tr></thead>
            <tbody>
              {objections.map((o) => {
                const [tone, label] = STATUS[o.status];
                const refund = o.payment?.refund;
                return (
                  <tr key={o.id}>
                    <td data-label="Question">{o.questionNo}</td>
                    <td data-label="You say">{o.proposedAnswer === "DROP" ? "The question is wrong" : o.proposedAnswer}</td>
                    <td data-label="Status"><Badge tone={tone}>{label}</Badge></td>
                    <td data-label="Experts' note">{o.decisionNote ?? "-"}</td>
                    <td data-label="Fee">
                      {refund ? (refund.status === "DONE" ? "Refunded" : "Refund on its way") : o.payment?.status === "PAID" ? "Paid" : o.status === "AWAITING_PAYMENT" ? <a className="link" href={`/gateway/${o.payment!.id}`}>Pay now</a> : "-"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableBox>
      )}
    </Card>
  );
}
