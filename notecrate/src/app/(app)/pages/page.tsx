import { redirect } from "next/navigation";
import { listPages } from "@/lib/pages";
import { ConnectAgentCard } from "@/components/connect-agent-card";
import { NewPageForm } from "./new-page-form";

// Landing for the wiki: open the most recently updated page, or explain
// how pages get made when the group has none yet.
export default async function PagesIndex() {
  const pages = await listPages();
  if (pages.length > 0) {
    const latest = [...pages].sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1))[0];
    redirect(`/pages/${latest.id}`);
  }

  return (
    <div className="flex-1 overflow-y-auto bg-white">
      <div className="mx-auto max-w-[720px] px-6 py-16 sm:px-10">
        <h1 className="text-[40px] font-semibold leading-[1.05] tracking-[-0.03em] text-black">Your team&apos;s wiki starts here</h1>
        <p className="mt-4 max-w-[56ch] text-[17px] leading-[1.6] text-neutral-600">
          Each page covers one subject, like Pricing or Onboarding. Your AI writes and updates pages when you ask it to save
          something, and every paragraph keeps its history.
        </p>
        <div className="mt-10 border-t border-[var(--rule)] pt-8">
          <h2 className="text-[18px] font-semibold text-black">Connect your AI</h2>
          <p className="mt-1 text-[15px] text-neutral-600">Then tell it to save a decision, and it will ask which page it belongs on.</p>
          <ConnectAgentCard className="mt-4" />
        </div>
        <div className="mt-10 border-t border-[var(--rule)] pt-8">
          <h2 className="text-[18px] font-semibold text-black">Or start a page yourself</h2>
          <NewPageForm />
        </div>
      </div>
    </div>
  );
}
