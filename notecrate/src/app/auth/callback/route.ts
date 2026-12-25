import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

// Where Google sign-in and the confirmation email land. middleware.ts decides
// what comes next: someone without a group goes from /pages to /onboarding.
export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");

  if (code) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(`${origin}/pages`);
  }

  return NextResponse.redirect(`${origin}/login?error=auth`);
}
