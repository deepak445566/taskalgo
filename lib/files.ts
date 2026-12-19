/** Photos and admit cards. They are kept in the database, so every server sees the same files. */
import { randomUUID } from "node:crypto";
import { MAX_PHOTO_BYTES, UserError } from "./config";
import { db } from "./db";

export async function saveFile(key: string, bytes: Uint8Array) {
  const data = new Uint8Array(bytes);
  await db.storedFile.upsert({ where: { key }, create: { key, data }, update: { data } });
}

export const readStored = async (key: string) => (await db.storedFile.findUniqueOrThrow({ where: { key } })).data;

/** Looks at the bytes, not at the file name the browser sent. */
export function photoType(data: Uint8Array): "png" | "jpg" | null {
  const starts = (...bytes: number[]) => bytes.every((b, i) => data[i] === b);
  if (starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "png";
  if (starts(0xff, 0xd8, 0xff)) return "jpg";
  return null;
}

export async function savePhoto(data: Uint8Array) {
  if (data.length === 0) throw new UserError("Please choose a photo.");
  if (data.length > MAX_PHOTO_BYTES) throw new UserError("The photo must be smaller than 2 MB.");
  const type = photoType(data);
  if (!type) throw new UserError("The photo must be a JPG or PNG image.");
  const key = `photos/${randomUUID()}.${type}`;
  await saveFile(key, data);
  return key;
}
