import { getSay, titled } from "@/lib/i18n/server";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AutoRefresh } from "@/components/AutoRefresh";
import { opdTitle } from "@/components/panels/opd";
import { getDb } from "@/lib/db";
import { clock, isClosed, opdById, queueOf } from "@/lib/opd";

export const generateMetadata = titled("Now seeing");

/** For a screen in the waiting room, or a patient's phone. It shows token numbers and never a name. */
export default async function WaitingRoom({ params }: { params: Promise<{ id: string }> }) {
  const tr = await getSay();
  const { id } = await params;
  const db = await getDb();
  const o = /^\d{1,9}$/.test(id) ? await opdById(db, Number(id)) : undefined;
  if (!o) notFound();
  const { day } = clock(o.time_zone);
  const queue = await queueOf(db, o.id, day);
  const current = queue.find((a) => a.status === "called");
  const next = queue.filter((a) => a.status === "booked");
  return tr(
    <div className="screen">
      <AutoRefresh seconds={10} />
      <h1>{o.slot_minutes ? o.doctor : opdTitle(o)}</h1>
      <p className="lead">{o.hospital}</p>
      {await isClosed(db, o.id, day) ? <p className="now-seeing"><span>Closed today</span></p>
        : <p className="now-seeing" aria-live="polite">{current ? <><span>Now seeing</span><b>{current.token}</b></> : <span>{next.length ? "Starting soon" : "Nobody is waiting"}</span>}</p>}
      {next.length > 0 && <p className="lead">Next: {next.slice(0, 5).map((a) => a.token).join(", ")}{next.length > 5 && `, and ${next.length - 5} more`}</p>}
      <p className="no-print"><Link href={`/hospitals/${o.hospital_id}`}>About {o.hospital}</Link></p>
    </div>
  );
}
