"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";

// Instagram/YouTube-style top progress bar for App Router navigations.
// There's no built-in "navigation pending" event in Next's App Router, so
// this fakes one: a capture-phase click listener on any in-app <a> starts
// the bar immediately (before the route's async server component has even
// begun fetching), and the bar completes when usePathname()/useSearchParams()
// report the new route has actually committed. This is what makes every
// tab switch (contributions/settings/etc, each a blocking server-component
// fetch with no loading.tsx of its own) feel instant instead of frozen.
export function TopProgressBar() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [active, setActive] = useState(false);
  const [progress, setProgress] = useState(0);
  const trickleRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const finishTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const startedForRef = useRef<string | null>(null);

  const start = () => {
    if (trickleRef.current) clearInterval(trickleRef.current);
    if (finishTimeoutRef.current) clearTimeout(finishTimeoutRef.current);
    setActive(true);
    setProgress(12);
    trickleRef.current = setInterval(() => {
      setProgress((p) => (p >= 88 ? p : p + (88 - p) * 0.1));
    }, 200);
  };

  const finish = () => {
    if (trickleRef.current) clearInterval(trickleRef.current);
    setProgress(100);
    finishTimeoutRef.current = setTimeout(() => {
      setActive(false);
      setProgress(0);
    }, 200);
  };

  useEffect(() => {
    function onClick(e: MouseEvent) {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const anchor = (e.target as HTMLElement)?.closest?.("a");
      if (!anchor || !(anchor instanceof HTMLAnchorElement)) return;
      if (anchor.target && anchor.target !== "_self") return;

      const url = new URL(anchor.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      const currentUrl = `${pathname}?${searchParams.toString()}`;
      const nextUrl = `${url.pathname}?${url.searchParams.toString()}`;
      if (nextUrl === currentUrl) return;

      startedForRef.current = nextUrl;
      start();
    }
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [pathname, searchParams]);

  useEffect(() => {
    // Route committed — if a bar is running for this navigation, finish it.
    // Deferred a tick (queueMicrotask) rather than called synchronously here,
    // to avoid triggering cascading renders directly inside the effect body.
    if (startedForRef.current !== null) {
      startedForRef.current = null;
      queueMicrotask(finish);
    }
  }, [pathname, searchParams]);

  useEffect(() => {
    return () => {
      if (trickleRef.current) clearInterval(trickleRef.current);
      if (finishTimeoutRef.current) clearTimeout(finishTimeoutRef.current);
    };
  }, []);

  if (!active) return null;

  return (
    <div className="pointer-events-none fixed inset-x-0 top-0 z-[100] h-[2.5px] bg-transparent">
      <div
        className="h-full bg-brand transition-[width] duration-200 ease-out dark:bg-neutral-500"
        style={{ width: `${progress}%` }}
      />
    </div>
  );
}
