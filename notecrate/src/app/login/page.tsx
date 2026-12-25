"use client";

import { useState, Suspense } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { GOOGLE_SIGNIN, safePath } from "@/lib/config";

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const redirectTo = safePath(searchParams.get("redirect"));
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);
    const supabase = createClient();
    const { error: authError } = await supabase.auth.signInWithPassword({ email, password });
    if (authError) {
      setError(authError.message);
      setLoading(false);
    } else {
      router.push(redirectTo);
    }
  }

  async function handleGoogleSignIn() {
    setGoogleLoading(true);
    const supabase = createClient();
    const { error: authError } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: `${window.location.origin}/auth/callback`,
      },
    });
    if (authError) {
      setError(authError.message);
      setGoogleLoading(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="w-full max-w-[360px]">
        <div className="mb-8 flex flex-col items-center gap-2">
          <span className="text-[16px] font-semibold tracking-tight text-neutral-900">NoteCrate</span>
          <p className="mt-2 text-center text-[20px] font-semibold leading-tight tracking-[-0.02em] text-neutral-900">
            For everything that isn&apos;t a doc yet.
          </p>
          <p className="text-center text-[13px] leading-relaxed text-neutral-500">
            NoteCrate is a shared place for decisions, open questions and unfinished plans. Your team&apos;s AIs can read it and
            update it.
          </p>
        </div>

        <div className="rounded-none border border-neutral-200 bg-white p-7 shadow-sm">
          <h1 className="mb-1 text-[18px] font-semibold tracking-tight text-neutral-900">Welcome back</h1>
          <p className="mb-6 text-[13px] text-neutral-500">Sign in to your account.</p>

          {GOOGLE_SIGNIN && (
            <>
              <button
                type="button"
                onClick={handleGoogleSignIn}
                disabled={googleLoading}
                className="mb-4 flex w-full items-center justify-center gap-2.5 rounded-none border border-neutral-200 bg-white py-2.5 text-[13px] font-medium text-neutral-700 transition-colors hover:bg-neutral-50 disabled:opacity-60"
              >
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg">
                  <path d="M15.68 8.18c0-.57-.05-1.12-.14-1.64H8v3.1h4.3a3.68 3.68 0 0 1-1.6 2.42v2h2.58c1.51-1.39 2.4-3.44 2.4-5.88z" fill="#4285F4"/>
                  <path d="M8 16c2.16 0 3.97-.72 5.3-1.94l-2.58-2a4.8 4.8 0 0 1-2.72.75 4.79 4.79 0 0 1-4.51-3.32H.83v2.07A8 8 0 0 0 8 16z" fill="#34A853"/>
                  <path d="M3.49 9.49A4.83 4.83 0 0 1 3.24 8c0-.52.09-1.02.25-1.49V4.44H.83A8 8 0 0 0 0 8c0 1.29.31 2.51.83 3.56l2.66-2.07z" fill="#FBBC05"/>
                  <path d="M8 3.2a4.33 4.33 0 0 1 3.07 1.2l2.3-2.3A7.7 7.7 0 0 0 8 0 8 8 0 0 0 .83 4.44L3.49 6.51A4.79 4.79 0 0 1 8 3.2z" fill="#EA4335"/>
                </svg>
                {googleLoading ? "Redirecting…" : "Continue with Google"}
              </button>

              <div className="mb-4 flex items-center gap-3">
                <div className="h-px flex-1 bg-neutral-200" />
                <span className="text-[11px] text-neutral-400">or</span>
                <div className="h-px flex-1 bg-neutral-200" />
              </div>
            </>
          )}

          <form onSubmit={handleSubmit} className="space-y-3">
            <div>
              <label className="mb-1.5 block text-[12px] font-medium text-neutral-700" htmlFor="email">
                Email
              </label>
              <input
                id="email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded-none border border-neutral-200 bg-white px-3 py-2 text-[13px] text-neutral-900 outline-none placeholder:text-neutral-400 focus:border-neutral-400 focus:ring-2 focus:ring-neutral-100"
                placeholder="you@example.com"
              />
            </div>
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label className="text-[12px] font-medium text-neutral-700" htmlFor="password">
                  Password
                </label>
                <Link href="/forgot-password" className="text-[12px] text-neutral-500 hover:text-neutral-900">
                  Forgot password?
                </Link>
              </div>
              <input
                id="password"
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full rounded-none border border-neutral-200 bg-white px-3 py-2 text-[13px] text-neutral-900 outline-none placeholder:text-neutral-400 focus:border-neutral-400 focus:ring-2 focus:ring-neutral-100"
                placeholder="••••••••"
              />
            </div>

            {error && (
              <p className="rounded-none bg-red-50 px-3 py-2 text-[12px] text-red-600">{error}</p>
            )}

            <button
              type="submit"
              disabled={loading}
              className="mt-1 w-full rounded-none bg-neutral-900 py-2.5 text-[13px] font-medium text-white transition-colors hover:bg-neutral-700 disabled:opacity-60"
            >
              {loading ? "Signing in…" : "Sign in"}
            </button>
          </form>
        </div>

        <p className="mt-4 text-center text-[13px] text-neutral-500">
          No account?{" "}
          <Link href="/signup" className="font-medium text-neutral-900 hover:underline">
            Sign up
          </Link>
        </p>
        <p className="mt-3 text-center text-[12px] text-neutral-400">
          <Link href="/docs" className="hover:text-neutral-600">
            How it works
          </Link>
        </p>
      </div>
    </div>
  );
}

export default function Login() {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  );
}
