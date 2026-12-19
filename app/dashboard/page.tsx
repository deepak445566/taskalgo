import type { Metadata } from "next";
import { changePhoto, checkPayment, logout, payFee } from "@/app/actions/candidate";
import { ActionForm } from "@/components/action-form";
import { AutoRefresh } from "@/components/auto-refresh";
import { Icon } from "@/components/icon";
import { Badge, Card, Facts, Notice, PageTitle, Steps, type Step } from "@/components/ui";
import { cardsAhead } from "@/lib/cards";
import { EXAM_FEE_PAISE } from "@/lib/config";
import { db } from "@/lib/db";
import { dateOnly, dateTime, day, rupees } from "@/lib/format";
import { latestKey, liveRevision } from "@/lib/results";
import { requireCandidate } from "@/lib/session";
import { AnswersSection } from "./answers";
import { ResultSection } from "./result";

export const metadata: Metadata = { title: "My application" };

type Candidate = Awaited<ReturnType<typeof requireCandidate>>;

export default async function Dashboard({ searchParams }: PageProps<"/dashboard">) {
  const me = await requireCandidate();
  const isNew = (await searchParams).new === "1";
  const districts = await db.district.findMany({ where: { id: { in: me.districtPrefs } } });
  const districtName = new Map(districts.map((d) => [d.id, d.name]));
  const feeSettled = me.feeWaived || me.status === "CONFIRMED";

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <PageTitle title={me.name} />
          <p className="mt-1 text-slate-600">Application number <span className="font-mono font-medium text-ink">{me.number}</span></p>
        </div>
        <form action={logout}><button className="button-light">Log out</button></form>
      </div>
      {isNew && (
        <Notice tone="green">
          Your application is saved. Write down your application number: <strong className="font-mono text-base">{me.number}</strong>. You need it to log in.
        </Notice>
      )}
      <Progress me={me} />
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0 space-y-5">
          {!feeSettled && <FeeSection me={me} />}
          <ResultSection me={me} />
          <AdmitCardSection me={me} />
          <AnswersSection me={me} />
        </div>
        <div className="min-w-0 space-y-5">
          {feeSettled && <FeeSection me={me} />}
          <Card title="My details">
            {/* eslint-disable-next-line @next/next/no-img-element -- private photo, must not go through the shared image cache */}
            <img src={`/api/photo?v=${me.photoKey.slice(7, 15)}`} alt="Your photo" className="mb-5 h-32 w-28 rounded-lg border border-line object-cover" />
            <Facts
              items={[
                ["Date of birth", dateOnly(me.dob)],
                ["Mobile", me.mobile],
                ["District choices", me.districtPrefs.map((id) => districtName.get(id)).join(", ")],
                ["Arrangements", [me.needsGroundFloor && "ground-floor seat", me.needsScribe && "scribe"].filter(Boolean).join(", ") || "none"],
                ["Applied on", dateTime(me.appliedAt)],
              ]}
            />
            <ActionForm action={changePhoto} submit="Change photo" light wide className="mt-5 space-y-3 border-t border-line pt-5">
              <input type="file" name="photo" required accept="image/jpeg,image/png" aria-label="New photo" className="input" />
            </ActionForm>
          </Card>
        </div>
      </div>
    </div>
  );
}

/** Where this candidate stands, in one line. */
async function Progress({ me }: { me: Candidate }) {
  const [card, key, revision] = await Promise.all([
    db.admitCard.findFirst({ where: { applicationId: me.id, status: { not: "INVALID" } } }),
    latestKey(),
    liveRevision(),
  ]);
  const confirmed = me.status === "CONFIRMED";
  const examDone = !!card && (!!key || card.startsAt < new Date());
  const steps: Step[] = [
    { title: "Applied", detail: day(me.appliedAt), state: "done" },
    {
      title: "Fee",
      detail: me.feeWaived ? "Waived" : confirmed ? "Paid" : me.status === "WAIVER_REVIEW" ? "Waiver being checked" : "Not paid",
      state: confirmed ? "done" : "now",
    },
    {
      title: "Admit card",
      detail: card?.status === "READY" ? "Ready" : card ? "Being made" : "Not ready yet",
      state: card?.status === "READY" ? "done" : confirmed ? "now" : "todo",
    },
    { title: "Exam", detail: card ? day(card.startsAt) : "Date is on your admit card", state: examDone ? "done" : card?.status === "READY" ? "now" : "todo" },
    { title: "Result", detail: revision ? "Published" : examDone ? "Being prepared" : "After the exam", state: revision ? "done" : examDone ? "now" : "todo" },
  ];
  return <Card><Steps steps={steps} across /></Card>;
}

async function FeeSection({ me }: { me: Candidate }) {
  const payment = await db.payment.findUnique({ where: { reference: `fee:${me.id}` } });
  if (me.feeWaived) {
    return <Card title="Exam fee" aside={<Badge tone="green">Waived</Badge>}><p className="text-sm">Your waiver is approved. You have nothing to pay.</p></Card>;
  }
  if (me.status === "WAIVER_REVIEW") {
    return <Card title="Exam fee" aside={<Badge tone="amber">Waiver being checked</Badge>}><p className="text-sm">The board is checking your request. Please do not pay anything now.</p></Card>;
  }
  if (me.status === "CONFIRMED") {
    return (
      <Card title="Exam fee" aside={<Badge tone="green">Paid</Badge>}>
        <p className="text-sm">
          {rupees(EXAM_FEE_PAISE)} received{payment?.paidAt ? ` on ${dateTime(payment.paidAt)}` : ""}. Your application is confirmed.
        </p>
      </Card>
    );
  }
  return (
    <Card title="Exam fee" aside={<Badge tone="amber">Not paid</Badge>}>
      <div className="space-y-4">
        {payment?.status === "FAILED" && <Notice tone="red">The last payment failed. No money was taken. You can try again.</Notice>}
        {payment?.status === "PENDING" && (
          <Notice tone="amber">
            <p className="mb-3">Was money taken but this still says not paid? It corrects itself within a minute, or check now. You will never be charged twice.</p>
            <ActionForm action={checkPayment.bind(null, payment.id)} submit="Check my payment" light />
            <AutoRefresh seconds={5} />
          </Notice>
        )}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <p className="text-sm">We confirm your application as soon as the fee is paid.</p>
          <ActionForm action={payFee} submit={`Pay ${rupees(EXAM_FEE_PAISE)}`} />
        </div>
      </div>
    </Card>
  );
}

async function AdmitCardSection({ me }: { me: Candidate }) {
  const exam = await db.exam.findUniqueOrThrow({ where: { id: 1 } });
  const card = await db.admitCard.findFirst({ where: { applicationId: me.id, status: { not: "INVALID" } } });
  const previous = await db.admitCard.findFirst({ where: { applicationId: me.id, status: "INVALID" }, orderBy: { version: "desc" } });
  const replaced = previous && (
    <div className="mt-5"><Notice tone="amber">Your old card (version {previous.version}) is no longer valid: {previous.invalidReason}.</Notice></div>
  );

  if (!exam.cardsReleasedAt) {
    return <Card title="Admit card" aside={<Badge>Not released yet</Badge>}><p className="text-sm">We send you a message when it is ready.</p></Card>;
  }
  if (!card) {
    return (
      <Card title="Admit card" aside={<Badge tone="amber">No seat yet</Badge>}>
        <p className="text-sm">{me.status === "CONFIRMED" ? "The board is arranging a centre for you." : "You get a seat after your application is confirmed."}</p>
        {replaced}
      </Card>
    );
  }
  if (card.status === "PENDING") {
    const ahead = await cardsAhead(card.id);
    return (
      <Card title="Admit card" aside={<Badge tone="amber">Being made</Badge>}>
        <p className="text-sm">{ahead === 0 ? "Yours is next." : `${ahead.toLocaleString("en-IN")} cards are before yours.`} This page updates by itself.</p>
        {replaced}
        <AutoRefresh />
      </Card>
    );
  }
  return (
    <Card title="Admit card" aside={<Badge tone="green">Ready</Badge>}>
      {/* Drawn like the paper card: the seat is on the part you tear off. */}
      <div className="flex flex-col overflow-hidden rounded-lg bg-brand-soft sm:flex-row">
        <dl className="grid flex-1 gap-4 p-5">
          <div>
            <dt className="text-sm text-slate-600">Centre</dt>
            <dd className="font-display text-2xl leading-tight font-semibold text-ink">{card.centreName}, {card.districtName}</dd>
          </div>
          <div className="flex flex-wrap gap-x-8 gap-y-4">
            <div><dt className="text-sm text-slate-600">Exam starts</dt><dd className="font-semibold text-ink">{dateTime(card.startsAt)}</dd></div>
            <div><dt className="text-sm text-slate-600">Shift</dt><dd className="font-semibold text-ink">{card.shiftLabel}</dd></div>
          </div>
        </dl>
        <dl className="relative flex items-center justify-between gap-2 border-t-2 border-dashed border-white px-5 py-4 sm:w-40 sm:flex-col sm:justify-center sm:border-t-0 sm:border-l-2">
          <div aria-hidden="true" className="absolute -top-2.5 -left-2.5 size-5 rounded-full bg-white" />
          <div aria-hidden="true" className="absolute -top-2.5 -right-2.5 size-5 rounded-full bg-white sm:top-auto sm:right-auto sm:-bottom-2.5 sm:-left-2.5" />
          <dt className="text-sm text-slate-600">Seat</dt>
          <dd className="font-display text-5xl leading-none font-bold text-brand tabular-nums">{card.seatNo}</dd>
        </dl>
      </div>
      <a href="/api/admit-card" target="_blank" className="button mt-5"><Icon name="download" /> Download admit card (version {card.version})</a>
      {replaced}
    </Card>
  );
}
