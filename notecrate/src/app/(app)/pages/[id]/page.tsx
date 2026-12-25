import { notFound } from "next/navigation";
import { getPageView, markPageVisited } from "@/lib/pages";
import { PageViewClient } from "./page-view";

export default async function WikiPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const view = await getPageView(id);
  if (!view) notFound();
  // Rendered against the previous visit; now move "last visit" forward.
  await markPageVisited(id);
  return <PageViewClient view={view} />;
}
