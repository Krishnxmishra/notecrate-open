import { TopNav } from "@/components/topnav";
import { SettingsTabs } from "./settings-tabs";
import { Bar } from "@/components/page-skeleton";

export default function SettingsLoading() {
  return (
    <>
      <TopNav title="Settings" tabs={<SettingsTabs active="general" />} />
      <div className="flex-1 overflow-y-auto bg-background dark:bg-neutral-950 px-6 py-8">
        <div className="mx-auto max-w-lg space-y-7">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="space-y-2">
              <Bar className="h-3 w-24" />
              <Bar className="h-10 w-full rounded-none" />
            </div>
          ))}
        </div>
      </div>
    </>
  );
}
