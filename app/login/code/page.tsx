import { getSay, titled } from "@/lib/i18n/server";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ActionForm } from "@/components/ActionForm";
import { Field } from "@/components/fields";
import { waitingLogin } from "@/lib/auth";
import { safeNext } from "@/lib/next";
import { loginCodeAction } from "../../actions";

export const generateMetadata = titled("Enter your code");

export default async function LoginCode({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const tr = await getSay();
  if (!(await waitingLogin())) redirect("/login");
  const next = safeNext((await searchParams).next);
  return tr(
    <div className="narrow">
      <h1>Enter your code</h1>
      <p>Open the authenticator app on your phone and type the code for Qatra.</p>
      <ActionForm action={loginCodeAction} className="stack">
        {next && <input type="hidden" name="next" value={next} />}
        <Field label="Code" name="code" className="code-input" autoComplete="one-time-code" maxLength={12} autoFocus hint="Lost your phone? Type one of your backup codes" />
        <button className="btn">Log in</button>
      </ActionForm>
      <p><Link href="/login">Start again</Link></p>
    </div>
  );
}
