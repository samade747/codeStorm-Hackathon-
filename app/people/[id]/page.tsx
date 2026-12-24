import { getSay, titled } from "@/lib/i18n/server";
import Link from "next/link";
import { notFound } from "next/navigation";
import { GivenRows, OfferRows, ReceivedRows } from "@/components/Profile";
import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { ROLE, showDate } from "@/lib/format";
import { givenBy, offersOf, personFor, receivedBy } from "@/lib/offers";
import { countryName } from "@/lib/places";
import type { Role } from "@/lib/service";

export const generateMetadata = titled("Profile");

/** A donor's or family's profile, as a verified hospital sees it. */
export default async function PersonPage({ params }: { params: Promise<{ id: string }> }) {
  const tr = await getSay();
  const user = await requireUser();
  const { id } = await params;
  const db = await getDb();
  const person = user.role === "hospital" && /^\d{1,9}$/.test(id) ? await personFor(db, user.id, Number(id)) : undefined;
  if (!person) notFound();
  const donor = person.role === "donor";
  const [offers, given, received] = await Promise.all([
    donor ? offersOf(db, person.id) : [], donor ? givenBy(db, person.id) : [], receivedBy(db, person.id, user.id)]);
  return tr(
    <div className="medium">
      <p><Link href="/dashboard">Back to your dashboard</Link></p>
      <header>
        <h1>{person.name}</h1>
        <p className="muted">{ROLE[person.role as Role]} · {person.city}, {countryName(person.country)} · Joined {showDate(person.joined)}</p>
      </header>
      {donor && (
        <>
          <section><h2>Available to give</h2>{offers.length ? <OfferRows offers={offers} /> : <p className="empty">Nothing is listed right now.</p>}</section>
          <section><h2>Given so far</h2>{given.length ? <GivenRows given={given} /> : <p className="empty">No donation has been recorded yet.</p>}</section>
        </>
      )}
      {(!donor || received.length > 0) && (
        <section><h2>Received at your hospital</h2>{received.length ? <ReceivedRows received={received} /> : <p className="empty">Nothing has been received yet.</p>}</section>
      )}
    </div>
  );
}
