import { todayAtLatest, type Urgency } from "./blood";
import type { Role } from "./service";

export const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export const showDate = (date: string) =>
  new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })
    .format(new Date(`${date}T00:00:00Z`));

export function dueText(date: string | null): string {
  if (!date) return "On the waiting list";
  return date < todayAtLatest() ? "Date passed" : `Needed by ${showDate(date)}`;
}

export const ROLE: Record<Role, string> = { donor: "Donor", requester: "Patient or family", hospital: "Hospital", admin: "Admin" };

export const URGENCY: Record<Urgency, string> = { critical: "Critical", urgent: "Urgent", planned: "Planned" };

/** Where an alert leads. */
export const alertLink = (n: { request_id: number | null; kind: string }) =>
  n.request_id ? `/requests/${n.request_id}` : n.kind === "opd" ? "/dashboard/appointments" : "/dashboard";

/** The day and part of the day when a donor plans to come. */
export const showVisit = (v: { visit_on: string | null; visit_part: string | null }) =>
  v.visit_on ? `${showDate(v.visit_on)}, ${v.visit_part}` : "Day not given";

export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
