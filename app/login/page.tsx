import Link from "next/link";
import { redirect } from "next/navigation";
import { ActionForm } from "@/components/ActionForm";
import { Field } from "@/components/fields";
import { currentUser } from "@/lib/auth";
import { isDemo } from "@/lib/db";
import { mailOn } from "@/lib/mail";
import { DEMO_ACCOUNTS } from "@/lib/seed";
import { demoLoginAction, loginAction } from "../actions";

export const metadata = { title: "Log in" };

export default async function Login({ searchParams }: { searchParams: Promise<{ reset?: string }> }) {
  if (await currentUser()) redirect("/dashboard");
  return (
    <div className="narrow">
      <h1>Log in</h1>
      {(await searchParams).reset && <p className="msg msg-ok">Your new password is saved. Log in with it.</p>}
      <ActionForm action={loginAction} className="stack">
        <Field label="Email" name="email" type="email" autoComplete="email" />
        <Field label="Password" name="password" type="password" autoComplete="current-password" />
        <button className="btn">Log in</button>
      </ActionForm>
      <p>New here? <Link href="/register">Sign up</Link></p>
      {mailOn() && <p><Link href="/forgot">Forgot your password?</Link></p>}
      {isDemo() && (
        <section className="panel">
          <h2>Try the demo</h2>
          <p className="muted">Log in as any side of the story. All of these people are invented.</p>
          <ActionForm action={demoLoginAction} className="demo">
            {DEMO_ACCOUNTS.map((a) => (
              <button key={a.email} name="email" value={a.email}><strong>{a.label}</strong><span>{a.who}</span></button>
            ))}
          </ActionForm>
        </section>
      )}
    </div>
  );
}
