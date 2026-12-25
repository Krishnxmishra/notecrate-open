"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check } from "lucide-react";
import { renameGroup, deleteGroup } from "@/lib/actions";
import { cn } from "@/lib/utils";

function SectionLabel({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <h2 className={cn("mb-3 text-[12px] font-semibold uppercase tracking-[0.08em] text-neutral-400 dark:text-neutral-500", className)}>
      {children}
    </h2>
  );
}

function Card({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("rounded-none border border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-900 divide-y divide-neutral-100 dark:divide-neutral-800", className)}>
      {children}
    </div>
  );
}

function Row({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn("px-5 py-4", className)}>{children}</div>;
}

function FieldLabel({ children }: { children: React.ReactNode }) {
  return (
    <label className="block text-[12.5px] font-medium text-neutral-500 dark:text-neutral-400 mb-2">
      {children}
    </label>
  );
}

function StatRow({ label, value }: { label: string; value: string }) {
  return (
    <Row className="flex items-center justify-between">
      <span className="text-[14.5px] text-neutral-500 dark:text-neutral-400">{label}</span>
      <span className="text-[14.5px] font-medium text-neutral-800 dark:text-neutral-200">{value}</span>
    </Row>
  );
}

function DeleteGroupZone({ groupId, groupName, canDelete }: { groupId: string; groupName: string; canDelete: boolean }) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [confirmText, setConfirmText] = useState("");
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();

  function handleDelete() {
    setError("");
    startTransition(async () => {
      try {
        await deleteGroup(groupId);
        router.push("/switch-account");
        router.refresh();
      } catch (e) {
        setError(e instanceof Error ? e.message : "Failed to delete this group.");
      }
    });
  }

  if (confirming) {
    return (
      <Row className="flex flex-col gap-3">
        <div>
          <p className="text-[15px] font-medium text-neutral-800 dark:text-neutral-200">Delete group</p>
          <p className="mt-0.5 text-[13px] text-neutral-400 dark:text-neutral-500">
            Type <span className="font-medium text-neutral-600 dark:text-neutral-300">{groupName}</span> to confirm.
          </p>
        </div>
        <input
          type="text"
          value={confirmText}
          onChange={(e) => setConfirmText(e.target.value)}
          placeholder={groupName}
          autoFocus
          className="w-full rounded-none border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 px-3.5 py-2.5 text-[14.5px] text-neutral-900 dark:text-neutral-100 outline-none placeholder:text-neutral-300 dark:placeholder:text-neutral-600 focus:border-red-400"
        />
        {error && <p className="text-[13px] text-red-600 dark:text-red-400">{error}</p>}
        <div className="flex items-center justify-end gap-2">
          <button
            onClick={() => { setConfirming(false); setConfirmText(""); setError(""); }}
            className="rounded-none border border-neutral-200 dark:border-neutral-700 px-3.5 py-2 text-[13px] text-neutral-600 dark:text-neutral-300 transition-colors hover:border-neutral-300 dark:hover:border-neutral-600"
          >
            Cancel
          </button>
          <button
            onClick={handleDelete}
            disabled={pending || confirmText !== groupName}
            className="rounded-none bg-red-600 px-3.5 py-2 text-[13px] font-medium text-white transition-colors hover:bg-red-700 disabled:opacity-40"
          >
            {pending ? "Deleting…" : "Delete group"}
          </button>
        </div>
      </Row>
    );
  }

  return (
    <Row className="flex items-center gap-4">
      <div className="flex-1 min-w-0">
        <p className="text-[15px] font-medium text-neutral-800 dark:text-neutral-200">Delete group</p>
        <p className="text-[13px] text-neutral-400 dark:text-neutral-500 mt-0.5">
          Permanently delete this group and all its pages. This cannot be undone.
        </p>
      </div>
      {canDelete ? (
        <button
          onClick={() => setConfirming(true)}
          className="shrink-0 rounded-none border border-red-300 dark:border-red-800 px-3.5 py-2 text-[13px] font-medium text-red-600 dark:text-red-500 transition-colors hover:bg-red-50 dark:hover:bg-red-950/30"
        >
          Delete
        </button>
      ) : (
        <span className="shrink-0 text-[13px] text-neutral-400 dark:text-neutral-500">Creator only</span>
      )}
    </Row>
  );
}

export function GroupGeneralClient({
  groupId,
  groupName,
  createdAt,
  memberCount,
  isCreator,
}: {
  groupId: string;
  groupName: string;
  createdAt: string;
  memberCount: number;
  isCreator: boolean;
}) {
  const [nameValue, setNameValue] = useState(groupName);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");
  const [isPending, startTransition] = useTransition();

  function handleSave(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = nameValue.trim();
    if (!trimmed || trimmed === groupName) return;
    setError("");
    startTransition(async () => {
      try {
        await renameGroup(groupId, trimmed);
        setSaved(true);
        setTimeout(() => setSaved(false), 2000);
      } catch (e) {
        setError(e instanceof Error ? e.message : "Failed to rename group.");
      }
    });
  }

  const createdLabel = new Date(createdAt).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });

  return (
    <div className="flex-1 overflow-y-auto p-8 bg-background dark:bg-neutral-950">
      <div className="mx-auto max-w-lg space-y-8">

        {/* NAME */}
        <section>
          <SectionLabel>Group name</SectionLabel>
          <form onSubmit={handleSave}>
            <Card>
              <Row>
                <FieldLabel>Name</FieldLabel>
                <input
                  type="text"
                  value={nameValue}
                  onChange={(e) => setNameValue(e.target.value)}
                  disabled={!isCreator}
                  placeholder="Group name"
                  className="w-full rounded-none border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 px-3.5 py-2.5 text-[14.5px] text-neutral-900 dark:text-neutral-100 outline-none placeholder:text-neutral-400 focus:border-neutral-400 dark:focus:border-neutral-500 focus:bg-white dark:focus:bg-neutral-800 transition-colors disabled:cursor-not-allowed disabled:opacity-60"
                />
                {error && <p className="mt-2 text-[13px] text-red-600 dark:text-red-400">{error}</p>}
              </Row>
              {isCreator && (
                <Row className="flex justify-end">
                  <button
                    type="submit"
                    disabled={isPending || !nameValue.trim() || nameValue.trim() === groupName}
                    className={cn(
                      "flex items-center gap-1.5 rounded-none px-4 py-2 text-[13px] font-medium text-white transition-all duration-200",
                      saved
                        ? "bg-brand hover:bg-brand"
                        : "bg-neutral-900 dark:bg-white dark:text-neutral-900 hover:bg-neutral-700 dark:hover:bg-neutral-200 disabled:opacity-40"
                    )}
                  >
                    {saved && <Check className="h-3.5 w-3.5" />}
                    {saved ? "Saved" : isPending ? "Saving…" : "Save"}
                  </button>
                </Row>
              )}
            </Card>
          </form>
        </section>

        {/* OVERVIEW */}
        <section>
          <SectionLabel>Overview</SectionLabel>
          <Card>
            <StatRow label="Members" value={String(memberCount)} />
            <StatRow label="Created" value={createdLabel} />
          </Card>
        </section>

        {/* DANGER ZONE */}
        <section>
          <SectionLabel className="text-red-500 dark:text-red-500">Danger zone</SectionLabel>
          <div className="overflow-hidden rounded-none border border-red-200 dark:border-red-900/50 bg-white dark:bg-neutral-900">
            <DeleteGroupZone groupId={groupId} groupName={groupName} canDelete={isCreator} />
          </div>
        </section>

        <div className="h-4" />
      </div>
    </div>
  );
}
