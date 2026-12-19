import { AutoRefresh } from "@/components/auto-refresh";
import { Badge, Card, PageTitle, TableBox } from "@/components/ui";
import { db } from "@/lib/db";
import { dateTime } from "@/lib/format";
import { requireAdmin } from "@/lib/session";

const STATUS = {
  QUEUED: ["grey", "Waiting"],
  SENT: ["amber", "Sent, no receipt yet"],
  DELIVERED: ["green", "Delivered"],
  UNDELIVERED: ["red", "Lost"],
} as const;
const STATES = Object.keys(STATUS) as (keyof typeof STATUS)[];

export default async function Messages() {
  await requireAdmin();
  const [counts, latest, unreachable] = await Promise.all([
    db.notification.groupBy({ by: ["channel", "status"], _count: true }),
    db.notification.findMany({ orderBy: { createdAt: "desc" }, take: 30, include: { application: { select: { number: true } } } }),
    db.notification.findMany({ where: { channel: "WHATSAPP", status: "UNDELIVERED" }, include: { application: { select: { number: true, mobile: true } } }, take: 50 }),
  ]);
  const count = (channel: string, status: string) => counts.find((c) => c.channel === channel && c.status === status)?._count ?? 0;
  const busy = counts.some((c) => c.status === "QUEUED" || c.status === "SENT");

  return (
    <div className="space-y-6">
      {busy && <AutoRefresh />}
      <PageTitle title="Messages">
        SMS goes first. The demo SMS company loses about 2 in 100 without saying so; whoever was not reached gets WhatsApp.
      </PageTitle>
      <Card title="Sent so far">
        <TableBox>
          <table className="table table-stack">
            <thead><tr><th>Channel</th>{STATES.map((s) => <th key={s}>{STATUS[s][1]}</th>)}</tr></thead>
            <tbody>
              {(["SMS", "WHATSAPP"] as const).map((channel) => (
                <tr key={channel}>
                  <td data-label="Channel" className="font-medium">{channel === "SMS" ? "SMS" : "WhatsApp"}</td>
                  {STATES.map((s) => <td key={s} data-label={STATUS[s][1]}>{count(channel, s)}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </TableBox>
      </Card>
      {unreachable.length > 0 && (
        <Card title="Please call these candidates">
          <ul className="text-sm">{unreachable.map((n) => <li key={n.id}>{n.application.number}, {n.application.mobile}: {n.body}</li>)}</ul>
        </Card>
      )}
      <Card title="Latest messages">
        {latest.length === 0 && <p className="text-sm">No messages yet.</p>}
        <TableBox>
          <table className="table table-stack">
            <thead><tr><th>Time</th><th>Candidate</th><th>Channel</th><th>Message</th><th>Status</th></tr></thead>
            <tbody>
              {latest.map((n) => (
                <tr key={n.id}>
                  <td data-label="Time" className="whitespace-nowrap">{dateTime(n.createdAt)}</td>
                  <td data-label="Candidate" className="font-mono text-xs">{n.application.number}</td>
                  <td data-label="Channel">{n.channel === "SMS" ? "SMS" : "WhatsApp"}</td>
                  <td data-label="Message">{n.body}</td>
                  <td data-label="Status"><Badge tone={STATUS[n.status][0]}>{STATUS[n.status][1]}</Badge></td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableBox>
      </Card>
    </div>
  );
}
