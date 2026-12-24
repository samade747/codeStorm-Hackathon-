import { AdminHome } from "@/components/panels/admin";
import { DonorHome } from "@/components/panels/donor";
import { FamilyHome } from "@/components/panels/family";
import { HospitalHome } from "@/components/panels/hospital";
import { requireUser } from "@/lib/auth";

export const metadata = { title: "Dashboard" };

export default async function Dashboard({ searchParams }: { searchParams: Promise<{ code?: string }> }) {
  const user = await requireUser();
  const { code } = await searchParams;
  switch (user.role) {
    case "donor": return <DonorHome user={user} />;
    case "requester": return <FamilyHome user={user} />;
    case "hospital": return <HospitalHome user={user} code={typeof code === "string" ? code : undefined} />;
    case "admin": return <AdminHome />;
  }
}
