"use client";

import { useLayoutEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Bot, Check, ChevronsUpDown, FileText, Plus, Settings, Users } from "lucide-react";
import { cn } from "@/lib/utils";
import { setActiveGroup } from "@/lib/actions";
import { CreateGroupDialog } from "@/components/create-group-dialog";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { NewPageForm } from "@/app/(app)/pages/new-page-form";
import type { UserGroupMembership } from "@/lib/data";

interface SidebarProps {
  currentGroupId?: string | null;
  memberships?: UserGroupMembership[];
  userEmail?: string | null;
  pages?: { id: string; title: string }[];
}

// Pages first. The group is one switcher at the top; the active group's pages
// are the main list; Members, Connect your AI and Settings sit underneath.
//
// Motion (restrained, all off with reduced motion, see globals.css):
// - one Blue bar slides between page rows when the page changes (180ms)
// - the page list cross-fades in when you switch groups (160ms)
// - the switcher menu opens from its trigger (Radix + tw-animate)
// Nothing animates on first load.
export function Sidebar({ currentGroupId, memberships, userEmail, pages }: SidebarProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [isPending, startTransition] = useTransition();
  const [showCreateGroup, setShowCreateGroup] = useState(false);
  const [showNewPage, setShowNewPage] = useState(false);

  const groups = memberships ?? [];
  const current = groups.find((m) => m.groupId === currentGroupId) ?? null;
  const pageList = pages ?? [];

  const tab = searchParams.get("tab");
  const onMembers = pathname === "/settings" && tab === "members";
  const onSettings = pathname === "/settings" && !onMembers;
  const onAgents = pathname === "/agents";

  function switchTo(groupId: string) {
    if (groupId === currentGroupId) return;
    startTransition(async () => {
      await setActiveGroup(groupId);
      router.push("/pages");
      router.refresh();
    });
  }

  return (
    <aside className="glass flex h-screen w-[248px] shrink-0 flex-col border-r">
      <div className="flex h-14 shrink-0 items-center px-4">
        <Link href="/" className="flex items-center gap-2.5">
          <span className="text-[15px] font-semibold tracking-[-0.02em] text-neutral-950">NoteCrate</span>
        </Link>
      </div>

      {/* Group switcher */}
      <div className="shrink-0 px-3 pb-3">
        <DropdownMenu>
          <DropdownMenuTrigger
            disabled={isPending}
            className="flex w-full items-center gap-2.5 border border-neutral-200 bg-white px-3 py-2 text-left transition-colors hover:border-neutral-300 data-[state=open]:border-neutral-400 disabled:opacity-60"
          >
            <span className="flex h-6 w-6 shrink-0 items-center justify-center bg-neutral-900 text-[11px] font-semibold text-white">
              {(current?.groupName ?? "?").charAt(0).toUpperCase()}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[14px] font-medium text-neutral-950">{current?.groupName ?? "No group"}</span>
              <span className="block text-[12px] text-neutral-500">
                {groups.length > 1 ? `${groups.length} groups` : "Your group"}
              </span>
            </span>
            <ChevronsUpDown className="h-4 w-4 shrink-0 text-neutral-400" aria-hidden />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" sideOffset={6} className="w-[var(--radix-dropdown-menu-trigger-width)] min-w-[224px]">
            <DropdownMenuLabel className="text-[12px] font-normal text-neutral-500">Switch group</DropdownMenuLabel>
            {groups.map((m) => (
              <DropdownMenuItem key={m.groupId} onSelect={() => switchTo(m.groupId)} className="gap-2.5 py-2 text-[14px]">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center bg-neutral-100 text-[10px] font-semibold text-neutral-700">
                  {m.groupName.charAt(0).toUpperCase()}
                </span>
                <span className="min-w-0 flex-1 truncate">{m.groupName}</span>
                {m.groupId === currentGroupId && <Check className="h-4 w-4 text-brand" aria-label="Current group" />}
              </DropdownMenuItem>
            ))}
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => setShowCreateGroup(true)} className="gap-2.5 py-2 text-[14px]">
              <Plus className="h-4 w-4" aria-hidden />
              New group
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {/* Pages */}
      <div className="flex shrink-0 items-center justify-between px-5 pb-1 pt-2">
        <span className="text-[13px] font-medium text-neutral-500">Pages</span>
        <button
          type="button"
          onClick={() => setShowNewPage(true)}
          aria-label="New page"
          className="-mr-1.5 p-1.5 text-neutral-400 transition-colors hover:bg-neutral-100 hover:text-neutral-900"
        >
          <Plus className="h-4 w-4" aria-hidden />
        </button>
      </div>
      <div className={cn("min-h-0 flex-1 overflow-y-auto px-3 pb-3 transition-opacity", isPending && "opacity-50")}>
        <PageList key={currentGroupId ?? "none"} pages={pageList} pathname={pathname} onNewPage={() => setShowNewPage(true)} />
      </div>

      {/* Group-level places */}
      <nav aria-label="Group" className="shrink-0 border-t border-neutral-200 px-3 py-2">
        <NavItem href="/settings?tab=members" active={onMembers} icon={<Users className="h-4 w-4" aria-hidden />}>
          Members
        </NavItem>
        <NavItem
          href="/agents"
          active={onAgents}
          icon={<Bot className="h-4 w-4" aria-hidden />}
        >
          Connect your AI
        </NavItem>
        <NavItem href="/settings" active={onSettings} icon={<Settings className="h-4 w-4" aria-hidden />}>
          Settings
        </NavItem>
      </nav>

      {userEmail && (
        <div className="shrink-0 border-t border-neutral-200 px-3 py-2.5">
          <Link
            href="/profile"
            className={cn("flex items-center gap-2.5 px-2 py-1.5 transition-colors hover:bg-neutral-100", pathname === "/profile" && "bg-neutral-100")}
          >
            <span className="flex h-7 w-7 shrink-0 items-center justify-center bg-neutral-900 text-[11px] font-semibold text-white">
              {userEmail.charAt(0).toUpperCase()}
            </span>
            <span className="truncate text-[13px] text-neutral-600">{userEmail}</span>
          </Link>
        </div>
      )}

      <Dialog open={showNewPage} onOpenChange={setShowNewPage}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>New page</DialogTitle>
            <DialogDescription>One page per subject, like Pricing or Onboarding. Your team&apos;s AIs fill it in as you work.</DialogDescription>
          </DialogHeader>
          <NewPageForm onDone={() => setShowNewPage(false)} />
        </DialogContent>
      </Dialog>
      <CreateGroupDialog open={showCreateGroup} onOpenChange={setShowCreateGroup} />
    </aside>
  );
}

// The active group's pages, with one indicator bar that slides to the active
// row. Remounted (keyed by group) on a group switch, which plays the
// cross-fade; the very first mount on page load does not animate.
let sidebarMounted = false;

function PageList({
  pages,
  pathname,
  onNewPage,
}: {
  pages: { id: string; title: string }[];
  pathname: string;
  onNewPage: () => void;
}) {
  const listRef = useRef<HTMLUListElement>(null);
  const barRef = useRef<HTMLSpanElement>(null);
  const placed = useRef(false);
  const [fadeIn] = useState(() => sidebarMounted);

  useLayoutEffect(() => {
    sidebarMounted = true;
  }, []);

  // Move the bar to the active row by writing to the DOM directly: the first
  // placement is instant, later moves slide (the transition class is added
  // only after the bar has a position).
  useLayoutEffect(() => {
    const bar = barRef.current;
    if (!bar) return;
    const row = listRef.current?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!row) {
      bar.style.opacity = "0";
      return;
    }
    bar.style.opacity = "1";
    bar.style.height = `${row.offsetHeight}px`;
    bar.style.transform = `translateY(${row.offsetTop}px)`;
    if (!placed.current) {
      placed.current = true;
      requestAnimationFrame(() => bar.classList.add("nc-page-bar-move"));
    }
  }, [pathname, pages]);

  if (pages.length === 0) {
    return (
      <div className={cn("px-2 py-3", fadeIn && "nc-list-in")}>
        <p className="text-[13px] leading-[1.5] text-neutral-500">No pages yet. Make one per subject, like Pricing.</p>
        <button
          type="button"
          onClick={onNewPage}
          className="mt-2 text-[13px] font-medium text-neutral-950 underline decoration-neutral-300 underline-offset-4 hover:decoration-neutral-950"
        >
          Create the first page
        </button>
      </div>
    );
  }

  return (
    <ul ref={listRef} className={cn("relative", fadeIn && "nc-list-in")}>
      <span ref={barRef} aria-hidden className="absolute left-0 top-0 w-[2px] bg-brand opacity-0" />
      {pages.map((p) => {
        const active = pathname === `/pages/${p.id}`;
        return (
          <li key={p.id}>
            <Link
              href={`/pages/${p.id}`}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex items-center gap-2.5 px-3 py-[7px] text-[14px] transition-colors duration-150",
                active ? "bg-neutral-100 font-medium text-neutral-950" : "text-neutral-600 hover:bg-neutral-50 hover:text-neutral-950"
              )}
            >
              <FileText className={cn("h-4 w-4 shrink-0", active ? "text-neutral-700" : "text-neutral-400")} aria-hidden />
              <span className="truncate">{p.title}</span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

function NavItem({
  href,
  active,
  icon,
  children,
}: {
  href: string;
  active: boolean;
  icon: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex items-center gap-2.5 px-3 py-[7px] text-[14px] transition-colors duration-150",
        active
          ? "bg-neutral-100 font-medium text-neutral-950 shadow-[inset_2px_0_0_var(--brand)]"
          : "text-neutral-600 hover:bg-neutral-50 hover:text-neutral-950"
      )}
    >
      <span className={active ? "text-neutral-700" : "text-neutral-400"}>{icon}</span>
      <span className="min-w-0 flex-1 truncate">{children}</span>
    </Link>
  );
}
