import { getCurrentUser } from "@/lib/db";
import { SetupNudge } from "./setup-nudge";

export async function SetupNudgeServer() {
  const currentUser = await getCurrentUser();
  if (!currentUser) return null;
  return <SetupNudge hasName={!!currentUser.name} />;
}
