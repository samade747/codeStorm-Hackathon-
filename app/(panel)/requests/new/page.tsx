import { getSay, titled } from "@/lib/i18n/server";
import { redirect } from "next/navigation";
import { RequestForm } from "@/components/RequestForm";
import { requireUser } from "@/lib/auth";
import { addDays, today } from "@/lib/blood";
import { getDb } from "@/lib/db";
import { isKind } from "@/lib/kinds";
import { countryName } from "@/lib/places";

export const generateMetadata = titled("Ask for help");

export default async function NewRequest({ searchParams }: { searchParams: Promise<{ appointment?: string; kind?: string }> }) {
  const tr = await getSay();
  const user = await requireUser();
  if (user.role === "admin") redirect("/dashboard");
  const own = user.role === "hospital";
  const hospitals = own ? [] : await (await getDb()).query<{ id: number; name: string; country: string; city: string }>(
    `select u.id, u.name, u.country, u.city from users u join hospitals h on h.user_id = u.id
     where h.status = 'verified' order by (u.country = $1) desc, (lower(u.city) = lower($2)) desc, u.country, u.city, u.name`, [user.country, user.city],
  );
  // Opened from an OPD queue: the patient's name comes from the booking, not from the address.
  const { appointment, kind } = await searchParams;
  const [booked] = own && typeof appointment === "string" && /^\d{1,9}$/.test(appointment) ? await (await getDb()).query<{ patient_name: string }>(
    `select a.patient_name from appointments a join opds o on o.id = a.opd_id where a.id = $1 and o.hospital_id = $2`, [Number(appointment), user.id]) : [];
  return tr(
    <div className="medium">
      <h1>Ask for help</h1>
      <p className="lead">{own
        ? "Your hospital is verified, so donors are alerted as soon as you send this."
        : "The hospital confirms your request first. Then we alert donors."}</p>
      {!own && !hospitals.length ? (
        <p className="empty">No hospital or clinic has joined Qatra yet, so there is nobody to confirm a request. Ask yours to sign up here. In an emergency, go to the nearest hospital.</p>
      ) : <RequestForm own={own} initial={isKind(kind) ? kind : undefined} patient={booked?.patient_name} hospitals={hospitals.map((h) => [h.id, `${h.name}, ${h.city}, ${countryName(h.country)}`])} min={today()} max={addDays(today(), 90)} />}
    </div>
  );
}
