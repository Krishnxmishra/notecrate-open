import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { createServiceRoleClient } from "@/lib/supabase/service";
import { decrypt } from "@/lib/crypto";
import { getCurrentMembership, getCurrentUser } from "@/lib/db";

// Read side of pages (the team wiki) for the web app. Schema and rules:
// supabase/migrations/20261225000000_init.sql. The MCP server's pages.js
// writes the same tables and must agree on STALE_DAYS, block kinds, the alias
// encoding (a JSON array, encrypted) and the trust rule: a confirmation
// belongs to one version, and a decision is stale when it hasn't been written
// or confirmed in STALE_DAYS.
//
// Reads go through the user's own client, so RLS decides what's visible.
// Author names come from the service client, but only for blocks the user
// could already read.

export const STALE_DAYS = 60;
// Must match APPROVAL_TTL_MS in mcp-server/pages.js.
export const APPROVAL_TTL_MS = 2 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export type BlockKind = "heading" | "text" | "decision" | "question";

export interface PageSummary {
  id: string;
  title: string;
  aliases: string[];
  updatedAt: string;
}

export interface PageBlock {
  id: string;
  kind: BlockKind;
  body: string;
  version: number;
  reason: string | null;
  authorName: string;
  authorIsMe: boolean;
  source: string;
  writtenAt: string;
  updatedAt: string;
  // Set only when someone confirmed THIS version; any rewrite clears it.
  confirmedAt: string | null;
  confirmedByName: string | null;
  stale: boolean;
  staleDays: number;
  changedSinceVisit: boolean;
  previous: { version: number; body: string; authorName: string; writtenAt: string; source: string } | null;
}

export interface PageView {
  page: PageSummary & { groupId: string; createdAt: string; summary: string | null };
  blocks: PageBlock[];
  lastVisitAt: string | null;
}

function decodeAliases(stored: string | null): string[] {
  if (!stored) return [];
  try {
    const parsed = JSON.parse(decrypt(stored));
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

function nameOf(u: { name: string | null; email: string } | undefined) {
  return u?.name || u?.email || "Someone";
}

export const listPages = cache(async function listPages(): Promise<PageSummary[]> {
  const membership = await getCurrentMembership();
  if (!membership) return [];
  const supabase = await createClient();
  const { data } = await supabase
    .from("pages")
    .select("id, title, aliases, updated_at")
    .eq("organization_id", membership.groupId)
    .order("updated_at", { ascending: false });
  return (data ?? [])
    .map((p) => ({ id: p.id as string, title: decrypt(p.title as string), aliases: decodeAliases(p.aliases as string), updatedAt: p.updated_at as string }))
    .sort((a, b) => a.title.localeCompare(b.title));
});

interface VersionRow {
  id: string;
  version: number;
  kind: BlockKind;
  body: string;
  reason: string | null;
  author_user_id: string | null;
  source: string;
  created_at: string;
}

interface BlockRow {
  id: string;
  position: number;
  confirmed_at: string | null;
  confirmed_by: string | null;
  confirmed_version: number | null;
  updated_at: string;
  current: VersionRow | null;
}

export async function getPageView(pageId: string): Promise<PageView | null> {
  const me = await getCurrentUser();
  if (!me) return null;
  const supabase = await createClient();

  const { data: pageRow } = await supabase
    .from("pages")
    .select("id, organization_id, title, summary, aliases, created_at, updated_at")
    .eq("id", pageId)
    .maybeSingle();
  if (!pageRow) return null;

  const [{ data: blockRows }, { data: readRow }] = await Promise.all([
    supabase
      .from("page_blocks")
      .select(
        "id, position, confirmed_at, confirmed_by, confirmed_version, updated_at, current:page_block_versions!page_blocks_current_version_fk(id, version, kind, body, reason, author_user_id, source, created_at)"
      )
      .eq("page_id", pageId)
      .is("removed_at", null)
      .order("position", { ascending: true }),
    supabase.from("page_reads").select("last_read_at").eq("page_id", pageId).eq("user_id", me.id).eq("channel", "app").maybeSingle(),
  ]);

  const rows = ((blockRows ?? []) as unknown as BlockRow[]).filter((r) => r.current);
  const lastVisitAt = (readRow?.last_read_at as string | undefined) ?? null;

  // Previous wording for every edited block, so "Changed" can show old vs new.
  const edited = rows.filter((r) => (r.current?.version ?? 1) > 1);
  const previousByBlock = new Map<string, VersionRow>();
  if (edited.length) {
    const { data: prevRows } = await supabase
      .from("page_block_versions")
      .select("id, block_id, version, kind, body, reason, author_user_id, source, created_at")
      .in("block_id", edited.map((r) => r.id));
    for (const r of edited) {
      const prev = (prevRows ?? []).find((p) => p.block_id === r.id && p.version === r.current!.version - 1);
      if (prev) previousByBlock.set(r.id, prev as unknown as VersionRow);
    }
  }

  const authorIds = [
    ...new Set(
      [
        ...rows.map((r) => r.current!.author_user_id),
        ...rows.map((r) => r.confirmed_by),
        ...[...previousByBlock.values()].map((v) => v.author_user_id),
      ].filter(Boolean) as string[]
    ),
  ];
  const authors = new Map<string, { name: string | null; email: string }>();
  if (authorIds.length) {
    const service = createServiceRoleClient();
    const { data: users } = await service.from("users").select("id, name, email").in("id", authorIds);
    for (const u of users ?? []) authors.set(u.id as string, { name: u.name as string | null, email: u.email as string });
  }

  const now = Date.now();
  const blocks: PageBlock[] = rows.map((r) => {
    const v = r.current!;
    const prev = previousByBlock.get(r.id);
    const confirmed = !!r.confirmed_at && r.confirmed_version === v.version;
    const freshAt = confirmed && r.confirmed_at! > v.created_at ? r.confirmed_at! : v.created_at;
    const staleMs = now - new Date(freshAt).getTime();
    const authorIsMe = v.author_user_id === me.id;
    return {
      id: r.id,
      kind: v.kind,
      body: decrypt(v.body),
      version: v.version,
      reason: v.reason ? decrypt(v.reason) : null,
      authorName: nameOf(authors.get(v.author_user_id ?? "")),
      authorIsMe,
      source: v.source,
      writtenAt: v.created_at,
      updatedAt: r.updated_at,
      confirmedAt: confirmed ? r.confirmed_at : null,
      confirmedByName: confirmed && r.confirmed_by ? nameOf(authors.get(r.confirmed_by)) : null,
      stale: v.kind === "decision" && staleMs > STALE_DAYS * DAY_MS,
      staleDays: Math.floor(staleMs / DAY_MS),
      changedSinceVisit: !!lastVisitAt && r.updated_at > lastVisitAt && !authorIsMe && v.kind !== "heading",
      previous: prev
        ? {
            version: prev.version,
            body: decrypt(prev.body),
            authorName: nameOf(authors.get(prev.author_user_id ?? "")),
            writtenAt: prev.created_at,
            source: prev.source,
          }
        : null,
    };
  });

  return {
    page: {
      id: pageRow.id as string,
      groupId: pageRow.organization_id as string,
      title: decrypt(pageRow.title as string),
      summary: pageRow.summary ? decrypt(pageRow.summary as string) : null,
      aliases: decodeAliases(pageRow.aliases as string),
      createdAt: pageRow.created_at as string,
      updatedAt: pageRow.updated_at as string,
    },
    blocks,
    lastVisitAt,
  };
}

// A change this user's AI wants to make. Null if it isn't theirs, was already
// saved or turned down, or is too old.
export async function getWriteApproval(id: string) {
  const supabase = await createClient();
  const { data } = await supabase
    .from("write_approvals")
    .select("client, preview, approved_at")
    .eq("id", id)
    .gt("created_at", new Date(Date.now() - APPROVAL_TTL_MS).toISOString())
    .maybeSingle();
  return data && { client: data.client as string, preview: decrypt(data.preview as string), approved: !!data.approved_at };
}

// Stamps the app-side "last visit" after the page was rendered with the
// previous value, so the next visit only highlights newer changes.
export async function markPageVisited(pageId: string) {
  const me = await getCurrentUser();
  if (!me) return;
  const service = createServiceRoleClient();
  await service
    .from("page_reads")
    .upsert({ user_id: me.id, page_id: pageId, channel: "app", last_read_at: new Date().toISOString() }, { onConflict: "user_id,page_id,channel" });
}
