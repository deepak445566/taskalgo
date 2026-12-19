import { decide } from "@/app/actions/admin";
import { ActionForm } from "@/components/action-form";
import { Card, PageTitle, Stats } from "@/components/ui";
import { db } from "@/lib/db";
import { shownKey } from "@/lib/format";
import { latestKey } from "@/lib/results";
import type { Keys } from "@/lib/scoring";
import { requireAdmin } from "@/lib/session";

export default async function Objections() {
  await requireAdmin();
  const [filed, counts, key, refunded] = await Promise.all([
    db.objection.findMany({ where: { status: "FILED" }, orderBy: [{ shiftId: "asc" }, { questionNo: "asc" }, { createdAt: "asc" }], take: 50 }),
    db.objection.groupBy({ by: ["status"], _count: true }),
    latestKey(),
    db.refund.count({ where: { status: "DONE" } }),
  ]);
  const count = (status: string) => counts.find((c) => c.status === status)?._count ?? 0;

  return (
    <div className="space-y-6">
      <PageTitle title="Objections">Only paid objections appear here. The candidate&apos;s name is left out on purpose.</PageTitle>
      <Stats items={[["Waiting", count("FILED")], ["Upheld", count("UPHELD")], ["Rejected", count("REJECTED")], ["Refunds paid", refunded]]} />
      <Card title="To decide">
        {filed.length === 0 && <p className="text-sm">Nothing to decide right now.</p>}
        <ul className="divide-y divide-line">
          {filed.map((o) => (
            <li key={o.id} className="space-y-3 py-5 text-sm first:pt-0 last:pb-0">
              <p>
                <strong className="text-ink">Shift {o.shiftId}, question {o.questionNo}.</strong> Key says {shownKey((key!.keys as Keys)[o.shiftId][o.questionNo - 1])}, candidate says{" "}
                {o.proposedAnswer === "DROP" ? "the question is wrong" : o.proposedAnswer}.
              </p>
              <blockquote className="border-l-2 border-bubble pl-3 text-ink">{o.reason}</blockquote>
              <ActionForm action={decide.bind(null, o.id)} className="flex flex-wrap items-center gap-2">
                <input name="note" required placeholder="Note for the candidate" aria-label="Note for the candidate" className="input !mt-0 sm:!w-72" />
                <button name="decision" value="uphold" className="button">Uphold and refund</button>
                <button name="decision" value="reject" className="button-light">Reject</button>
              </ActionForm>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
