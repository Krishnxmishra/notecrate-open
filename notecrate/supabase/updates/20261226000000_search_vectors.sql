-- For a database made before December 26, 2026. Newer ones already have this.
-- Adds the table that meaning search uses. Safe to run more than once.

begin;

create table if not exists public.search_vectors (
  target_id uuid primary key,
  page_id uuid not null references public.pages(id) on delete cascade,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  model text not null,
  source text not null,
  vector text not null
);

create index if not exists search_vectors_organization_idx on public.search_vectors (organization_id, target_id);
create index if not exists search_vectors_page_idx on public.search_vectors (page_id);

alter table public.search_vectors enable row level security;
revoke all on public.search_vectors from anon, authenticated;
grant all on public.search_vectors to service_role;

commit;

-- Tells Supabase's API about the new table.
notify pgrst, 'reload schema';
