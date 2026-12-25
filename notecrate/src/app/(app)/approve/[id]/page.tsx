import { getWriteApproval } from "@/lib/pages";
import { approveWrite, declineWrite } from "@/lib/page-actions";

const UUID_RE = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export default async function ApprovePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const request = UUID_RE.test(id) ? await getWriteApproval(id) : null;

  return (
    <div className="flex-1 overflow-y-auto bg-white">
      <div className="mx-auto max-w-[680px] px-6 pb-24 pt-12 sm:px-12">
        {!request ? (
          <>
            <h1 className="text-[28px] font-semibold tracking-[-0.02em] text-black">Nothing to approve</h1>
            <p className="mt-3 text-[15px] leading-[1.6] text-neutral-600">
              This change was already saved or turned down, is more than 2 hours old, or belongs to another account.
            </p>
          </>
        ) : request.approved ? (
          <>
            <h1 className="text-[28px] font-semibold tracking-[-0.02em] text-black">Approved</h1>
            <p className="mt-3 text-[15px] leading-[1.6] text-neutral-600">
              Go back to {request.client} and say you approved it. It will save the change then.
            </p>
          </>
        ) : (
          <>
            <h1 className="text-[28px] font-semibold tracking-[-0.02em] text-black">Save this change?</h1>
            <p className="mt-3 text-[15px] leading-[1.6] text-neutral-600">
              {request.client} wants to make this change for you. Nothing is saved unless you approve it.
            </p>
            <div className="mt-6 whitespace-pre-wrap break-words border border-[var(--rule)] px-5 py-4 text-[15px] leading-[1.6] text-black">
              {request.preview}
            </div>
            <div className="mt-6 flex flex-wrap gap-3">
              <form action={approveWrite.bind(null, id)}>
                <button className="bg-black px-4 py-2.5 text-[14px] font-medium text-white transition-colors hover:bg-neutral-700">Approve</button>
              </form>
              <form action={declineWrite.bind(null, id)}>
                <button className="border border-neutral-300 bg-white px-4 py-2.5 text-[14px] font-medium text-black transition-colors hover:border-neutral-500">
                  Don&apos;t save
                </button>
              </form>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
