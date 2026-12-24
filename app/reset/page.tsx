import { getSay, titled } from "@/lib/i18n/server";
import Link from "next/link";
import { ActionForm } from "@/components/ActionForm";
import { Field } from "@/components/fields";
import { resetAction } from "../actions";

export const generateMetadata = titled("Choose a new password");

export default async function Reset({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const tr = await getSay();
  const { token = "" } = await searchParams;
  return tr(
    <div className="narrow">
      <h1>Choose a new password</h1>
      <ActionForm action={resetAction} className="stack">
        <input type="hidden" name="token" value={token} />
        <Field label="New password" name="password" type="password" minLength={8} autoComplete="new-password" hint="At least 8 characters" />
        <button className="btn">Save password</button>
      </ActionForm>
      <p><Link href="/forgot">Send a new link</Link></p>
    </div>
  );
}
