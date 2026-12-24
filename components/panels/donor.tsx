import { getSay } from "@/lib/i18n/server";
import Link from "next/link";
import { availabilityAction, organCardAction } from "@/app/actions";
import { ActionForm } from "@/components/ActionForm";
import { Checks, Field } from "@/components/fields";
import { GroupMark, RequestLabel } from "@/components/Label";
import { LocalTime } from "@/components/LocalTime";
import { eligibility, type Group } from "@/lib/blood";
import { getDb } from "@/lib/db";
import { showDate, showVisit } from "@/lib/format";
import { amount, isBloodKind, ORGANS, summary, type Kind } from "@/lib/kinds";
import { offersOf } from "@/lib/offers";
import { openRequests, requestsBy, suits } from "@/lib/queries";
import { asBloodDonor, type Donor, type OrganCard, type User } from "@/lib/service";
import { LatestAlerts, Tiles } from "./shared";

type Promised = {
  id: number; visit_on: string | null; visit_part: string | null;
  request_id: number; code: string; status: string; quantity: number; closed_at: Date;
  kind: Kind; item: string; currency: string; blood_group: Group | null; hospital: string;
};

const promisedBy = async (userId: number) => (await getDb()).query<Promised>(
  `select p.id, p.visit_on, p.visit_part, p.request_id, p.code, p.status, p.quantity, p.closed_at, r.kind, r.item, r.currency, r.blood_group, h.name hospital
   from pledges p join requests r on r.id = p.request_id join users h on h.id = r.hospital_id
   where p.donor_id = $1 and p.status in ('pledged','donated') order by p.id desc`, [userId]);

/** What this donor offers, and the open requests they could answer today, nearest first. */
async function load(user: User) {
  const [d] = await (await getDb()).query<Donor>(`select * from donors where user_id = $1`, [user.id]);
  const offers = await promisedBy(user.id);
  const active = offers.filter((o) => o.status === "pledged");
  const blood = d.gives.some(isBloodKind) ? asBloodDonor(d) : null;
  const near = (r: { city: string }) => Number(r.city.toLowerCase() === user.city.toLowerCase());
  const skip = new Set([...active.map((o) => o.request_id), ...(await requestsBy("requester_id", user.id)).map((r) => r.id)]);
  const matches = (await openRequests(user.country))
    .filter((r) => d.gives.includes(r.kind) && !skip.has(r.id) && r.units_filled + r.pledged < r.units
      && (!isBloodKind(r.kind) || (blood && suits(r, blood.blood_group) && eligibility(blood, r.kind).ok)))
    .sort((a, b) => near(b) - near(a));
  return { d, blood, active, matches, donated: offers.length - active.length };
}

async function Matches({ matches, blood }: Pick<Awaited<ReturnType<typeof load>>, "matches" | "blood">) {
  const tr = await getSay();
  return tr(matches.length
    ? <div className="board">{matches.map((r) => <RequestLabel key={r.id} r={r} exact={!!blood && r.blood_group === blood.blood_group} />)}</div>
    : <p className="empty">Nothing you can give is needed right now.</p>);
}

export async function DonorHome({ user }: { user: User }) {
  const tr = await getSay();
  const { d, blood, active, matches, donated } = await load(user);
  const listed = (await offersOf(await getDb(), user.id)).length;
  const e = blood && eligibility(blood);
  const resting = e && !e.ok;

  const [title, lead] =
    active.length ? ["You are expected.", "Show your code when you arrive."]
    : !d.available ? ["Alerts are paused.", "Turn alerts on when you are free to help again."]
    : resting ? ["Rest first, and thank you.", `${e.reason}${e.nextDate ? ` You can give blood from ${showDate(e.nextDate)}.` : ""}`]
    : ["You are ready to give.", `We alert you when a patient in ${user.city} needs what you give.`];

  return tr(
    <>
      <section className="donor-head">
        {blood && <GroupMark group={blood.blood_group} size="lg" />}
        <div>
          <h1>{title}</h1>
          <p className="lead">{lead}</p>
          {active.map((o) => (
            <Link key={o.code} href={`/requests/${o.request_id}`} className="btn">{o.code}: {!isBloodKind(o.kind) && `${amount(o, o.quantity)}, `}{o.hospital}</Link>
          ))}
          <ActionForm action={availabilityAction}>
            <button name="available" value={d.available ? "0" : "1"} className="btn btn-ghost">{d.available ? "Pause alerts" : "Turn alerts on"}</button>
          </ActionForm>
          <Link href="/profile">Change what you give</Link>
        </div>
      </section>

      <Tiles items={[
        { label: "Patients you can help", value: matches.length, href: "/dashboard/help" },
        { label: "Offers on the way", value: active.length, href: "/dashboard/donations" },
        { label: "Available to give", value: listed, href: "/profile#available" },
        { label: "Donations recorded", value: donated, href: "/dashboard/donations" },
        ...(e ? [{ label: "Next blood donation", value: e.ok ? "Today" : e.nextDate ? showDate(e.nextDate) : "Not possible", href: "/profile" }] : []),
      ]} />

      <section>
        <div className="between"><h2>Patients you can help</h2>{matches.length > 4 && <Link href="/dashboard/help">See all {matches.length}</Link>}</div>
        <Matches matches={matches.slice(0, 4)} blood={blood} />
      </section>
      <LatestAlerts userId={user.id} />
    </>
  );
}

export async function DonorHelp({ user }: { user: User }) {
  const tr = await getSay();
  const { matches, blood } = await load(user);
  return tr(
    <section>
      <h1>Patients you can help</h1>
      <p className="lead">Open requests in your country that match what you give. {user.city} comes first.</p>
      <Matches matches={matches} blood={blood} />
    </section>
  );
}

export async function DonorDonations({ user }: { user: User }) {
  const tr = await getSay();
  const offers = await promisedBy(user.id);
  const active = offers.filter((o) => o.status === "pledged");
  const history = offers.filter((o) => o.status === "donated");
  return tr(
    <>
      <h1>Your donations</h1>
      <section>
        <h2>On the way</h2>
        {active.length ? (
          <ul className="rows">{active.map((o) => (
            <li key={o.code}>
              <Link className="grow" href={`/requests/${o.request_id}`}><strong>{summary(o)}</strong><small>{showVisit(o)}. {o.hospital}. Show this code when you arrive.</small></Link>
              <strong className="card-code">{o.code}</strong>
            </li>
          ))}</ul>
        ) : <p className="empty">You have no offer waiting. <Link href="/dashboard/help">See who you can help</Link></p>}
      </section>
      <section>
        <h2>Recorded</h2>
        {history.length ? (
          <ul className="rows">{history.map((o) => (
            <li key={o.code}>
              <Link className="grow" href={`/requests/${o.request_id}`}><strong>{summary(o)}</strong><small>{o.hospital}, <LocalTime at={new Date(o.closed_at).toISOString()} /></small></Link>
              <span className="num">{amount(o, o.quantity)}</span>
              <Link href={`/certificate/${o.id}`}>Certificate</Link>
            </li>
          ))}</ul>
        ) : <p className="empty">Donations that a hospital records appear here.</p>}
      </section>
    </>
  );
}

export async function DonorCard({ user }: { user: User }) {
  const tr = await getSay();
  const [card] = await (await getDb()).query<OrganCard>(`select * from organ_cards where user_id = $1`, [user.id]);
  return tr(<OrganCardPanel card={card} />);
}

async function OrganCardPanel({ card }: { card?: OrganCard }) {
  const tr = await getSay();
  return tr(
    <section className="panel">
      <h1>Organ donor card</h1>
      {card && <p><strong className="card-code">{card.code}</strong><br />{card.organs.join(", ")}. Family contact: {card.kin_name}.</p>}
      <p className="muted">This records your wish. It is not legal consent: also register with your country's official organ donor scheme and tell your family. You can remove it at any time, and we tell you whenever a hospital opens it.</p>
      <details open={!card}>
        <summary>{card ? "Change your card" : "Set up a card"}</summary>
        <ActionForm action={organCardAction} className="stack">
          <Checks legend="After my death I wish to donate" name="organs" options={ORGANS.map((o) => [o, o])} checked={card?.organs} />
          <Field label="Family member to call" name="kin_name" defaultValue={card?.kin_name} />
          <Field label="Their phone" name="kin_phone" type="tel" hint="Start with + and the country code" defaultValue={card?.kin_phone} />
          <label className="check"><input type="checkbox" name="adult" required defaultChecked={!!card} /><span>I am 18 or older and I have told my family.</span></label>
          <button className="btn btn-ghost">{card ? "Save changes" : "Create my card"}</button>
        </ActionForm>
      </details>
      {card && (
        <ActionForm action={organCardAction} confirm="Remove your organ donor card?">
          <button className="link danger" name="remove" value="1">Remove my card</button>
        </ActionForm>
      )}
    </section>
  );
}
