import { todayAtLatest, type Urgency } from "./blood";
import type { Role } from "./service";

export const showDate = (date: string) =>
  new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })
    .format(new Date(`${date}T00:00:00Z`));

export function dueText(date: string | null): string {
  if (!date) return "On the waiting list";
  return date < todayAtLatest() ? "Date passed" : `Needed by ${showDate(date)}`;
}

export const ROLE: Record<Role, string> = { donor: "Donor", requester: "Patient or family", hospital: "Hospital", admin: "Admin" };

export const URGENCY: Record<Urgency, string> = { critical: "Critical", urgent: "Urgent", planned: "Planned" };

export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
