import { getSay, titled } from "@/lib/i18n/server";
import Link from "next/link";
import { removeOfferAction } from "@/app/actions";
import { ActionForm } from "@/components/ActionForm";
import { currentUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { amount, KIND, OFFER_KINDS } from "@/lib/kinds";
import { allOffers, offerCountries } from "@/lib/offers";
import { countryName, isCountry } from "@/lib/places";

export const generateMetadata = titled("Available help");

export default async function Available({ searchParams }: { searchParams: Promise<{ country?: string; kind?: string }> }) {
  const tr = await getSay();
  const query = await searchParams;
  const country = isCountry(query.country) ? query.country : undefined;
  const kind = OFFER_KINDS.find((k) => k === query.kind);
  const db = await getDb();
  const [user, offers, countries] = await Promise.all([currentUser(), allOffers(db, { country, kind }), offerCountries(db)]);
  const options = countries.map((c): [string, string] => [c, countryName(c)]).sort((a, b) => a[1].localeCompare(b[1], "en"));
  const admin = user?.role === "admin";
  return tr(
    <section>
      <h1>Available help</h1>
      <p className="lead">What donors have ready to give, free of charge. Ask for it through the patient&apos;s hospital, which checks the need and contacts the donor. Never pay anyone for it.</p>
      <form method="get" className="country">
        <label className="field"><span>Kind of help</span>
          <select name="kind" key={kind} defaultValue={kind ?? ""}><option value="">All</option>{OFFER_KINDS.map((k) => <option key={k} value={k}>{KIND[k].title}</option>)}</select>
        </label>
        <label className="field"><span>Country</span>
          <select name="country" key={country} defaultValue={country ?? ""}><option value="">Everywhere</option>{options.map(([c, name]) => <option key={c} value={c}>{name}</option>)}</select>
        </label>
        <button className="btn">Show</button>
      </form>
      {offers.length ? (
        <ul className="rows">{offers.map((o) => (
          <li key={o.id}>
            <span className="mark-kind">{KIND[o.kind].title}</span>
            <span className="grow"><strong>{o.item || KIND[o.kind].title}</strong><small>{o.city}, {countryName(o.country)}</small></span>
            <span className="num">{amount(o, o.quantity)}</span>
            {admin ? (
              <ActionForm action={removeOfferAction} confirm="Remove this from the public list?">
                <input type="hidden" name="id" value={o.id} />
                <button className="link danger">Remove</button>
              </ActionForm>
            ) : <Link href={`/requests/new?kind=${o.kind}`}>Ask for this</Link>}
          </li>
        ))}</ul>
      ) : <p className="empty">Nothing is listed here yet. <Link href={user ? "/profile" : "/register?role=donor"}>List what you can give</Link></p>}
    </section>
  );
}
