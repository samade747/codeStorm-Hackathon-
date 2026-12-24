import Link from "next/link";
import { ActionForm } from "@/components/ActionForm";
import { Field } from "@/components/fields";
import { forgotAction } from "../actions";

export const metadata = { title: "Forgot your password" };

export default function Forgot() {
  return (
    <div className="narrow">
      <h1>Forgot your password?</h1>
      <p>Enter your email and we will send you a link to choose a new one.</p>
      <ActionForm action={forgotAction} className="stack">
        <Field label="Email" name="email" type="email" autoComplete="email" />
        <button className="btn">Send the link</button>
      </ActionForm>
      <p className="muted">Hospital staff: ask the person who manages your hospital&apos;s account to set a new password for you.</p>
      <p><Link href="/login">Back to log in</Link></p>
    </div>
  );
}
