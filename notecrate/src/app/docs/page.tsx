import Link from "next/link";

export const metadata = {
  title: "How NoteCrate works",
};

export default function DocsPage() {
  return (
    <div className="min-h-screen bg-background px-4 py-12">
      <div className="mx-auto max-w-[760px]">
        {/* Header */}
        <div className="mb-10 flex flex-col items-center gap-2">
          <Link href="/" className="flex items-center gap-2">
            <span className="text-[15px] font-semibold tracking-tight text-neutral-900">NoteCrate</span>
          </Link>
        </div>

        <div className="rounded-none border border-neutral-200 bg-white p-8 shadow-sm">
          <h1 className="mb-8 text-[24px] font-bold tracking-tight text-neutral-900">How NoteCrate works</h1>

          <div className="space-y-10 text-[13px] leading-relaxed text-neutral-700">

            <section>
              <h2 className="mb-3 text-[15px] font-semibold text-neutral-900">What it is</h2>
              <p>
                NoteCrate is a shared place for decisions, open questions and unfinished plans. Your team&apos;s AIs can read it and
                update it. When something is final, move it to your docs.
              </p>
            </section>

            <section>
              <h2 className="mb-3 text-[15px] font-semibold text-neutral-900">The parts</h2>
              <div className="space-y-3">
                <div>
                  <p className="font-medium text-neutral-900">Group</p>
                  <p className="text-neutral-500">
                    The people who share a set of pages. Anyone in a group can add another person by email, as long as that
                    person has signed up. Only the creator can remove people or delete the group.
                  </p>
                </div>
                <div>
                  <p className="font-medium text-neutral-900">Page</p>
                  <p className="text-neutral-500">
                    One subject, like Pricing. Everyone in the group can read every page in it.
                  </p>
                </div>
                <div>
                  <p className="font-medium text-neutral-900">Paragraph</p>
                  <p className="text-neutral-500">
                    A page is made of headings, text, decisions and open questions. Each one keeps every version it has had,
                    with who wrote it, from which tool, and why.
                  </p>
                </div>
                <div>
                  <p className="font-medium text-neutral-900">Confirmed</p>
                  <p className="text-neutral-500">
                    Someone said a decision is right. If its text changes, it needs confirming again. A decision nobody has
                    written or confirmed in 60 days is flagged.
                  </p>
                </div>
              </div>
            </section>

            <section>
              <h2 className="mb-3 text-[15px] font-semibold text-neutral-900">Connecting an AI</h2>
              <p>
                Open <span className="font-medium text-neutral-900">Connect your AI</span>, copy the address, and add it as a
                custom connector in Claude or another app that supports MCP. Then sign in and approve it.
              </p>
            </section>

            <section>
              <h2 className="mb-3 text-[15px] font-semibold text-neutral-900">What the assistant can do</h2>
              <p className="mb-4 text-neutral-500">
                Your AI picks these itself. You don&apos;t call them directly.
              </p>
              <div className="overflow-hidden rounded-none border border-neutral-200">
                <table className="w-full text-[12px]">
                  <thead>
                    <tr className="border-b border-neutral-200 bg-neutral-50">
                      <th className="px-4 py-2.5 text-left font-medium text-neutral-700">Tool</th>
                      <th className="px-4 py-2.5 text-left font-medium text-neutral-700">What it does</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-100">
                    <tr>
                      <td className="px-4 py-2.5 font-mono text-neutral-600 align-top whitespace-nowrap">start_session</td>
                      <td className="px-4 py-2.5 text-neutral-500">Runs first in every conversation: loads your group&apos;s contents list (every page&apos;s name and one line about it) and what changed since your AI last looked.</td>
                    </tr>
                    <tr>
                      <td className="px-4 py-2.5 font-mono text-neutral-600 align-top whitespace-nowrap">list_pages</td>
                      <td className="px-4 py-2.5 text-neutral-500">The contents list again, to pick the page that fits.</td>
                    </tr>
                    <tr>
                      <td className="px-4 py-2.5 font-mono text-neutral-600 align-top whitespace-nowrap">read_page</td>
                      <td className="px-4 py-2.5 text-neutral-500">Opens one page. Long pages come back as an outline, then only the section that&apos;s needed. Shows who wrote each paragraph, who confirmed each decision, and what it replaced.</td>
                    </tr>
                    <tr>
                      <td className="px-4 py-2.5 font-mono text-neutral-600 align-top whitespace-nowrap">search</td>
                      <td className="px-4 py-2.5 text-neutral-500">Word search over the current text of every page, for when no page title fits.</td>
                    </tr>
                    <tr>
                      <td className="px-4 py-2.5 font-mono text-neutral-600 align-top whitespace-nowrap">check_for_updates</td>
                      <td className="px-4 py-2.5 text-neutral-500">Before answering about a topic, checks what teammates changed since your AI last read those pages, and which decisions may be out of date.</td>
                    </tr>
                    <tr>
                      <td className="px-4 py-2.5 font-mono text-neutral-600 align-top whitespace-nowrap">edit_page</td>
                      <td className="px-4 py-2.5 text-neutral-500">Adds or changes paragraphs in one section of one page. You approve the exact change before it&apos;s saved. Your AI must have read the page first, and an edit based on an older version is refused, so two AIs can&apos;t overwrite each other.</td>
                    </tr>
                    <tr>
                      <td className="px-4 py-2.5 font-mono text-neutral-600 align-top whitespace-nowrap">create_page</td>
                      <td className="px-4 py-2.5 text-neutral-500">Makes a new page when nothing fits, after you approve it.</td>
                    </tr>
                    <tr>
                      <td className="px-4 py-2.5 font-mono text-neutral-600 align-top whitespace-nowrap">block_history / restore_block</td>
                      <td className="px-4 py-2.5 text-neutral-500">Shows every version of a paragraph, and undoes a change by bringing an earlier version back as a new one, after you approve it.</td>
                    </tr>
                    <tr>
                      <td className="px-4 py-2.5 font-mono text-neutral-600 align-top whitespace-nowrap">finish_write</td>
                      <td className="px-4 py-2.5 text-neutral-500">Saves a change you approved in NoteCrate. Only used when your AI app can&apos;t ask you itself.</td>
                    </tr>
                    <tr>
                      <td className="px-4 py-2.5 font-mono text-neutral-600 align-top whitespace-nowrap">list_groups / switch_group</td>
                      <td className="px-4 py-2.5 text-neutral-500">Lists every group you belong to and switches which one your AI uses.</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </section>

          </div>
        </div>

        <p className="mt-6 text-center text-[12px] text-neutral-400">
          <Link href="/" className="hover:text-neutral-700">
            Back to NoteCrate
          </Link>
        </p>
      </div>
    </div>
  );
}
