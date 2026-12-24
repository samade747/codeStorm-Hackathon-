import Link from "next/link";
import { AdminHome } from "@/components/panels/admin";
import { DonorHome } from "@/components/panels/donor";
import { FamilyHome } from "@/components/panels/family";
import { HospitalHome } from "@/components/panels/hospital";
import { requireUser, type SessionUser } from "@/lib/auth";
import { getDb, isDemo } from "@/lib/db";
import { needsCode } from "@/lib/second-step";

export const metadata = { title: "Dashboard" };

export default async function Dashboard({ searchParams }: { searchParams: Promise<{ code?: string }> }) {
  const user = await requireUser();
  const { code } = await searchParams;
  switch (user.role) {
    case "donor": return <DonorHome user={user} />;
    case "requester": return <FamilyHome user={user} />;
    case "hospital": return <><SecondStepHint user={user} /><HospitalHome user={user} code={typeof code === "string" ? code : undefined} /></>;
    case "admin": return <><SecondStepHint user={user} /><AdminHome /></>;
  }
}

/** These accounts can open patients' and donors' details, so they are asked until it is on. */
async function SecondStepHint({ user }: { user: SessionUser }) {
  if (isDemo() || (await needsCode(await getDb(), { userId: user.id, staffId: user.staff?.id ?? null }))) return null;
  return <p className="empty">Protect this account with a second login step. <Link href="/profile#second-step">Set it up in two minutes</Link></p>;
}
