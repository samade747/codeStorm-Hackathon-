import { cache } from "react";
import type { PublicRequest } from "@/components/Label";
import { canGive, todayAtLatest, type Group } from "./blood";
import { getDb } from "./db";
import { isBloodKind, type Kind } from "./kinds";
import type { Facility } from "./places";
import type { BloodRequest, PledgeStatus, VisitPart } from "./service";

/** The columns anyone may see. Patient names, notes and phone numbers are never in here. */
const PUBLIC = `r.id, r.kind, r.item, r.currency, r.blood_group, r.units, r.units_filled, r.urgency, r.needed_by, r.status,
  h.name hospital, h.country, h.city,
  (select coalesce(sum(p.quantity), 0) from pledges p where p.request_id = r.id and p.status = 'pledged')::int pledged`;
const URGENT_FIRST = `case r.urgency when 'critical' then 0 when 'urgent' then 1 else 2 end, r.needed_by, r.id`;

/** Open requests anyone may see. Organ cases stay between the family and the hospital. */
export async function openRequests(country?: string, hospitalId?: number): Promise<PublicRequest[]> {
  return (await getDb()).query(
    `select ${PUBLIC} from requests r join users h on h.id = r.hospital_id
     join hospitals hp on hp.user_id = h.id and hp.status = 'verified'
     where r.status = 'open' and r.kind <> 'organ' and r.needed_by >= $1
       and ($2::text is null or h.country = $2) and ($3::int is null or h.id = $3)
     order by ${URGENT_FIRST} limit 100`,
    [todayAtLatest(), country ?? null, hospitalId ?? null],
  );
}

/** Countries that have something open right now. */
export async function openCountries(): Promise<string[]> {
  const rows = await (await getDb()).query<{ country: string }>(
    `select distinct h.country from requests r join users h on h.id = r.hospital_id
     join hospitals hp on hp.user_id = h.id and hp.status = 'verified'
     where r.status = 'open' and r.kind <> 'organ' and r.needed_by >= $1`, [todayAtLatest()]);
  return rows.map((r) => r.country);
}

/** Blood requests are kept only if this group suits the patient. Other kinds always pass. */
export const suits = (r: PublicRequest, group: Group) =>
  !isBloodKind(r.kind) || canGive(group, r.blood_group!, r.kind);

export type OwnRequest = PublicRequest & { patient_name: string };

export async function requestsBy(column: "requester_id" | "hospital_id", userId: number): Promise<OwnRequest[]> {
  return (await getDb()).query(
    `select ${PUBLIC}, r.patient_name from requests r join users h on h.id = r.hospital_id
     where r.${column} = $1
     order by case r.status when 'pending' then 0 when 'open' then 1 else 2 end, ${URGENT_FIRST} limit 100`,
    [userId],
  );
}

export type FullRequest = BloodRequest & PublicRequest & {
  address: string; hospital_status: string; hospital_phone: string; requester: string; requester_phone: string;
};

export async function fullRequest(id: number): Promise<FullRequest | undefined> {
  const rows = await (await getDb()).query<FullRequest>(
    `select r.*, ${PUBLIC}, hp.address, hp.status hospital_status, h.phone hospital_phone, u.name requester, u.phone requester_phone
     from requests r join users h on h.id = r.hospital_id
     join hospitals hp on hp.user_id = r.hospital_id
     join users u on u.id = r.requester_id where r.id = $1`,
    [id],
  );
  return rows[0];
}

export type PledgeRow = {
  id: number; donor_id: number; name: string; phone: string; blood_group: Group | null;
  kind: Kind; quantity: number; status: PledgeStatus; created_at: Date; visit_on: string | null; visit_part: VisitPart | null;
};

export async function pledgesFor(requestId: number): Promise<PledgeRow[]> {
  return (await getDb()).query(
    `select p.id, p.donor_id, u.name, u.phone, d.blood_group, p.kind, p.quantity, p.status, p.created_at, p.visit_on, p.visit_part
     from pledges p join users u on u.id = p.donor_id join donors d on d.user_id = p.donor_id
     where p.request_id = $1 order by p.id`,
    [requestId],
  );
}

export async function stockOf(hospitalId: number): Promise<Partial<Record<Group, number>>> {
  const rows = await (await getDb()).query<{ blood_group: Group; units: number }>(
    `select blood_group, units from stock where hospital_id = $1`, [hospitalId],
  );
  return Object.fromEntries(rows.map((s) => [s.blood_group, s.units]));
}

export async function unreadCount(userId: number): Promise<number> {
  const rows = await (await getDb()).query<{ n: number }>(
    `select count(*)::int n from notifications where user_id = $1 and not read`, [userId],
  );
  return rows[0].n;
}

export type Alert = { id: number; request_id: number | null; kind: string; body: string; read: boolean; created_at: Date };

export const alertsFor = async (userId: number, limit: number): Promise<Alert[]> =>
  (await getDb()).query(`select id, request_id, kind, body, read, created_at from notifications where user_id = $1 order by id desc limit $2`, [userId, limit]);

/** Asked by both the menu and the page, so it is looked up once for each visit. */
export const hospitalStatus = cache(async (userId: number): Promise<"pending" | "verified" | "rejected"> => {
  const [h] = await (await getDb()).query<{ status: "pending" | "verified" | "rejected" }>(`select status from hospitals where user_id = $1`, [userId]);
  return h.status;
});

export const hospitalType = async (userId: number): Promise<Facility> =>
  (await (await getDb()).query<{ type: Facility }>(`select type from hospitals where user_id = $1`, [userId]))[0].type;

export type HospitalPledge = Pick<PledgeRow, "id" | "name" | "phone" | "quantity" | "kind"> & {
  request_id: number; patient_name: string; item: string; currency: string; blood_group: Group | null; closed_at: Date | null;
  visit_on: string | null; visit_part: VisitPart | null;
};

/** Donors on their way to one hospital, soonest first, or the donations it has recorded, newest first. */
export async function donorsAt(hospitalId: number, status: "pledged" | "donated"): Promise<HospitalPledge[]> {
  return (await getDb()).query(
    `select p.id, p.request_id, u.name, u.phone, p.quantity, p.closed_at, p.visit_on, p.visit_part, r.patient_name, r.kind, r.item, r.currency, r.blood_group
     from pledges p join requests r on r.id = p.request_id join users u on u.id = p.donor_id
     where r.hospital_id = $1 and p.status = $2 order by p.closed_at desc, p.visit_on, array_position(array['morning','afternoon','evening'], p.visit_part), p.id desc limit 100`, [hospitalId, status]);
}

export type Activity = { id: number; at: Date; actor_id: number; name: string; staff: string | null; action: string };

/** What was done and by whom: at one hospital, or everywhere for the admin. */
export async function activityOf(hospitalId: number | null, limit: number | null = 100): Promise<Activity[]> {
  return (await getDb()).query(
    `select a.id, a.at, a.actor_id, u.name, s.name staff, a.action
     from activity a join users u on u.id = a.actor_id left join staff s on s.id = a.staff_id
     where $1::int is null or a.actor_id = $1 order by a.id desc limit $2`, [hospitalId, limit]);
}

export type StaffRow = { id: number; name: string; email: string; joined: string };
export const staffOf = async (hospitalId: number): Promise<StaffRow[]> =>
  (await getDb()).query(
    `select id, name, email, (created_at at time zone 'UTC')::date joined from staff where hospital_id = $1 and active order by name, id`, [hospitalId]);

export type StockElsewhere = { id: number; name: string; city: string; phone: string; stock: Partial<Record<Group, number>> };

/** Blood that other verified hospitals in the country hold, with the same city first. */
export async function stockElsewhere(hospital: { id: number; country: string; city: string }): Promise<StockElsewhere[]> {
  return (await getDb()).query(
    `select u.id, u.name, u.city, u.phone, json_object_agg(s.blood_group, s.units) stock
     from stock s join users u on u.id = s.hospital_id join hospitals h on h.user_id = u.id and h.status = 'verified'
     where s.units > 0 and u.country = $2 and u.id <> $1 group by u.id
     order by (lower(u.city) = lower($3)) desc, u.city, u.name limit 50`, [hospital.id, hospital.country, hospital.city]);
}

export type Place = { id: number; name: string; type: Facility; address: string; city: string; country: string; phone: string; opds: number; doctors: number; needs: number };
const PLACE = `select u.id, u.name, h.type, h.address, u.city, u.country, u.phone,
    (select count(*) from opds o where o.hospital_id = u.id and o.active and o.slot_minutes = 0)::int opds,
    (select count(*) from opds o where o.hospital_id = u.id and o.active and o.slot_minutes > 0)::int doctors,
    (select count(*) from requests r where r.hospital_id = u.id and r.status = 'open' and r.kind <> 'organ' and r.needed_by >= $1)::int needs
  from hospitals h join users u on u.id = h.user_id where h.status = 'verified'`;

/** Verified places anyone can look up. The words can match a name, a city or a department. */
export const findPlaces = async (f: { country?: string; type?: Facility; words?: string }): Promise<Place[]> =>
  (await getDb()).query(
    `${PLACE} and ($2::text is null or u.country = $2) and ($3::text is null or h.type = $3)
       and ($4::text is null or strpos(lower(u.name || ' ' || u.city), lower($4)) > 0
         or exists (select 1 from opds o where o.hospital_id = u.id and o.active and strpos(lower(o.name || ' ' || o.doctor), lower($4)) > 0))
     order by u.country, u.city, u.name limit 100`, [todayAtLatest(), f.country ?? null, f.type ?? null, f.words || null]);
export const placeById = async (id: number): Promise<Place | undefined> =>
  (await (await getDb()).query<Place>(`${PLACE} and u.id = $2`, [todayAtLatest(), id]))[0];
export const placeCountries = async (): Promise<string[]> =>
  (await (await getDb()).query<{ country: string }>(`select distinct u.country from hospitals h join users u on u.id = h.user_id where h.status = 'verified'`)).map((r) => r.country);
