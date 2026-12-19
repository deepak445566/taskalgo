import { markAbsent, review, uploadDemoSheets, uploadSheets } from "@/app/actions/admin";
import { ActionForm } from "@/components/action-form";
import { AnswerSheet } from "@/components/answer-sheet";
import { Badge, Card, Facts, Field, PageTitle, Stats } from "@/components/ui";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/session";
import { noSheetYet, REVIEW_REASONS } from "@/lib/sheets";

const REPLACES = ["SECOND_SHEET", "SHEET_NUMBER_REUSED"];

export default async function Sheets() {
  await requireAdmin();
  const [accepted, inReview, missing, absent, queue, batches] = await Promise.all([
    db.sheet.count({ where: { status: "ACCEPTED" } }),
    db.sheet.count({ where: { status: "REVIEW" } }),
    db.application.count({ where: noSheetYet }),
    db.application.count({ where: { absent: true } }),
    db.sheet.findMany({ where: { status: "REVIEW" }, orderBy: { createdAt: "asc" }, take: 10 }),
    db.sheet.groupBy({ by: ["batch"], _count: true, _min: { createdAt: true }, orderBy: { _min: { createdAt: "desc" } }, take: 10 }),
  ]);

  return (
    <div className="space-y-6">
      <PageTitle title="Answer sheets">A batch is saved completely or not at all. Uploading the same batch again changes nothing.</PageTitle>
      <Stats items={[["Accepted", accepted], ["To review", inReview], ["Seated, nothing arrived", missing], ["Absent", absent]]} />
      <div className="grid gap-5 md:grid-cols-2">
        <Card title="Upload a batch">
          <p className="mb-4 text-sm">
            A CSV file with the columns <code>sheetNo,applicationNo,answers</code>. Answers are 150 characters: A to D, - for blank, ? for unreadable.
          </p>
          <ActionForm action={uploadSheets} submit="Upload" className="space-y-3">
            <input name="file" type="file" required accept=".csv,text/csv" aria-label="CSV file" className="input" />
          </ActionForm>
          <div className="mt-5 border-t border-line pt-5">
            <p className="mb-3 text-sm">No file? Let the demo hub send a sheet for every seated candidate.</p>
            <ActionForm action={uploadDemoSheets} submit="Send demo sheets" light />
          </div>
        </Card>
        <Card title="After all batches have arrived">
          <p className="mb-4 text-sm">
            Results need a sheet for every seated candidate, or a mark that they were absent. If a sheet still turns up for an absent candidate, it goes to review.
          </p>
          <ActionForm
            action={markAbsent}
            submit={`Mark ${missing} candidates absent`}
            light
            confirm={`Mark all ${missing} candidates without a sheet as absent?`}
          />
          {batches.length > 0 && <div className="mt-5 border-t border-line pt-5"><Facts items={batches.map((b): [string, string] => [b.batch, `${b._count} sheets`])} /></div>}
        </Card>
      </div>
      <Card title="Review queue" aside={<Badge tone={inReview ? "amber" : "green"}>{inReview} waiting</Badge>}>
        {queue.length === 0 && <p className="text-sm">No sheet needs a person right now.</p>}
        <ul className="divide-y divide-line">
          {queue.map((sheet) => {
            const unclear = sheet.answers.split("").flatMap((a, i) => (a === "?" ? [i + 1] : []));
            return (
              <li key={sheet.id} className="py-6 first:pt-0 last:pb-0">
                <p className="text-sm">
                  <strong className="text-ink">{sheet.sheetNo}</strong> for {sheet.applicationNo}. {REVIEW_REASONS[sheet.reviewReason ?? ""] ?? sheet.reviewReason}.
                  {unclear.length > 0 && ` Look at question ${unclear.join(", ")}.`}
                </p>
                <details className="mt-1">
                  <summary className="link cursor-pointer text-sm">Show what the machine read</summary>
                  <AnswerSheet answers={sheet.answers} />
                </details>
                <ActionForm action={review.bind(null, sheet.id)} className="mt-4 space-y-4">
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field label="Application number"><input name="applicationNo" defaultValue={sheet.applicationNo} className="input" /></Field>
                    <Field label="Note"><input name="note" required placeholder="What did you see on the sheet?" className="input" /></Field>
                  </div>
                  <Field
                    label="Answers"
                    hint={REPLACES.includes(sheet.reviewReason ?? "") ? "Accepting this sheet rejects the one that counts now." : "Replace every ? with A, B, C, D or - for blank."}
                  >
                    <textarea name="answers" defaultValue={sheet.answers} rows={3} spellCheck={false} className="input break-all font-mono" />
                  </Field>
                  <div className="flex gap-2">
                    <button name="decision" value="accept" className="button">Accept</button>
                    <button name="decision" value="reject" className="button-light">Reject</button>
                  </div>
                </ActionForm>
              </li>
            );
          })}
        </ul>
      </Card>
    </div>
  );
}
