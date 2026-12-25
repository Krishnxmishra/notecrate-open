// Public settings, read at build time. Every setting is described in
// notecrate/.env.example.

// The address people paste into their AI, ending in /mcp. Empty until the MCP
// server has one.
export const MCP_URL = process.env.NEXT_PUBLIC_MCP_URL ?? "";

// "Continue with Google" only works after Google is turned on in Supabase, so
// the button is hidden unless asked for.
export const GOOGLE_SIGNIN = process.env.NEXT_PUBLIC_GOOGLE_SIGNIN === "true";

// Where to go after signing in. Only paths inside this app are allowed, so a
// crafted link can't send someone to another site.
export function safePath(path: string | null): string {
  return path && /^\/(?![/\\])/.test(path) ? path : "/pages";
}
