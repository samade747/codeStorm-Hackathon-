import { getSay } from "@/lib/i18n/server";
import Link from "next/link";
import type { ReactNode } from "react";
import { AlertLink } from "@/components/AlertLink";
import { LocalTime } from "@/components/LocalTime";
import { RowMark } from "@/components/Label";
import { alertLink, dueText, URGENCY } from "@/lib/format";
import { amount, count, summary } from "@/lib/kinds";
import { alertsFor, type Activity, type OwnRequest } from "@/lib/queries";

export const STATUS = { pending: "To confirm", open: "Open", fulfilled: "Secured", rejected: "Not confirmed", cancelled: "Closed" };

export async function RequestRows({ items, showHospital = true }: { items: OwnRequest[]; showHospital?: boolean }) {
  const tr = await getSay();
  return tr(
    <ul className="rows">
      {items.map((r) => (
        <li key={r.id}>
          <RowMark r={r} />
          <Link href={`/requests/${r.id}`} className="grow"><strong>{r.patient_name}</strong><small>{summary(r)}{showHospital && `, ${r.hospital}`}. {dueText(r.needed_by)}</small></Link>
          <span className={`urgency ${r.urgency}`}>{URGENCY[r.urgency]}</span>
          {r.kind !== "organ" && <span className="num">{count(r.units_filled)} of {amount(r, r.units)}</span>}
          <span className="tag">{STATUS[r.status]}</span>
        </li>
      ))}
    </ul>
  );
}

/** The numbers at the top of an overview. Each one opens the page behind it. */
export async function Tiles({ items }: { items: { label: string; value: ReactNode; href: string; alarm?: boolean }[] }) {
  const tr = await getSay();
  return tr(
    <ul className="tiles" aria-label="Your numbers">
      {items.map((t) => (
        <li key={t.label}><Link href={t.href} className={t.alarm ? "tile alarm" : "tile"}><span>{t.label}</span><b>{t.value}</b></Link></li>
      ))}
    </ul>
  );
}

export async function AlertList({ alerts }: { alerts: Awaited<ReturnType<typeof alertsFor>> }) {
  const tr = await getSay();
  return tr(
    <ul className="alerts">
      {alerts.map((n) => (
        <li key={n.id} className={n.read ? "" : "unread"}>
          {n.read ? <Link href={alertLink(n)}>{n.body}</Link> : <AlertLink id={n.id} href={alertLink(n)}>{n.body}</AlertLink>}
          <LocalTime at={new Date(n.created_at).toISOString()} />
        </li>
      ))}
    </ul>
  );
}

export async function LatestAlerts({ userId }: { userId: number }) {
  const tr = await getSay();
  const alerts = await alertsFor(userId, 3);
  return tr(
    <section>
      <div className="between"><h2>Latest alerts</h2>{alerts.length > 0 && <Link href="/notifications">See all alerts</Link>}</div>
      {alerts.length ? <AlertList alerts={alerts} /> : <p className="empty">No alerts yet.</p>}
    </section>
  );
}

/** One hospital's own list leaves out the hospital's name and number. */
export async function ActivityRows({ items, everywhere }: { items: Activity[]; everywhere?: boolean }) {
  const tr = await getSay();
  return tr(
    <ul className="rows">
      {items.map((a) => (
        <li key={a.id}>
          <span className="grow"><strong>{a.staff ?? a.name}</strong><small>{everywhere && `${a.staff ? `${a.name}, account` : "Account"} ${a.actor_id} `}{a.action}</small></span>
          <LocalTime at={new Date(a.at).toISOString()} />
        </li>
      ))}
    </ul>
  );
}
