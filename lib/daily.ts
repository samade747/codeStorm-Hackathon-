import { addDays, eligibility, today, todayAtLatest } from "./blood";
import type { DB } from "./db";
import { showDate } from "./format";
import { summary } from "./kinds";
import { asBloodDonor, notify, releasePledges, type BloodRequest, type Donor } from "./service";

/** A request stays open this long after its date, so that the hospital can still record a late donor. */
const GRACE_DAYS = 2;

/**
 * Reminders and tidying up. It does its work once a day however often it is called,
 * and a run that fails is undone so that the next call tries again.
 */
export async function runDaily(db: DB, day = today()): Promise<boolean> {
  return db.tx(async (q) => {
    const claimed = await q.query(`insert into daily_runs (day) values ($1) on conflict do nothing returning day`, [day]);
    if (!claimed.length) return false;

    const visits = await q.query<{ donor_id: number; request_id: number; hospital: string; visit_on: string }>(
      `update pledges p set reminded = true from requests r, users h
       where r.id = p.request_id and h.id = r.hospital_id and p.status = 'pledged' and not p.reminded and p.visit_on between $1 and $2
       returning p.donor_id, p.request_id, h.name hospital, p.visit_on`, [day, addDays(day, 1)]);
    for (const v of visits)
      await notify(q, [v.donor_id], v.request_id, "remind",
        `Reminder: you are expected at ${v.hospital} ${v.visit_on === day ? "today" : "tomorrow"}. If you cannot come, please change the day or withdraw.`);

    // Only people whose donation a hospital recorded here, once for each donation.
    const donors = await q.query<Donor>(
      `select d.* from donors d where d.available and 'blood' = any(d.gives) and d.last_donation is not null
         and d.rest_told is distinct from d.last_donation
         and exists (select 1 from pledges p where p.donor_id = d.user_id and p.kind = 'blood' and p.status = 'donated')`);
    const rested = donors.filter((d) => { const b = asBloodDonor(d); return b && eligibility(b, "blood", day).ok; }).map((d) => d.user_id);
    if (rested.length) {
      await notify(q, rested, null, "remind", "Your rest period is over, so you can give blood again.");
      await q.query(`update donors set rest_told = last_donation where user_id = any($1::int[])`, [rested]);
    }

    const places = await q.query<{ user_id: number; day: string; token: number; due: string; doctor: string; name: string; hospital: string }>(
      `update appointments a set reminded = true from opds o, users h
       where o.id = a.opd_id and h.id = o.hospital_id and a.user_id is not null and a.status = 'booked' and not a.reminded and a.day = $1
       returning a.user_id, a.day, a.token, a.due, o.doctor, o.name, h.name hospital`, [addDays(day, 1)]);
    for (const p of places)
      await notify(q, [p.user_id], null, "opd", p.due
        ? `Reminder: ${p.doctor} at ${p.hospital} on ${showDate(p.day)} at ${p.due}. If you cannot come, please move or cancel it.`
        : `Reminder: ${p.name} OPD at ${p.hospital} on ${showDate(p.day)}, token ${p.token}. If you cannot come, please cancel your place.`);
    await q.query(`update appointments set status = 'seen' where status = 'called' and day < $1`, [addDays(todayAtLatest(), -1)]);

    // Alerts can name a patient, so they are not kept for ever.
    await q.query(`delete from notifications where created_at < now() - interval '1 year'`);

    const late = await q.query<BloodRequest>(
      `update requests set status = 'cancelled' where status in ('open','pending') and needed_by < $1 returning *`,
      [addDays(todayAtLatest(), -GRACE_DAYS)]);
    for (const r of late) {
      await releasePledges(q, r.id, "The date of the request you accepted has passed, so you do not need to come. Thank you for offering.");
      await notify(q, [...new Set([r.requester_id, r.hospital_id])], r.id, "update",
        `The date for ${r.patient_name} (${summary(r)}) has passed, so the request was closed. Ask again if it is still needed.`);
    }
    return true;
  });
}
