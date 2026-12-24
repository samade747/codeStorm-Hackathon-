import { getSay, titled } from "@/lib/i18n/server";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PrintButton } from "@/components/PrintButton";
import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { showDate } from "@/lib/format";
import { amount, isBloodKind, KIND, summary, type Kind } from "@/lib/kinds";

export const generateMetadata = titled("Donation certificate");

type Row = { id: number; quantity: number; day: string; kind: Kind; item: string; currency: string; blood_group: string | null; hospital: string; city: string };

/** Only for the donor's own recorded donations. It never mentions the patient. */
export default async function Certificate({ params }: { params: Promise<{ id: string }> }) {
  const tr = await getSay();
  const user = await requireUser();
  const { id } = await params;
  const [c] = /^\d{1,9}$/.test(id) ? await (await getDb()).query<Row>(
    `select p.id, p.quantity, (p.closed_at at time zone 'UTC')::date as day, r.kind, r.item, r.currency, r.blood_group, h.name hospital, h.city
     from pledges p join requests r on r.id = p.request_id join users h on h.id = r.hospital_id
     where p.id = $1 and p.donor_id = $2 and p.status = 'donated'`, [Number(id), user.id]) : [];
  if (!c) notFound();
  const gift = isBloodKind(c.kind) ? `1 unit of ${KIND[c.kind].title.toLowerCase()}` : `${amount(c, c.quantity)}, ${summary(c)}`;
  return tr(
    <div className="medium">
      <article className="certificate">
        <p className="logo">Qatra</p>
        <h1>Thank you, {user.name}</h1>
        <p className="lead">{c.hospital} in {c.city} received your donation on {showDate(c.day)}.</p>
        <p className="gift">{gift}</p>
        <small>Donation {c.id}, recorded by the hospital through Qatra. This is a thank-you, not a receipt or a medical record.</small>
      </article>
      <div className="row no-print"><PrintButton /><Link href="/dashboard/donations">Back to your donations</Link></div>
    </div>
  );
}
