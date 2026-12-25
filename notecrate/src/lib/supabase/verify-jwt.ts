import { createRemoteJWKSet, jwtVerify } from "jose";

// createRemoteJWKSet caches the JWKS in-memory across invocations of this
// module (a Next.js middleware/server runtime keeps the module alive between
// requests) and only refetches when a `kid` it hasn't seen shows up — so this
// verify call almost never hits the network, unlike supabase.auth.getUser()
// which revalidates against Supabase's Auth server on every single call. See
// middleware.ts for why that network round-trip mattered.
let jwks: ReturnType<typeof createRemoteJWKSet> | null = null;

function getJwks() {
  if (!jwks) {
    jwks = createRemoteJWKSet(
      new URL("/auth/v1/.well-known/jwks.json", process.env.NEXT_PUBLIC_SUPABASE_URL!)
    );
  }
  return jwks;
}

export interface VerifiedUser {
  id: string;
  email?: string;
}

// Cryptographically verifies a Supabase access token's signature and
// expiry locally (ES256 against the project's published JWKS) — no network
// call. Returns null for a missing/invalid/expired token, same as a failed
// getUser() would.
export async function verifySupabaseAccessToken(accessToken: string): Promise<VerifiedUser | null> {
  try {
    const { payload } = await jwtVerify(accessToken, getJwks(), {
      issuer: `${process.env.NEXT_PUBLIC_SUPABASE_URL}/auth/v1`,
    });
    if (!payload.sub) return null;
    return { id: payload.sub, email: typeof payload.email === "string" ? payload.email : undefined };
  } catch {
    return null;
  }
}
