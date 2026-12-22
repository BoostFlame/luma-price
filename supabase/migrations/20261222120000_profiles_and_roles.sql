-- Profiles and roles (spec 001, US-4).
-- Rollback: supabase/rollbacks/20261222120000_profiles_and_roles.sql

-- The two app roles.
create type public.user_role as enum ('admin', 'helper');

-- One profile per login account.
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  role public.user_role not null default 'helper',
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Access rules. Signed-in people may only read; only the server's
-- service-role key may write.
alter table public.profiles enable row level security;
revoke all on public.profiles from public, anon, authenticated;
grant select on public.profiles to authenticated;
grant select, insert, update, delete on public.profiles to service_role;

-- True only when the person calling is an active Admin. It runs as the table's
-- owner, so policies that use it don't loop back into themselves.
create function public.is_admin() returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles
    where id = auth.uid()
      and role = 'admin'
      and active
  );
$$;

revoke execute on function public.is_admin()
  from public, anon, authenticated, service_role;
grant execute on function public.is_admin() to authenticated, service_role;

-- Reading: your own profile, or every profile for an active Admin. There is no
-- insert, update or delete policy on purpose.
create policy "Users read their own profile"
  on public.profiles for select
  to authenticated
  using (id = (select auth.uid()));

create policy "Admins read every profile"
  on public.profiles for select
  to authenticated
  using ((select public.is_admin()));

-- Every new account gets a profile. Only id and email are copied, so role and
-- active come from the defaults. Never read raw_user_meta_data here: the person
-- signing up controls it.
create function public.handle_new_user() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, email)
  values (new.id, new.email);
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Keep updated_at current.
create function public.set_updated_at() returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

-- Trigger functions are never called directly.
revoke execute on function public.handle_new_user()
  from public, anon, authenticated;
revoke execute on function public.set_updated_at()
  from public, anon, authenticated;

-- Accounts that already existed get a Helper profile.
insert into public.profiles (id, email)
select id, email
from auth.users
where email is not null
on conflict (id) do nothing;
