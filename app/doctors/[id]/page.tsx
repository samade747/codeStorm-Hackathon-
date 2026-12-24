import { getSay } from "@/lib/i18n/server";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { bookAction, moveBookingAction } from "@/app/actions";
import { ActionForm } from "@/components/ActionForm";
import { Field } from "@/components/fields";
import { opdFacts } from "@/components/panels/opd";
import { TimePicker } from "@/components/TimePicker";
import { currentUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { showDate } from "@/lib/format";
import { withNext } from "@/lib/next";
import { opdById, openTimes, placesOf } from "@/lib/opd";
import { countryName } from "@/lib/places";

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ move?: string }> };
const find = async (params: Props["params"]) => {
  const { id } = await params;
  const o = /^\d{1,9}$/.test(id) ? await opdById(await getDb(), Number(id)) : undefined;
  return o?.slot_minutes ? o : undefined;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: (await find(params))?.doctor };
}

export default async function Doctor({ params, searchParams }: Props) {
  const tr = await getSay();
  const o = await find(params);
  if (!o) notFound();
  const db = await getDb();
  const user = await currentUser();
  const days = (await openTimes(db, [o])).get(o.id)!;
  const { move } = await searchParams;
  const moving = user && move ? (await placesOf(db, user.id)).find((p) => String(p.place_id) === move && p.opd_id === o.id && p.minutes && p.status === "booked") : undefined;
  const canBook = user?.role === "donor" || user?.role === "requester";
  return tr(
    <div className="medium">
      <header>
        <h1>{o.doctor}</h1>
        <p className="lead">{o.name}{o.about && `. ${o.about}`}</p>
        <p><Link href={`/hospitals/${o.hospital_id}`}>{o.hospital}</Link>, {o.address}, {o.city}, {countryName(o.country)}<br />{opdFacts(o)}</p>
      </header>
      <section className="panel">
        <h2>{moving ? "Choose a new time" : "Book a time"}</h2>
        {moving && <p>{moving.patient_name} is booked for {showDate(moving.day)} at {moving.due}. You keep that time until you choose another.</p>}
        {!days.length ? <p>Every time in the next 30 days is taken.</p> : canBook ? (
          <ActionForm action={moving ? moveBookingAction : bookAction} className="stack">
            <input type="hidden" name="id" value={moving ? moving.place_id : o.id} />
            <TimePicker days={days} />
            {!moving && (
              <div className="grid2">
                <Field label="Patient name" name="patient_name" maxLength={120} defaultValue={user.name} />
                <Field label="Phone" name="phone" type="tel" defaultValue={user.phone} />
              </div>
            )}
            <p className="muted">Times are the hospital&apos;s own, in {o.city}. In an emergency, do not book: go to the emergency department.</p>
            <button className="btn">{moving ? "Move the appointment" : "Book this time"}</button>
          </ActionForm>
        ) : user ? <p>Patients and donors book here from their own accounts.</p> : (
          <>
            <p>Next free: {showDate(days[0].day)} at {days[0].times[0]}.</p>
            <p><Link href={withNext("/login", `/doctors/${o.id}`)} className="btn">Log in to book</Link></p>
          </>
        )}
      </section>
    </div>
  );
}
