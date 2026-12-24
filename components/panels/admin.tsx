import { getSay } from "@/lib/i18n/server";
import { resetHospitalStepAction, reviewHospitalAction } from "@/app/actions";
import { ActionForm } from "@/components/ActionForm";
import { todayAtLatest } from "@/lib/blood";
import { getDb } from "@/lib/db";
import { plural, ROLE, showDate } from "@/lib/format";
import { KIND, type Kind } from "@/lib/kinds";
import { mailOn } from "@/lib/mail";
import { countryName, FACILITY, type Facility } from "@/lib/places";
import { activityOf } from "@/lib/queries";
import type { Role } from "@/lib/service";
import { ActivityRows, Tiles } from "./shared";

type Hospital = { id: number; name: string; country: string; city: string; phone: string; address: string; license_no: string; status: string; type: Facility; email: string; confirmed: boolean; second_step: boolean };

const hospitalList = async () => (await getDb()).query<Hospital>(
  `select u.id, u.name, u.country, u.city, u.phone, h.address, h.license_no, h.status, h.type, u.email, u.email_confirmed_at is not null confirmed,
     exists (select 1 from second_steps s where s.user_id = u.id and s.staff_id is null and s.active) second_step
   from hospitals h join users u on u.id = h.user_id order by (h.status = 'pending') desc, u.name`);

const HospitalRows = async ({ items }: { items: Hospital[] }) => {
  const tr = await getSay();
  return tr(<ul className="rows">
    {items.map((h) => (
      <li key={h.id}>
        <span className="grow"><strong>{h.name}</strong><small>{FACILITY[h.type]}. {h.address}, {h.city}, {countryName(h.country)}. Licence {h.license_no}. {h.phone}, {h.email}{mailOn() && !h.confirmed && " (email not confirmed)"}</small></span>
        {h.status === "pending" ? (
          <ActionForm action={reviewHospitalAction} className="row">
            <input type="hidden" name="id" value={h.id} />
            <button className="btn btn-small" name="decision" value="approve">Approve</button>
            <button className="btn btn-ghost btn-small" name="decision" value="reject">Reject</button>
          </ActionForm>
        ) : (
          <ActionForm action={reviewHospitalAction} className="row" confirm={h.status === "verified" ? `Suspend ${h.name}? Its requests will be hidden.` : undefined}>
            <input type="hidden" name="id" value={h.id} />
            <span className="tag">{h.status === "verified" ? "Verified" : "Not verified"}</span>
            <button className="btn btn-ghost btn-small" name="decision" value={h.status === "verified" ? "reject" : "approve"}>{h.status === "verified" ? "Suspend" : "Approve"}</button>
          </ActionForm>
        )}
        {h.second_step && (
          <ActionForm action={resetHospitalStepAction} confirm={`Turn off the second login step of ${h.name}? Call them on their official number first.`}>
            <input type="hidden" name="id" value={h.id} />
            <button className="link">Lost their phone</button>
          </ActionForm>
        )}
      </li>
    ))}
  </ul>);
};

export async function AdminHome() {
  const tr = await getSay();
  const db = await getDb();
  const [n] = await db.query<{ hospitals: number; donors: number; donated: number }>(
    `select (select count(*) from hospitals where status = 'verified')::int hospitals,
            (select count(*) from donors)::int donors,
            (select count(*) from pledges where status = 'donated')::int donated`);
  const needs = await db.query<{ kind: Kind; n: number; critical: number }>(
    `select r.kind, count(*)::int n, (count(*) filter (where r.urgency = 'critical'))::int critical
     from requests r join hospitals h on h.user_id = r.hospital_id and h.status = 'verified'
     where r.status = 'open' and r.kind <> 'organ' and r.needed_by >= $1 group by r.kind order by n desc, r.kind`, [todayAtLatest()]);
  const waiting = (await hospitalList()).filter((h) => h.status === "pending");
  return tr(
    <>
      <h1>Overview</h1>
      <Tiles items={[
        { label: "Hospitals to check", value: waiting.length, href: "/dashboard/hospitals", alarm: waiting.length > 0 },
        { label: "Verified hospitals", value: n.hospitals, href: "/dashboard/hospitals" },
        { label: "Donors", value: n.donors, href: "/dashboard/accounts" },
        { label: "Donations recorded", value: n.donated, href: "/dashboard/activity" },
      ]} />
      <section>
        <h2>Hospitals to check</h2>
        {waiting.length ? <HospitalRows items={waiting} /> : <p className="empty">No hospital is waiting for your approval.</p>}
      </section>
      <section>
        <h2>Needed now</h2>
        {needs.length ? (
          <ul className="rows">{needs.map((k) => (
            <li key={k.kind}>
              <strong className="grow">{KIND[k.kind].title}</strong>
              {k.critical > 0 && <span className="urgency critical">{k.critical} critical</span>}
              <span className="num">{plural(k.n, "open request")}</span>
            </li>
          ))}</ul>
        ) : <p className="empty">No request is open.</p>}
      </section>
    </>
  );
}

export async function AdminHospitals() {
  const tr = await getSay();
  const hospitals = await hospitalList();
  return tr(
    <section>
      <div className="between"><h1>Hospitals</h1><a href="/export/hospitals" className="btn btn-ghost" download>Download as a spreadsheet</a></div>
      <p className="lead">Check each licence with the health authority before you approve it.</p>
      {hospitals.length ? <HospitalRows items={hospitals} /> : <p className="empty">No hospital has signed up yet. New ones wait here for your approval.</p>}
    </section>
  );
}

/** Donors and families are shown by number, because an admin does not need to know who they are. */
export async function AdminAccounts() {
  const tr = await getSay();
  const db = await getDb();
  const totals = await db.query<{ role: Role; n: number }>(`select role, count(*)::int n from users where password_hash <> '' group by role order by role`);
  const accounts = await db.query<{ id: number; role: Role; country: string; city: string; joined: string; confirmed: boolean }>(
    `select id, role, country, city, (created_at at time zone 'UTC')::date joined, email_confirmed_at is not null confirmed
     from users where password_hash <> '' and role <> 'admin' order by id desc limit 100`);
  return tr(
    <section>
      <h1>Accounts</h1>
      <p className="lead">{totals.map((t) => `${ROLE[t.role]}: ${t.n}`).join(". ")}.</p>
      {accounts.length ? (
        <ul className="rows">{accounts.map((a) => (
          <li key={a.id}>
            <span className="grow"><strong>Account {a.id}</strong><small>{a.city}, {countryName(a.country)}. Joined {showDate(a.joined)}.{mailOn() && !a.confirmed && " Email not confirmed."}</small></span>
            <span>{ROLE[a.role]}</span>
          </li>
        ))}</ul>
      ) : <p className="empty">Nobody has signed up yet.</p>}
      <p className="muted">The newest 100 accounts, by number to protect people&apos;s privacy.</p>
    </section>
  );
}

export async function AdminActivity() {
  const tr = await getSay();
  const items = await activityOf(null);
  return tr(
    <section>
      <div className="between"><h1>Recent activity</h1><a href="/export/activity" className="btn btn-ghost" download>Download as a spreadsheet</a></div>
      {items.length ? <ActivityRows items={items} everywhere /> : <p className="empty">Confirmations, donations and stock changes appear here.</p>}
    </section>
  );
}
