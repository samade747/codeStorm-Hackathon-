import { getSay, titled } from "@/lib/i18n/server";
import Link from "next/link";
import { plural } from "@/lib/format";
import { countryName, FACILITY, isCountry, type Facility } from "@/lib/places";
import { findPlaces, placeCountries } from "@/lib/queries";

export const generateMetadata = titled("Hospitals and clinics");

type Query = { country?: string; type?: string; q?: string };

export default async function Hospitals({ searchParams }: { searchParams: Promise<Query> }) {
  const tr = await getSay();
  const query = await searchParams;
  const country = isCountry(query.country) ? query.country : undefined;
  const type = typeof query.type === "string" && Object.hasOwn(FACILITY, query.type) ? (query.type as Facility) : undefined;
  const words = typeof query.q === "string" ? query.q.trim().slice(0, 80) : "";
  const [places, countries] = await Promise.all([findPlaces({ country, type, words }), placeCountries()]);
  const options = countries.map((c): [string, string] => [c, countryName(c)]).sort((a, b) => a[1].localeCompare(b[1], "en"));
  return tr(
    <section>
      <h1>Hospitals and clinics</h1>
      <p className="lead">Every place here has had its licence checked. Book a visit, or see what its patients need. You can also <Link href="/doctors">search by doctor</Link>.</p>
      <form method="get" className="country">
        <label className="field"><span>Name, city or department</span><input name="q" defaultValue={words} maxLength={80} /></label>
        <label className="field"><span>Country</span>
          <select name="country" key={country} defaultValue={country ?? ""}><option value="">Everywhere</option>{options.map(([c, name]) => <option key={c} value={c}>{name}</option>)}</select>
        </label>
        <label className="field"><span>Type</span>
          <select name="type" key={type} defaultValue={type ?? ""}><option value="">All</option>{Object.entries(FACILITY).map(([t, name]) => <option key={t} value={t}>{name}</option>)}</select>
        </label>
        <button className="btn">Search</button>
      </form>
      {places.length ? (
        <ul className="rows">{places.map((p) => (
          <li key={p.id}>
            <Link className="grow" href={`/hospitals/${p.id}`}><strong>{p.name}</strong><small>{FACILITY[p.type]}. {p.address}, {p.city}, {countryName(p.country)}</small></Link>
            {p.doctors > 0 && <span>{plural(p.doctors, "doctor")}</span>}
            {p.opds > 0 && <span>{plural(p.opds, "OPD")}</span>}
            {p.needs > 0 && <span className="tag">{plural(p.needs, "open request")}</span>}
          </li>
        ))}</ul>
      ) : <p className="empty">{country || type || words ? "No hospital or clinic matches." : "No hospital or clinic has joined yet."} Do you run one? <Link href="/register?role=hospital">Add it to Qatra</Link></p>}
    </section>
  );
}
