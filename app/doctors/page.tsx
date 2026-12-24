import { getSay, titled } from "@/lib/i18n/server";
import Link from "next/link";
import { opdFacts } from "@/components/panels/opd";
import { getDb } from "@/lib/db";
import { showDate } from "@/lib/format";
import { findDoctors, openTimes } from "@/lib/opd";
import { countryName, isCountry } from "@/lib/places";
import { placeCountries } from "@/lib/queries";

export const generateMetadata = titled("Find a doctor");

export default async function Doctors({ searchParams }: { searchParams: Promise<{ country?: string; q?: string }> }) {
  const tr = await getSay();
  const query = await searchParams;
  const country = isCountry(query.country) ? query.country : undefined;
  const words = typeof query.q === "string" ? query.q.trim().slice(0, 80) : "";
  const db = await getDb();
  const [doctors, countries] = await Promise.all([findDoctors(db, { country, words }), placeCountries()]);
  const times = await openTimes(db, doctors, 1);
  const options = countries.map((c): [string, string] => [c, countryName(c)]).sort((a, b) => a[1].localeCompare(b[1], "en"));
  return tr(
    <section>
      <h1>Find a doctor</h1>
      <p className="lead">Choose a doctor and book the time that suits you. In an emergency, go to the nearest hospital instead.</p>
      <form method="get" className="country">
        <label className="field"><span>Doctor, speciality or city</span><input name="q" defaultValue={words} maxLength={80} /></label>
        <label className="field"><span>Country</span>
          <select name="country" key={country} defaultValue={country ?? ""}><option value="">Everywhere</option>{options.map(([c, name]) => <option key={c} value={c}>{name}</option>)}</select>
        </label>
        <button className="btn">Search</button>
      </form>
      {doctors.length ? (
        <ul className="rows">{doctors.map((o) => {
          const next = times.get(o.id)?.[0];
          return (
            <li key={o.id}>
              <Link className="grow" href={`/doctors/${o.id}`}><strong>{o.doctor}</strong><small>{o.name}. {o.hospital}, {o.city}, {countryName(o.country)}</small><small>{opdFacts(o)}</small></Link>
              <span className="tag">{next ? `Next free: ${showDate(next.day)}, ${next.times[0]}` : "Fully booked"}</span>
            </li>
          );
        })}</ul>
      ) : <p className="empty">{country || words ? "No doctor matches." : "No doctor takes bookings by time yet."} Some hospitals give a token for the day instead. <Link href="/hospitals">See hospitals and clinics</Link></p>}
    </section>
  );
}
