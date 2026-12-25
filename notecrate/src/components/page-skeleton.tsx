// Shared pulse-placeholder primitives for route-level loading.tsx files.
// Kept intentionally generic (bars/cards, not pixel-exact mirrors of each
// page) so a page's real layout can shift without every skeleton needing a
// matching edit — the goal is "something appears instantly," not a perfect
// content match.

export function Bar({ className = "" }: { className?: string }) {
  return <div className={`animate-pulse rounded-none bg-neutral-200/70 dark:bg-neutral-800 ${className}`} />;
}
