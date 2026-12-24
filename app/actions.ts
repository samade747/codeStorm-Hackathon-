"use server";

import { revalidatePath } from "next/cache";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { after } from "next/server";
import * as account from "@/lib/account";
import { currentUser, endSession, requireOwner, requireUser, startSession, waitingLogin, type SessionUser } from "@/lib/auth";
import { runDaily } from "@/lib/daily";
import { getDb, isDemo, type DB } from "@/lib/db";
import { alertLink, plural, showDate } from "@/lib/format";
import { deliverAlerts, mailOn } from "@/lib/mail";
import { DEMO_ACCOUNTS, DEMO_PASSWORD, isDemoAccount, resetStory } from "@/lib/seed";
import { getLang, LANG_COOKIE } from "@/lib/i18n/server";
import { isLang, type Lang } from "@/lib/i18n/translate";
import { TOUR } from "@/lib/tour";
import { safeNext, withNext } from "@/lib/next";
import * as opd from "@/lib/opd";
import * as offers from "@/lib/offers";
import * as second from "@/lib/second-step";
import * as service from "@/lib/service";

export type FormState = { error?: string; ok?: string };

/** Turns rule violations into a message on the form. Anything else is a real bug and is thrown. */
async function attempt(work: () => Promise<string | void>, user?: SessionUser): Promise<FormState> {
  try {
    const ok = (await service.actingStaff.run(user?.staff?.id ?? null, work)) ?? undefined;
    revalidatePath("/", "layout");
    after(afterwards);
    return { ok };
  } catch (e) {
    if (e instanceof service.UserError) return { error: e.message };
    throw e;
  }
}

/** Sends new alerts by email. It also does the day's reminders, for sites without a timer. */
async function afterwards() {
  const db = await getDb();
  if (!isDemo()) await runDaily(db).catch((e: Error) => console.error("Daily jobs failed:", e.message));
  await deliverAlerts(db);
}

async function as(role: service.Role, work: (db: DB, user: service.User) => Promise<string | void>) {
  const user = await requireUser();
  return attempt(async () => {
    if (user.role !== role) throw new service.UserError("Your account cannot do that.");
    return work(await getDb(), user);
  }, user);
}

/** Checkbox groups become lists; every other field is a single value. */
const fieldsOf = (form: FormData): service.Fields => ({
  ...Object.fromEntries(form), gives: form.getAll("gives"), organs: form.getAll("organs"), days: form.getAll("days"),
});

const idOf = (form: FormData) => {
  const id = Number(form.get("id"));
  if (!Number.isInteger(id) || id < 1 || id > 2 ** 31 - 1) throw new service.UserError("Request not found.");
  return id;
};

// ---------- Accounts ----------

const visitorIp = async () => (await headers()).get("x-forwarded-for")?.split(",")[0].trim().slice(0, 60) ?? "unknown";

export async function registerAction(_: FormState, form: FormData): Promise<FormState> {
  const state = await attempt(async () => {
    const db = await getDb();
    // Generous, because a donation drive can sign up many people from one network.
    await service.limit(db, `signup:${await visitorIp()}`, 60, 60);
    const id = await service.register(db, fieldsOf(form));
    const lang = await getLang();
    await service.setLanguage(db, id, lang);
    await startSession({ userId: id, staffId: null });
    if (mailOn()) after(() => confirmLater(db, { id, lang, email: String(form.get("email")).trim().toLowerCase() }, safeNext(form.get("next"))));
  });
  if (state.error) return state;
  redirect(safeNext(form.get("next")) ?? "/dashboard");
}

export async function loginAction(_: FormState, form: FormData): Promise<FormState> {
  let code = false;
  const state = await attempt(async () => {
    const db = await getDb();
    // Each email has its own limit. This one stops a common password being tried on many emails.
    await service.limit(db, `login-ip:${await visitorIp()}`, 200, 15);
    const who = await service.login(db, form.get("email"), form.get("password"));
    code = await second.needsCode(db, who);
    await startSession(who, code);
  });
  if (state.error) return state;
  const next = safeNext(form.get("next"));
  redirect(code ? withNext("/login/code", next) : next ?? "/dashboard");
}

/** The second login step. */
export async function loginCodeAction(_: FormState, form: FormData): Promise<FormState> {
  const who = await waitingLogin();
  if (!who) redirect("/login");
  const state = await attempt(async () => {
    await second.checkStep(await getDb(), who, form.get("code"));
    await endSession();
    await startSession(who);
  });
  if (state.error) return state;
  redirect(safeNext(form.get("next")) ?? "/dashboard");
}

/** Sets up the second step, turns it on or turns it off. Hospitals, their staff and admins have one. */
export async function secondStepAction(_: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const who = { userId: user.id, staffId: user.staff?.id ?? null };
  return attempt(async () => {
    if (user.role !== "hospital" && user.role !== "admin") throw new service.UserError("Your account cannot do that.");
    if (isDemo() && isDemoAccount(user.staff?.email ?? user.email)) throw new service.UserError("Demo accounts are shared, so their login cannot be changed. Sign up to try this.");
    const db = await getDb();
    if (form.get("do") === "start") return second.startStep(db, who);
    if (form.get("do") === "stop") {
      await second.stopStep(db, who, user.staff?.email ?? user.email, form.get("current_password"));
      return "The second step is off.";
    }
    const codes = await second.confirmStep(db, who, form.get("code"));
    return `The second step is on. Write down these backup codes now, because we never show them again. Each one works once: ${codes.join(", ")}`;
  }, user);
}
export async function resetHospitalStepAction(_: FormState, form: FormData) {
  return as("admin", (db, user) => second.resetHospitalStep(db, user.id, idOf(form)));
}

export async function demoLoginAction(_: FormState, form: FormData): Promise<FormState> {
  const state = await attempt(async () => {
    const account = DEMO_ACCOUNTS.find((a) => a.email === form.get("email"));
    if (!isDemo() || !account) throw new service.UserError("Demo login is off.");
    const db = await getDb();
    await resetStory(db).catch((e: Error) => console.error("Demo story not reset:", e.message));
    await startSession(await service.login(db, account.email, DEMO_PASSWORD));
  });
  if (state.error) return state;
  const to = form.get("to");
  redirect(TOUR.some((t) => t.steps.some(([path]) => path === to)) ? String(to) : "/dashboard");
}

/** Switches the language of the page someone is on, and of the emails they get. */
export async function languageAction(form: FormData) {
  const lang = form.get("lang");
  if (!isLang(lang)) return;
  (await cookies()).set(LANG_COOKIE, lang, { path: "/", maxAge: 365 * 86400, sameSite: "lax" });
  const user = await currentUser();
  if (user && !user.staff) await service.setLanguage(await getDb(), user.id, lang);
  revalidatePath("/", "layout");
}

export async function logoutAction() {
  await endSession();
  redirect("/");
}

async function confirmLater(db: DB, user: { id: number; email: string; lang: Lang }, next?: string) {
  await account.sendConfirmation(db, user, next).catch((e: Error) => console.error("Confirmation email failed:", e.message));
}

export async function resendConfirmationAction(_: FormState, _form: FormData): Promise<FormState> {
  const user = await requireOwner();
  return attempt(async () => {
    if (!mailOn()) throw new service.UserError("Email is not set up on this site yet.");
    if (user.confirmed) return "Your email is already confirmed.";
    await account.sendConfirmation(await getDb(), { ...user, lang: await getLang() });
    return `We sent a link to ${user.email}.`;
  });
}
export async function confirmEmailAction(_: FormState, form: FormData): Promise<FormState> {
  const state = await attempt(async () => account.confirmEmail(await getDb(), form.get("token")));
  if (state.error) return state;
  redirect(withNext("/confirm?done=1", safeNext(form.get("next"))));
}
export async function forgotAction(_: FormState, form: FormData): Promise<FormState> {
  return attempt(async () => {
    if (!mailOn()) throw new service.UserError("Email is not set up on this site yet.");
    const db = await getDb();
    await service.limit(db, `forgot:${await visitorIp()}`, 30, 60);
    // Sent after the reply, so that the timing does not reveal which emails have accounts.
    after(() => account.sendReset(db, form.get("email")).catch((e: Error) => console.error("Reset email not sent:", e.message)));
    return "If that email has an account, a link is on its way.";
  });
}
export async function resetAction(_: FormState, form: FormData): Promise<FormState> {
  const state = await attempt(async () => account.resetPassword(await getDb(), form.get("token"), form.get("password")));
  if (state.error) return state;
  redirect("/login?reset=1");
}

// ---------- Profile ----------

export async function profileAction(_: FormState, form: FormData): Promise<FormState> {
  const user = await requireOwner();
  return attempt(async () => {
    await service.updateProfile(await getDb(), user, fieldsOf(form));
    return "Profile saved.";
  });
}
export async function changeLoginAction(_: FormState, form: FormData): Promise<FormState> {
  const user = await requireOwner();
  return attempt(async () => {
    if (isDemo() && isDemoAccount(user.email))
      throw new service.UserError("Demo accounts are shared, so their login cannot be changed. Sign up to try this.");
    const db = await getDb();
    await service.changeLogin(db, user, fieldsOf(form));
    await startSession({ userId: user.id, staffId: null });
    const email = String(form.get("email")).trim().toLowerCase();
    const lang = await getLang();
    if (mailOn() && email !== user.email) after(() => confirmLater(db, { id: user.id, lang, email }));
    return "Login details saved. Your other devices were logged out.";
  });
}

export async function emailAlertsAction(_: FormState, form: FormData): Promise<FormState> {
  const user = await requireOwner();
  return attempt(async () => {
    await service.setEmailAlerts(await getDb(), user.id, form.get("on") === "1");
  });
}
export async function deleteAccountAction(_: FormState, form: FormData): Promise<FormState> {
  const user = await requireOwner();
  const state = await attempt(async () => {
    if (isDemo() && isDemoAccount(user.email)) throw new service.UserError("Demo accounts are shared, so they cannot be deleted.");
    await account.deleteAccount(await getDb(), user, fieldsOf(form));
  });
  if (state.error) return state;
  await endSession();
  redirect("/");
}

// ---------- Donors ----------

export async function acceptAction(_: FormState, form: FormData) {
  return as("donor", (db, user) => service.acceptRequest(db, user.id, idOf(form), fieldsOf(form)));
}
export async function changeVisitAction(_: FormState, form: FormData) {
  return as("donor", async (db, user) => {
    await service.changeVisit(db, user.id, idOf(form), fieldsOf(form));
    return "Saved. The hospital can see the new time.";
  });
}
export async function withdrawAction(_: FormState, form: FormData) {
  return as("donor", (db, user) => service.withdrawPledge(db, user.id, idOf(form)));
}
export async function availabilityAction(_: FormState, form: FormData) {
  return as("donor", async (db, user) => {
    await service.setAvailable(db, user.id, form.get("available") === "1");
  });
}
export async function organCardAction(_: FormState, form: FormData) {
  return as("donor", async (db, user) => {
    if (form.get("remove")) {
      await service.removeOrganCard(db, user.id);
      return "Your card was removed.";
    }
    await service.saveOrganCard(db, user.id, fieldsOf(form));
    return "Your card is saved.";
  });
}

export async function addOfferAction(_: FormState, form: FormData) {
  return as("donor", async (db, user) => {
    await offers.addOffer(db, user.id, fieldsOf(form));
    return "Added. Hospitals can see it now.";
  });
}
/** For the donor's own list, or for the admin on the public list. */
export async function removeOfferAction(_: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  return attempt(async () => offers.removeOffer(await getDb(), user, idOf(form)));
}

// ---------- Requests ----------

export async function createRequestAction(_: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  let id = 0;
  const state = await attempt(async () => {
    if (user.role === "admin") throw new service.UserError("Admin accounts cannot make requests.");
    id = await service.createRequest(await getDb(), user, fieldsOf(form));
  }, user);
  if (state.error) return state;
  redirect(`/requests/${id}`);
}
export async function closeRequestAction(_: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  return attempt(async () => service.closeRequest(await getDb(), user.id, idOf(form)), user);
}

// ---------- Hospitals ----------

export async function verifyRequestAction(_: FormState, form: FormData) {
  return as("hospital", async (db, user) => {
    const n = await service.verifyRequest(db, user.id, idOf(form));
    return n ? `Confirmed. ${plural(n, "donor")} alerted.` : "Confirmed.";
  });
}
export async function rejectRequestAction(_: FormState, form: FormData) {
  return as("hospital", (db, user) => service.rejectRequest(db, user.id, idOf(form), form.get("reason")));
}
export async function alertMoreAction(_: FormState, form: FormData) {
  return as("hospital", async (db, user) => {
    const n = await service.alertMore(db, user.id, idOf(form));
    return `${plural(n, "more donor")} alerted.`;
  });
}
export async function askDonorAction(_: FormState, form: FormData) {
  return as("hospital", async (db, user) => {
    await offers.askDonor(db, user.id, idOf(form), Number(form.get("offer")) || 0);
    return "Asked. You get an alert when they answer.";
  });
}
export async function checkInAction(_: FormState, form: FormData) {
  return as("hospital", async (db, user) => {
    const donated = form.get("outcome") === "donated";
    const name = await service.checkInDonor(db, user.id, form.get("code"), donated ? "donated" : "deferred", form.get("received") ?? undefined);
    return donated ? `Donation from ${name} recorded.` : `Recorded that ${name} could not donate today.`;
  });
}
export async function openOrganCardAction(_: FormState, form: FormData) {
  return as("hospital", async (db, user) => {
    const c = await service.openOrganCard(db, user, form.get("code"));
    return `${c.name} wishes to donate: ${c.organs.join(", ")}. Call the family first: ${c.kin_name}, ${c.kin_phone}.`;
  });
}
export async function stockAction(_: FormState, form: FormData) {
  return as("hospital", async (db, user) => {
    await service.setStock(db, user.id, form.get("blood_group"), form.get("units"));
    return "Saved";
  });
}
export async function issueStockAction(_: FormState, form: FormData) {
  return as("hospital", (db, user) =>
    service.issueStock(db, user.id, idOf(form), form.get("blood_group"), form.get("units")));
}

// ---------- Hospital staff ----------

async function asOwner(work: (db: DB, hospitalId: number) => Promise<string | void>) {
  await requireOwner();
  return as("hospital", (db, user) => work(db, user.id));
}
export async function addStaffAction(_: FormState, form: FormData) {
  return asOwner(async (db, id) => `${await service.addStaff(db, id, fieldsOf(form))} can log in now. Give them their email and password in person.`);
}
export async function removeStaffAction(_: FormState, form: FormData) {
  return asOwner((db, id) => {
    if (isDemo()) throw new service.UserError("Demo accounts are shared, so staff cannot be removed.");
    return service.removeStaff(db, id, idOf(form));
  });
}
export async function staffPasswordAction(_: FormState, form: FormData) {
  return asOwner(async (db, id) => {
    if (isDemo()) throw new service.UserError("Demo accounts are shared, so their login cannot be changed.");
    await service.setStaffPassword(db, id, idOf(form), form.get("password"));
    return "New password saved. They were logged out.";
  });
}
export async function ownStaffPasswordAction(_: FormState, form: FormData): Promise<FormState> {
  const { id, staff } = await requireUser();
  return attempt(async () => {
    if (!staff) throw new service.UserError("Your account cannot do that.");
    if (isDemo() && isDemoAccount(staff.email)) throw new service.UserError("Demo accounts are shared, so their login cannot be changed.");
    await service.changeOwnStaffPassword(await getDb(), staff, fieldsOf(form));
    await startSession({ userId: id, staffId: staff.id });
    return "Password saved. Your other devices were logged out.";
  });
}

// ---------- Outpatient departments ----------

export async function saveOpdAction(_: FormState, form: FormData) {
  return as("hospital", async (db, user) => {
    await opd.saveOpd(db, user.id, fieldsOf(form), form.get("id") ? idOf(form) : undefined);
    return "Saved. Patients can see it now.";
  });
}
export async function removeOpdAction(_: FormState, form: FormData) {
  return as("hospital", (db, user) => opd.removeOpd(db, user.id, idOf(form)));
}
export async function closeDayAction(_: FormState, form: FormData) {
  return as("hospital", async (db, user) => `The day is cancelled. ${plural(await opd.closeDay(db, user.id, idOf(form), form.get("day")), "booking")} cancelled.`);
}
export async function reopenDayAction(_: FormState, form: FormData) {
  return as("hospital", (db, user) => opd.reopenDay(db, user.id, idOf(form), form.get("day")));
}
export async function walkInAction(_: FormState, form: FormData) {
  return as("hospital", async (db, user) => `Added. Give the patient token ${await opd.addWalkIn(db, user.id, idOf(form), fieldsOf(form))}.`);
}
export async function callNextAction(_: FormState, form: FormData) {
  return as("hospital", async (db, user) => {
    const token = await opd.callNext(db, user.id, idOf(form), Number(form.get("in_room")));
    return token ? `Token ${token} called.` : "Nobody is waiting.";
  });
}
export async function setPlaceAction(_: FormState, form: FormData) {
  return as("hospital", async (db, user) => {
    const to = form.get("to");
    if (to !== "seen" && to !== "missed" && to !== "booked") throw new service.UserError("Choose what happened.");
    await opd.setPlace(db, user.id, idOf(form), to);
  });
}
/** Someone else may have taken the place, so the page behind the error must show what is left. */
function withFreshTimes(state: FormState): FormState {
  revalidatePath("/", "layout");
  return state;
}
export async function bookAction(_: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const state = await attempt(async () => { await opd.book(await getDb(), user, idOf(form), fieldsOf(form)); });
  if (state.error) return withFreshTimes(state);
  redirect("/dashboard/appointments");
}
export async function moveBookingAction(_: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const state = await attempt(async () => opd.moveBooking(await getDb(), user.id, idOf(form), fieldsOf(form)));
  if (state.error) return withFreshTimes(state);
  redirect("/dashboard/appointments");
}
export async function bookForPatientAction(_: FormState, form: FormData) {
  return as("hospital", async (db, user) => {
    const b = await opd.bookForPatient(db, user.id, idOf(form), fieldsOf(form));
    return `Booked for ${showDate(b.day)}${b.time ? ` at ${b.time}` : ""}. Token ${b.token}.`;
  });
}
export async function cancelForPatientAction(_: FormState, form: FormData) {
  return as("hospital", (db, user) => opd.cancelForPatient(db, user.id, idOf(form)));
}
export async function cancelBookingAction(_: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  return attempt(async () => opd.cancelBooking(await getDb(), user.id, idOf(form)));
}

// ---------- Admin and notifications ----------

export async function reviewHospitalAction(_: FormState, form: FormData) {
  return as("admin", (db, user) => service.reviewHospital(db, user.id, idOf(form), form.get("decision") === "approve"));
}
/** Opens an alert and marks it as read. */
export async function openAlertAction(id: number) {
  const user = await requireUser();
  const [n] = await (await getDb()).query<{ request_id: number | null; kind: string }>(
    `update notifications set read = true where id = $1 and user_id = $2 returning request_id, kind`, [Number(id) || 0, user.id]);
  revalidatePath("/", "layout");
  redirect(n ? alertLink(n) : "/notifications");
}
export async function markReadAction(_: FormState, _form: FormData): Promise<FormState> {
  const user = await requireUser();
  return attempt(async () => {
    await (await getDb()).query(`update notifications set read = true where user_id = $1`, [user.id]);
  });
}
