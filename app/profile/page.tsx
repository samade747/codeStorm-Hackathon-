import { ActionForm } from "@/components/ActionForm";
import { DonorFields } from "@/components/DonorFields";
import { Field, Select } from "@/components/fields";
import { GroupMark } from "@/components/Label";
import { requireUser } from "@/lib/auth";
import { today } from "@/lib/blood";
import { getDb } from "@/lib/db";
import { plural, showDate } from "@/lib/format";
import { countryName, countryOptions, currencyOptions } from "@/lib/places";
import type { Donor, Role } from "@/lib/service";
import { changeLoginAction, logoutAction, profileAction } from "../actions";

export const metadata = { title: "Your profile" };

const ROLE: Record<Role, string> = { donor: "Donor", requester: "Patient or family", hospital: "Hospital", admin: "Admin" };
const CHECKED = { pending: "Waiting for approval", verified: "Verified", rejected: "Not verified" };

type Summary = { joined: string; donations: number; requests: number };
type Hospital = { address: string; license_no: string; currency: string; status: keyof typeof CHECKED };

export default async function Profile() {
  const user = await requireUser();
  const db = await getDb();
  const [s] = await db.query<Summary>(
    `select (u.created_at at time zone 'UTC')::date joined,
            (select count(*) from pledges p where p.donor_id = u.id and p.status = 'donated')::int donations,
            (select count(*) from requests r where r.requester_id = u.id)::int requests
     from users u where u.id = $1`, [user.id]);
  const donor = user.role === "donor"
    ? (await db.query<Donor>(`select * from donors where user_id = $1`, [user.id]))[0] : undefined;
  const hospital = user.role === "hospital"
    ? (await db.query<Hospital>(`select * from hospitals where user_id = $1`, [user.id]))[0] : undefined;

  const facts = [
    ROLE[user.role],
    user.role !== "admin" && `${user.city}, ${countryName(user.country)}`,
    `Joined ${showDate(s.joined)}`,
    donor && plural(s.donations, "donation"),
    user.role !== "admin" && plural(s.requests, "request"),
  ].filter(Boolean);

  return (
    <div className="medium">
      <header className="person">
        {donor?.blood_group && <GroupMark group={donor.blood_group} size="sm" />}
        <div>
          <h1>{user.name}</h1>
          <p className="muted">{facts.join(" · ")}</p>
        </div>
      </header>

      <section className="panel">
        <h2>Your details</h2>
        {hospital && (
          <p className="muted">{CHECKED[hospital.status]}. Licence {hospital.license_no}. Your name, city and licence were given for approval, so they cannot be changed here.</p>
        )}
        <ActionForm action={profileAction} className="stack">
          <div className="grid2">
            {!hospital && <Field label="Full name" name="name" autoComplete="name" defaultValue={user.name} />}
            <Field label="Phone" name="phone" type="tel" autoComplete="tel" defaultValue={user.phone} hint="Include the country code" />
            {(donor || user.role === "requester") && (
              <>
                <Select label="Country" name="country" options={countryOptions()} defaultValue={user.country} />
                <Field label="City" name="city" autoComplete="address-level2" defaultValue={user.city} hint={donor && "Donors are matched within a city"} />
              </>
            )}
            {hospital && (
              <>
                <Field label="Address" name="address" defaultValue={hospital.address} />
                <Select label="Currency" name="currency" options={currencyOptions()} defaultValue={hospital.currency} hint="Used for new money requests" />
              </>
            )}
          </div>
          {donor && <DonorFields today={today()} donor={donor} />}
          <button className="btn">Save profile</button>
        </ActionForm>
      </section>

      <section className="panel">
        <h2>Email and password</h2>
        <ActionForm action={changeLoginAction} className="stack">
          <div className="grid2">
            <Field label="Email" name="email" type="email" autoComplete="email" defaultValue={user.email} />
            <Field label="New password" name="new_password" type="password" minLength={8} autoComplete="new-password" required={false} hint="Leave empty to keep the one you have" />
            <Field label="Current password" name="current_password" type="password" autoComplete="current-password" hint="Needed to save either change" />
          </div>
          <button className="btn btn-ghost">Save login details</button>
        </ActionForm>
      </section>

      <form action={logoutAction}><button className="btn btn-ghost">Log out</button></form>
    </div>
  );
}
