"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createPage } from "@/lib/page-actions";

export function NewPageForm({ onDone }: { onDone?: () => void }) {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [error, setError] = useState("");
  const [isPending, startTransition] = useTransition();

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    setError("");
    startTransition(async () => {
      try {
        const { id } = await createPage(title);
        setTitle("");
        onDone?.();
        router.push(`/pages/${id}`);
        router.refresh();
      } catch (err) {
        setError(err instanceof Error ? err.message : "Couldn't create the page.");
      }
    });
  }

  return (
    <form onSubmit={submit} className="mt-4 flex flex-wrap items-start gap-2">
      <label htmlFor="new-page-title" className="sr-only">
        Page name
      </label>
      <input
        id="new-page-title"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        placeholder="Page name, like Pricing"
        maxLength={120}
        autoFocus={!!onDone}
        className="h-11 min-w-0 flex-1 rounded-none border border-[var(--rule)] bg-white px-3.5 text-[15px] text-black outline-none placeholder:text-neutral-400 focus:border-neutral-400"
      />
      <button
        type="submit"
        disabled={isPending || !title.trim()}
        className="h-11 rounded-none bg-black px-4 text-[15px] font-medium text-white transition-colors hover:bg-neutral-800 disabled:opacity-40"
      >
        {isPending ? "Creating..." : "Create page"}
      </button>
      {error && <p className="w-full text-[14px] text-[var(--destructive)]">{error}</p>}
    </form>
  );
}
