"use client";

import { useState } from "react";
import { Copy, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { MCP_URL } from "@/lib/config";

// Shared by the Connect your AI page and the empty Pages screen.
export function ConnectAgentCard({ className }: { className?: string }) {
  const [copied, setCopied] = useState(false);

  function handleCopy() {
    navigator.clipboard.writeText(MCP_URL);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  return (
    <div className={cn("rounded-none border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-5", className)}>
      <p className="mb-1.5 text-[15px] font-medium text-neutral-900 dark:text-neutral-100">Connect your AI</p>
      <p className="mb-4 text-[13px] text-neutral-500 dark:text-neutral-400">
        Add this as a custom MCP connector in Claude, ChatGPT, or any MCP-compatible client, then sign in and approve access.
      </p>
      {MCP_URL ? (
        <div className="flex items-center gap-2">
          <code className="flex-1 truncate rounded-none bg-neutral-100 dark:bg-neutral-800 px-3.5 py-2.5 text-[13px] text-neutral-700 dark:text-neutral-300">
            {MCP_URL}
          </code>
          <Button variant="outline" size="icon" className="h-9 w-9 shrink-0" aria-label="Copy the address" onClick={handleCopy}>
            {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
          </Button>
        </div>
      ) : (
        <p className="text-[13px] text-neutral-700">
          No MCP address yet. Whoever runs this NoteCrate needs to set <code>NEXT_PUBLIC_MCP_URL</code>.
        </p>
      )}
    </div>
  );
}
