import { redirect } from "next/navigation";
import { RequestForm } from "@/components/RequestForm";
import { requireUser } from "@/lib/auth";
import { addDays, today } from "@/lib/blood";
import { getDb } from "@/lib/db";
import { countryName } from "@/lib/places";

export const metadata = { title: "Ask for help" };

export default async function NewRequest() {
  const user = await requireUser();
  if (user.role === "admin") redirect("/dashboard");
  const own = user.role === "hospital";
  const hospitals = own ? [] : await (await getDb()).query<{ id: number; name: string; country: string; city: string }>(
    `select u.id, u.name, u.country, u.city from users u join hospitals h on h.user_id = u.id
     where h.status = 'verified' order by (u.country = $1) desc, (lower(u.city) = lower($2)) desc, u.country, u.city, u.name`, [user.country, user.city],
  );
  return (
    <div className="medium">
      <h1>Ask for help</h1>
      <p className="lead">{own
        ? "Your hospital is verified, so donors are alerted as soon as you send this."
        : "The hospital confirms your request first. Then we alert donors."}</p>
      <RequestForm own={own} hospitals={hospitals.map((h) => [h.id, `${h.name}, ${h.city}, ${countryName(h.country)}`])} min={today()} max={addDays(today(), 90)} />
    </div>
  );
}
