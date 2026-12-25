import { getSidebarBundle } from "@/lib/db";
import { listPages } from "@/lib/pages";
import { Sidebar } from "@/components/sidebar";

export async function SidebarServer() {
  const [{ group, memberships, user }, pages] = await Promise.all([
    getSidebarBundle(),
    listPages(),
  ]);

  return (
    <Sidebar
      currentGroupId={group?.id ?? null}
      memberships={memberships}
      userEmail={user?.name ?? user?.email ?? null}
      pages={pages.map((p) => ({ id: p.id, title: p.title }))}
    />
  );
}
