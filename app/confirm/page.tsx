import Link from "next/link";
import { ActionForm } from "@/components/ActionForm";
import { confirmEmailAction } from "../actions";

export const metadata = { title: "Confirm your email" };

/** Needs a press, because mail scanners open links and would otherwise use them up. */
export default async function Confirm({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token = "" } = await searchParams;
  return (
    <div className="narrow">
      <h1>Confirm your email</h1>
      <ActionForm action={confirmEmailAction}>
        <input type="hidden" name="token" value={token} />
        <button className="btn">Confirm my email</button>
      </ActionForm>
      <p><Link href="/dashboard">Go to your dashboard</Link></p>
    </div>
  );
}
