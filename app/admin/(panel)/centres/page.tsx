import { allocateSeats, cancelOneCentre, createCentre, releaseAdmitCards } from "@/app/actions/admin";
import { ActionForm } from "@/components/action-form";
import { AutoRefresh } from "@/components/auto-refresh";
import { Badge, Card, Facts, Field, PageTitle, TableBox } from "@/components/ui";
import { db } from "@/lib/db";
import { seatingFingerprint } from "@/lib/seating";
import { requireAdmin } from "@/lib/session";

type CentreRow = { id: number; code: string; name: string; district: string; active: boolean; cancelReason: string | null; seats: number; taken: number };

export default async function Centres() {
  await requireAdmin();
  const [exam, confirmed, unseated, centres, districts, cards, fingerprint] = await Promise.all([
    db.exam.findUniqueOrThrow({ where: { id: 1 } }),
    db.application.count({ where: { status: "CONFIRMED" } }),
    db.application.count({ where: { status: "CONFIRMED", seat: null } }),
    db.$queryRaw<CentreRow[]>`
      SELECT c.id, c.code, c.name, d.name AS district, c.active, c."cancelReason",
             count(s.id)::int AS seats, count(s."applicationId")::int AS taken
      FROM "Centre" c JOIN "District" d ON d.id = c."districtId" LEFT JOIN "Seat" s ON s."centreId" = c.id
      GROUP BY c.id, d.name ORDER BY c.code`,
    db.district.findMany({ orderBy: { name: "asc" } }),
    db.admitCard.groupBy({ by: ["status"], _count: true }),
    seatingFingerprint(),
  ]);
  const card = (status: string) => cards.find((c) => c.status === status)?._count ?? 0;

  return (
    <div className="space-y-6">
      <PageTitle title="Centres and admit cards" />
      <div className="grid gap-5 md:grid-cols-2">
        <Card title="Seats">
          <Facts items={[["Confirmed candidates", confirmed], ["Without a seat", unseated], ["Plan code", <code key="code">{fingerprint}</code>]]} />
          <p className="my-4 text-sm">
            {exam.cardsReleasedAt
              ? "Admit cards are out, so this only seats candidates who have no seat. Nobody else moves."
              : "Run it as often as you like: the same data always gives the same plan code."}
          </p>
          <ActionForm action={allocateSeats} submit="Run the allocation" />
        </Card>
        <Card title="Admit cards">
          <Facts items={[["Ready", card("READY")], ["Being made", card("PENDING")], ["Old and invalid", card("INVALID")]]} />
          {card("PENDING") > 0 && <AutoRefresh />}
          <p className="my-4 text-sm">Cards are made in the background. Pressing this again only adds cards that are missing.</p>
          <ActionForm
            action={releaseAdmitCards}
            submit="Release admit cards"
            confirm={exam.cardsReleasedAt ? undefined : "After this, seats are fixed and candidates are told. Release the admit cards?"}
          />
        </Card>
      </div>
      <Card title={`${centres.length} centres`}>
        <TableBox>
          <table className="table table-stack">
            <thead><tr><th>Code</th><th>Centre</th><th>Seats used, all shifts</th><th>Cancel</th></tr></thead>
            <tbody>
              {centres.map((c) => (
                <tr key={c.id}>
                  <td data-label="Code" className="font-mono text-xs">{c.code}</td>
                  <td data-label="Centre"><span className="font-medium">{c.name}<span className="block text-xs font-normal text-slate-500">{c.district}</span></span></td>
                  <td data-label="Seats used">{c.taken} of {c.seats}</td>
                  <td data-label="Cancel">
                    {c.active ? (
                      <details className="text-right sm:text-left">
                        <summary className="link cursor-pointer list-none">Cancel...</summary>
                        <ActionForm
                          action={cancelOneCentre.bind(null, c.id)}
                          submit="Cancel this centre"
                          light
                          confirm={`Cancel ${c.name}? Its ${c.taken} candidates will be moved. This cannot be undone.`}
                          className="mt-2 flex flex-wrap items-center gap-2"
                        >
                          <input name="reason" required placeholder="Reason" aria-label={`Reason for cancelling ${c.code}`} className="input !mt-0 !w-40" />
                        </ActionForm>
                      </details>
                    ) : (
                      <span><Badge tone="red">Cancelled</Badge> <span className="text-xs text-slate-500">{c.cancelReason}</span></span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableBox>
      </Card>
      <Card title="Add a centre">
        <ActionForm action={createCentre} submit="Add centre" className="space-y-5">
          <div className="grid items-end gap-5 sm:grid-cols-3">
            <Field label="Code"><input name="code" required className="input" /></Field>
            <Field label="Name"><input name="name" required className="input" /></Field>
            <Field label="District">
              <select name="districtId" required className="input">{districts.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select>
            </Field>
            <Field label="Seats in each shift"><input name="seats" type="number" min={1} max={1200} required className="input" /></Field>
            <Field label="Of these, on the ground floor"><input name="groundFloor" type="number" min={0} required className="input" /></Field>
            <Field label="Of these, with room for a scribe"><input name="scribe" type="number" min={0} required className="input" /></Field>
          </div>
        </ActionForm>
      </Card>
    </div>
  );
}
