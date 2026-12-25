import { redirect } from "next/navigation";

// Signed-in visitors are sent on from /login to /pages by middleware.ts.
export default function Page() {
  redirect("/login");
}
