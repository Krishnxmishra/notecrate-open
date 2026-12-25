export interface Group {
  id: string;
  name: string;
  createdAt: string;
  memberCount: number;
}

export type UserRole = "creator" | "member";

// Pure identity — no group/role. A user can exist with no membership at
// all (freshly signed up, before onboarding makes their first group).
export interface UserIdentity {
  id: string;
  name: string | null;
  email: string;
  createdAt: string;
}

// A user's ACTIVE membership (group + role) — the one their
// default_organization_id resolves to, or a fallback if that's unset/stale. A
// user may hold many memberships (one per group they belong to); this is
// just the one currently in focus. See getCurrentMembership() in db.ts.
export interface Membership {
  id: string;
  userId: string;
  groupId: string; // retains groupId for component compatibility
  role: UserRole;
  joinedAt: string;
}

// One row per group the current user belongs to — backs the switcher
export interface UserGroupMembership {
  groupId: string;
  groupName: string;
  role: UserRole;
}

// Combined view used by the Members view — a group member with their role.
export interface GroupMember {
  id: string;
  userId: string;
  name: string | null;
  email: string;
  role: UserRole;
  joinedAt: string;
}
