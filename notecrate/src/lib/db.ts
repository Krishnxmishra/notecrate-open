import { cache } from "react";
import { headers } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import { createServiceRoleClient } from "@/lib/supabase/service";
import type { Group, GroupMember, Membership, UserGroupMembership, UserIdentity } from "@/lib/data";

type UserRow = { id: string; name: string | null; email: string; created_at: string; default_organization_id?: string | null };
type MembershipRow = { id: string; user_id: string; organization_id: string; role: Membership["role"]; joined_at: string };

const getAuthUser = cache(async () => {
  const requestHeaders = await headers();
  const id = requestHeaders.get("x-nc-user-id");
  if (id) return { id, email: requestHeaders.get("x-nc-user-email") ?? undefined };
  const supabase = await createClient();
  return (await supabase.auth.getUser()).data.user;
});

function mapUser(row: UserRow): UserIdentity {
  return { id: row.id, name: row.name, email: row.email, createdAt: row.created_at };
}

function mapMembership(row: MembershipRow): Membership {
  // The component contract retains groupId for backwards-compatibility; database access uses organization_id exclusively.
  return { id: row.id, userId: row.user_id, groupId: row.organization_id, role: row.role, joinedAt: row.joined_at };
}

export const getCurrentUser = cache(async (): Promise<UserIdentity | null> => {
  const authUser = await getAuthUser();
  if (!authUser) return null;
  const supabase = await createClient();
  const { data } = await supabase.from("users").select("id, name, email, created_at").eq("id", authUser.id).maybeSingle();
  return data ? mapUser(data as UserRow) : null;
});

export const getCurrentMembership = cache(async (organizationId?: string): Promise<Membership | null> => {
  const authUser = await getAuthUser();
  if (!authUser) return null;
  const supabase = await createClient();
  const { data: user } = await supabase.from("users").select("default_organization_id").eq("id", authUser.id).maybeSingle();
  const preferredId = organizationId ?? user?.default_organization_id;
  const load = (id?: string | null) => {
    let query = supabase.from("organization_memberships").select("id, user_id, organization_id, role, joined_at").eq("user_id", authUser.id).order("joined_at", { ascending: true }).limit(1);
    if (id) query = query.eq("organization_id", id);
    return query.maybeSingle();
  };
  const { data } = await load(preferredId);
  if (data) return mapMembership(data as MembershipRow);
  if (preferredId) {
    const { data: fallback } = await load();
    return fallback ? mapMembership(fallback as MembershipRow) : null;
  }
  return null;
});

export const getUserMemberships = cache(async (): Promise<UserGroupMembership[]> => {
  const authUser = await getAuthUser();
  if (!authUser) return [];
  const supabase = await createClient();
  const { data } = await supabase.from("organization_memberships").select("organization_id, role, organizations(name)").eq("user_id", authUser.id).order("joined_at", { ascending: true });
  return (data ?? []).map((row) => {
    const group = Array.isArray(row.organizations) ? row.organizations[0] : row.organizations;
    return { groupId: row.organization_id as string, groupName: (group as { name?: string } | null)?.name ?? "Untitled group", role: row.role as Membership["role"] };
  });
});

export const getGroup = cache(async (): Promise<Group | null> => {
  const membership = await getCurrentMembership();
  if (!membership) return null;
  const supabase = await createClient();
  const { data } = await supabase.from("organizations").select("id, name, created_at, organization_memberships(count)").eq("id", membership.groupId).maybeSingle();
  if (!data) return null;
  const counts = data.organization_memberships as { count: number }[] | undefined;
  return { id: data.id as string, name: data.name as string, createdAt: data.created_at as string, memberCount: counts?.[0]?.count ?? 0 };
});


export interface MembersPageBundle { role: GroupMember["role"] | null; members: GroupMember[] }
export const getMembersPageBundle = cache(async (): Promise<MembersPageBundle> => {
  const membership = await getCurrentMembership();
  if (!membership) return { role: null, members: [] };
  const supabase = await createClient();
  const { data: memberships } = await supabase
    .from("organization_memberships")
    .select("id, user_id, role, joined_at")
    .eq("organization_id", membership.groupId)
    .order("joined_at", { ascending: true });

  const rows = (memberships ?? []) as { id: string; user_id: string; role: GroupMember["role"]; joined_at: string }[];
  if (rows.length === 0) return { role: membership.role, members: [] };

  const service = createServiceRoleClient();
  const { data: users } = await service
    .from("users")
    .select("id, name, email")
    .in("id", rows.map((r) => r.user_id));

  const userMap = new Map((users ?? []).map((u) => [u.id as string, u as { name: string | null; email: string }]));

  const members: GroupMember[] = rows.map((r) => {
    const u = userMap.get(r.user_id);
    return {
      id: r.id,
      userId: r.user_id,
      role: r.role,
      name: u?.name ?? null,
      email: u?.email ?? "",
      joinedAt: r.joined_at,
    };
  });

  return { role: membership.role, members };
});

export interface SidebarBundle { group: Group | null; memberships: UserGroupMembership[]; user: UserIdentity | null }
export const getSidebarBundle = cache(async (): Promise<SidebarBundle> => {
  const [group, memberships, user] = await Promise.all([getGroup(), getUserMemberships(), getCurrentUser()]);
  return { group, memberships, user };
});
