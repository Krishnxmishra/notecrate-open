import { TopNav } from "@/components/topnav";
import { ConnectAgentCard } from "@/components/connect-agent-card";

// Account-level, not group-scoped: a connected AI belongs to the signed-in
// person, not to whichever group happens to be active.
export default function AgentsPage() {
  return (
    <>
      <TopNav title="Connect your AI" />
      <div className="flex-1 overflow-y-auto bg-background p-8">
        <div className="mx-auto max-w-2xl">
          <ConnectAgentCard />
        </div>
      </div>
    </>
  );
}
