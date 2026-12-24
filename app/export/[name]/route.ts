import { currentUser } from "@/lib/auth";
import { today } from "@/lib/blood";
import { toCsv } from "@/lib/csv";
import { getDb } from "@/lib/db";
import { KIND, type Kind } from "@/lib/kinds";
import { activityOf, hospitalStatus } from "@/lib/queries";
import { actingStaff, log } from "@/lib/service";

type Rows = Record<string, unknown>[];
type File = { columns: [string, string][]; rows: (id: number) => Promise<Rows> };

const titled = (rows: (Record<string, unknown> & { kind: Kind })[]): Rows => rows.map((r) => ({ ...r, kind: KIND[r.kind].title }));
const DAY = (column: string) => `to_char(${column} at time zone 'UTC', 'YYYY-MM-DD')`;

const HOSPITAL: Record<string, File> = {
  donations: {
    columns: [["day", "Date (UTC)"], ["donor", "Donor"], ["phone", "Phone"], ["kind", "Type"], ["blood_group", "Donor blood group"], ["item", "Item"], ["quantity", "Quantity"], ["currency", "Currency"], ["patient_name", "Patient"], ["request_id", "Request"]],
    rows: async (id) => titled(await (await getDb()).query(
      `select ${DAY("p.closed_at")} as day, u.name donor, u.phone, r.kind, case when r.kind in ('blood','platelets','plasma') then d.blood_group end blood_group, r.item, p.quantity,
              case when r.kind = 'funds' then r.currency end currency, r.patient_name, r.id request_id
       from pledges p join requests r on r.id = p.request_id join users u on u.id = p.donor_id join donors d on d.user_id = p.donor_id
       where r.hospital_id = $1 and p.status = 'donated' order by p.closed_at desc`, [id])),
  },
  appointments: {
    columns: [["day", "Day"], ["department", "Department or speciality"], ["doctor", "Doctor"], ["due", "Time"], ["token", "Token"], ["patient_name", "Patient"], ["phone", "Phone"], ["status", "Status"]],
    rows: async (id) => (await getDb()).query(
      `select a.day, o.name department, o.doctor, a.due, a.token, a.patient_name, a.phone, a.status
       from appointments a join opds o on o.id = a.opd_id where o.hospital_id = $1 order by a.day desc, o.name, a.due, a.token`, [id]),
  },
  requests: {
    columns: [["id", "Request"], ["day", "Asked on (UTC)"], ["patient_name", "Patient"], ["kind", "Type"], ["blood_group", "Blood group"], ["item", "Item"], ["units", "Needed"], ["units_filled", "Secured"], ["currency", "Currency"], ["urgency", "Urgency"], ["needed_by", "Needed by"], ["status", "Status"]],
    rows: async (id) => titled(await (await getDb()).query(
      `select id, ${DAY("created_at")} as day, patient_name, kind, blood_group, item, units, units_filled, case when kind = 'funds' then currency end currency, urgency, needed_by, status
       from requests where hospital_id = $1 order by id desc`, [id])),
  },
};
const ADMIN: Record<string, File> = {
  hospitals: {
    columns: [["id", "Account"], ["name", "Hospital"], ["license_no", "Licence"], ["address", "Address"], ["city", "City"], ["country", "Country"], ["phone", "Phone"], ["email", "Email"], ["status", "Status"], ["donations", "Donations recorded"]],
    rows: async () => (await getDb()).query(
      `select u.id, u.name, h.license_no, h.address, u.city, u.country, u.phone, u.email, h.status,
              (select count(*) from pledges p join requests r on r.id = p.request_id where r.hospital_id = u.id and p.status = 'donated')::int donations
       from hospitals h join users u on u.id = h.user_id order by u.name`),
  },
  activity: {
    columns: [["at", "Time (UTC)"], ["actor_id", "Account"], ["name", "Name"], ["staff", "Staff member"], ["action", "Action"]],
    rows: () => activityOf(null, null),
  },
};

export async function GET(_: Request, { params }: { params: Promise<{ name: string }> }) {
  const user = await currentUser();
  const { name } = await params;
  const files = user?.role === "admin" ? ADMIN
    : user?.role === "hospital" && (await hospitalStatus(user.id)) === "verified" ? HOSPITAL : {};
  if (!user || !Object.hasOwn(files, name)) return new Response("Not found", { status: 404 });
  const csv = toCsv(files[name].columns, await files[name].rows(user.id));
  // These files hold personal details, so each download is on the record.
  await actingStaff.run(user.staff?.id ?? null, async () => log(await getDb(), user.id, `downloaded the ${name} file`));
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="qatra-${name}-${today()}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
