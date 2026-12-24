"use client";

import { useSay } from "@/lib/i18n/client";
import { useState } from "react";
import { createRequestAction } from "@/app/actions";
import { GROUPS } from "@/lib/blood";
import { isBloodKind, KIND, KINDS, TRANSPLANTS, type Kind } from "@/lib/kinds";
import { ActionForm } from "./ActionForm";
import { Field, Select } from "./fields";

export function RequestForm({ own, initial, patient, hospitals, min, max }: { own: boolean; initial?: Kind; patient?: string; hospitals: [number, string][]; min: string; max: string }) {
  const tr = useSay();
  const [kind, setKind] = useState<Kind>(initial ?? "blood");
  const blood = isBloodKind(kind);
  const organ = kind === "organ";
  return tr(
    <ActionForm action={createRequestAction} className="stack">
      <fieldset className="kinds">
        <legend>What does the patient need?</legend>
        {KINDS.map((k) => (
          <label key={k}><input type="radio" name="kind" value={k} checked={kind === k} onChange={() => setKind(k)} />{KIND[k].title}</label>
        ))}
      </fieldset>
      {organ && (
        <p className="empty">Transplants are controlled by law, and paying for an organ is banned in most countries. So we never publish this request or look for a donor. It goes only to the hospital, whose transplant team will guide you.</p>
      )}
      <div className="grid2">
        <Field label={own ? "Patient or ward" : "Patient name"} name="patient_name" maxLength={120} defaultValue={patient} hint="Only you and the hospital see this" />
        {!own && <Select label="Hospital" name="hospital_id" options={hospitals} hint="Where the patient is treated. If it is not listed, it has not joined Qatra yet" />}
        {organ && <Select label="Organ or tissue" name="organ" options={TRANSPLANTS} />}
        {KIND[kind].item && (
          <Field key={kind} label={KIND[kind].item} name="item" maxLength={80} hint="Donors see this, so leave out the patient's name" />
        )}
        {(blood || organ) && <Select label="Patient's blood group" name="blood_group" options={[...GROUPS]} />}
        {!organ && (
          <Field key={`${kind}-n`} label={KIND[kind].quantity ?? "Units"} name="units" type="number" min={1} max={KIND[kind].max}
            defaultValue={blood ? 1 : undefined} hint={blood ? "We count one unit per donor" : kind === "funds" ? "In the hospital's own currency" : undefined} />
        )}
        <Select label="Urgency" name="urgency" options={[["critical", "Critical: within hours"], ["urgent", "Urgent: a day or two"], ["planned", "Planned: a set date"]]} />
        {!organ && <Field label="Needed by" name="needed_by" type="date" min={min} max={max} />}
      </div>
      <label className="field">
        <span>Note for the hospital</span>
        <textarea name="note" rows={3} maxLength={500} />
        <small>Optional. Ward, bed or doctor. Donors do not see this.</small>
      </label>
      <button className="btn">{organ ? "Send privately" : own ? "Send and alert donors" : "Send to the hospital"}</button>
    </ActionForm>
  );
}
