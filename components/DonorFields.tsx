"use client";

import { useSay } from "@/lib/i18n/client";
import { useState } from "react";
import { GROUPS } from "@/lib/blood";
import { isBloodKind, KIND, PUBLIC_KINDS } from "@/lib/kinds";
import type { Donor } from "@/lib/service";
import { Checks, Field, Select } from "./fields";

/** What someone gives, plus the health details that only blood donors need. */
export function DonorFields({ today, donor }: { today: string; donor?: Donor }) {
  const tr = useSay();
  const [gives, setGives] = useState<string[]>(donor?.gives ?? ["blood"]);
  const blood = PUBLIC_KINDS.some((k) => isBloodKind(k) && gives.includes(k));
  return tr(
    <>
      <Checks legend="What can you give?" name="gives" checked={gives}
        options={PUBLIC_KINDS.map((k) => [k, KIND[k].title])}
        onToggle={(k, on) => setGives((g) => (on ? [...g, k] : g.filter((x) => x !== k)))} />
      {blood && (
        <div className="grid2">
          {!donor?.blood_group && (
            <>
              <Select label="Blood group" name="blood_group" options={[...GROUPS]} />
              <Select label="Gender" name="gender" options={[["male", "Male"], ["female", "Female"]]} hint="Sets your rest period between donations" />
              <Field label="Date of birth" name="dob" type="date" max={today} />
            </>
          )}
          <Field label="Weight in kg" name="weight_kg" type="number" min={30} max={250} defaultValue={donor?.weight_kg ?? undefined} />
          <Field label="Last blood donation" name="last_donation" type="date" max={today} required={false}
            defaultValue={donor?.last_donation ?? undefined} hint="Leave empty if you have never donated" />
        </div>
      )}
    </>
  );
}
