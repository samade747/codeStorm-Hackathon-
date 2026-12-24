import { currentUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { expectedTime, instant, placesOf } from "@/lib/opd";

const stamp = (d: Date) => d.toISOString().replace(/[-:]|\.\d{3}/g, "");
const words = (s: string) => s.replace(/[\\;,]/g, "\\$&").replace(/\r?\n/g, " ");
/** Calendar lines may hold 75 bytes, so longer ones continue on the next line after a space. */
const fold = (line: string) => {
  let out = "", size = 0;
  for (const c of line) {
    const n = Buffer.byteLength(c);
    if (size + n > 74) { out += "\r\n "; size = 1; }
    out += c; size += n;
  }
  return out;
};

/** One of your own appointments, as a file that any calendar app opens. */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  const { id } = await params;
  const p = user && (await placesOf(await getDb(), user.id)).find((a) => String(a.place_id) === id && a.status === "booked");
  if (!p) return new Response("Not found", { status: 404 });
  const start = instant(p.time_zone, p.day, p.due || expectedTime(p, p.token));
  const file = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Qatra//Appointments//EN", "BEGIN:VEVENT",
    `UID:appointment-${p.place_id}@qatra`, `DTSTAMP:${stamp(new Date())}`,
    `DTSTART:${stamp(start)}`, `DTEND:${stamp(new Date(start.getTime() + (p.minutes || 30) * 60_000))}`,
    `SUMMARY:${words(`${p.patient_name}: ${p.doctor || p.name}`)}`, `LOCATION:${words(`${p.hospital}, ${p.address}, ${p.city}`)}`,
    `DESCRIPTION:${words(`Token ${p.token}.${p.bring && ` Bring: ${p.bring}`}`)}`,
    "END:VEVENT", "END:VCALENDAR", "",
  ].map(fold).join("\r\n");
  return new Response(file, { headers: { "content-type": "text/calendar; charset=utf-8", "content-disposition": `attachment; filename="appointment-${p.place_id}.ics"`, "cache-control": "private, no-store" } });
}
