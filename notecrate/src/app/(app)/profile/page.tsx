import { TopNav } from "@/components/topnav";
import { getCurrentUser } from "@/lib/db";
import { ProfileClient } from "./profile-client";

export default async function ProfilePage() {
  const currentUser = await getCurrentUser();
  return (
    <>
      <TopNav title="Profile" />
      <ProfileClient
        email={currentUser?.email ?? null}
        name={currentUser?.name ?? null}
      />
    </>
  );
}
