"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { UserPlus, X, MoreHorizontal } from "lucide-react";
import type { GroupMember, UserRole } from "@/lib/data";
import { addGroupMember, removeUser } from "@/lib/actions";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

interface MembersClientProps {
  members: GroupMember[];
  myUserId: string | null;
  myRole: UserRole | null;
}

const ROLE_LABEL: Record<UserRole, string> = { creator: "Creator", member: "Member" };

// Mirrors removeUser's own permission rule (lib/actions.ts) so the UI never
// offers a control the server would just reject — only the creator can
// remove someone, and never themselves (they'd have to transfer creator
// status or delete the group instead).
function canManage(myRole: UserRole | null, target: GroupMember, isSelf: boolean): boolean {
  if (myRole !== "creator") return false;
  if (target.role === "creator") return false;
  if (isSelf) return false;
  return true;
}

function MemberRow({
  member,
  isSelf,
  myRole,
  onChanged,
}: {
  member: GroupMember;
  isSelf: boolean;
  myRole: UserRole | null;
  onChanged: () => void;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState("");
  const manageable = canManage(myRole, member, isSelf);

  function handleRemove() {
    setError("");
    startTransition(async () => {
      try {
        await removeUser(member.userId);
        router.refresh();
        onChanged();
      } catch (e) {
        setError(e instanceof Error ? e.message : "Failed to remove member.");
      }
    });
  }

  return (
    <div className="flex flex-col gap-1 px-5 py-4">
      <div className="flex items-center gap-3.5">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-none bg-neutral-900 text-[13px] font-bold text-white dark:bg-white dark:text-neutral-900">
          {(member.name || member.email)[0]?.toUpperCase()}
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[15px] text-neutral-900 dark:text-neutral-100">
            {member.name || member.email} {isSelf && <span className="text-neutral-400">(you)</span>}
          </p>
          <p className="truncate text-[13px] text-neutral-400">{member.email}</p>
        </div>
        <span className="shrink-0 rounded-none bg-neutral-100 dark:bg-neutral-800 px-2.5 py-1 text-[12px] font-medium text-neutral-600 dark:text-neutral-300">
          {ROLE_LABEL[member.role]}
        </span>
        {manageable && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0" disabled={isPending}>
                <MoreHorizontal className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-44">
              <DropdownMenuItem
                className="text-[14px] text-destructive focus:text-destructive"
                onSelect={handleRemove}
              >
                Remove from group
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
      {error && <p className="pl-[54px] text-[13px] text-red-600 dark:text-red-400">{error}</p>}
    </div>
  );
}

function AddMemberForm({ onDone }: { onDone: () => void }) {
  const router = useRouter();
  const [emailsText, setEmailsText] = useState("");
  const [error, setError] = useState("");
  const [statusLines, setStatusLines] = useState<string[]>([]);
  const [isPending, startTransition] = useTransition();

  function handleAdd() {
    const emails = emailsText
      .split(/[\n,]/)
      .map((e) => e.trim())
      .filter(Boolean);
    if (emails.length === 0) return;

    setError("");
    setStatusLines([]);
    startTransition(async () => {
      const results: string[] = [];
      const failures: string[] = [];
      for (const email of emails) {
        try {
          const result = await addGroupMember(email);
          results.push(`${result.email} added`);
        } catch (e) {
          failures.push(`${email}: ${e instanceof Error ? e.message : "failed to add"}`);
        }
      }
      if (results.length === 0 && failures.length > 0) {
        setError(failures[0]);
        return;
      }
      setStatusLines([...results, ...failures]);
      setEmailsText("");
      router.refresh();
    });
  }

  return (
    <div className="border-b border-neutral-100 dark:border-neutral-800 p-5">
      <textarea
        value={emailsText}
        onChange={(e) => setEmailsText(e.target.value)}
        placeholder={"jane@acme.com\njohn@acme.com"}
        rows={3}
        autoFocus
        className="mb-2.5 w-full resize-none rounded-none border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 px-3.5 py-3 text-[14px] text-neutral-900 dark:text-neutral-100 outline-none placeholder:text-neutral-400 focus:border-neutral-400 dark:focus:border-neutral-500 transition-colors"
      />
      {error && <p className="mb-2.5 text-[13px] text-red-600 dark:text-red-400">{error}</p>}
      {statusLines.length > 0 && (
        <ul className="mb-2.5 space-y-1">
          {statusLines.map((line, i) => (
            <li key={i} className="text-[13px] text-neutral-500 dark:text-neutral-400">{line}</li>
          ))}
        </ul>
      )}
      <div className="flex items-center gap-2">
        <Button onClick={handleAdd} disabled={isPending || emailsText.trim().length === 0}>
          {isPending ? "Adding…" : "Add"}
        </Button>
        <Button variant="ghost" onClick={onDone} disabled={isPending}>
          {statusLines.length > 0 ? "Done" : "Cancel"}
        </Button>
      </div>
    </div>
  );
}

export function MembersClient({ members, myUserId, myRole }: MembersClientProps) {
  const [showAdd, setShowAdd] = useState(false);

  return (
    <div className="flex-1 overflow-y-auto bg-background dark:bg-neutral-950 p-8">
      <div className="mx-auto max-w-2xl space-y-5">
        <div className="overflow-hidden rounded-none border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900">
          <div className="flex items-center justify-between border-b border-neutral-100 dark:border-neutral-800 px-5 py-3">
            <span className="text-[12px] font-semibold uppercase tracking-wide text-neutral-400">
              {members.length} member{members.length !== 1 ? "s" : ""}
            </span>
            <Button
              size="sm"
              variant="ghost"
              className="h-8 gap-1.5 px-2.5 text-[13px]"
              onClick={() => setShowAdd((v) => !v)}
            >
              {showAdd ? <X className="h-4 w-4" /> : <UserPlus className="h-4 w-4" />}
              {showAdd ? "Close" : "Add by email"}
            </Button>
          </div>
          {showAdd && <AddMemberForm onDone={() => setShowAdd(false)} />}
          <div className="divide-y divide-neutral-100 dark:divide-neutral-800">
            {members.map((m) => (
              <MemberRow
                key={m.id}
                member={m}
                isSelf={m.userId === myUserId}
                myRole={myRole}
                onChanged={() => {}}
              />
            ))}
          </div>
        </div>

      </div>
    </div>
  );
}
