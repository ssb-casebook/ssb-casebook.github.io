-- =====================================================================
--  SSB Case Repository: the whole backend in one file
--  Paste this into Supabase → SQL Editor → Run. Safe to run again.
--
--  What's in here, in plain words:
--    1. Only @ssb.scaler.com emails can create an account.
--    2. Eight tables: profiles, admins, cases, progress, groups,
--       group_members, group_sessions, group_notes.
--    3. "Row Level Security" rules: who can see or change which rows.
--    4. A hard limit of 5 people per group, enforced by the database
--       itself, so no one can get around it from the website.
-- =====================================================================


-- ---------------------------------------------------------------------
-- 0. Helper checks used by the rules below
-- ---------------------------------------------------------------------

-- The email of whoever is logged in right now (lower-case)
create or replace function public.my_email() returns text
language sql stable as $$
  select lower(coalesce(auth.jwt() ->> 'email', ''))
$$;

-- TRUE if that email ends with @ssb.scaler.com
create or replace function public.is_ssb() returns boolean
language sql stable as $$
  select public.my_email() like '%@ssb.scaler.com'
$$;


-- ---------------------------------------------------------------------
-- 1. Block sign-ups from any other email domain
--    Runs every time a new account is about to be created.
--    If the email isn't @ssb.scaler.com, the sign-up fails.
-- ---------------------------------------------------------------------
create or replace function public.block_non_ssb_signups() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if lower(new.email) not like '%@ssb.scaler.com' then
    raise exception 'Only @ssb.scaler.com email addresses can sign up';
  end if;
  return new;
end $$;

drop trigger if exists only_ssb_emails on auth.users;
create trigger only_ssb_emails
  before insert on auth.users
  for each row execute function public.block_non_ssb_signups();


-- ---------------------------------------------------------------------
-- 2. PROFILES: one row per person who has logged in
--    Filled automatically on first login. Shows name + photo in groups.
-- ---------------------------------------------------------------------
create table if not exists public.profiles (
  id          uuid primary key references auth.users(id) on delete cascade,
  email       text unique not null,
  full_name   text,
  avatar_url  text,
  created_at  timestamptz default now()
);

create or replace function public.create_profile() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, full_name, avatar_url)
  values (new.id, lower(new.email),
          coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name'),
          new.raw_user_meta_data ->> 'avatar_url')
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists make_profile on auth.users;
create trigger make_profile
  after insert on auth.users
  for each row execute function public.create_profile();


-- ---------------------------------------------------------------------
-- 3. ADMINS: emails that can approve submitted cases and import cases
--    Add a row here (Table Editor → admins → Insert row) to make someone admin.
-- ---------------------------------------------------------------------
create table if not exists public.admins (
  email      text primary key check (email like '%@ssb.scaler.com'),
  added_at   timestamptz default now()
);

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admins where email = public.my_email())
$$;


-- ---------------------------------------------------------------------
-- 4. CASES: every case on the site
--    status = 'live'     → everyone at SSB sees it
--    status = 'pending'  → submitted by a student, waiting for an admin
--    status = 'rejected' → hidden
-- ---------------------------------------------------------------------
create table if not exists public.cases (
  slug           text primary key,               -- the case's web address, e.g. chip-o-tale
  title          text not null,
  type           text,                           -- Profitability, Market Entry, Growth, ...
  industry       text,
  company        text,                           -- firm the case came from
  level          text,                           -- Easy / Medium / Hard
  round          text,
  position       int,                            -- order within its type
  is_new         boolean default false,          -- shows the NEW badge
  added_on       date default current_date,
  walkthrough    jsonb default '[]',             -- the interviewer/candidate conversation
  tree           jsonb,                          -- the drill-down tree
  tables         jsonb default '[]',             -- recommendations / calculation tables
  questions      text[] default '{}',
  keep_in_mind   text[] default '{}',
  brownie        text[] default '{}',
  fallback_text  text,
  source_url     text,                           -- where an imported case came from
  status         text default 'live' check (status in ('live','pending','rejected')),
  submitted_by   text,                           -- email of the student who added it
  updated_at     timestamptz default now()
);


-- ---------------------------------------------------------------------
-- 5. PROGRESS: which cases each person has practised
-- ---------------------------------------------------------------------
create table if not exists public.progress (
  email       text not null,
  case_slug   text not null references public.cases(slug) on delete cascade,
  done_at     timestamptz default now(),
  primary key (email, case_slug)
);


-- ---------------------------------------------------------------------
-- 6. GROUPS: practice groups of up to 5 people
-- ---------------------------------------------------------------------
create table if not exists public.groups (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (length(trim(name)) between 1 and 60),
  created_by  text not null check (created_by like '%@ssb.scaler.com'),
  created_at  timestamptz default now()
);

create table if not exists public.group_members (
  group_id   uuid references public.groups(id) on delete cascade,
  email      text not null check (email like '%@ssb.scaler.com'),
  role       text not null default 'member' check (role in ('owner','member')),
  added_at   timestamptz default now(),
  primary key (group_id, email)
);

-- THE 5-PERSON LIMIT. Runs before anyone is added to a group.
create or replace function public.enforce_group_limit() returns trigger
language plpgsql as $$
begin
  if (select count(*) from public.group_members where group_id = new.group_id) >= 5 then
    raise exception 'A group can have at most 5 members';
  end if;
  return new;
end $$;

drop trigger if exists max_five_members on public.group_members;
create trigger max_five_members
  before insert on public.group_members
  for each row execute function public.enforce_group_limit();

-- Helpers: am I in this group? am I its owner?
create or replace function public.in_group(gid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.group_members where group_id = gid and email = public.my_email())
$$;

create or replace function public.owns_group(gid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.group_members where group_id = gid and email = public.my_email() and role = 'owner')
$$;

-- Create a group with its members in one go (creator becomes owner).
-- Called by the "Create group" button.
create or replace function public.create_group(group_name text, member_emails text[])
returns uuid language plpgsql security definer set search_path = public as $$
declare gid uuid; e text;
begin
  if not public.is_ssb() then raise exception 'Only @ssb.scaler.com accounts can create groups'; end if;
  insert into public.groups (name, created_by) values (trim(group_name), public.my_email()) returning id into gid;
  insert into public.group_members (group_id, email, role) values (gid, public.my_email(), 'owner');
  foreach e in array coalesce(member_emails, '{}') loop
    e := lower(trim(e));
    if e <> '' and e <> public.my_email() then
      insert into public.group_members (group_id, email) values (gid, e) on conflict do nothing;
    end if;
  end loop;
  return gid;
end $$;


-- ---------------------------------------------------------------------
-- 7. GROUP SESSIONS: the group's practice plan
--    "On Friday, Riya interviews Arjun on Chip-o-Tale"
-- ---------------------------------------------------------------------
create table if not exists public.group_sessions (
  id           uuid primary key default gen_random_uuid(),
  group_id     uuid not null references public.groups(id) on delete cascade,
  case_slug    text not null references public.cases(slug) on delete cascade,
  interviewer  text,
  candidate    text,
  scheduled_on date,
  status       text not null default 'planned' check (status in ('planned','done')),
  feedback     text,
  created_by   text not null default public.my_email(),
  created_at   timestamptz default now()
);


-- ---------------------------------------------------------------------
-- 8. GROUP NOTES: discussion on a case, visible only inside the group
-- ---------------------------------------------------------------------
create table if not exists public.group_notes (
  id          uuid primary key default gen_random_uuid(),
  group_id    uuid not null references public.groups(id) on delete cascade,
  case_slug   text not null references public.cases(slug) on delete cascade,
  author      text not null default public.my_email(),
  body        text not null check (length(body) between 1 and 4000),
  created_at  timestamptz default now()
);


-- =====================================================================
--  ROW LEVEL SECURITY: the rules for who can read/write each table.
--  With RLS on, a table is locked by default; each "policy" opens one door.
-- =====================================================================
alter table public.profiles        enable row level security;
alter table public.admins          enable row level security;
alter table public.cases           enable row level security;
alter table public.progress        enable row level security;
alter table public.groups          enable row level security;
alter table public.group_members   enable row level security;
alter table public.group_sessions  enable row level security;
alter table public.group_notes     enable row level security;

-- Start clean so this file can be re-run
do $$ declare r record; begin
  for r in select policyname, tablename from pg_policies where schemaname = 'public' loop
    execute format('drop policy %I on public.%I', r.policyname, r.tablename);
  end loop;
end $$;

-- PROFILES: any SSB user can see names/photos; you can edit only your own
create policy "ssb can read profiles"   on public.profiles for select using (public.is_ssb());
create policy "edit own profile"        on public.profiles for update using (email = public.my_email());

-- ADMINS: SSB users can see who the admins are; changes only from the dashboard
create policy "ssb can read admins"     on public.admins for select using (public.is_ssb());

-- CASES
create policy "ssb reads live cases"    on public.cases for select
  using (public.is_ssb() and (status = 'live' or submitted_by = public.my_email() or public.is_admin()));
create policy "ssb submits cases"       on public.cases for insert
  with check (public.is_ssb() and ((status = 'pending' and submitted_by = public.my_email()) or public.is_admin()));
create policy "admins edit cases"       on public.cases for update using (public.is_admin());
create policy "admins delete cases"     on public.cases for delete using (public.is_admin());

-- PROGRESS: you write your own; you can read your own and your group-mates'
create policy "read own or group progress" on public.progress for select using (
  email = public.my_email() or exists (
    select 1 from public.group_members a join public.group_members b on a.group_id = b.group_id
    where a.email = public.my_email() and b.email = progress.email));
create policy "add own progress"    on public.progress for insert with check (public.is_ssb() and email = public.my_email());
create policy "remove own progress" on public.progress for delete using (email = public.my_email());

-- GROUPS: visible to members; created through create_group(); owner can rename/delete
create policy "members see group"   on public.groups for select using (public.in_group(id));
create policy "owner renames group" on public.groups for update using (public.owns_group(id));
create policy "owner deletes group" on public.groups for delete using (public.owns_group(id));

-- GROUP MEMBERS: members see the list; owner adds/removes; anyone can leave
create policy "members see members" on public.group_members for select using (public.in_group(group_id));
create policy "owner adds members"  on public.group_members for insert
  with check (public.owns_group(group_id) and role = 'member');
create policy "owner removes, or leave" on public.group_members for delete
  using (public.owns_group(group_id) or email = public.my_email());

-- SESSIONS + NOTES: anything inside your group
create policy "members read sessions"   on public.group_sessions for select using (public.in_group(group_id));
create policy "members add sessions"    on public.group_sessions for insert with check (public.in_group(group_id));
create policy "members edit sessions"   on public.group_sessions for update using (public.in_group(group_id));
create policy "members delete sessions" on public.group_sessions for delete using (public.in_group(group_id));

create policy "members read notes"   on public.group_notes for select using (public.in_group(group_id));
create policy "members add notes"    on public.group_notes for insert with check (public.in_group(group_id) and author = public.my_email());
create policy "authors delete notes" on public.group_notes for delete using (author = public.my_email());


-- ---------------------------------------------------------------------
-- Let signed-in users reach the tables at all (the policies above still
-- decide which rows). Logged-out visitors ("anon") get nothing.
-- ---------------------------------------------------------------------
grant usage on schema public to authenticated;
grant select, insert, update, delete on
  public.profiles, public.admins, public.cases, public.progress,
  public.groups, public.group_members, public.group_sessions, public.group_notes
  to authenticated;
grant execute on function public.create_group(text, text[]) to authenticated;
revoke all on all tables in schema public from anon;


-- ---------------------------------------------------------------------
-- 9. Handy views for the dashboard (read-only summaries)
-- ---------------------------------------------------------------------
create or replace view public.admin_overview with (security_invoker = true) as
select
  (select count(*) from public.cases where status = 'live')    as live_cases,
  (select count(*) from public.cases where status = 'pending') as cases_waiting_review,
  (select count(*) from public.profiles)                       as people_signed_up,
  (select count(*) from public.groups)                         as groups,
  (select count(*) from public.progress)                       as cases_practised;
grant select on public.admin_overview to authenticated;
revoke all on public.admin_overview from anon;


-- ---------------------------------------------------------------------
-- 10. First admin
-- ---------------------------------------------------------------------
insert into public.admins (email) values ('naga.26051@ssb.scaler.com') on conflict do nothing;
