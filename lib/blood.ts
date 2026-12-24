// Pure donation rules: no database, no framework. Everything medical lives here
// so that a hospital can review it in one place.

export const GROUPS = ["O-", "O+", "A-", "A+", "B-", "B+", "AB-", "AB+"] as const;
export type Group = (typeof GROUPS)[number];
export type Urgency = "critical" | "urgent" | "planned";
export type Gender = "male" | "female";

export const isGroup = (v: unknown): v is Group => GROUPS.includes(v as Group);

const abo = (g: Group) => g.slice(0, -1);
const rhPositive = (g: Group) => g.endsWith("+");

/** The three things a blood donor can give. "blood" means whole blood, matched as red cells. */
export type BloodKind = "blood" | "platelets" | "plasma";

const antigens = (g: Group) => (abo(g) === "O" ? [] : abo(g).split(""));
const within = (a: Group, b: Group) => antigens(a).every((x) => antigens(b).includes(x));

/**
 * Red cells: the patient must already carry every ABO and Rh antigen the donor has.
 * Plasma: the other way round for ABO, and Rh does not matter.
 * Platelets: A, B and O suit any patient, AB only AB, and Rh negative patients
 * are kept to Rh negative donors.
 */
export function canGive(donor: Group, patient: Group, kind: BloodKind = "blood"): boolean {
  if (kind === "plasma") return within(patient, donor);
  const rhOk = !rhPositive(donor) || rhPositive(patient);
  if (kind === "platelets") return rhOk && (abo(donor) !== "AB" || abo(patient) === "AB");
  return rhOk && within(donor, patient);
}

export const donorsFor = (patient: Group, kind: BloodKind = "blood") =>
  GROUPS.filter((g) => canGive(g, patient, kind));

// WHO donor selection guidelines: 18 to 65 years, at least 50 kg, 12 weeks (men) or
// 16 weeks (women) between whole blood donations, and 4 weeks before or between
// platelet donations. WHO allows plasma after 2 weeks; we keep to the safer 4.
export const RULES = {
  minAge: 18,
  maxAge: 65,
  minWeightKg: 50,
  restDays: { male: 12 * 7, female: 16 * 7 },
  apheresisRestDays: 4 * 7,
} as const;

const dateIn = (timeZone: string) => new Intl.DateTimeFormat("en-CA", { timeZone }).format(new Date());

/** Today's date in UTC, as YYYY-MM-DD. Hospitals and donors can be in any time zone. */
export const today = () => dateIn("UTC");
/** The date where the day ends last. A deadline has only passed once it is over everywhere. */
export const todayAtLatest = () => dateIn("Etc/GMT+12");
/** The date where the day starts first. Anything after this is in the future for everyone. */
export const todayAtEarliest = () => dateIn("Etc/GMT-14");

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function ageOn(dob: string, date: string): number {
  const years = Number(date.slice(0, 4)) - Number(dob.slice(0, 4));
  return date.slice(5) < dob.slice(5) ? years - 1 : years;
}

export type DonorHealth = {
  gender: Gender;
  dob: string;
  weight_kg: number;
  /** Last whole blood donation. */
  last_donation: string | null;
  /** Last platelet or plasma donation. */
  last_apheresis: string | null;
};

export type Eligibility = { ok: boolean; reason: string | null; nextDate: string | null };

export function eligibility(d: DonorHealth, kind: BloodKind = "blood", on = today()): Eligibility {
  const no = (reason: string, nextDate: string | null = null) => ({ ok: false, reason, nextDate });
  const age = ageOn(d.dob, on);
  if (age < RULES.minAge) return no(`Donors must be at least ${RULES.minAge}.`);
  if (age > RULES.maxAge) return no(`Donors must be ${RULES.maxAge} or younger.`);
  if (d.weight_kg < RULES.minWeightKg) return no(`Donors must weigh at least ${RULES.minWeightKg} kg.`);
  const ready = [
    d.last_donation && addDays(d.last_donation, kind === "blood" ? RULES.restDays[d.gender] : RULES.apheresisRestDays),
    d.last_apheresis && addDays(d.last_apheresis, RULES.apheresisRestDays),
  ].filter((x): x is string => !!x).sort();
  const nextDate = ready.at(-1);
  if (nextDate && on < nextDate) return no("Your body is still recovering from your last donation.", nextDate);
  return { ok: true, reason: null, nextDate: null };
}

export type Candidate = DonorHealth & { user_id: number; blood_group: Group };

/**
 * Best donors first. An exact group match always beats a merely compatible one.
 * For red cells O- goes last, because it is the only blood that O- patients can
 * receive. Ties go to whoever has rested longest.
 */
export function rankDonors<T extends Candidate>(donors: T[], patient: Group, kind: BloodKind = "blood", on = today()): T[] {
  const tier = (d: T) => {
    if (d.blood_group === patient) return 0;
    if (kind === "blood") return d.blood_group === "O-" ? 2 : 1;
    return abo(d.blood_group) === abo(patient) ? 1 : 2;
  };
  const last = (d: T) => [d.last_donation ?? "", d.last_apheresis ?? ""].sort()[1];
  return donors
    .filter((d) => canGive(d.blood_group, patient, kind) && eligibility(d, kind, on).ok)
    .sort((a, b) => tier(a) - tier(b) || last(a).localeCompare(last(b)) || a.user_id - b.user_id);
}

/** Who to alert first. Critical calls everyone; otherwise about three donors per unit. */
export function firstCall<T extends Candidate>(
  ranked: T[],
  patient: Group,
  urgency: Urgency,
  units: number,
): T[] {
  if (urgency === "critical") return ranked;
  const exact = ranked.filter((d) => d.blood_group === patient).length;
  return ranked.slice(0, Math.max(exact, units * 3));
}
