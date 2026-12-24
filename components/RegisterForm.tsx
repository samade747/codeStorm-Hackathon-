"use client";

import { useSay } from "@/lib/i18n/client";
import { useState, useSyncExternalStore } from "react";
import { FACILITY } from "@/lib/places";
import { registerAction } from "@/app/actions";
import { ActionForm } from "./ActionForm";
import { DonorFields } from "./DonorFields";
import { Field, Select } from "./fields";

const ROLES = [
  { id: "donor", title: "I want to give", text: "Blood, money, medicine, scans, bed rent, equipment, milk or time." },
  { id: "requester", title: "A patient needs help", text: "Ask donors for help, or book a doctor." },
  { id: "hospital", title: "I run a hospital or clinic", text: "Find donors, run your OPD queue and track blood stock." },
] as const;

const never = () => () => {};

export function RegisterForm({ countries, currencies, zones, today, initial, next }: {
  countries: [string, string][]; currencies: [string, string][]; zones: [string, string][]; today: string; initial: string; next?: string;
}) {
  const tr = useSay();
  const [role, setRole] = useState(ROLES.some((r) => r.id === initial) ? initial : "donor");
  // Unknown while the server draws the page, then filled in by the browser.
  const zone = useSyncExternalStore(never, () => Intl.DateTimeFormat().resolvedOptions().timeZone, () => "");
  return tr(
    <ActionForm action={registerAction} className="stack">
      {next && <input type="hidden" name="next" value={next} />}
      <div className="roles" role="radiogroup" aria-label="Account type">
        {ROLES.map((r) => (
          <label key={r.id} className="role">
            <input type="radio" name="role" value={r.id} checked={role === r.id} onChange={() => setRole(r.id)} />
            <strong>{r.title}</strong>
            <span>{r.text}</span>
          </label>
        ))}
      </div>
      <div className="grid2">
        <Field label={role === "hospital" ? "Name of the hospital or clinic" : "Full name"} name="name" autoComplete="name" />
        <Field label="Phone" name="phone" type="tel" autoComplete="tel" hint="Start with + and the country code, such as +44 or +92" />
        <Field label="Email" name="email" type="email" autoComplete="email" />
        <Field label="Password" name="password" type="password" minLength={8} autoComplete="new-password" hint="At least 8 characters" />
        <Select label="Country" name="country" options={countries} />
        <Field label="City" name="city" autoComplete="address-level2" hint={role === "requester" ? undefined : "Donors are matched within a city"} />
        {role === "hospital" && (
          <>
            <Select label="Type" name="type" options={Object.entries(FACILITY)} />
            <Field label="Address" name="address" autoComplete="street-address" />
            <Select label="Currency" name="currency" options={currencies} hint="Used when you ask for money" />
            <Select key={zone} label="Time zone" name="time_zone" options={zone && !zones.some(([z]) => z === zone) ? [[zone, zone], ...zones] : zones} defaultValue={zone} hint="For your OPD hours" />
            <Field label="Licence number" name="license_no" hint="An admin checks this before your desk opens" />
          </>
        )}
      </div>
      {role === "donor" && <DonorFields today={today} />}
      <label className="check">
        <input type="checkbox" name="consent" required />
        <span>I agree to how Qatra uses my details, as the <a href="/privacy" target="_blank">privacy notice</a> explains.</span>
      </label>
      <button className="btn">Create account</button>
    </ActionForm>
  );
}
