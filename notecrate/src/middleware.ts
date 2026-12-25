import { type NextRequest, NextResponse } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { HAS_MEMBERSHIP_COOKIE } from "@/lib/membership-cookie";
import { verifySupabaseAccessToken } from "@/lib/supabase/verify-jwt";

const PROTECTED = ["/pages", "/settings", "/profile", "/switch-account", "/agents", "/approve"];
const AUTH_PAGES = ["/login", "/signup"];
const GROUP_SETUP_PAGES = ["/onboarding"];

export async function middleware(request: NextRequest) {
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
    return NextResponse.next();
  }

  const { pathname } = request.nextUrl;

  let refreshedCookies: { name: string; value: string; options: Record<string, unknown> }[] = [];

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          refreshedCookies = cookiesToSet;
        },
      },
    }
  );

  const { data: { session } } = await supabase.auth.getSession();
  const user = session ? await verifySupabaseAccessToken(session.access_token) : null;

  const forwardedHeaders = new Headers(request.headers);
  if (user) {
    forwardedHeaders.set("x-nc-user-id", user.id);
    forwardedHeaders.set("x-nc-user-email", user.email ?? "");
  } else {
    forwardedHeaders.delete("x-nc-user-id");
    forwardedHeaders.delete("x-nc-user-email");
  }
  const forwardedRequest = { headers: forwardedHeaders };

  function buildResponse(init?: { redirect?: URL }) {
    const res = init?.redirect
      ? NextResponse.redirect(init.redirect)
      : NextResponse.next({ request: forwardedRequest });
    refreshedCookies.forEach(({ name, value, options }) => res.cookies.set(name, value, options));
    return res;
  }

  const isProtected = PROTECTED.some((p) => pathname.startsWith(p));
  const isAuthPage = AUTH_PAGES.some((p) => pathname.startsWith(p));
  const isGroupSetupPage = GROUP_SETUP_PAGES.some((p) => pathname.startsWith(p));

  if (isProtected && !user) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = `?redirect=${encodeURIComponent(pathname + request.nextUrl.search)}`;
    return buildResponse({ redirect: url });
  }

  if (isAuthPage && user) {
    const url = request.nextUrl.clone();
    url.pathname = "/pages";
    return buildResponse({ redirect: url });
  }

  const response = buildResponse();

  const membershipCookieValue = request.cookies.get(HAS_MEMBERSHIP_COOKIE)?.value;
  const hasMembershipCookie = !!user && membershipCookieValue === user.id;

  if (isProtected && user && !isGroupSetupPage && !hasMembershipCookie) {
    const { data: membership, error: membershipError } = await supabase
      .from("organization_memberships")
      .select("id")
      .eq("user_id", user.id)
      .limit(1)
      .maybeSingle();

    if (membershipError) {
      console.error("[middleware] organization_memberships query failed, not redirecting:", membershipError.message);
      return response;
    }

    if (!membership) {
      const url = request.nextUrl.clone();
      url.pathname = "/onboarding";
      url.search = "";
      return buildResponse({ redirect: url });
    }

    response.cookies.set(HAS_MEMBERSHIP_COOKIE, user.id, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 60 * 24 * 365,
    });
  }

  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon\\.ico|favicon\\.png|.*\\.(?:svg|png|jpg|jpeg|gif|webp|mp4)$).*)",
  ],
};
