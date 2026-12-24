// ISO 3166 country codes. Names come from the platform, so there is no list of names to maintain.
export const COUNTRY_CODES = `AD AE AF AG AI AL AM AO AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BW BY BZ
CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD
GE GF GG GH GI GL GM GN GP GQ GR GT GU GW GY HK HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP
KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE
NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SK SL SM
SN SO SR SS ST SV SX SY SZ TC TD TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT
ZA ZM ZW`.split(/\s+/);

const names = new Intl.DisplayNames("en", { type: "region" });
const money = new Intl.DisplayNames("en", { type: "currency" });

export const countryName = (code: string) => names.of(code) ?? code;
export const isCountry = (v: unknown): v is string => COUNTRY_CODES.includes(v as string);
export const isCurrency = (v: unknown): v is string => Intl.supportedValuesOf("currency").includes(v as string);

/** Choices for a select box, sorted by name. */
export const countryOptions = (): [string, string][] =>
  COUNTRY_CODES.map((c): [string, string] => [c, countryName(c)]).sort((a, b) => a[1].localeCompare(b[1], "en"));
export const currencyOptions = (): [string, string][] =>
  Intl.supportedValuesOf("currency").map((c): [string, string] => [c, `${c}, ${money.of(c)}`]);

/** The kinds of place that can join. They all work the same way. */
export const FACILITY = { hospital: "Hospital", clinic: "Clinic", blood_bank: "Blood bank" } as const;
export type Facility = keyof typeof FACILITY;

export function isTimeZone(v: unknown): v is string {
  try {
    return typeof v === "string" && !!v && !!new Intl.DateTimeFormat("en", { timeZone: v });
  } catch {
    return false;
  }
}
export const zoneOptions = (): [string, string][] =>
  ["UTC", ...Intl.supportedValuesOf("timeZone").filter((z) => z !== "UTC")].map((z): [string, string] => [z, z.replaceAll("_", " ")]);
