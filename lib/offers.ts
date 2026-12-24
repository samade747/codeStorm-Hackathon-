// What donors have available: money, scans, bed rent and so on, listed before anyone asks for it.
import type { DB } from "./db";
import { amount, KIND, OFFER_KINDS, type Kind } from "./kinds";
import { isCurrency } from "./places";
import { isLive, notify, requireConfirmed, requireVerified, text, UserError, whole, type BloodRequest, type Fields } from "./service";

export type Offer = { id: number; donor_id: number; kind: Kind; item: string; quantity: number; currency: string };
/** An offer without the donor's name, as anyone may see it. */
export type PublicOffer = Omit<Offer, "donor_id"> & { city: string; country: string };

const MOST = 20;

/** The list is public, so it must not become a place to publish phone numbers or links. */
const CONTACT = /(\d[\s()-]*){7,}|@|https?:|www\./i;

export async function addOffer(db: DB, donorId: number, f: Fields) {
  const kind = OFFER_KINDS.find((k) => k === f.kind);
  if (!kind) throw new UserError("Choose what you have.");
  const item = KIND[kind].item ? text(f.item, "Description", 80) : "";
  if (CONTACT.test(item)) throw new UserError("Leave phone numbers, emails and links out. The hospital contacts you through Qatra.");
  const quantity = whole(f.quantity, KIND[kind].quantity!, 1, KIND[kind].max);
  if (kind === "funds" && !isCurrency(f.currency)) throw new UserError("Choose a currency.");
  if (!f.free) throw new UserError("Confirm that you give it free of charge.");
  await db.tx(async (q) => {
    await requireConfirmed(q, donorId);
    const [d] = await q.query(`select 1 from donors where user_id = $1 for update`, [donorId]);
    if (!d) throw new UserError("Only donors can list what they have.");
    const [{ n }] = await q.query<{ n: number }>(`select count(*)::int n from offers where donor_id = $1 and quantity > 0`, [donorId]);
    if (n >= MOST) throw new UserError(`You can list ${MOST} things at once. Remove one first.`);
    await q.query(`insert into offers (donor_id, kind, item, quantity, currency) values ($1,$2,$3,$4,$5)`,
      [donorId, kind, item, quantity, kind === "funds" ? f.currency : ""]);
    // So that they are also alerted when a hospital nearby asks for this kind of help.
    await q.query(`update donors set gives = gives || $2::text where user_id = $1 and not $2 = any(gives)`, [donorId, kind]);
  });
}

/** The donor removes their own offer. The admin can remove any. */
export async function removeOffer(db: DB, user: { id: number; role: string }, id: number) {
  const gone = await db.query(`delete from offers where id = $1 and ($2 or donor_id = $3) returning id`, [id, user.role === "admin", user.id]);
  if (!gone.length) throw new UserError("This was already removed.");
}

export const offersOf = (db: DB, donorId: number): Promise<Offer[]> =>
  db.query(`select id, donor_id, kind, item, quantity, currency from offers where donor_id = $1 and quantity > 0 order by id desc`, [donorId]);

const OPEN = `from offers o join donors d on d.user_id = o.donor_id and d.available join users u on u.id = o.donor_id where o.quantity > 0`;

/** Everything on offer, for the public list. */
export const allOffers = (db: DB, f: { country?: string; kind?: Kind }): Promise<PublicOffer[]> =>
  db.query(`select o.id, o.kind, o.item, o.quantity, o.currency, u.city, u.country ${OPEN}
     and ($1::text is null or u.country = $1) and ($2::text is null or o.kind = $2) order by o.id desc limit 100`, [f.country ?? null, f.kind ?? null]);

export const offerCountries = async (db: DB): Promise<string[]> =>
  (await db.query<{ country: string }>(`select distinct u.country ${OPEN}`)).map((r) => r.country);

export type OfferFor = Offer & { name: string; city: string; asked: boolean };

/** Donors in the hospital's country who listed the kind of thing a request needs. The same city comes first. */
export const offersFor = (db: DB, r: BloodRequest): Promise<OfferFor[]> =>
  db.query(`select o.id, o.donor_id, o.kind, o.item, o.quantity, o.currency, u.name, u.city,
       (exists (select 1 from notifications n where n.request_id = $2 and n.user_id = o.donor_id and n.kind = 'ask')
        or exists (select 1 from pledges p where p.request_id = $2 and p.donor_id = o.donor_id)) asked
     ${OPEN} and o.kind = $3 and o.donor_id <> $4 and u.country = (select country from users where id = $1)
     order by (lower(u.city) = (select lower(city) from users where id = $1)) desc, o.quantity desc, o.id limit 30`,
    [r.hospital_id, r.id, r.kind, r.requester_id]);

/** The hospital asks one donor for something on their list. They decide, as with any other request. */
export async function askDonor(db: DB, hospitalId: number, requestId: number, offerId: number) {
  await db.tx(async (q) => {
    await requireVerified(q, hospitalId);
    const [r] = await q.query<BloodRequest & { hospital: string }>(
      `select r.*, u.name hospital from requests r join users u on u.id = r.hospital_id where r.id = $1 and r.hospital_id = $2 for update of r`, [requestId, hospitalId]);
    if (!r || !isLive(r)) throw new UserError("This request is no longer open.");
    const [o] = await q.query<Offer>(
      `select o.* ${OPEN} and o.id = $1 and o.kind = $2 and u.country = (select country from users where id = $3)`, [offerId, r.kind, hospitalId]);
    if (!o) throw new UserError("This is no longer available.");
    if ((await q.query(`select 1 from notifications where request_id = $1 and user_id = $2 and kind = 'ask'`, [r.id, o.donor_id])).length)
      throw new UserError("You have already asked this donor.");
    await notify(q, [o.donor_id], r.id, "ask", `${r.hospital} asks for something you listed: ${KIND[o.kind].title.toLowerCase()}, ${amount(o, o.quantity)}. Open the request to answer.`);
  });
}

export type Person = { id: number; role: string; name: string; city: string; country: string; joined: string };
export type Given = { id: number; kind: Kind; item: string; currency: string; blood_group: string | null; quantity: number; hospital: string; closed_at: Date };
export type Received = Omit<Given, "quantity" | "closed_at"> & { patient_name: string; units: number; units_filled: number; status: string; last: Date | null };

/** What a donor gave, as hospitals recorded it. The blood group is the donor's own. */
export const givenBy = (db: DB, donorId: number): Promise<Given[]> =>
  db.query(`select p.id, r.kind, r.item, r.currency, d.blood_group, p.quantity, h.name hospital, p.closed_at
     from pledges p join requests r on r.id = p.request_id join users h on h.id = r.hospital_id join donors d on d.user_id = p.donor_id
     where p.donor_id = $1 and p.status = 'donated' order by p.closed_at desc, p.id desc limit 100`, [donorId]);

/** What a family's patients received: everywhere for the family itself, or only at one hospital for that hospital. */
export const receivedBy = (db: DB, userId: number, hospitalId?: number): Promise<Received[]> =>
  db.query(`select r.id, r.kind, r.item, r.currency, r.blood_group, r.patient_name, r.units, r.units_filled, r.status, h.name hospital,
       (select max(p.closed_at) from pledges p where p.request_id = r.id and p.status = 'donated') last
     from requests r join users h on h.id = r.hospital_id
     where r.requester_id = $1 and r.units_filled > 0 and ($2::int is null or r.hospital_id = $2) order by last desc nulls last, r.id desc limit 100`, [userId, hospitalId ?? null]);

/** A donor or family as a verified hospital may see them: any donor, but only the families that asked this hospital. */
export async function personFor(db: DB, hospitalId: number, id: number): Promise<Person | undefined> {
  return (await db.query<Person>(
    `select u.id, u.role, u.name, u.city, u.country, (u.created_at at time zone 'UTC')::date joined from users u
     where u.id = $1 and u.email not like 'deleted-%' and exists (select 1 from hospitals h where h.user_id = $2 and h.status = 'verified')
       and (u.role = 'donor' or (u.role = 'requester' and exists (select 1 from requests r where r.requester_id = u.id and r.hospital_id = $2)))`,
    [id, hospitalId]))[0];
}
