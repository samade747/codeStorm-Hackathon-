import { getSay, titled } from "@/lib/i18n/server";
import Link from "next/link";
import { AdminHome } from "@/components/panels/admin";
import { DonorHome } from "@/components/panels/donor";
import { FamilyHome } from "@/components/panels/family";
import { HospitalHome } from "@/components/panels/hospital";
import { requireUser, type SessionUser } from "@/lib/auth";
import { getDb, isDemo } from "@/lib/db";
import { needsCode } from "@/lib/second-step";

export const generateMetadata = titled("Dashboard");

export default async function Dashboard({ searchParams }: { searchParams: Promise<{ code?: string }> }) {
  const tr = await getSay();
  const user = await requireUser();
  const { code } = await searchParams;
  switch (user.role) {
    case "donor": return tr(<DonorHome user={user} />);
    case "requester": return tr(<FamilyHome user={user} />);
    case "hospital": return tr(<><SecondStepHint user={user} /><HospitalHome user={user} code={typeof code === "string" ? code : undefined} /></>);
    case "admin": return tr(<><SecondStepHint user={user} /><AdminHome /></>);
  }
}

/** These accounts can open patients' and donors' details, so they are asked until it is on. */
async function SecondStepHint({ user }: { user: SessionUser }) {
  const tr = await getSay();
  if (isDemo() || (await needsCode(await getDb(), { userId: user.id, staffId: user.staff?.id ?? null }))) return null;
  return tr(<p className="empty">Protect this account with a second login step. <Link href="/profile#second-step">Set it up in two minutes</Link></p>);
}
