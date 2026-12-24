"use client";

import { useSay } from "@/lib/i18n/client";
import { useState } from "react";
import { addOfferAction } from "@/app/actions";
import { KIND, OFFER_KINDS, type Kind } from "@/lib/kinds";
import { ActionForm } from "./ActionForm";
import { Field, Select } from "./fields";

const EXAMPLE: Partial<Record<Kind, string>> = {
  funds: "For example: any patient's treatment", tests: "For example: MRI scan, or chest X-ray", beds: "For example: rent for a general ward bed, one week",
  medicine: "For example: insulin pens, 100 units/ml", equipment: "For example: folding wheelchair", volunteer: "For example: driving patients home",
};

export function OfferForm({ currencies, currency }: { currencies: [string, string][]; currency?: string }) {
  const tr = useSay();
  const [kind, setKind] = useState<Kind>("funds");
  return tr(
    <ActionForm action={addOfferAction} className="stack">
      <fieldset className="kinds">
        <legend>What do you have?</legend>
        {OFFER_KINDS.map((k) => (
          <label key={k}><input type="radio" name="kind" value={k} checked={kind === k} onChange={() => setKind(k)} />{KIND[k].title}</label>
        ))}
      </fieldset>
      <div className="grid2">
        {KIND[kind].item && <Field key={kind} label="Description" name="item" maxLength={80} hint={EXAMPLE[kind]} />}
        <Field key={`${kind}-n`} label={KIND[kind].quantity!} name="quantity" type="number" min={1} max={KIND[kind].max} />
        {kind === "funds" && <Select label="Currency" name="currency" options={currencies} defaultValue={currency} />}
      </div>
      <label className="check"><input type="checkbox" name="free" required /><span>I give this free of charge. It can be listed publicly without my name, and verified hospitals can see who I am.</span></label>
      <button className="btn">Add to my profile</button>
    </ActionForm>
  );
}
