"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { endSession, requireUser, startSession } from "@/lib/auth";
import { getDb, isDemo, type DB } from "@/lib/db";
import { plural } from "@/lib/format";
import { DEMO_ACCOUNTS, DEMO_PASSWORD, isDemoAccount } from "@/lib/seed";
import * as service from "@/lib/service";

export type FormState = { error?: string; ok?: string };

/** Turns rule violations into a message on the form. Anything else is a real bug and is thrown. */
async function attempt(work: () => Promise<string | void>): Promise<FormState> {
  try {
    const ok = (await work()) ?? undefined;
    revalidatePath("/", "layout");
    return { ok };
  } catch (e) {
    if (e instanceof service.UserError) return { error: e.message };
    throw e;
  }
}

async function as(role: service.Role, work: (db: DB, user: service.User) => Promise<string | void>) {
  const user = await requireUser();
  return attempt(async () => {
    if (user.role !== role) throw new service.UserError("Your account cannot do that.");
    return work(await getDb(), user);
  });
}

/** Checkbox groups become lists; every other field is a single value. */
const fieldsOf = (form: FormData): service.Fields => ({
  ...Object.fromEntries(form), gives: form.getAll("gives"), organs: form.getAll("organs"),
});

const idOf = (form: FormData) => {
  const id = Number(form.get("id"));
  if (!Number.isInteger(id) || id < 1 || id > 2 ** 31 - 1) throw new service.UserError("Request not found.");
  return id;
};

// ---------- Accounts ----------

export async function registerAction(_: FormState, form: FormData): Promise<FormState> {
  const state = await attempt(async () => {
    await startSession(await service.register(await getDb(), fieldsOf(form)));
  });
  if (state.error) return state;
  redirect("/dashboard");
}

export async function loginAction(_: FormState, form: FormData): Promise<FormState> {
  const state = await attempt(async () => {
    await startSession(await service.login(await getDb(), form.get("email"), form.get("password")));
  });
  if (state.error) return state;
  redirect("/dashboard");
}

export async function demoLoginAction(_: FormState, form: FormData): Promise<FormState> {
  const state = await attempt(async () => {
    const account = DEMO_ACCOUNTS.find((a) => a.email === form.get("email"));
    if (!isDemo() || !account) throw new service.UserError("Demo login is off.");
    await startSession(await service.login(await getDb(), account.email, DEMO_PASSWORD));
  });
  if (state.error) return state;
  redirect("/dashboard");
}

export async function logoutAction() {
  await endSession();
  redirect("/");
}

// ---------- Profile ----------

export async function profileAction(_: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  return attempt(async () => {
    await service.updateProfile(await getDb(), user, fieldsOf(form));
    return "Profile saved.";
  });
}
export async function changeLoginAction(_: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  return attempt(async () => {
    if (isDemo() && isDemoAccount(user.email))
      throw new service.UserError("Demo accounts are shared, so their login cannot be changed. Sign up to try this.");
    await service.changeLogin(await getDb(), user, fieldsOf(form));
    await startSession(user.id);
    return "Login details saved. Your other devices were logged out.";
  });
}

// ---------- Donors ----------

export async function acceptAction(_: FormState, form: FormData) {
  return as("donor", (db, user) => service.acceptRequest(db, user.id, idOf(form), fieldsOf(form)));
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

// ---------- Requests ----------

export async function createRequestAction(_: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  let id = 0;
  const state = await attempt(async () => {
    if (user.role === "admin") throw new service.UserError("Admin accounts cannot make requests.");
    id = await service.createRequest(await getDb(), user, fieldsOf(form));
  });
  if (state.error) return state;
  redirect(`/requests/${id}`);
}
export async function closeRequestAction(_: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  return attempt(async () => service.closeRequest(await getDb(), user.id, idOf(form)));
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

// ---------- Admin and notifications ----------

export async function reviewHospitalAction(_: FormState, form: FormData) {
  return as("admin", (db) => service.reviewHospital(db, idOf(form), form.get("decision") === "approve"));
}
export async function markReadAction(_: FormState, _form: FormData): Promise<FormState> {
  const user = await requireUser();
  return attempt(async () => {
    await (await getDb()).query(`update notifications set read = true where user_id = $1`, [user.id]);
  });
}
