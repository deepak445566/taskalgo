import { db } from "@/lib/db";
import { readStored } from "@/lib/files";
import { candidateId } from "@/lib/session";

/** A candidate's own photo. There is no way to ask for someone else's. */
export async function GET() {
  const id = await candidateId();
  const me = id ? await db.application.findUnique({ where: { id }, select: { photoKey: true } }) : null;
  if (!me) return new Response("Please log in.", { status: 401 });
  return new Response(await readStored(me.photoKey), {
    headers: {
      "Content-Type": me.photoKey.endsWith(".png") ? "image/png" : "image/jpeg",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
