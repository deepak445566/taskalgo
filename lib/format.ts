const IST = "Asia/Kolkata";

export const rupees = (paise: number) => `₹${(paise / 100).toLocaleString("en-IN")}`;

export const dateTime = (date: Date) =>
  date.toLocaleString("en-IN", { timeZone: IST, dateStyle: "medium", timeStyle: "short" }) + " IST";

/** The day in India, for example "9 Jan 2027". */
export const day = (date: Date) => date.toLocaleDateString("en-IN", { timeZone: IST, dateStyle: "medium" });

/** For a date of birth, which has no time and no time zone. */
export const dateOnly = (date: Date) =>
  date.toLocaleDateString("en-IN", { timeZone: "UTC", dateStyle: "medium" });

/** Raw marks are stored in quarter marks. */
export const rawMarks = (quarters: number) => (quarters / 4).toFixed(2);

/** Final marks are stored in hundredths. */
export const finalMarks = (hundredths: number) => (hundredths / 100).toFixed(2);

/** "2026-12-20T10:00" typed in a form means Indian time. */
export function parseIst(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
  const date = new Date(`${value}:00+05:30`);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** "*" means dropped; "AC" means A or C is right. */
export const shownKey = (key: string) => (key === "*" ? "dropped" : key.split("").join(" or "));
