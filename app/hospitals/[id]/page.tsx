import { getSay } from "@/lib/i18n/server";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { bookAction } from "@/app/actions";
import { ActionForm } from "@/components/ActionForm";
import { Field, Select } from "@/components/fields";
import { RequestLabel } from "@/components/Label";
import { opdFacts, opdTitle } from "@/components/panels/opd";
import { currentUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { DAYS, showDate } from "@/lib/format";
import { withNext } from "@/lib/next";
import { openDays, openTimes, opdsOf } from "@/lib/opd";
import { countryName, FACILITY } from "@/lib/places";
import { openRequests, placeById } from "@/lib/queries";

type Props = { params: Promise<{ id: string }> };
const find = async (params: Props["params"]) => {
  const { id } = await params;
  return /^\d{1,9}$/.test(id) ? placeById(Number(id)) : undefined;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: (await find(params))?.name };
}

export default async function HospitalPage({ params }: Props) {
  const tr = await getSay();
  const p = await find(params);
  if (!p) notFound();
  const db = await getDb();
  const user = await currentUser();
  const all = await opdsOf(db, p.id);
  const opds = all.filter((o) => !o.slot_minutes);
  const doctors = all.filter((o) => o.slot_minutes);
  const times = await openTimes(db, doctors, 1);
  const days = await Promise.all(opds.map((o) => openDays(db, o, o.time_zone)));
  const needs = await openRequests(undefined, p.id);
  const canBook = user?.role === "donor" || user?.role === "requester";
  return tr(
    <>
      <header>
        <h1>{p.name}</h1>
        <p className="lead">{FACILITY[p.type]}. {p.address}, {p.city}, {countryName(p.country)}</p>
        <p><a href={`tel:${p.phone}`}>Call {p.phone}</a></p>
      </header>
      {doctors.length > 0 && (
        <section>
          <h2>Doctors</h2>
          <p className="muted">Book the time that suits you.</p>
          <ul className="rows">{doctors.map((o) => {
            const next = times.get(o.id)?.[0];
            return (
              <li key={o.id}>
                <span className="grow"><strong>{o.doctor}</strong><small>{o.name}. {opdFacts(o)}</small></span>
                <span className="tag">{next ? `Next free: ${showDate(next.day)}, ${next.times[0]}` : "Fully booked"}</span>
                {next && <Link href={`/doctors/${o.id}`} className="btn btn-small">See times</Link>}
              </li>
            );
          })}</ul>
        </section>
      )}
      {opds.length > 0 && (
        <section>
          <h2>OPD</h2>
          <p className="muted">Book a day and get a token number. In an emergency, do not book: go to the emergency department.</p>
          <ul className="rows">{opds.map((o, i) => (
            <li key={o.id}>
              <span className="grow"><strong>{opdTitle(o)}</strong><small>{opdFacts(o)}</small></span>
              <Link href={`/queue/${o.id}`}>Today&apos;s queue</Link>
              {!days[i].length ? <span className="tag">Fully booked</span> : canBook ? (
                <details className="wide">
                  <summary>Book a place</summary>
                  <ActionForm action={bookAction} className="stack">
                    <input type="hidden" name="id" value={o.id} />
                    <div className="grid2">
                      <Field label="Patient name" name="patient_name" maxLength={120} defaultValue={user.name} />
                      <Field label="Phone" name="phone" type="tel" defaultValue={user.phone} />
                      <Select label="Day" name="day" options={days[i].map(({ day, left }): [string, string] => [day, `${DAYS[new Date(`${day}T00:00:00Z`).getUTCDay()]}, ${showDate(day)} (${left} left)`])} />
                    </div>
                    <button className="btn">Get my token</button>
                  </ActionForm>
                </details>
              ) : !user && <Link href={withNext("/login", `/hospitals/${p.id}`)} className="btn btn-small">Log in to book</Link>}
            </li>
          ))}</ul>
        </section>
      )}
      <section>
        <h2>What its patients need</h2>
        {needs.length ? <div className="board">{needs.map((r) => <RequestLabel key={r.id} r={r} />)}</div> : <p className="empty">Nothing is needed here right now.</p>}
      </section>
    </>
  );
}
