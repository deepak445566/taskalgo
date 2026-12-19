import { cardFile } from "@/lib/cards";
import { db } from "@/lib/db";
import { readStored } from "@/lib/files";
import { candidateId } from "@/lib/session";

/** The logged-in candidate's own valid card. */
export async function GET() {
  const id = await candidateId();
  if (!id) return new Response("Please log in.", { status: 401 });
  const card = await db.admitCard.findFirst({
    where: { applicationId: id, status: "READY" },
    include: { application: { select: { number: true } } },
  });
  if (!card) return new Response("Your admit card is not ready yet.", { status: 404 });
  return new Response(await readStored(cardFile(card.id)), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="admit-card-${card.application.number}-v${card.version}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}
