-- NoteCrate's whole database, in one file. Run it once on an empty Supabase
-- project (see SETUP.md).
--
-- A group (table: organizations) has pages, one per subject. A page is an
-- ordered list of blocks: heading, text, decision or question. Every block
-- keeps every version it ever had, with who wrote it, from which tool, and why.
--
-- Page titles, summaries, other names, text and reasons are encrypted by the
-- apps before they get here. search_tokens holds keyed fingerprints of words,
-- so search works without the database seeing the text.
--
-- People read through row level security. Pages and groups are only written by
-- the two servers, with the service role, after they check membership.

begin;

-- ── Extensions ──────────────────────────────────────────────────────────────
create extension if not exists vector;

-- ── Tables ──────────────────────────────────────────────────────────────────
create type public.user_role as enum ('creator', 'member');

-- One row per account, made by the signup trigger below.
create table public.users (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  name text,
  created_at timestamptz not null default now(),
  default_organization_id uuid,
  mcp_token uuid not null default gen_random_uuid() unique
);

create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  created_at timestamptz not null default now(),
  created_by uuid references public.users(id) on delete set null
);

alter table public.users
  add constraint users_default_organization_id_fkey
  foreign key (default_organization_id) references public.organizations(id) on delete set null;

create table public.organization_memberships (
  id uuid constraint memberships_pkey primary key default gen_random_uuid(),
  user_id uuid not null constraint memberships_user_id_fkey references public.users(id) on delete cascade,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  role public.user_role not null default 'member',
  joined_at timestamptz not null default now(),
  last_used_at timestamptz,
  unique (user_id, organization_id)
);

create table public.pages (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  title text not null,
  aliases text not null default '',
  search_tokens text[] not null default '{}',
  created_by_user_id uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  summary text,
  changed_by_user_id uuid references public.users(id) on delete set null,
  changed_via text not null default 'web'
);

-- Every name and summary a page has had. Filled by the trigger below, so no
-- app can change a page without the old version staying here.
create table public.page_versions (
  id uuid primary key default gen_random_uuid(),
  page_id uuid not null references public.pages(id) on delete cascade,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  title text not null,
  aliases text not null,
  summary text,
  author_user_id uuid references public.users(id) on delete set null,
  source text not null,
  created_at timestamptz not null default now()
);

-- confirmed_version ties a confirmation to one version: rewriting a block
-- makes it unconfirmed again.
create table public.page_blocks (
  id uuid primary key default gen_random_uuid(),
  page_id uuid not null references public.pages(id) on delete cascade,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  position double precision not null,
  current_version_id uuid,
  removed_at timestamptz,
  confirmed_at timestamptz,
  confirmed_by uuid references public.users(id) on delete set null,
  search_tokens text[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  confirmed_version int
);

-- unique (block_id, version) makes two writers racing for the same next
-- version fail instead of overwriting each other.
create table public.page_block_versions (
  id uuid primary key default gen_random_uuid(),
  block_id uuid not null references public.page_blocks(id) on delete cascade,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  version int not null,
  kind text not null
    constraint page_block_versions_kind_check check (kind in ('heading', 'text', 'decision', 'question')),
  body text not null,
  reason text,
  change text not null default 'created'
    constraint page_block_versions_change_check check (change in ('created', 'edited', 'removed', 'restored')),
  author_user_id uuid references public.users(id) on delete set null,
  source text not null default 'web',
  created_at timestamptz not null default now(),
  unique (block_id, version)
);

alter table public.page_blocks
  add constraint page_blocks_current_version_fk
  foreign key (current_version_id) references public.page_block_versions(id)
  on delete set null deferrable initially deferred;

-- When each person, and separately their AI, last read each page. Only ever
-- shown to that same person.
create table public.page_reads (
  user_id uuid not null references public.users(id) on delete cascade,
  page_id uuid not null references public.pages(id) on delete cascade,
  channel text not null
    constraint page_reads_channel_check check (channel in ('app', 'ai')),
  last_read_at timestamptz not null default now(),
  primary key (user_id, page_id, channel)
);

-- A change an AI wants to make, waiting for its user to approve it in the web
-- app. request is the exact change and preview is what the user is shown, both
-- encrypted. The row is deleted when the change is saved or turned down.
create table public.write_approvals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  client text not null,
  request text not null,
  preview text not null,
  created_at timestamptz not null default now(),
  approved_at timestamptz
);

-- What each current block and page is about, as numbers, for meaning search.
-- Filled by the MCP server and only readable by it. vector is encrypted, and
-- source says which text it was made from. target_id is a block or a page.
create table public.search_vectors (
  target_id uuid primary key,
  page_id uuid not null references public.pages(id) on delete cascade,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  model text not null,
  source text not null,
  vector text not null
);

-- ── Indexes ─────────────────────────────────────────────────────────────────
create unique index users_email_idx on public.users (email);
create index users_mcp_token_idx on public.users (mcp_token);
create index users_default_organization_idx on public.users (default_organization_id);

create index organizations_created_by_idx on public.organizations (created_by);

create index memberships_group_id_idx on public.organization_memberships (organization_id);
create index memberships_user_id_idx on public.organization_memberships (user_id);
create index organization_memberships_organization_idx on public.organization_memberships (organization_id, user_id);
create unique index one_creator_per_group on public.organization_memberships (organization_id) where role = 'creator';

create index pages_organization_updated_idx on public.pages (organization_id, updated_at desc);
create index pages_created_by_user_idx on public.pages (created_by_user_id);
create index pages_search_tokens_gin on public.pages using gin (search_tokens);

create index page_blocks_page_position_idx on public.page_blocks (page_id, position) where removed_at is null;
create index page_blocks_organization_updated_idx on public.page_blocks (organization_id, updated_at desc);
create index page_blocks_confirmed_by_idx on public.page_blocks (confirmed_by);
create index page_blocks_current_version_idx on public.page_blocks (current_version_id);
create index page_blocks_search_tokens_gin on public.page_blocks using gin (search_tokens);

create index page_block_versions_block_idx on public.page_block_versions (block_id, version desc);
create index page_block_versions_organization_idx on public.page_block_versions (organization_id);
create index page_block_versions_author_user_idx on public.page_block_versions (author_user_id);

create index page_versions_page_idx on public.page_versions (page_id, created_at desc);
create index page_versions_organization_idx on public.page_versions (organization_id);
create index page_versions_author_user_idx on public.page_versions (author_user_id);
create index pages_changed_by_user_idx on public.pages (changed_by_user_id);
create index write_approvals_user_idx on public.write_approvals (user_id, created_at);

create index page_reads_page_idx on public.page_reads (page_id);

create index search_vectors_organization_idx on public.search_vectors (organization_id, target_id);
create index search_vectors_page_idx on public.search_vectors (page_id);

-- ── Signup trigger ──────────────────────────────────────────────────────────
-- Lives on auth.users, which belongs to Supabase: every new account gets its
-- public.users row here.
create function public.handle_new_notecrate_user()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.users (id, email, name)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name')
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

revoke all on function public.handle_new_notecrate_user() from public, anon, authenticated;

create trigger on_auth_user_created_notecrate
  after insert on auth.users
  for each row execute function public.handle_new_notecrate_user();

-- ── Page history trigger ────────────────────────────────────────────────────
create function public.keep_page_version()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.page_versions (page_id, organization_id, title, aliases, summary, author_user_id, source)
  values (new.id, new.organization_id, new.title, new.aliases, new.summary, new.changed_by_user_id, new.changed_via);
  return new;
end;
$$;

revoke all on function public.keep_page_version() from public, anon, authenticated;

create trigger pages_keep_version
  after insert or update of title, aliases, summary on public.pages
  for each row execute function public.keep_page_version();

-- ── Who can read what ───────────────────────────────────────────────────────
-- Kept in its own schema so it can't be called through the public API.
create schema private;
revoke all on schema private from public;
grant usage on schema private to authenticated, service_role;

create function private.is_organization_member(p_organization_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.organization_memberships membership
    where membership.organization_id = p_organization_id
      and membership.user_id = (select auth.uid())
  );
$$;

revoke all on function private.is_organization_member(uuid) from public;
grant execute on function private.is_organization_member(uuid) to authenticated, service_role;

alter table public.users enable row level security;
alter table public.organizations enable row level security;
alter table public.organization_memberships enable row level security;
alter table public.pages enable row level security;
alter table public.page_blocks enable row level security;
alter table public.page_block_versions enable row level security;
alter table public.page_reads enable row level security;
alter table public.page_versions enable row level security;
alter table public.write_approvals enable row level security;
alter table public.search_vectors enable row level security;

create policy "users_select_self"
  on public.users for select to authenticated
  using (id = (select auth.uid()));

create policy "users_update_self"
  on public.users for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

create policy "organizations_select_member"
  on public.organizations for select to authenticated
  using ((select private.is_organization_member(id)));

create policy "organization_memberships_select_member"
  on public.organization_memberships for select to authenticated
  using (
    user_id = (select auth.uid())
    or (select private.is_organization_member(organization_id))
  );

create policy "pages_select_organization_member"
  on public.pages for select to authenticated
  using ((select private.is_organization_member(organization_id)));

create policy "page_blocks_select_organization_member"
  on public.page_blocks for select to authenticated
  using ((select private.is_organization_member(organization_id)));

create policy "page_block_versions_select_organization_member"
  on public.page_block_versions for select to authenticated
  using ((select private.is_organization_member(organization_id)));

create policy "page_reads_select_self"
  on public.page_reads for select to authenticated
  using (user_id = (select auth.uid()));

create policy "page_versions_select_organization_member"
  on public.page_versions for select to authenticated
  using ((select private.is_organization_member(organization_id)));

create policy "write_approvals_select_self"
  on public.write_approvals for select to authenticated
  using (user_id = (select auth.uid()));

-- Said out loud, because newer Supabase projects don't give the API access to
-- new tables by default. Row level security above still decides which rows.
grant usage on schema public to authenticated, service_role;
revoke all on public.page_versions, public.write_approvals, public.search_vectors from anon, authenticated;
grant select on
  public.users, public.organizations, public.organization_memberships,
  public.pages, public.page_blocks, public.page_block_versions, public.page_reads,
  public.page_versions, public.write_approvals
  to authenticated;
grant update on public.users to authenticated;
grant all on
  public.users, public.organizations, public.organization_memberships,
  public.pages, public.page_blocks, public.page_block_versions, public.page_reads,
  public.page_versions, public.write_approvals, public.search_vectors
  to service_role;

-- ── Storage ─────────────────────────────────────────────────────────────────
-- A public bucket for images and PDFs. No screen uses it yet.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'attachments', 'attachments', true, 52428800,
  array['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'application/pdf']
)
on conflict (id) do nothing;

create policy "Users can upload their own attachments"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'attachments' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "Anyone can read attachments"
  on storage.objects for select to public
  using (bucket_id = 'attachments');

create policy "Users can delete their own attachments"
  on storage.objects for delete to authenticated
  using (bucket_id = 'attachments' and (storage.foldername(name))[1] = auth.uid()::text);

commit;
