"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { createGroup, addGroupMembers } from "@/lib/actions";

interface CreateGroupDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function CreateGroupDialog({ open, onOpenChange }: CreateGroupDialogProps) {
  const router = useRouter();
  const [step, setStep] = useState<"name" | "emails">("name");
  const [name, setName] = useState("");
  const [emailsText, setEmailsText] = useState("");
  const [error, setError] = useState("");
  const [isPending, startTransition] = useTransition();

  function reset() {
    setStep("name");
    setName("");
    setEmailsText("");
    setError("");
  }

  function handleOpenChange(next: boolean) {
    if (!next) {
      const hadCreatedGroup = step === "emails";
      reset();
      onOpenChange(next);
      if (hadCreatedGroup) router.push("/pages");
      return;
    }
    onOpenChange(next);
  }

  function handleCreate() {
    const trimmedName = name.trim();
    if (!trimmedName) return;
    setError("");
    startTransition(async () => {
      try {
        await createGroup(trimmedName);
        setStep("emails");
        router.refresh();
      } catch (e) {
        setError(e instanceof Error ? e.message : "Failed to create group.");
      }
    });
  }

  function finish() {
    handleOpenChange(false);
    router.push("/pages");
  }

  function handleAddTeammates() {
    const emails = emailsText
      .split(/[\n,]/)
      .map((e) => e.trim())
      .filter(Boolean);
    if (emails.length === 0) { finish(); return; }

    setError("");
    startTransition(async () => {
      const failures = await addGroupMembers(emails);
      if (failures.length > 0 && failures.length === emails.length) {
        setError(failures[0].error);
        return;
      }
      finish();
    });
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-[420px]">
        {step === "name" ? (
          <>
            <DialogHeader>
              <DialogTitle>Create a group</DialogTitle>
              <DialogDescription>You&apos;ll be the creator. Add teammates by email next, or skip for now.</DialogDescription>
            </DialogHeader>
            <div>
              <label className="mb-1.5 block text-[12.5px] font-medium text-neutral-700 dark:text-neutral-300" htmlFor="new-group-name">
                Group name
              </label>
              <input
                id="new-group-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleCreate()}
                placeholder="e.g. Acme Inc."
                autoFocus
                className="w-full rounded-none border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 px-3.5 py-2.5 text-[14.5px] text-neutral-900 dark:text-neutral-100 outline-none placeholder:text-neutral-400 dark:placeholder:text-neutral-500 focus:border-neutral-400 dark:focus:border-neutral-500 focus:bg-white dark:focus:bg-neutral-800 transition-colors"
              />
              {error && <p className="mt-2 text-[13px] text-red-600 dark:text-red-400">{error}</p>}
            </div>
            <Button onClick={handleCreate} disabled={isPending || !name.trim()} className="w-full">
              {isPending ? "Creating…" : "Continue"}
            </Button>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>Add your team</DialogTitle>
              <DialogDescription>
                Add teammates by email, one per line. They will be added to your group.
              </DialogDescription>
            </DialogHeader>
            <textarea
              value={emailsText}
              onChange={(e) => setEmailsText(e.target.value)}
              placeholder={"jane@acme.com\njohn@acme.com"}
              rows={4}
              autoFocus
              className="w-full resize-none rounded-none border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 px-3.5 py-2.5 text-[14.5px] text-neutral-900 dark:text-neutral-100 outline-none placeholder:text-neutral-400 dark:placeholder:text-neutral-500 focus:border-neutral-400 dark:focus:border-neutral-500 focus:bg-white dark:focus:bg-neutral-800 transition-colors"
            />
            {error && <p className="text-[13px] text-red-600 dark:text-red-400">{error}</p>}
            <div className="flex items-center gap-2">
              <Button onClick={handleAddTeammates} disabled={isPending} className="flex-1">
                {isPending ? "Adding…" : "Add teammates"}
              </Button>
              <Button variant="ghost" onClick={finish} disabled={isPending}>
                Skip for now
              </Button>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
