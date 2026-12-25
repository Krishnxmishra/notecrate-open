import { TopNav } from "@/components/topnav";
import { getCurrentUser, getMembersPageBundle, getGroup } from "@/lib/db";
import { SettingsTabs, type SettingsTab } from "./settings-tabs";
import { GroupGeneralClient } from "./group-general-client";
import { MembersClient } from "./members-client";

const TAB_TITLES: Record<SettingsTab, string> = {
  general: "Settings",
  members: "Members",
};

// This whole page is scoped to the CURRENTLY ACTIVE GROUP, not the signed-in
// user's account — rename/delete and the member list belong to that
// group. Personal account settings (name, sign out,
// delete account) live at /profile instead, and connecting an AI
// lives at /agents — both account-level, reached from the sidebar,
// not from here.
export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const { tab: rawTab } = await searchParams;
  const tab: SettingsTab = rawTab === "members" ? rawTab : "general";

  return (
    <>
      <TopNav title={TAB_TITLES[tab]} tabs={<SettingsTabs active={tab} />} />
      {tab === "general" && <GeneralTab />}
      {tab === "members" && <MembersTab />}
    </>
  );
}

async function GeneralTab() {
  const [group, membersBundle] = await Promise.all([getGroup(), getMembersPageBundle()]);
  if (!group) return null;
  return (
    <GroupGeneralClient
      groupId={group.id}
      groupName={group.name}
      createdAt={group.createdAt}
      memberCount={group.memberCount}
      isCreator={membersBundle.role === "creator"}
    />
  );
}

async function MembersTab() {
  const [bundle, me] = await Promise.all([getMembersPageBundle(), getCurrentUser()]);
  return (
    <MembersClient
      members={bundle.members}
      myUserId={me?.id ?? null}
      myRole={bundle.role}
    />
  );
}
