import Link from "next/link";
import { cn } from "@/lib/utils";

export type SettingsTab = "general" | "members";

const TABS: { id: SettingsTab; label: string }[] = [
  { id: "general", label: "General" },
  { id: "members", label: "Members" },
];

export function SettingsTabs({ active }: { active: SettingsTab }) {
  return (
    <>
      {TABS.map((tab) => {
        const isActive = tab.id === active;
        const href = tab.id === "general" ? "/settings" : `/settings?tab=${tab.id}`;
        return (
          <Link
            key={tab.id}
            href={href}
            className={cn(
              "relative px-3.5 py-3 text-[14.5px] font-medium transition-colors",
              isActive
                ? "text-neutral-900 dark:text-neutral-100"
                : "text-neutral-400 hover:text-neutral-600 dark:text-neutral-500 dark:hover:text-neutral-300"
            )}
          >
            {tab.label}
            {isActive && (
              <span className="absolute inset-x-3.5 -bottom-px h-[2px] rounded-none bg-brand" />
            )}
          </Link>
        );
      })}
    </>
  );
}
