import { Suspense } from "react";
import { SidebarServer } from "@/components/sidebar-server";
import { TopProgressBar } from "@/components/top-progress-bar";

function SidebarSkeleton() {
  return (
    <div className="glass flex h-screen w-[240px] shrink-0 flex-col border-r">
      <div className="flex h-[60px] shrink-0 items-center px-5">
        <div className="flex items-center gap-2.5">
          <div className="h-4 w-24 rounded-none bg-neutral-200/70 dark:bg-neutral-800 animate-pulse" />
        </div>
      </div>
      <div className="h-px bg-neutral-200 shrink-0" />
      {/* Group list skeleton */}
      <div className="px-3 pt-3 space-y-0.5">
        {[70, 45, 58].map((w, i) => (
          <div key={i} className="flex items-center gap-2.5 rounded-none pl-3 pr-1.5 py-2.5">
            <div className="h-3.5 rounded-none bg-neutral-200/60 dark:bg-neutral-800 animate-pulse" style={{ width: w * 1.5 }} />
          </div>
        ))}
      </div>
    </div>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex h-screen overflow-hidden">
      <Suspense fallback={null}>
        <TopProgressBar />
      </Suspense>
      <Suspense fallback={<SidebarSkeleton />}>
        <SidebarServer />
      </Suspense>
      <main className="flex flex-1 flex-col overflow-hidden">
        {children}
      </main>
    </div>
  );
}
