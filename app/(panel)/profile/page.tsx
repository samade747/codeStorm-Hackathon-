import { getSay, titled } from "@/lib/i18n/server";
import Link from "next/link";
import type { ReactNode } from "react";
import { renderSVG } from "uqr";
import { ActionForm } from "@/components/ActionForm";
import { DonorFields } from "@/components/DonorFields";
import { Field, Select } from "@/components/fields";
import { OfferForm } from "@/components/OfferForm";
import { GivenRows, OfferRows, ReceivedRows } from "@/components/Profile";
import { SecondStep } from "@/components/SecondStep";
import { GroupMark } from "@/components/Label";
import { requireUser } from "@/lib/auth";
import { today } from "@/lib/blood";
import { getDb } from "@/lib/db";
import { plural, ROLE, showDate } from "@/lib/format";
import { mailOn } from "@/lib/mail";
import { countryName, countryOptions, currencyOptions, zoneOptions } from "@/lib/places";
import { givenBy, offersOf, receivedBy } from "@/lib/offers";
import { stepState } from "@/lib/second-step";
import { appLink } from "@/lib/totp";
import type { Donor } from "@/lib/service";
import { changeLoginAction, deleteAccountAction, emailAlertsAction, profileAction, ownStaffPasswordAction, resendConfirmationAction } from "@/app/actions";

export const generateMetadata = titled("Your profile");

const qrOf = (secret: string, email: string) => `data:image/svg+xml;base64,${Buffer.from(renderSVG(appLink(secret, email))).toString("base64")}`;

const CHECKED = { pending: "Waiting for approval", verified: "Verified", rejected: "Not verified" };

type Summary = { joined: string; donations: number; requests: number };
type Hospital = { address: string; license_no: string; currency: string; time_zone: string; status: keyof typeof CHECKED };

export default async function Profile() {
  const tr = await getSay();
  const user = await requireUser();
  const db = await getDb();
  const step = user.role === "hospital" || user.role === "admin" ? await stepState(db, { userId: user.id, staffId: user.staff?.id ?? null }) : undefined;
  const second = step && <SecondStep {...step} qr={step.secret && qrOf(step.secret, user.staff?.email ?? user.email)} />;
  if (user.staff) return tr(<StaffProfile staff={user.staff} hospital={user.name}>{second}</StaffProfile>);
  const [s] = await db.query<Summary>(
    `select (u.created_at at time zone 'UTC')::date joined,
            (select count(*) from pledges p where p.donor_id = u.id and p.status = 'donated')::int donations,
            (select count(*) from requests r where r.requester_id = u.id)::int requests
     from users u where u.id = $1`, [user.id]);
  const donor = user.role === "donor"
    ? (await db.query<Donor>(`select * from donors where user_id = $1`, [user.id]))[0] : undefined;
  const hospital = user.role === "hospital"
    ? (await db.query<Hospital>(`select * from hospitals where user_id = $1`, [user.id]))[0] : undefined;

  const [offers, given, received] = await Promise.all([
    donor ? offersOf(db, user.id) : [], donor ? givenBy(db, user.id) : [], donor || user.role === "requester" ? receivedBy(db, user.id) : []]);

  const facts = [
    ROLE[user.role],
    user.role !== "admin" && `${user.city}, ${countryName(user.country)}`,
    `Joined ${showDate(s.joined)}`,
    donor && plural(s.donations, "donation"),
    user.role !== "admin" && plural(s.requests, "request"),
  ].filter(Boolean);

  return tr(
    <div className="medium">
      <header className="person">
        {donor?.blood_group && <GroupMark group={donor.blood_group} size="sm" />}
        <div>
          <h1>{user.name}</h1>
          <p className="muted">{facts.join(" · ")}</p>
        </div>
      </header>

      {donor && (
        <section id="available">
          <h2>What you have available</h2>
          {offers.length ? <OfferRows offers={offers} own /> : <p className="empty">List what you can give, such as money, X-rays, an MRI scan for 2 people or the rent for 50 hospital beds. Hospitals can then ask you for it.</p>}
          <details open={!offers.length}>
            <summary>Add something you can give</summary>
            <OfferForm key={offers.length} currencies={currencyOptions()} />
          </details>
        </section>
      )}
      {donor && (
        <section>
          <h2>What you gave</h2>
          {given.length ? <GivenRows given={given} own /> : <p className="empty">Donations that a hospital records appear here. <Link href="/dashboard/help">See who you can help</Link></p>}
        </section>
      )}
      {(user.role === "requester" || received.length > 0) && (
        <section>
          <h2>What your patients received</h2>
          {received.length ? <ReceivedRows received={received} /> : <p className="empty">Help that a hospital receives for your patients appears here. <Link href="/requests/new">Ask for help</Link></p>}
        </section>
      )}

      <section className="panel">
        <h2>Your details</h2>
        {hospital && (
          <p className="muted">{CHECKED[hospital.status]}. Licence {hospital.license_no}. Your name, city and licence were given for approval, so they cannot be changed here.</p>
        )}
        <ActionForm action={profileAction} className="stack">
          <div className="grid2">
            {!hospital && <Field label="Full name" name="name" autoComplete="name" defaultValue={user.name} />}
            <Field label="Phone" name="phone" type="tel" autoComplete="tel" defaultValue={user.phone} hint="Start with + and the country code, such as +44 or +92" />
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
                <Select label="Time zone" name="time_zone" options={[...new Map([[hospital.time_zone, hospital.time_zone], ...zoneOptions()])]} defaultValue={hospital.time_zone} hint="For your OPD hours" />
              </>
            )}
          </div>
          {donor && <DonorFields today={today()} donor={donor} />}
          <button className="btn">Save profile</button>
        </ActionForm>
      </section>

      <section className="panel">
        <h2>Email and password</h2>
        {mailOn() && (user.confirmed ? (
          <ActionForm action={emailAlertsAction}>
            <p>{user.email_alerts ? "We email your alerts to this address." : "Email alerts are off. You still see alerts here."}</p>
            <button className="btn btn-ghost btn-small" name="on" value={user.email_alerts ? "0" : "1"}>{user.email_alerts ? "Turn email alerts off" : "Turn email alerts on"}</button>
          </ActionForm>
        ) : (
          <ActionForm action={resendConfirmationAction}>
            <p><strong>Confirm your email.</strong> Open the link we sent to {user.email}. Until then you cannot ask for help, book a visit or donate.</p>
            <button className="btn btn-ghost btn-small">Send the link again</button>
          </ActionForm>
        ))}
        <ActionForm action={changeLoginAction} className="stack">
          <div className="grid2">
            <Field label="Email" name="email" type="email" autoComplete="email" defaultValue={user.email} />
            <Field label="New password" name="new_password" type="password" minLength={8} autoComplete="new-password" required={false} hint="Leave empty to keep the one you have" />
            <Field label="Current password" name="current_password" type="password" autoComplete="current-password" hint="Needed to save either change" />
          </div>
          <button className="btn btn-ghost">Save login details</button>
        </ActionForm>
      </section>

      {second}

      {(donor || user.role === "requester") && (
        <details>
          <summary>Delete my account</summary>
          <ActionForm action={deleteAccountAction} className="stack" confirm="Delete your account for good?">
            <p>This removes your name, contact and health details, closes your open requests and withdraws your offers. It cannot be undone.</p>
            <Field label="Current password" name="current_password" type="password" autoComplete="current-password" />
            <button className="btn btn-ghost danger">Delete my account</button>
          </ActionForm>
        </details>
      )}
    </div>
  );
}

/** Staff only manage their own password. The hospital's main account controls the rest. */
async function StaffProfile({ staff, hospital, children }: { staff: { name: string; email: string }; hospital: string; children: ReactNode }) {
  const tr = await getSay();
  return tr(
    <div className="medium">
      <header><h1>{staff.name}</h1><p className="muted">Staff, {hospital}. You log in as {staff.email}.</p></header>
      <section className="panel">
        <h2>Change your password</h2>
        <ActionForm action={ownStaffPasswordAction} className="stack">
          <div className="grid2">
            <Field label="Current password" name="current_password" type="password" autoComplete="current-password" />
            <Field label="New password" name="new_password" type="password" minLength={8} autoComplete="new-password" hint="At least 8 characters" />
          </div>
          <button className="btn">Save password</button>
        </ActionForm>
      </section>
      {children}
    </div>
  );
}
