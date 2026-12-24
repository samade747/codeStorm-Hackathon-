import { getSay, titled } from "@/lib/i18n/server";
import { ActionForm } from "@/components/ActionForm";
import { AlertList } from "@/components/panels/shared";
import { requireUser } from "@/lib/auth";
import { alertsFor } from "@/lib/queries";
import { markReadAction } from "@/app/actions";

export const generateMetadata = titled("Alerts");

export default async function Notifications() {
  const tr = await getSay();
  const user = await requireUser();
  const rows = await alertsFor(user.id, 50);
  return tr(
    <div className="medium">
      <div className="between">
        <h1>Alerts</h1>
        {rows.some((r) => !r.read) && (
          <ActionForm action={markReadAction}><button className="btn btn-ghost btn-small">Mark all as read</button></ActionForm>
        )}
      </div>
      {rows.length === 0 && <p className="empty">No alerts yet. News about your requests and donations appears here.</p>}
      {rows.length > 0 && <AlertList alerts={rows} />}
    </div>
  );
}
