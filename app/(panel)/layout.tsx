import type { ReactNode } from "react";
import { SideMenu } from "@/components/SideMenu";
import { requireUser } from "@/lib/auth";
import { ROLE } from "@/lib/format";
import { menu } from "@/lib/panel";
import { hospitalStatus } from "@/lib/queries";

export default async function PanelLayout({ children }: { children: ReactNode }) {
  const user = await requireUser();
  const ready = user.role !== "hospital" || (await hospitalStatus(user.id)) === "verified";
  return (
    <div className="shell">
      <aside className="side">
        <p className="side-who"><strong>{user.staff?.name ?? user.name}</strong><small>{user.staff ? `Staff, ${user.name}` : ROLE[user.role]}</small></p>
        <SideMenu items={menu(user.role, ready, !!user.staff)} />
      </aside>
      <div className="shell-body">{children}</div>
    </div>
  );
}
