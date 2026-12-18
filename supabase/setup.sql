-- CCM Facilities: full database setup.
-- Paste this whole file into Supabase → SQL Editor → New query → Run.
-- Safe to run again: it skips anything that already exists.

-- ============================================================ tables
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  name text not null,
  username text not null unique,
  role text not null check (role in ('manager', 'cleaner')),
  default_shift text check (default_shift in ('Morning', 'Afternoon', 'Evening')),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.shifts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  type text not null check (type in ('Cleaning', 'Training')),
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  check (ended_at is null or ended_at >= started_at)
);
-- a person can only be clocked in once at a time, across all their devices
create unique index if not exists shifts_one_open on public.shifts(user_id) where ended_at is null;
create index if not exists shifts_started on public.shifts(started_at);

create table if not exists public.checks (
  day date not null,
  task_id text not null,
  user_id uuid not null references public.profiles(id) on delete cascade,
  checked_at timestamptz not null default now(),
  primary key (day, task_id)
);

create table if not exists public.jobs (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(title) between 1 and 120),
  notes text not null default '',
  assignee_id uuid references public.profiles(id) on delete set null,
  created_by uuid references public.profiles(id) on delete set null,
  priority text not null default 'Normal' check (priority in ('Normal', 'High', 'Urgent')),
  start_at timestamptz,
  due_at timestamptz not null,
  photos text[] not null default '{}',
  status text not null default 'new' check (status in ('new', 'read', 'started', 'done')),
  created_at timestamptz not null default now(),
  read_at timestamptz,
  started_at timestamptz,
  done_at timestamptz,
  done_note text not null default ''
);
create index if not exists jobs_assignee on public.jobs(assignee_id);

-- ============================================================ helpers
create or replace function public.is_manager() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'manager' and active)
$$;

-- Cleaners may only move a job along (seen / started / done + note); details are manager-only.
create or replace function public.jobs_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or public.is_manager() then return new; end if;
  if (new.title, new.notes, new.assignee_id, new.created_by, new.priority, new.start_at, new.due_at, new.photos, new.created_at)
     is distinct from
     (old.title, old.notes, old.assignee_id, old.created_by, old.priority, old.start_at, old.due_at, old.photos, old.created_at) then
    raise exception 'Only a manager can change job details';
  end if;
  return new;
end $$;
drop trigger if exists jobs_guard on public.jobs;
create trigger jobs_guard before update on public.jobs for each row execute function public.jobs_guard();

-- Staff sign in with a username. Supabase Auth needs an email, so each username maps to
-- an internal address on a reserved domain that never receives mail.
create or replace function public.create_staff(p_username text, p_password text, p_name text, p_role text, p_shift text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := gen_random_uuid();
  uname text := lower(trim(p_username));
  mail text := lower(trim(p_username)) || '@staff.example.com';
begin
  -- run from the SQL editor (no signed-in user) or by a manager in the app
  if auth.uid() is not null and not public.is_manager() then raise exception 'Only a manager can add staff'; end if;
  if uname !~ '^[a-z0-9._-]{3,40}$' then raise exception 'Username can use letters, numbers, dots, dashes (3-40 characters)'; end if;
  if length(coalesce(p_password, '')) < 3 then raise exception 'Password must be at least 3 characters'; end if;
  if exists (select 1 from public.profiles where username = uname) then raise exception 'That username is already taken'; end if;

  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
    confirmation_token, email_change, email_change_token_new, recovery_token)
  values ('00000000-0000-0000-0000-000000000000', uid, 'authenticated', 'authenticated', mail,
    extensions.crypt(p_password, extensions.gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', jsonb_build_object('name', p_name), now(), now(),
    '', '', '', '');
  insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
  values (gen_random_uuid(), uid, uid::text,
    jsonb_build_object('sub', uid::text, 'email', mail, 'email_verified', true), 'email', now(), now(), now());
  insert into public.profiles (id, name, username, role, default_shift)
  values (uid, trim(p_name), uname, p_role, case when p_role = 'cleaner' then p_shift end);
  return uid;
end $$;

-- Removing someone keeps their past shifts for the timesheets but blocks their login.
create or replace function public.deactivate_staff(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null and not public.is_manager() then raise exception 'Only a manager can remove staff'; end if;
  if p_id = auth.uid() then raise exception 'You cannot remove yourself'; end if;
  update public.profiles set active = false where id = p_id;
  update auth.users set banned_until = 'infinity' where id = p_id;
end $$;

revoke execute on function public.create_staff(text, text, text, text, text) from public, anon;
revoke execute on function public.deactivate_staff(uuid) from public, anon;
grant execute on function public.create_staff(text, text, text, text, text) to authenticated;
grant execute on function public.deactivate_staff(uuid) to authenticated;
grant execute on function public.is_manager() to authenticated;

-- ============================================================ security rules (RLS)
alter table public.profiles enable row level security;
alter table public.shifts enable row level security;
alter table public.checks enable row level security;
alter table public.jobs enable row level security;

revoke all on public.profiles, public.shifts, public.checks, public.jobs from anon;
grant select on public.profiles to authenticated;
grant select, insert, update, delete on public.shifts, public.checks, public.jobs to authenticated;

drop policy if exists "staff can see the team" on public.profiles;
create policy "staff can see the team" on public.profiles for select to authenticated using (true);

drop policy if exists "see own shifts, managers see all" on public.shifts;
create policy "see own shifts, managers see all" on public.shifts for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_manager()));
drop policy if exists "clock yourself in" on public.shifts;
create policy "clock yourself in" on public.shifts for insert to authenticated
  with check (user_id = (select auth.uid()));
drop policy if exists "clock yourself out" on public.shifts;
create policy "clock yourself out" on public.shifts for update to authenticated
  using (user_id = (select auth.uid()) or (select public.is_manager()))
  with check (user_id = (select auth.uid()) or (select public.is_manager()));
drop policy if exists "managers delete shifts" on public.shifts;
create policy "managers delete shifts" on public.shifts for delete to authenticated using ((select public.is_manager()));

drop policy if exists "everyone sees the checklist" on public.checks;
create policy "everyone sees the checklist" on public.checks for select to authenticated using (true);
drop policy if exists "tick as yourself" on public.checks;
create policy "tick as yourself" on public.checks for insert to authenticated
  with check (user_id = (select auth.uid()));
drop policy if exists "untick own or manager" on public.checks;
create policy "untick own or manager" on public.checks for delete to authenticated
  using (user_id = (select auth.uid()) or (select public.is_manager()));

drop policy if exists "see own jobs, managers see all" on public.jobs;
create policy "see own jobs, managers see all" on public.jobs for select to authenticated
  using (assignee_id = (select auth.uid()) or (select public.is_manager()));
drop policy if exists "managers create jobs" on public.jobs;
create policy "managers create jobs" on public.jobs for insert to authenticated with check ((select public.is_manager()));
drop policy if exists "assignee or manager updates" on public.jobs;
create policy "assignee or manager updates" on public.jobs for update to authenticated
  using (assignee_id = (select auth.uid()) or (select public.is_manager()))
  with check (assignee_id = (select auth.uid()) or (select public.is_manager()));
drop policy if exists "managers delete jobs" on public.jobs;
create policy "managers delete jobs" on public.jobs for delete to authenticated using ((select public.is_manager()));

-- ============================================================ live updates
do $$ begin
  begin alter publication supabase_realtime add table public.profiles; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.shifts; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.checks; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.jobs; exception when duplicate_object then null; end;
end $$;

-- ============================================================ trial accounts
do $$
declare mgr uuid; cln uuid;
begin
  if not exists (select 1 from public.profiles where username = 'jubair.manager') then
    perform public.create_staff('jubair.manager', '123', 'Jubair', 'manager');
  end if;
  if not exists (select 1 from public.profiles where username = 'jubair.cleaner') then
    perform public.create_staff('jubair.cleaner', '123', 'Jubair', 'cleaner', 'Morning');
  end if;
  select id into mgr from public.profiles where username = 'jubair.manager';
  select id into cln from public.profiles where username = 'jubair.cleaner';
  if not exists (select 1 from public.jobs) then
    insert into public.jobs (title, notes, assignee_id, created_by, priority, due_at)
    values ('Clean the wudu area', 'Please scrub the floor by the basins and dry the entrance before Friday prayers.',
            cln, mgr, 'High', now() + interval '3 hours');
  end if;
end $$;

select username, role, active from public.profiles order by role;
