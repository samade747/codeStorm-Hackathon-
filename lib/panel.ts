import type { Role } from "./service";

/** The screens under /dashboard for each role, in menu order: path, then name. */
export const VIEWS: Record<Role, [string, string][]> = {
  donor: [["help", "Patients to help"], ["donations", "Donations"], ["requests", "Your requests"], ["appointments", "OPD appointments"], ["card", "Organ donor card"]],
  requester: [["requests", "Your requests"], ["appointments", "OPD appointments"]],
  hospital: [["opd", "OPD"], ["requests", "Requests"], ["donations", "Donations"], ["stock", "Blood stock"], ["activity", "Activity"], ["staff", "Staff"]],
  admin: [["hospitals", "Hospitals"], ["accounts", "Accounts"], ["activity", "Activity"]],
};

/** The side menu. A hospital that is not verified has no desk yet, so it gets a shorter one. Staff do not manage other staff. */
export function menu(role: Role, ready: boolean, staff: boolean): [string, string][] {
  return [
    ["/dashboard", "Overview"],
    ...(ready ? VIEWS[role].filter(([path]) => !staff || path !== "staff").map(([path, name]): [string, string] => [`/dashboard/${path}`, name]) : []),
    ...(ready && role !== "admin" ? [["/requests/new", "Ask for help"] as [string, string]] : []),
    ...(role !== "admin" && role !== "hospital" ? [["/hospitals", "Hospitals and clinics"] as [string, string]] : []),
    ["/notifications", "Alerts"],
    ["/profile", "Profile"],
  ];
}
