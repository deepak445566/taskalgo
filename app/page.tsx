import Link from "next/link";
import { connection } from "next/server";
import { Icon } from "@/components/icon";
import { Card, Steps, TableBox, type Step } from "@/components/ui";
import { workAfterResponse } from "@/lib/background";
import { EXAM_FEE_PAISE, QUESTIONS } from "@/lib/config";
import { db } from "@/lib/db";
import { dateTime, day, rupees } from "@/lib/format";
import { latestKey, liveRevision } from "@/lib/results";

export default async function Home() {
  await connection();
  workAfterResponse();
  const [exam, shifts, key, revision] = await Promise.all([
    db.exam.findUniqueOrThrow({ where: { id: 1 } }),
    db.shift.findMany({ orderBy: { id: "asc" } }),
    latestKey(),
    liveRevision(),
  ]);
  const open = exam.applicationsOpen;
  const days = [...new Set(shifts.map((s) => day(s.startsAt)))];
  const examDone = !!key || shifts.every((s) => s.startsAt < new Date());

  const steps: Step[] = [
    { title: "Apply and pay the fee", detail: open ? "Open now" : "Closed", state: open && !revision ? "now" : "done" },
    {
      title: "Download your admit card",
      detail: exam.cardsReleasedAt ? `Released on ${day(exam.cardsReleasedAt)}` : "Not released yet",
      state: exam.cardsReleasedAt ? "done" : open ? "todo" : "now",
    },
    { title: "Take the exam", detail: days.join(" or "), state: examDone ? "done" : exam.cardsReleasedAt ? "now" : "todo" },
    {
      title: "Check the answer key",
      detail: key?.kind === "FINAL" ? "The final key is published" : key ? "Published. You can object now" : "After the exam",
      state: key?.kind === "FINAL" ? "done" : key ? "now" : "todo",
    },
    {
      title: "See your result",
      detail: revision ? `Published on ${dateTime(revision.publishAt)}${revision.number > 1 ? `, revision ${revision.number}` : ""}` : "Not published yet",
      state: revision ? "done" : key?.kind === "FINAL" ? "now" : "todo",
    },
  ];

  return (
    <div className="space-y-12">
      <div className="grid items-start gap-10 lg:grid-cols-[1fr_22rem] lg:gap-16">
        <div className="lg:pt-6">
          <p className={`flex items-center gap-2 text-sm font-semibold ${open ? "text-emerald-800" : "text-slate-600"}`}>
            <span className={`size-2.5 rounded-full ${open ? "bg-emerald-600" : "bg-slate-400"}`} />
            {revision ? "The result is out" : open ? "Applications are open" : "Applications are closed"}
          </p>
          <h1 className="mt-3 max-w-xl text-5xl leading-none font-bold tracking-tight sm:text-7xl">{exam.name}</h1>
          <p className="mt-5 max-w-lg text-lg text-slate-600">
            Apply, pay the fee, download your admit card and see your result. One login for all of it.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            {open && !revision && <Link href="/apply" className="button px-6">Apply now <Icon name="arrow" /></Link>}
            <Link href="/login" className={open && !revision ? "button-light px-6" : "button px-6"}>
              {revision ? "See my result" : "Log in to my application"}
            </Link>
          </div>
          <dl className="mt-12 grid max-w-xl grid-cols-2 gap-x-6 gap-y-6 border-t border-line pt-6 sm:grid-cols-4">
            {[
              [exam.vacancies, "posts"],
              [rupees(EXAM_FEE_PAISE), "fee, can be waived"],
              [QUESTIONS, "questions"],
              ["−0.25", "for a wrong answer"],
            ].map(([value, label]) => (
              <div key={label} className="flex flex-col-reverse justify-end">
                <dt className="text-sm text-slate-600">{label}</dt>
                <dd className="font-display text-3xl leading-tight font-semibold text-ink">{value}</dd>
              </div>
            ))}
          </dl>
        </div>
        <Card title="Where the exam is now">
          <Steps steps={steps} />
        </Card>
      </div>

      <div className="grid gap-5 md:grid-cols-2">
        <Card title="Exam dates">
          <TableBox>
            <table className="table">
              <thead><tr><th>Shift</th><th>Starts</th></tr></thead>
              <tbody>{shifts.map((s) => <tr key={s.id}><td>{s.label}</td><td>{dateTime(s.startsAt)}</td></tr>)}</tbody>
            </table>
          </TableBox>
          <p className="mt-4 text-sm text-slate-600">You take the exam in one shift. Your admit card tells you which one, and where.</p>
        </Card>
        <Card title="Keep these ready">
          <ul className="space-y-3 text-sm text-ink">
            {[
              "A photo of yourself, JPG or PNG, up to 2 MB",
              "Your ID number. One application for each ID.",
              "A mobile number, for your admit card and result messages",
              "Three districts where you could take the exam, best one first",
            ].map((item) => (
              <li key={item} className="flex gap-3"><span className="bubble mt-px" />{item}</li>
            ))}
          </ul>
        </Card>
      </div>
    </div>
  );
}
