import Link from "next/link";
import { waiver } from "@/app/actions/admin";
import { ActionForm } from "@/components/action-form";
import { Badge, Card, PageTitle, TableBox } from "@/components/ui";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { dateTime } from "@/lib/format";
import { requireAdmin } from "@/lib/session";

const PAGE_SIZE = 25;
const STATUS = {
  CONFIRMED: ["green", "Confirmed"],
  PENDING_PAYMENT: ["amber", "Fee not paid"],
  WAIVER_REVIEW: ["amber", "Waiver to check"],
} as const;

export default async function Applications({ searchParams }: PageProps<"/admin/applications">) {
  await requireAdmin();
  const params = await searchParams;
  const query = typeof params.q === "string" ? params.q.trim() : "";
  const page = Math.max(1, Math.floor(Number(params.page)) || 1);
  const where: Prisma.ApplicationWhereInput = query
    ? { OR: [{ number: { contains: query.toUpperCase() } }, { name: { contains: query, mode: "insensitive" } }, { mobile: { contains: query } }] }
    : {};
  const [waivers, total, rows] = await Promise.all([
    db.application.findMany({ where: { status: "WAIVER_REVIEW" }, orderBy: { appliedAt: "asc" }, take: 20 }),
    db.application.count({ where }),
    db.application.findMany({
      where,
      orderBy: [{ appliedAt: "desc" }, { number: "desc" }],
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      include: { seat: { include: { centre: true } }, cards: { where: { status: { not: "INVALID" } } } },
    }),
  ]);
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const link = (p: number) => `/admin/applications?${new URLSearchParams({ ...(query && { q: query }), page: String(p) })}`;

  return (
    <div className="space-y-6">
      <PageTitle title="Applications">Search here when a candidate calls: you see the fee, seat and admit card at a glance.</PageTitle>
      {waivers.length > 0 && (
        <Card title="Fee waivers to check">
          <ul className="divide-y divide-line/70">
            {waivers.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm first:pt-0 last:pb-0">
                <div>
                  <p><span className="font-semibold text-ink">{a.name}</span> <span className="font-mono text-xs text-slate-500">{a.number}</span></p>
                  <p>{a.waiverReason}</p>
                </div>
                <span className="flex gap-2">
                  <ActionForm action={waiver.bind(null, a.id, true)} submit="Approve" />
                  <ActionForm action={waiver.bind(null, a.id, false)} submit="Refuse" light />
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}
      <Card title={`${total.toLocaleString("en-IN")} applications`}>
        <form className="mb-5 flex max-w-lg gap-2">
          <input name="q" defaultValue={query} placeholder="Name, application number or mobile" aria-label="Search" className="input !mt-0" />
          <button className="button-light">Search</button>
        </form>
        <TableBox>
          <table className="table table-stack">
            <thead><tr><th>Number</th><th>Name</th><th>Applied</th><th>Status</th><th>Seat</th><th>Admit card</th></tr></thead>
            <tbody>
              {rows.map((a) => {
                const [tone, label] = STATUS[a.status];
                const needs = [a.needsGroundFloor && "ground floor", a.needsScribe && "scribe"].filter(Boolean).join(", ");
                return (
                  <tr key={a.id}>
                    <td data-label="Number" className="font-mono text-xs">{a.number}</td>
                    <td data-label="Name"><span className="font-medium">{a.name}{needs && <span className="block text-xs font-normal text-slate-500">{needs}</span>}</span></td>
                    <td data-label="Applied" className="whitespace-nowrap">{dateTime(a.appliedAt)}</td>
                    <td data-label="Status"><span><Badge tone={tone}>{label}</Badge>{a.absent && <> <Badge>Absent</Badge></>}</span></td>
                    <td data-label="Seat">{a.seat ? `${a.seat.centre.code}, shift ${a.seat.shiftId}, seat ${a.seat.seatNo}` : "-"}</td>
                    <td data-label="Admit card">{a.cards[0] ? `v${a.cards[0].version} ${a.cards[0].status === "READY" ? "ready" : "being made"}` : "-"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableBox>
        <div className="mt-5 flex items-center gap-2 border-t border-line pt-5 text-sm">
          <span className="mr-auto">Page {page} of {pages}</span>
          {page > 1 && <Link href={link(page - 1)} className="button-light">Previous</Link>}
          {page < pages && <Link href={link(page + 1)} className="button-light">Next</Link>}
        </div>
      </Card>
    </div>
  );
}
