import { TopNav } from "@/components/topnav";
import { getUserMemberships, getCurrentMembership } from "@/lib/db";
import { SwitchAccountClient } from "./switch-account-client";

export default async function SwitchAccountPage() {
  const [memberships, currentMembership] = await Promise.all([
    getUserMemberships(),
    getCurrentMembership(),
  ]);

  return (
    <>
      <TopNav title="Switch group" />
      <div className="flex-1 overflow-y-auto bg-background dark:bg-neutral-950">
        <div className="mx-auto max-w-[720px] px-8 py-8">
          <div className="mb-8">
            <h2 className="text-[22px] font-semibold tracking-[-0.02em] text-neutral-900 dark:text-neutral-100">
              Switch group
            </h2>
            <p className="mt-1 text-[14.5px] text-neutral-400">
              You can belong to multiple groups. Pick one to make it active.
            </p>
          </div>
          <SwitchAccountClient
            memberships={memberships}
            currentGroupId={currentMembership?.groupId ?? null}
          />
        </div>
      </div>
    </>
  );
}
