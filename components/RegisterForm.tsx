"use client";

import { useState } from "react";
import { registerAction } from "@/app/actions";
import { ActionForm } from "./ActionForm";
import { DonorFields } from "./DonorFields";
import { Field, Select } from "./fields";

const ROLES = [
  { id: "donor", title: "I want to give", text: "Blood, money, medicine, equipment, milk or time." },
  { id: "requester", title: "A patient needs help", text: "Ask on behalf of someone in a hospital." },
  { id: "hospital", title: "I run a hospital desk", text: "Confirm requests, receive donors and track stock." },
] as const;

export function RegisterForm({ countries, currencies, today, initial }: {
  countries: [string, string][]; currencies: [string, string][]; today: string; initial: string;
}) {
  const [role, setRole] = useState(ROLES.some((r) => r.id === initial) ? initial : "donor");
  return (
    <ActionForm action={registerAction} className="stack">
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
        <Field label={role === "hospital" ? "Hospital name" : "Full name"} name="name" autoComplete="name" />
        <Field label="Phone" name="phone" type="tel" autoComplete="tel" placeholder="+44 20 7946 0000" hint="Include the country code" />
        <Field label="Email" name="email" type="email" autoComplete="email" />
        <Field label="Password" name="password" type="password" minLength={8} autoComplete="new-password" hint="At least 8 characters" />
        <Select label="Country" name="country" options={countries} />
        <Field label="City" name="city" autoComplete="address-level2" hint="Donors are matched within a city" />
        {role === "hospital" && (
          <>
            <Field label="Address" name="address" autoComplete="street-address" />
            <Select label="Currency" name="currency" options={currencies} hint="Used when you ask for money" />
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
