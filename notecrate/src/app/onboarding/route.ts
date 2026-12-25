import { redirect } from "next/navigation";
import { getCurrentMembership, getCurrentUser } from "@/lib/db";
import { createGroup } from "@/lib/actions";

// Reached only by middleware, for a signed-in user with no group: makes them
// a first one and sends them on. A route rather than a page, because a page's
// redirect runs in the browser, where Next remembers that /pages led here and
// goes round in circles.
export async function GET() {
  if (!(await getCurrentUser())) redirect("/login");
  if (!(await getCurrentMembership())) await createGroup("My Group");
  redirect("/pages");
}
