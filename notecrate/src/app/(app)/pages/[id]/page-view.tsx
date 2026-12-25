"use client";

import { useState, useTransition } from "react";
import ReactMarkdown from "react-markdown";
import type { PageBlock, PageView } from "@/lib/pages";
import { confirmBlock, restorePreviousVersion } from "@/lib/page-actions";

function shortDate(iso: string) {
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function sourceLabel(source: string) {
  return source === "web" ? "in NoteCrate" : `via ${source}`;
}

function Markdown({ children, muted }: { children: string; muted?: boolean }) {
  return (
    <div
      className={`prose prose-neutral max-w-none text-[17px] leading-[1.7] prose-p:my-0 prose-p:leading-[1.7] prose-ul:my-1 prose-ol:my-1 prose-li:my-0 prose-a:text-black ${
        muted ? "text-neutral-500" : "text-black"
      }`}
    >
      <ReactMarkdown>{children}</ReactMarkdown>
    </div>
  );
}

function Comparison({ pageId, block }: { pageId: string; block: PageBlock }) {
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState("");
  const prev = block.previous!;
  return (
    <div className="mt-4 overflow-hidden rounded-none border border-[var(--rule)]">
      <div className="flex flex-wrap justify-between gap-2 bg-[var(--wash)] px-4 py-2.5 text-[13px]">
        <span className="font-semibold text-black">What changed on {shortDate(block.writtenAt)}</span>
        <span className="text-neutral-600">
          {block.authorName} {sourceLabel(block.source)}
        </span>
      </div>
      <div className="space-y-3 px-4 py-3.5">
        <div>
          <p className="text-[12px] text-neutral-600">
            Before ({shortDate(prev.writtenAt)}, {prev.authorName})
          </p>
          <div className="mt-0.5 line-through decoration-neutral-400">
            <Markdown muted>{prev.body}</Markdown>
          </div>
        </div>
        <div>
          <p className="text-[12px] text-neutral-600">
            After ({shortDate(block.writtenAt)}, {block.authorName})
          </p>
          <div className="mt-0.5">
            <Markdown>{block.body}</Markdown>
          </div>
        </div>
        {block.reason && <p className="text-[14px] text-neutral-700">Reason given: &ldquo;{block.reason}&rdquo;</p>}
      </div>
      <div className="flex flex-wrap items-center gap-3 px-4 pb-4">
        <button
          type="button"
          disabled={isPending}
          onClick={() =>
            startTransition(async () => {
              setError("");
              try {
                await restorePreviousVersion(pageId, block.id);
              } catch (e) {
                setError(e instanceof Error ? e.message : "Couldn't restore it.");
              }
            })
          }
          className="rounded-none border border-neutral-300 bg-white px-3 py-2 text-[13px] font-medium text-black transition-colors hover:border-neutral-500 disabled:opacity-50"
        >
          {isPending ? "Restoring..." : `Restore the ${shortDate(prev.writtenAt)} version`}
        </button>
        {error && <span className="text-[13px] text-[var(--destructive)]">{error}</span>}
      </div>
    </div>
  );
}

function BlockRow({ pageId, block }: { pageId: string; block: PageBlock }) {
  const [open, setOpen] = useState(false);
  const [isPending, startTransition] = useTransition();

  if (block.kind === "heading") {
    return (
      <h2 id={block.id} className="mb-1.5 mt-11 scroll-mt-6 text-[24px] font-semibold tracking-[-0.015em] text-black">
        {block.body}
      </h2>
    );
  }

  const label = block.kind === "decision" ? "Decision" : block.kind === "question" ? "Open question" : null;

  return (
    <section id={block.id} className="grid scroll-mt-6 grid-cols-1 gap-x-6 gap-y-2 border-b border-[var(--rule)] py-4 sm:grid-cols-[minmax(0,1fr)_150px]">
      <div className="min-w-0">
        <Markdown muted={block.stale}>{block.body}</Markdown>
        {block.kind === "decision" && !block.stale && !block.confirmedAt && (
          <div className="mt-2 flex flex-wrap items-center gap-3 text-[13px] text-neutral-600">
            <span>Not confirmed yet.</span>
            <button
              type="button"
              disabled={isPending}
              onClick={() => startTransition(() => confirmBlock(pageId, block.id))}
              className="font-medium text-black underline decoration-neutral-400 underline-offset-4 hover:decoration-black disabled:opacity-50"
            >
              {isPending ? "Confirming..." : "Confirm it's right"}
            </button>
          </div>
        )}
        {block.stale && (
          <div className="mt-2 flex flex-wrap items-center gap-3 text-[13px] text-neutral-700">
            <span>Not written or confirmed in {block.staleDays} days.</span>
            <button
              type="button"
              disabled={isPending}
              onClick={() => startTransition(() => confirmBlock(pageId, block.id))}
              className="font-medium text-black underline decoration-neutral-400 underline-offset-4 hover:decoration-black disabled:opacity-50"
            >
              {isPending ? "Saving..." : "It's still true"}
            </button>
          </div>
        )}
        {open && block.previous && <Comparison pageId={pageId} block={block} />}
      </div>
      <div className="text-[13px] leading-[1.55] text-neutral-600">
        {block.changedSinceVisit && block.previous ? (
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen((v) => !v)}
            className="mb-1.5 rounded-none bg-black px-2.5 py-0.5 text-[12px] font-semibold text-white"
          >
            {open ? "Hide old version" : "Changed: see old"}
          </button>
        ) : block.changedSinceVisit ? (
          <span className="mb-1.5 inline-block rounded-none bg-black px-2.5 py-0.5 text-[12px] font-semibold text-white">New</span>
        ) : null}
        {block.stale && (
          <span className="mb-1.5 inline-block rounded-none border border-dashed border-neutral-500 px-2 text-[12px] font-semibold text-neutral-700">
            Still true?
          </span>
        )}
        {(block.changedSinceVisit || block.stale) && <br />}
        {label && <span className="font-medium text-black">{label}</span>}
        {label && <br />}
        {block.authorName}, {shortDate(block.writtenAt)}
        <br />
        {sourceLabel(block.source)}
        {block.kind === "decision" && block.confirmedAt && (
          <>
            <br />
            <span className="text-brand-ink">
              Confirmed by {block.confirmedByName ?? "a teammate"}, {shortDate(block.confirmedAt)}
            </span>
          </>
        )}
        {!block.changedSinceVisit && block.previous && (
          <>
            <br />
            <button
              type="button"
              aria-expanded={open}
              onClick={() => setOpen((v) => !v)}
              className="text-left text-neutral-600 underline decoration-neutral-300 underline-offset-4 hover:text-black"
            >
              {open
                ? "Hide earlier version"
                : block.kind === "decision"
                  ? `Replaced ${block.previous.authorName}'s version from ${shortDate(block.previous.writtenAt)}`
                  : `Edited, see version ${block.previous.version}`}
            </button>
          </>
        )}
      </div>
    </section>
  );
}

export function PageViewClient({ view }: { view: PageView }) {
  const { page, blocks, lastVisitAt } = view;
  const changed = blocks.filter((b) => b.changedSinceVisit).length;
  const stale = blocks.filter((b) => b.stale).length;
  const decisions = blocks.filter((b) => b.kind === "decision");

  return (
    <div className="flex-1 overflow-y-auto bg-white">
      <article className="mx-auto max-w-[920px] px-6 pb-24 pt-12 sm:px-12">
        <h1 className="text-[44px] font-semibold leading-[1] tracking-[-0.03em] text-black">{page.title}</h1>
        <dl className="mt-4 flex flex-wrap gap-x-7 gap-y-1.5 text-[14px]">
          {page.aliases.length > 0 && (
            <div className="flex gap-1.5">
              <dt className="text-neutral-600">Also called</dt>
              <dd className="text-black">{page.aliases.join(", ")}</dd>
            </div>
          )}
          <div className="flex gap-1.5">
            <dt className="text-neutral-600">Updated</dt>
            <dd className="text-black">{shortDate(page.updatedAt)}</dd>
          </div>
        </dl>

        {(changed > 0 || stale > 0) && (
          <div className="mt-6 flex flex-wrap gap-x-4 gap-y-1 rounded-none bg-[var(--wash)] px-4 py-3 text-[14px]">
            {changed > 0 && (
              <span className="font-semibold text-black">
                Since your last visit, {changed} paragraph{changed === 1 ? "" : "s"} changed.
              </span>
            )}
            {stale > 0 && (
              <span className="text-neutral-700">
                {stale} decision{stale === 1 ? " hasn't" : "s haven't"} been written or confirmed in over 60 days.
              </span>
            )}
          </div>
        )}

        {decisions.length > 0 && (
          <nav aria-label="Decisions on this page" className="mt-7 rounded-none border border-[var(--rule)] px-5 py-4">
            <p className="mb-1.5 text-[15px] font-semibold text-black">Decided on this page</p>
            <ul className="list-disc space-y-1 pl-5 text-[15px] leading-[1.6]">
              {decisions.map((d) => (
                <li key={d.id}>
                  <a href={`#${d.id}`} className="text-black underline decoration-neutral-300 underline-offset-4 hover:decoration-black">
                    {d.body.replace(/[#*_`>]/g, "").slice(0, 90)}
                    {d.body.length > 90 ? "..." : ""}
                  </a>
                  {d.changedSinceVisit && <span className="text-[13px] text-neutral-600">&nbsp; changed {shortDate(d.writtenAt)}</span>}
                  {d.stale && <span className="text-[13px] text-neutral-600">&nbsp; not written or confirmed in {d.staleDays} days</span>}
                </li>
              ))}
            </ul>
          </nav>
        )}

        {blocks.length === 0 ? (
          <div className="mt-12 border-t border-[var(--rule)] pt-8">
            <p className="text-[17px] text-black">This page is empty.</p>
            <p className="mt-1 max-w-[56ch] text-[15px] leading-[1.6] text-neutral-600">
              Ask your AI to save something here, for example &ldquo;save our pricing decision to the {page.title} page.&rdquo; It writes
              one paragraph at a time, and each one keeps its history.
            </p>
          </div>
        ) : (
          <div className="mt-4">
            {blocks.map((b) => (
              <BlockRow key={b.id} pageId={page.id} block={b} />
            ))}
          </div>
        )}

        {lastVisitAt === null && blocks.length > 0 && (
          <p className="mt-8 text-[13px] text-neutral-600">From your next visit, paragraphs that change will be marked here.</p>
        )}
      </article>
    </div>
  );
}
