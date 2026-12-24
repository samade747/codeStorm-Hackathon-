import { getSay, getT } from "@/lib/i18n/server";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import type { ReactNode } from "react";
import { AdminAccounts, AdminActivity, AdminHospitals } from "@/components/panels/admin";
import { DonorCard, DonorDonations, DonorHelp } from "@/components/panels/donor";
import { MyRequests } from "@/components/panels/family";
import { HospitalActivity, HospitalDonations, HospitalRequests, HospitalStaff, HospitalStock } from "@/components/panels/hospital";
import { HospitalOpds, MyAppointments } from "@/components/panels/opd";
import { currentUser, requireUser } from "@/lib/auth";
import { VIEWS } from "@/lib/panel";
import { hospitalStatus } from "@/lib/queries";
import type { Role, User } from "@/lib/service";

type Props = { params: Promise<{ view: string }> };
type View = (props: { user: User }) => ReactNode | Promise<ReactNode>;

/** Which screen each role opens. A screen that is not listed for a role does not exist for it. */
const SCREENS: Record<Role, Record<string, View>> = {
  donor: { help: DonorHelp, donations: DonorDonations, requests: MyRequests, appointments: MyAppointments, card: DonorCard },
  requester: { requests: MyRequests, appointments: MyAppointments },
  hospital: { opd: HospitalOpds, requests: HospitalRequests, donations: HospitalDonations, stock: HospitalStock, activity: HospitalActivity, staff: HospitalStaff },
  admin: { hospitals: AdminHospitals, accounts: AdminAccounts, activity: AdminActivity },
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { view } = await params;
  const user = await currentUser();
  const title = user && VIEWS[user.role].find(([path]) => path === view)?.[1];
  return { title: title && (await getT())(title) };
}

export default async function DashboardView({ params }: Props) {
  const tr = await getSay();
  const user = await requireUser();
  const { view } = await params;
  if (!Object.hasOwn(SCREENS[user.role], view) || (view === "staff" && user.staff)) notFound();
  if (user.role === "hospital" && (await hospitalStatus(user.id)) !== "verified") redirect("/dashboard");
  const Screen = SCREENS[user.role][view];
  return tr(<Screen user={user} />);
}
