"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Plus } from "lucide-react";
import type { UserGroupMembership } from "@/lib/data";
import { setActiveGroup } from "@/lib/actions";
import { CreateGroupDialog } from "@/components/create-group-dialog";

const ROLE_LABELS: Record<string, string> = { creator: "Creator", member: "Member" };

interface SwitchAccountClientProps {
  memberships: UserGroupMembership[];
  currentGroupId: string | null;
}

export function SwitchAccountClient({ memberships, currentGroupId }: SwitchAccountClientProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [showCreateGroup, setShowCreateGroup] = useState(false);

  function handleSwitch(groupId: string) {
    if (groupId === currentGroupId) return;
    startTransition(async () => {
      await setActiveGroup(groupId);
      router.refresh();
    });
  }

  return (
    <div className="space-y-2.5">
      {memberships.map((m) => {
        const isActive = m.groupId === currentGroupId;
        return (
          <button
            key={m.groupId}
            onClick={() => handleSwitch(m.groupId)}
            disabled={isPending || isActive}
            className="flex w-full items-center justify-between rounded-none border border-neutral-200/80 dark:border-neutral-800 bg-white dark:bg-neutral-900 px-5 py-4 text-left transition-colors hover:border-neutral-300 dark:hover:border-neutral-700 disabled:cursor-default disabled:hover:border-neutral-200/80 dark:disabled:hover:border-neutral-800"
          >
            <div className="min-w-0">
              <p className="truncate text-[16px] font-medium text-neutral-900 dark:text-neutral-100">{m.groupName}</p>
              <p className="text-[13px] text-neutral-400">{ROLE_LABELS[m.role] ?? m.role}</p>
            </div>
            {isActive && (
              <span className="flex shrink-0 items-center gap-1 rounded-none bg-neutral-100 dark:bg-neutral-800 px-3 py-1.5 text-[12px] font-medium text-neutral-600 dark:text-neutral-300">
                <Check className="h-3.5 w-3.5" />
                Active
              </span>
            )}
          </button>
        );
      })}

      <button
        onClick={() => setShowCreateGroup(true)}
        className="flex w-full items-center gap-2.5 rounded-none border border-dashed border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 px-5 py-4 text-[14.5px] font-medium text-neutral-500 dark:text-neutral-400 transition-colors hover:border-neutral-400 dark:hover:border-neutral-600 hover:text-neutral-700 dark:hover:text-neutral-200"
      >
        <Plus className="h-[18px] w-[18px]" />
        Create a group
      </button>

      <CreateGroupDialog open={showCreateGroup} onOpenChange={setShowCreateGroup} />
    </div>
  );
}
