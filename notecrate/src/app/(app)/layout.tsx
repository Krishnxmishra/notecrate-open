import { AppShell } from "@/components/app-shell";

// Every authenticated app route (pages, agents, settings, profile,
// switch-account) renders under this one
// shared layout instead of each page calling <AppShell> itself. Next.js
// persists a route segment's layout across navigations within it — mounting
// AppShell (and its Suspense-wrapped SidebarServer) here once means the
// sidebar no longer unmounts and remounts (skeleton -> real icons flash) on
// every tab switch, which is what happened when each page independently
// wrapped itself in a fresh <AppShell>.
export default function AppLayout({ children }: { children: React.ReactNode }) {
  return <AppShell>{children}</AppShell>;
}
