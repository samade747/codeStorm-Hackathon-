import type { InputHTMLAttributes } from "react";
import { Text } from "@/lib/i18n/client";

export function Field({ label, hint, required = true, ...input }: { label: string; hint?: string } & InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className="field">
      <span>{label}</span>
      <input required={required} {...input} />
      {hint && <small>{hint}</small>}
    </label>
  );
}

export function Select({ label, name, options, hint, defaultValue = "" }: {
  label: string; name: string; options: (string | [string | number, string])[]; hint?: string; defaultValue?: string | number;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      <select name={name} required defaultValue={defaultValue}>
        <option value="" disabled><Text>Choose</Text></option>
        {options.map((o) => {
          const [value, text] = typeof o === "string" ? [o, o] : o;
          return <option key={value} value={value}>{text}</option>;
        })}
      </select>
      {hint && <small>{hint}</small>}
    </label>
  );
}

export function Checks({ legend, name, options, checked = [], onToggle }: {
  legend: string; name: string; options: [string, string][]; checked?: string[]; onToggle?: (value: string, on: boolean) => void;
}) {
  return (
    <fieldset className="checks">
      <legend>{legend}</legend>
      {options.map(([value, text]) => (
        <label key={value} className="check">
          <input type="checkbox" name={name} value={value} defaultChecked={checked.includes(value)}
            onChange={onToggle && ((e) => onToggle(value, e.target.checked))} />
          <span>{text}</span>
        </label>
      ))}
    </fieldset>
  );
}
