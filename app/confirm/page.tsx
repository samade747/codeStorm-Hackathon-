import Link from "next/link";
import { ActionForm } from "@/components/ActionForm";
import { safeNext } from "@/lib/next";
import { confirmEmailAction } from "../actions";

export const metadata = { title: "Confirm your email" };

/** Needs a press, because mail scanners open links and would otherwise use them up. */
export default async function Confirm({ searchParams }: { searchParams: Promise<{ token?: string; done?: string; next?: string }> }) {
  const { token = "", done, next: asked } = await searchParams;
  const next = safeNext(asked);
  if (done) return (
    <div className="narrow">
      <h1>Your email is confirmed</h1>
      <p>Thank you. You can carry on.</p>
      <p><Link href={next ?? "/dashboard"} className="btn">{!next ? "Go to your dashboard" : next.startsWith("/requests") ? "Back to the request" : next.startsWith("/doctors") ? "Back to the doctor" : "Back to the hospital"}</Link></p>
    </div>
  );
  return (
    <div className="narrow">
      <h1>Confirm your email</h1>
      <p>One press and you are done.</p>
      <ActionForm action={confirmEmailAction}>
        <input type="hidden" name="token" value={token} />
        {next && <input type="hidden" name="next" value={next} />}
        <button className="btn">Confirm my email</button>
      </ActionForm>
      <p>Has the link expired? <Link href="/profile">Send a new one</Link></p>
    </div>
  );
}
