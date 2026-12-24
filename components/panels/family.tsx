import { getSay } from "@/lib/i18n/server";
import Link from "next/link";
import { Progress } from "@/components/Label";
import { getDb } from "@/lib/db";
import { dueText } from "@/lib/format";
import { summary } from "@/lib/kinds";
import { requestsBy } from "@/lib/queries";
import type { User } from "@/lib/service";
import { LatestAlerts, RequestRows, STATUS, Tiles } from "./shared";

export async function FamilyHome({ user }: { user: User }) {
  const tr = await getSay();
  const items = await requestsBy("requester_id", user.id);
  const [n] = await (await getDb()).query<{ coming: number; received: number }>(
    `select (count(*) filter (where p.status = 'pledged'))::int coming, (count(*) filter (where p.status = 'donated'))::int received
     from pledges p join requests r on r.id = p.request_id where r.requester_id = $1`, [user.id]);
  const active = items.filter((r) => r.status === "pending" || r.status === "open");
  const pending = active.filter((r) => r.status === "pending").length;
  return tr(
    <>
      <div className="between">
        <div><h1>Hello, {user.name}</h1><p className="lead">Follow each request here, from the hospital&apos;s check to the last donation.</p></div>
        <Link href="/requests/new" className="btn">Ask for help</Link>
      </div>
      <Tiles items={[
        { label: "Open requests", value: active.length - pending, href: "/dashboard/requests" },
        { label: "With the hospital", value: pending, href: "/dashboard/requests" },
        { label: "Donors on the way", value: n.coming, href: "/dashboard/requests" },
        { label: "Donations received", value: n.received, href: "/dashboard/requests" },
      ]} />
      <section>
        <h2>Active requests</h2>
        {active.length ? (
          <div className="board">{active.map((r) => (
            <Link key={r.id} href={`/requests/${r.id}`} className="panel case">
              <span className="between"><strong>{r.patient_name}</strong><small>{r.status === "pending" ? "With the hospital" : STATUS[r.status]}</small></span>
              <span>{summary(r)}</span>
              {r.kind !== "organ" && <Progress r={r} />}
              <small>{r.hospital}. {r.status === "pending" ? "Waiting for the hospital to confirm." : `${dueText(r.needed_by)}.`}</small>
            </Link>
          ))}</div>
        ) : <p className="empty">Nothing is active. Before you ask, have the patient&apos;s hospital, blood group and the amount needed ready.</p>}
      </section>
      <LatestAlerts userId={user.id} />
    </>
  );
}

/** Everything one person has asked for. Donors can ask too. */
export async function MyRequests({ user }: { user: User }) {
  const tr = await getSay();
  const items = await requestsBy("requester_id", user.id);
  return tr(
    <section>
      <div className="between"><h1>Your requests</h1><Link href="/requests/new" className="btn">Ask for help</Link></div>
      {items.length ? <RequestRows items={items} />
        : <p className="empty">You have not asked for anything yet. Have the patient&apos;s hospital, blood group and the amount needed ready.</p>}
    </section>
  );
}
