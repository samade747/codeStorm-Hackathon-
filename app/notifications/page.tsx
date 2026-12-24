import Link from "next/link";
import { ActionForm } from "@/components/ActionForm";
import { LocalTime } from "@/components/LocalTime";
import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { markReadAction } from "../actions";

export const metadata = { title: "Alerts" };

type Row = { id: number; request_id: number | null; kind: string; body: string; read: boolean; created_at: Date };

export default async function Notifications() {
  const user = await requireUser();
  const rows = await (await getDb()).query<Row>(
    `select * from notifications where user_id = $1 order by id desc limit 50`, [user.id],
  );
  return (
    <div className="medium">
      <div className="between">
        <h1>Alerts</h1>
        {rows.some((r) => !r.read) && (
          <ActionForm action={markReadAction}><button className="btn btn-ghost btn-small">Mark all as read</button></ActionForm>
        )}
      </div>
      {rows.length === 0 && <p className="empty">No alerts yet. News about your requests and donations appears here.</p>}
      <ul className="alerts">
        {rows.map((n) => (
          <li key={n.id} className={n.read ? "" : "unread"}>
            <Link href={n.request_id ? `/requests/${n.request_id}` : "/dashboard"}>{n.body}</Link>
            <LocalTime at={new Date(n.created_at).toISOString()} />
          </li>
        ))}
      </ul>
    </div>
  );
}
