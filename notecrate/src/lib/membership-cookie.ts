// Shared between middleware.ts and actions.ts. See middleware.ts for why
// this exists: it lets middleware skip a `memberships` DB round-trip on
// every single navigation once we already know the user has a group — that
// redundant per-navigation query (duplicating what the page itself queries
// a moment later via getCurrentMembership) was the main cause of slow tab
// switches.
export const HAS_MEMBERSHIP_COOKIE = "nc_has_membership";
