/** A fake SMS and WhatsApp company. SMS silently loses about 2% of messages. */
import type { Channel } from "@/generated/prisma/client";
import { db } from "./db";
import { sha256 } from "./security";

const lostInNetwork = (channel: Channel, id: string) =>
  channel === "SMS" && parseInt(sha256(id).slice(0, 8), 16) % 100 < 2;

/** Says "accepted" even when the message will be lost. The same id is never sent twice. */
export async function vendorSend(message: { id: string; channel: Channel; mobile: string; body: string }) {
  await db.vendorMessage.createMany({
    data: [{ ...message, delivered: !lostInNetwork(message.channel, message.id) }],
    skipDuplicates: true,
  });
}

export async function vendorWasDelivered(id: string) {
  return (await db.vendorMessage.findUnique({ where: { id } }))?.delivered ?? false;
}
