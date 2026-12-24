import { getSay } from "@/lib/i18n/server";
import type { ReactNode } from "react";
import { SideMenu } from "@/components/SideMenu";
import { requireUser } from "@/lib/auth";
import { ROLE } from "@/lib/format";
import { menu } from "@/lib/panel";
import { FACILITY } from "@/lib/places";
import { hospitalStatus, hospitalType } from "@/lib/queries";

export default async function PanelLayout({ children }: { children: ReactNode }) {
  const tr = await getSay();
  const user = await requireUser();
  const ready = user.role !== "hospital" || (await hospitalStatus(user.id)) === "verified";
  const type = user.role === "hospital" ? await hospitalType(user.id) : undefined;
  return tr(
    <div className="shell">
      <aside className="side">
        <p className="side-who"><strong>{user.staff?.name ?? user.name}</strong><small>{user.staff ? `Staff, ${user.name}` : type ? FACILITY[type] : ROLE[user.role]}</small></p>
        <SideMenu items={menu(user.role, ready, !!user.staff)} />
      </aside>
      <div className="shell-body">{children}</div>
    </div>
  );
}
