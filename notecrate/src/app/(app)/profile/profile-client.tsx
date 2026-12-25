"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { updateProfile, deleteAccount, signOut } from "@/lib/actions";
import { LogOut, Check } from "lucide-react";
import { cn } from "@/lib/utils";

// ---- Delete account ----

function DeleteAccountButton() {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [pending, startTransition] = useTransition();

  function handleDelete() {
    startTransition(async () => {
      await deleteAccount();
      router.push("/");
    });
  }

  if (confirming) {
    return (
      <div className="flex shrink-0 items-center gap-2">
        <button
          onClick={() => setConfirming(false)}
          className="rounded-none border border-neutral-200 px-3.5 py-2 text-[13px] text-neutral-600 transition-colors hover:border-neutral-300"
        >
          Cancel
        </button>
        <button
          onClick={handleDelete}
          disabled={pending}
          className="rounded-none bg-red-600 px-3.5 py-2 text-[13px] font-medium text-white transition-colors hover:bg-red-700 disabled:opacity-60"
        >
          {pending ? "Deleting…" : "Confirm delete"}
        </button>
      </div>
    );
  }

  return (
    <button
      onClick={() => setConfirming(true)}
      className="shrink-0 rounded-none border border-red-300 dark:border-red-800 px-3.5 py-2 text-[13px] font-medium text-red-600 dark:text-red-500 transition-colors hover:bg-red-50 dark:hover:bg-red-950/30"
    >
      Delete
    </button>
  );
}


// ---- Reusable primitives ----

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
  return (
    <div className={cn("px-5 py-4", className)}>
      {children}
    </div>
  );
}

function FieldLabel({ children }: { children: React.ReactNode }) {
  return (
    <label className="block text-[12.5px] font-medium text-neutral-500 dark:text-neutral-400 mb-2">
      {children}
    </label>
  );
}

// ---- Main component ----
export function ProfileClient({
  email,
  name,
}: {
  email: string | null;
  name: string | null;
}) {
  const router = useRouter();

  // Profile
  const [nameValue, setNameValue] = useState(name ?? "");
  const [saved, setSaved] = useState(false);
  const [isPending, startTransition] = useTransition();

  async function handleSignOut() {
    await signOut();
    router.push("/login");
    router.refresh();
  }

  function handleSave(e: React.FormEvent) {
    e.preventDefault();
    startTransition(async () => {
      await updateProfile(nameValue.trim());
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    });
  }

  const initial = nameValue ? nameValue[0].toUpperCase() : email ? email[0].toUpperCase() : "?";

  return (
    <div className="flex-1 overflow-y-auto p-8 bg-background dark:bg-neutral-950">
      <div className="mx-auto max-w-lg space-y-8">

        {/* PROFILE */}
        <section>
          <SectionLabel>Profile</SectionLabel>
          <form onSubmit={handleSave}>
            <Card>
              <Row>
                <FieldLabel>Full name</FieldLabel>
                <input
                  type="text"
                  value={nameValue}
                  onChange={(e) => setNameValue(e.target.value)}
                  placeholder="Your name"
                  suppressHydrationWarning
                  className="w-full rounded-none border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 px-3.5 py-2.5 text-[14.5px] text-neutral-900 dark:text-neutral-100 outline-none placeholder:text-neutral-400 focus:border-neutral-400 dark:focus:border-neutral-500 focus:bg-white dark:focus:bg-neutral-800 transition-colors"
                />
              </Row>
              <Row>
                <FieldLabel>Email</FieldLabel>
                <input
                  type="email"
                  value={email ?? ""}
                  disabled
                  suppressHydrationWarning
                  className="w-full rounded-none border border-neutral-100 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-800/50 px-3.5 py-2.5 text-[14.5px] text-neutral-400 dark:text-neutral-600 outline-none cursor-not-allowed"
                />
              </Row>
              <Row className="flex justify-end">
                <button
                  type="submit"
                  disabled={isPending}
                  className={cn(
                    "flex items-center gap-1.5 rounded-none px-4 py-2 text-[13px] font-medium text-white transition-all duration-200",
                    saved
                      ? "bg-brand hover:bg-brand"
                      : "bg-neutral-900 dark:bg-white dark:text-neutral-900 hover:bg-neutral-700 dark:hover:bg-neutral-200 disabled:opacity-50"
                  )}
                >
                  {saved && <Check className="h-3.5 w-3.5" />}
                  {saved ? "Saved" : isPending ? "Saving…" : "Save"}
                </button>
              </Row>
            </Card>
          </form>
        </section>

        {/* ACCOUNT */}
        <section>
          <SectionLabel>Account</SectionLabel>
          <Card>
            <Row className="flex items-center gap-3.5">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-none bg-neutral-900 dark:bg-white text-[15px] font-bold text-white dark:text-neutral-900">
                {initial}
              </div>
              <div className="min-w-0">
                <p className="text-[15px] font-medium text-neutral-800 dark:text-neutral-200 truncate">
                  {nameValue || "No name set"}
                </p>
                <p className="text-[13px] text-neutral-400 dark:text-neutral-500 truncate">{email ?? "—"}</p>
              </div>
            </Row>
            <div className="mx-5 h-px bg-neutral-100 dark:bg-neutral-800" />
            <button
              onClick={handleSignOut}
              className="flex w-full items-center gap-2.5 px-5 py-3.5 text-[14.5px] font-medium text-red-600 dark:text-red-500 transition-colors hover:bg-red-50 dark:hover:bg-red-950/30 rounded-none"
            >
              <LogOut className="h-4 w-4" />
              Sign out
            </button>
          </Card>
        </section>

        {/* DANGER ZONE */}
        <section>
          <SectionLabel className="text-red-500 dark:text-red-500">Danger zone</SectionLabel>
          <div className="rounded-none border border-red-200 dark:border-red-900/50 bg-white dark:bg-neutral-900">
            <Row className="flex items-center gap-4">
              <div className="flex-1 min-w-0">
                <p className="text-[15px] font-medium text-neutral-800 dark:text-neutral-200">Delete account</p>
                <p className="text-[13px] text-neutral-400 dark:text-neutral-500 mt-0.5">
                  Permanently delete your account and all data. This cannot be undone.
                </p>
              </div>
              <DeleteAccountButton />
            </Row>
          </div>
        </section>

        <div className="h-4" />
      </div>
    </div>
  );
}
