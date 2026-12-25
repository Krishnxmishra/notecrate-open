"use server";

import { createClient } from "@/lib/supabase/server";
import { createServiceRoleClient } from "@/lib/supabase/service";
import { revalidatePath } from "next/cache";
import { headers, cookies } from "next/headers";
import { getCurrentMembership } from "@/lib/db";
import { HAS_MEMBERSHIP_COOKIE } from "@/lib/membership-cookie";
async function clearMembershipCookieIfNoneLeft(supabase: Awaited<ReturnType<typeof createClient>>, userId: string) {
  const { count } = await supabase
    .from("organization_memberships")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId);
  if (!count) {
    const cookieStore = await cookies();
    cookieStore.delete(HAS_MEMBERSHIP_COOKIE);
  }
}

// ─── Group Members ───────────────────────────────────────────────────

export type AddGroupMemberResult = { status: "added"; email: string };

export async function addGroupMember(email: string): Promise<AddGroupMemberResult> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("Not authenticated");

  const membership = await getCurrentMembership();
  if (!membership) throw new Error("No group found");

  const normalizedEmail = email.trim().toLowerCase();
  const service = createServiceRoleClient();

  const { data: targetUser } = await service
    .from("users")
    .select("id, name, email")
    .eq("email", normalizedEmail)
    .maybeSingle();

  if (!targetUser) {
    throw new Error(`User with email "${normalizedEmail}" not found. Have them sign up first.`);
  }

  const { data: existing } = await service
    .from("organization_memberships")
    .select("id")
    .eq("user_id", targetUser.id)
    .eq("organization_id", membership.groupId)
    .maybeSingle();

  if (existing) {
    throw new Error("This person is already a member of this group.");
  }

  const { error: insertError } = await service
    .from("organization_memberships")
    .insert({
      user_id: targetUser.id,
      organization_id: membership.groupId,
      role: "member",
      last_used_at: new Date().toISOString(),
    });
  if (insertError) throw new Error(insertError.message);

  revalidatePath("/settings");
  return { status: "added", email: normalizedEmail };
}

export async function addGroupMembers(emails: string[]): Promise<{ email: string; error: string }[]> {
  const failures: { email: string; error: string }[] = [];
  for (const rawEmail of emails) {
    const email = rawEmail.trim();
    if (!email) continue;
    try {
      await addGroupMember(email);
    } catch (e) {
      failures.push({ email, error: e instanceof Error ? e.message : "Failed to add" });
    }
  }
  return failures;
}

export async function removeUser(userId: string) {
  const membership = await getCurrentMembership();
  if (!membership) throw new Error("Not authenticated");
  if (membership.role !== "creator") throw new Error("Only the group creator can remove members");

  const service = createServiceRoleClient();
  const { error } = await service
    .from("organization_memberships")
    .delete()
    .eq("user_id", userId)
    .eq("organization_id", membership.groupId);
  if (error) throw new Error(error.message);
  revalidatePath("/settings");
}

// ─── Groups ──────────────────────────────────────────────────────────


export async function createGroup(groupName: string) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("Not authenticated");

  const service = createServiceRoleClient();
  const { data: group, error: groupError } = await service
    .from("organizations")
    .insert({ name: groupName, created_by: user.id })
    .select()
    .single();
  if (groupError) throw new Error(groupError.message);

  const { error: membershipError } = await service
    .from("organization_memberships")
    .insert({ user_id: user.id, organization_id: group.id, role: "creator", last_used_at: new Date().toISOString() });
  if (membershipError) throw new Error(membershipError.message);

  await service.from("users").update({ default_organization_id: group.id }).eq("id", user.id);

  return group;
}

export async function renameGroup(groupId: string, name: string) {
  const trimmed = name.trim();
  if (!trimmed) throw new Error("Group name can't be empty.");

  const membership = await getCurrentMembership(groupId);
  if (!membership || membership.role !== "creator") {
    throw new Error("You don't have permission to rename this group.");
  }

  const service = createServiceRoleClient();
  const { data, error } = await service
    .from("organizations")
    .update({ name: trimmed })
    .eq("id", groupId)
    .select("id");
  if (error) throw new Error(error.message);
  if (!data || data.length === 0) throw new Error("Group not found.");

  revalidatePath("/settings");
  revalidatePath("/", "layout");
}

export async function setActiveGroup(groupId: string) {
  const supabase = await createClient();
  const headerList = await headers();
  const forwardedId = headerList.get("x-nc-user-id");
  const userId = forwardedId ?? (await supabase.auth.getUser()).data.user?.id;
  if (!userId) throw new Error("Not authenticated");

  const { data: membership } = await supabase
    .from("organization_memberships")
    .select("id")
    .eq("user_id", userId)
    .eq("organization_id", groupId)
    .maybeSingle();
  if (!membership) throw new Error("You're not a member of this group.");

  const service = createServiceRoleClient();
  const { error } = await service.from("users").update({ default_organization_id: groupId }).eq("id", userId);
  if (error) throw new Error(error.message);

  await service.from("organization_memberships").update({ last_used_at: new Date().toISOString() }).eq("id", membership.id);

  revalidatePath("/", "layout");
}

export async function deleteGroup(groupId: string) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("Not authenticated");

  const membership = await getCurrentMembership(groupId);
  if (!membership || membership.role !== "creator") {
    throw new Error("You don't have permission to delete this group.");
  }

  const service = createServiceRoleClient();
  await service.from("page_block_versions").delete().eq("organization_id", groupId);
  await service.from("page_blocks").delete().eq("organization_id", groupId);
  await service.from("pages").delete().eq("organization_id", groupId);
  await service.from("organization_memberships").delete().eq("organization_id", groupId);
  const { error } = await service.from("organizations").delete().eq("id", groupId);
  if (error) throw new Error(error.message);

  const { data: userRow } = await service.from("users").select("default_organization_id").eq("id", user.id).maybeSingle();
  if (userRow?.default_organization_id === groupId) {
    await service.from("users").update({ default_organization_id: null }).eq("id", user.id);
  }

  await clearMembershipCookieIfNoneLeft(supabase, user.id);
  revalidatePath("/switch-account");
  revalidatePath("/pages");
}

// ─── Profile ──────────────────────────────────────────────────────────────────

export async function updateProfile(name: string) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("Not authenticated");
  const { error } = await supabase
    .from("users")
    .update({ name })
    .eq("id", user.id);
  if (error) throw new Error(error.message);
  revalidatePath("/profile");
  revalidatePath("/", "layout");
}

async function clearMembershipCookie() {
  const cookieStore = await cookies();
  cookieStore.delete(HAS_MEMBERSHIP_COOKIE);
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  await clearMembershipCookie();
}

export async function deleteAccount() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("Not authenticated");
  const admin = createServiceRoleClient();
  const { error } = await admin.auth.admin.deleteUser(user.id);
  if (error) throw new Error(error.message);
  await supabase.auth.signOut();
  await clearMembershipCookie();
}
