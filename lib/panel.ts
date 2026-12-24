import type { Role } from "./service";

/** The screens under /dashboard for each role, in menu order: path, then name. */
export const VIEWS: Record<Role, [string, string][]> = {
  donor: [["help", "Patients to help"], ["donations", "Donations"], ["requests", "Your requests"], ["card", "Organ donor card"]],
  requester: [["requests", "Your requests"]],
  hospital: [["requests", "Requests"], ["donations", "Donations"], ["stock", "Blood stock"]],
  admin: [["hospitals", "Hospitals"], ["accounts", "Accounts"], ["activity", "Activity"]],
};

/** The side menu. A hospital that is not verified has no desk yet, so it gets a shorter one. */
export function menu(role: Role, ready: boolean): [string, string][] {
  return [
    ["/dashboard", "Overview"],
    ...(ready ? VIEWS[role].map(([path, name]): [string, string] => [`/dashboard/${path}`, name]) : []),
    ...(ready && role !== "admin" ? [["/requests/new", "Ask for help"] as [string, string]] : []),
    ["/notifications", "Alerts"],
    ["/profile", "Profile"],
  ];
}
