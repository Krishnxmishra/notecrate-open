"use client";

import { useEffect, useState, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

type AuthDetails = {
  client_name?: string;
  scopes?: string[];
};

type Status = "loading" | "ready" | "approving" | "denying" | "error";

// The SDK types these responses loosely; these are the fields we read.
type AuthorizationDetailsResponse = { client_name?: string; scopes?: string[] } | null;
type ApproveResponse = { redirect_url?: string } | null;

function OAuthConsentForm() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const authorizationId = searchParams.get("authorization_id") ?? "";

  const [loadedStatus, setStatus] = useState<Status>("loading");
  const [details, setDetails] = useState<AuthDetails | null>(null);
  const [loadedError, setError] = useState("");
  // A missing id is known at render time, so it's derived rather than set
  // from inside the effect.
  const status: Status = authorizationId ? loadedStatus : "error";
  const error = authorizationId ? loadedError : "Missing authorization_id.";

  useEffect(() => {
    if (!authorizationId) return;

    const supabase = createClient();

    supabase.auth.getSession().then(async ({ data: { session } }) => {
      if (!session) {
        const redirect = encodeURIComponent(`/oauth/consent?authorization_id=${authorizationId}`);
        router.replace(`/login?redirect=${redirect}`);
        return;
      }

      try {
        const { data, error: detailsError } = await supabase.auth.oauth.getAuthorizationDetails(authorizationId);
        if (detailsError) throw detailsError;
        const d = data as AuthorizationDetailsResponse;
        setDetails({
          client_name: d?.client_name ?? "Claude",
          scopes: d?.scopes ?? [],
        });
        setStatus("ready");
      } catch (e) {
        setError(e instanceof Error ? e.message : "Failed to load authorization details.");
        setStatus("error");
      }
    });
  }, [authorizationId, router]);

  async function approve() {
    setStatus("approving");
    const supabase = createClient();

    // approveAuthorization can hang with no error and no timeout of its own
    // (network stall talking to Supabase Auth) — race it against a bound so
    // the button can never get stuck on "Authorizing…" indefinitely with no
    // way out for the user.
    const TIMEOUT_MS = 15000;
    const result = await Promise.race([
      supabase.auth.oauth.approveAuthorization(authorizationId),
      new Promise<"timeout">((resolve) => setTimeout(() => resolve("timeout"), TIMEOUT_MS)),
    ]);

    if (result === "timeout") {
      setError("This is taking longer than expected. Please try again.");
      setStatus("error");
      return;
    }

    const { data, error: e } = result;
    if (e) {
      setError(e.message);
      setStatus("error");
      return;
    }
    // SDK calls window.location.assign(redirect_url) automatically when
    // data.redirect_url is present. If it's ever missing (unexpected
    // response shape, transient backend issue), fall back to surfacing an
    // error instead of leaving the button stuck on "Authorizing…" forever.
    if (!(data as ApproveResponse)?.redirect_url) {
      setError("Authorization succeeded but no redirect was returned. Please try again.");
      setStatus("error");
    }
  }

  async function deny() {
    setStatus("denying");
    const supabase = createClient();
    await supabase.auth.oauth.denyAuthorization(authorizationId);
    router.replace("/pages");
  }

  const clientName = details?.client_name ?? "Claude";
  const scopes = details?.scopes ?? [];

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="w-full max-w-[360px]">
        <div className="mb-8 flex flex-col items-center gap-2">
          <span className="text-[16px] font-semibold tracking-tight text-neutral-900">NoteCrate</span>
        </div>

        <div className="rounded-none border border-neutral-200 bg-white p-7 shadow-sm">
          {status === "loading" && (
            <p className="text-center text-[13px] text-neutral-400">Loading…</p>
          )}

          {status === "error" && (
            <>
              <h1 className="mb-1 text-[18px] font-semibold tracking-tight text-neutral-900">Something went wrong</h1>
              <p className="mb-4 text-[13px] text-red-600">{error}</p>
              <button
                onClick={() => setStatus("ready")}
                className="w-full rounded-none bg-neutral-900 py-2.5 text-[13px] font-medium text-white transition-colors hover:bg-neutral-700"
              >
                Try again
              </button>
            </>
          )}

          {(status === "ready" || status === "approving" || status === "denying") && (
            <>
              <h1 className="mb-1 text-[18px] font-semibold tracking-tight text-neutral-900">
                Authorize {clientName}
              </h1>
              <p className="mb-6 text-[13px] text-neutral-500">
                <span className="font-medium text-neutral-700">{clientName}</span> wants to access your NoteCrate.
              </p>

              {scopes.length > 0 && (
                <div className="mb-6 rounded-none border border-neutral-200 bg-neutral-50 px-4 py-3">
                  <p className="mb-2 text-[11px] font-medium uppercase tracking-wide text-neutral-400">Permissions</p>
                  <ul className="space-y-1">
                    {scopes.map((scope) => (
                      <li key={scope} className="text-[12px] text-neutral-600">· {scope}</li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="space-y-2">
                <button
                  onClick={approve}
                  disabled={status !== "ready"}
                  className="w-full rounded-none bg-neutral-900 py-2.5 text-[13px] font-medium text-white transition-colors hover:bg-neutral-700 disabled:opacity-60"
                >
                  {status === "approving" ? "Authorizing…" : "Authorize"}
                </button>
                <button
                  onClick={deny}
                  disabled={status !== "ready"}
                  className="w-full rounded-none border border-neutral-200 bg-white py-2.5 text-[13px] font-medium text-neutral-600 transition-colors hover:bg-neutral-50 disabled:opacity-60"
                >
                  {status === "denying" ? "Cancelling…" : "Cancel"}
                </button>
              </div>
            </>
          )}
        </div>

        <p className="mt-4 text-center text-[12px] text-neutral-400">
          You can revoke access at any time from your account settings.
        </p>
      </div>
    </div>
  );
}

export default function OAuthConsentPage() {
  return (
    <Suspense>
      <OAuthConsentForm />
    </Suspense>
  );
}
