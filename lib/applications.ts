import { UserError } from "./config";
import { db, isUniqueViolation } from "./db";
import { savePhoto } from "./files";
import { issueCards } from "./cards";
import { PRIORITY } from "./jobs";
import { notify } from "./notify";
import { checkPassword, hashPassword, newApplicationNumber } from "./security";

export type ApplicationForm = {
  name: string;
  dob: string;
  mobile: string;
  idNumber: string;
  password: string;
  districtPrefs: number[];
  needsGroundFloor: boolean;
  needsScribe: boolean;
  waiverReason: string;
  photo: Uint8Array;
};

function validate(form: ApplicationForm, now: Date) {
  // The admit card PDF uses a built-in font that only has English letters.
  if (!/^[A-Za-z][A-Za-z .'-]{1,59}$/.test(form.name)) throw new UserError("Write your name in English letters, as on your ID.");
  const dob = new Date(`${form.dob}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(form.dob) || Number.isNaN(dob.getTime())) throw new UserError("Enter your date of birth.");
  const age = (now.getTime() - dob.getTime()) / (365.25 * 24 * 3600 * 1000);
  if (age < 18 || age > 100) throw new UserError("You must be at least 18 years old to apply.");
  if (!/^[6-9]\d{9}$/.test(form.mobile)) throw new UserError("Enter a 10-digit mobile number.");
  if (!/^[A-Z0-9]{6,20}$/.test(form.idNumber)) throw new UserError("Enter your ID number: 6 to 20 letters and digits.");
  if (form.password.length < 8 || form.password.length > 100) throw new UserError("The password needs at least 8 characters.");
  if (form.districtPrefs.length !== 3 || new Set(form.districtPrefs).size !== 3) {
    throw new UserError("Choose three different districts.");
  }
  return dob;
}

export async function createApplication(form: ApplicationForm, now = new Date()) {
  const dob = validate(form, now);
  const exam = await db.exam.findUniqueOrThrow({ where: { id: 1 } });
  if (!exam.applicationsOpen) throw new UserError("Applications are closed.");
  if ((await db.district.count({ where: { id: { in: form.districtPrefs } } })) !== 3) {
    throw new UserError("Choose three different districts.");
  }
  if (await db.application.findUnique({ where: { idNumber: form.idNumber } })) {
    throw new UserError("An application with this ID number already exists. Please log in.");
  }
  const photoKey = await savePhoto(form.photo);
  const passwordHash = await hashPassword(form.password);
  const waiverReason = form.waiverReason.trim().slice(0, 200);
  try {
    return await db.application.create({
      data: {
        number: newApplicationNumber(),
        name: form.name.trim(),
        dob,
        mobile: form.mobile,
        idNumber: form.idNumber,
        passwordHash,
        photoKey,
        districtPrefs: form.districtPrefs,
        needsGroundFloor: form.needsGroundFloor,
        needsScribe: form.needsScribe,
        waiverReason: waiverReason || null,
        status: waiverReason ? "WAIVER_REVIEW" : "PENDING_PAYMENT",
        appliedAt: now,
      },
    });
  } catch (error) {
    // Two submits at the same moment: the database lets only one through.
    if (isUniqueViolation(error)) throw new UserError("An application with this ID number already exists. Please log in.");
    throw error;
  }
}

const WRONG_LOGIN = "Wrong application number or password.";
const MAX_TRIES = 5;
const LOCK_MINUTES = 15;

export async function loginCandidate(number: string, password: string, now = new Date()) {
  const application = await db.application.findUnique({ where: { number: number.trim().toUpperCase() } });
  if (!application) throw new UserError(WRONG_LOGIN);
  if (application.lockedUntil && application.lockedUntil > now) {
    throw new UserError(`Too many wrong passwords. Try again after ${LOCK_MINUTES} minutes.`);
  }
  if (!(await checkPassword(password, application.passwordHash))) {
    const { failedLogins } = await db.application.update({
      where: { id: application.id },
      data: { failedLogins: { increment: 1 } },
    });
    if (failedLogins >= MAX_TRIES) {
      await db.application.update({
        where: { id: application.id },
        data: { failedLogins: 0, lockedUntil: new Date(now.getTime() + LOCK_MINUTES * 60_000) },
      });
    }
    throw new UserError(WRONG_LOGIN);
  }
  await db.application.update({ where: { id: application.id }, data: { failedLogins: 0, lockedUntil: null } });
  return application;
}

export async function decideWaiver(applicationId: string, approve: boolean) {
  await db.$transaction(async (tx) => {
    const { count } = await tx.application.updateMany({
      where: { id: applicationId, status: "WAIVER_REVIEW" },
      data: approve ? { status: "CONFIRMED", feeWaived: true } : { status: "PENDING_PAYMENT" },
    });
    if (count === 0) throw new UserError("This waiver was already decided.");
    await notify(
      tx,
      [applicationId],
      "waiver",
      approve
        ? "ParikshaHub: your fee waiver is approved and your application is confirmed."
        : "ParikshaHub: your fee waiver was not approved. Please log in and pay the fee of Rs 500.",
    );
  });
}

/** A new photo replaces an admit card that was already made, ahead of any bulk run. */
export async function updatePhoto(applicationId: string, photo: Uint8Array) {
  const photoKey = await savePhoto(photo);
  await db.$transaction(async (tx) => {
    await tx.application.update({ where: { id: applicationId }, data: { photoKey } });
    const hasCard = await tx.admitCard.count({ where: { applicationId } });
    if (hasCard) await issueCards(tx, [applicationId], "Photo was updated", PRIORITY.urgent);
  });
}
