import type { Metadata } from "next";
import { connection } from "next/server";
import { Icon } from "@/components/icon";
import { Card, Facts } from "@/components/ui";
import { verifyCard } from "@/lib/cards";
import { dateTime } from "@/lib/format";

export const metadata: Metadata = { title: "Check an admit card" };

/** What the QR code on an admit card opens. Anyone may look, so it shows no personal details. */
export default async function VerifyPage({ params }: PageProps<"/verify/[token]">) {
  await connection();
  const card = await verifyCard((await params).token);
  return (
    <div className="mx-auto max-w-md space-y-5">
      <div className={`rounded-xl p-6 text-white ${card.valid ? "bg-emerald-800" : "bg-red-700"}`}>
        <Icon name={card.valid ? "check" : "cross"} className="size-12" />
        <h1 className="mt-3 text-4xl leading-none font-bold text-white">This admit card is {card.valid ? "valid" : "NOT valid"}</h1>
        {!card.valid && <p className="mt-3">{card.reason}</p>}
      </div>
      {card.valid && (
        <Card>
          <Facts
            items={[
              ["Application number ends in", card.numberEnd],
              ["Centre", card.centre],
              ["Shift", card.shift],
              ["Exam starts", dateTime(card.startsAt)],
              ["Seat", card.seatNo],
              ["Card version", card.version],
            ]}
          />
        </Card>
      )}
    </div>
  );
}
