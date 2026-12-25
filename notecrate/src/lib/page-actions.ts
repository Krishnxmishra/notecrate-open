"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createServiceRoleClient } from "@/lib/supabase/service";
import { encrypt, decrypt } from "@/lib/crypto";
import { contributionTokens } from "@/lib/search-tokens";
import { getCurrentMembership, getCurrentUser } from "@/lib/db";

// Writes for pages from the web app. Every write first proves the caller
// can see the page through their own (RLS) client, then writes with the
// service role, the same way the MCP server does. Never deletes: restoring
// an old version adds a new version, so history only grows.

async function requireVisiblePage(pageId: string) {
  const me = await getCurrentUser();
  if (!me) throw new Error("You're signed out. Sign in again and retry.");
  const supabase = await createClient();
  const { data } = await supabase.from("pages").select("id, organization_id").eq("id", pageId).maybeSingle();
  if (!data) throw new Error("That page doesn't exist or isn't in your group.");
  return { me, page: data as { id: string; organization_id: string } };
}

export async function createPage(title: string): Promise<{ id: string }> {
  const me = await getCurrentUser();
  if (!me) throw new Error("You're signed out. Sign in again and retry.");
  const membership = await getCurrentMembership();
  if (!membership) throw new Error("Join or create a group first.");
  const clean = title.trim().slice(0, 120);
  if (!clean) throw new Error("Give the page a name.");

  const supabase = await createClient();
  const { data: existing } = await supabase.from("pages").select("id, title").eq("organization_id", membership.groupId);
  const dupe = (existing ?? []).find((p) => decrypt(p.title as string).toLowerCase() === clean.toLowerCase());
  if (dupe) return { id: dupe.id as string };

  const service = createServiceRoleClient();
  const { data, error } = await service
    .from("pages")
    .insert({
      organization_id: membership.groupId,
      title: encrypt(clean),
      aliases: encrypt("[]"),
      search_tokens: contributionTokens(membership.groupId, clean, ""),
      created_by_user_id: me.id,
      changed_by_user_id: me.id,
    })
    .select("id")
    .single();
  if (error) throw new Error(`Couldn't create the page: ${error.message}`);
  revalidatePath("/pages", "layout");
  return { id: data.id as string };
}

// Confirms the block's current version. A confirmation belongs to that one
// version: if the text changes later, the block is unconfirmed again.
export async function confirmBlock(pageId: string, blockId: string) {
  const { me, page } = await requireVisiblePage(pageId);
  const service = createServiceRoleClient();
  const { data: block } = await service
    .from("page_blocks")
    .select("current_version_id, current:page_block_versions!page_blocks_current_version_fk(version)")
    .eq("id", blockId)
    .eq("page_id", page.id)
    .is("removed_at", null)
    .maybeSingle();
  const version = (block as unknown as { current: { version: number } | null } | null)?.current?.version;
  if (!block || !version) throw new Error("That paragraph isn't on this page any more.");
  const { error } = await service
    .from("page_blocks")
    .update({ confirmed_at: new Date().toISOString(), confirmed_by: me.id, confirmed_version: version })
    .eq("id", blockId)
    .eq("current_version_id", block.current_version_id as string);
  if (error) throw new Error(`Couldn't confirm it: ${error.message}`);
  revalidatePath(`/pages/${pageId}`);
}

// Puts a block's previous wording back, as a new version. Like any new
// version, the restored text is unconfirmed until someone confirms it.
export async function restorePreviousVersion(pageId: string, blockId: string) {
  const { me, page } = await requireVisiblePage(pageId);
  const service = createServiceRoleClient();

  const { data: block } = await service
    .from("page_blocks")
    .select("id, page_id, current:page_block_versions!page_blocks_current_version_fk(version, kind)")
    .eq("id", blockId)
    .eq("page_id", page.id)
    .is("removed_at", null)
    .maybeSingle();
  const current = (block as unknown as { current: { version: number; kind: string } | null } | null)?.current;
  if (!block || !current || current.version < 2) throw new Error("There's no earlier version to restore.");

  const { data: prev } = await service
    .from("page_block_versions")
    .select("kind, body")
    .eq("block_id", blockId)
    .eq("version", current.version - 1)
    .single();
  if (!prev) throw new Error("There's no earlier version to restore.");

  const body = decrypt(prev.body as string);
  const { data: version, error } = await service
    .from("page_block_versions")
    .insert({
      block_id: blockId,
      organization_id: page.organization_id,
      version: current.version + 1,
      kind: prev.kind,
      body: prev.body,
      reason: encrypt(`Restored version ${current.version - 1}`),
      change: "restored",
      author_user_id: me.id,
      source: "web",
    })
    .select("id")
    .single();
  if (error) throw new Error(`Couldn't restore it: ${error.message}`);

  const now = new Date().toISOString();
  await service
    .from("page_blocks")
    .update({
      current_version_id: version.id,
      search_tokens: contributionTokens(page.organization_id, "", body),
      updated_at: now,
    })
    .eq("id", blockId);
  await service.from("pages").update({ updated_at: now }).eq("id", page.id);
  revalidatePath(`/pages/${pageId}`);
}

// The user's answer to a change their AI wants to make. Approving saves
// nothing by itself: the MCP server's finish_write does, and only what is in
// this row. Only the person the change belongs to can answer.
export async function approveWrite(id: string) {
  const me = await getCurrentUser();
  if (!me) throw new Error("You're signed out. Sign in again and retry.");
  const { error } = await createServiceRoleClient()
    .from("write_approvals")
    .update({ approved_at: new Date().toISOString() })
    .eq("id", id)
    .eq("user_id", me.id);
  if (error) throw new Error(`Couldn't approve it: ${error.message}`);
  revalidatePath(`/approve/${id}`);
}

export async function declineWrite(id: string) {
  const me = await getCurrentUser();
  if (!me) throw new Error("You're signed out. Sign in again and retry.");
  const { error } = await createServiceRoleClient().from("write_approvals").delete().eq("id", id).eq("user_id", me.id);
  if (error) throw new Error(`Couldn't turn it down: ${error.message}`);
  redirect("/pages");
}
