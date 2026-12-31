-- Managing people on the Users page (#115).
-- Rollback: supabase/rollbacks/20261231060000_manage_people.sql

-- The person's name, copied from Google. Empty until they sign in with Google.
alter table public.profiles add column full_name text;

-- Copies the name at each sign-in. It reads what Google sent (the identity),
-- never raw_user_meta_data: a signed-in person can edit that. It only writes
-- the name, and a failure here must never stop someone from signing in.
create function public.copy_google_name() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  google_name text;
begin
  select left(
    coalesce(
      nullif(btrim(i.identity_data ->> 'full_name'), ''),
      btrim(i.identity_data ->> 'name')
    ),
    200
  )
  into google_name
  from auth.identities i
  where i.user_id = new.id and i.provider = 'google'
  order by i.updated_at desc nulls last
  limit 1;

  if google_name <> '' then
    update public.profiles
    set full_name = google_name
    where id = new.id and full_name is distinct from google_name;
  end if;
  return new;
exception when others then
  -- Only the error code: the message could hold personal data.
  raise warning 'copy_google_name failed: %', sqlstate;
  return new;
end;
$$;

create trigger on_auth_user_signed_in
  after update of last_sign_in_at on auth.users
  for each row execute function public.copy_google_name();

-- People who already signed in with Google get their name now.
update public.profiles p
set full_name = g.full_name
from (
  select distinct on (i.user_id)
    i.user_id,
    left(
      coalesce(
        nullif(btrim(i.identity_data ->> 'full_name'), ''),
        btrim(i.identity_data ->> 'name')
      ),
      200
    ) as full_name
  from auth.identities i
  where i.provider = 'google'
  order by i.user_id, i.updated_at desc nulls last
) g
where p.id = g.user_id and g.full_name <> '';

-- The store can never be left without an active Admin. A trigger, so it also
-- covers changes made with the service-role key or by hand. The lock makes two
-- such changes wait for each other; the check is a separate statement, so it
-- sees what the other one committed.
create function public.keep_last_admin() returns trigger
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if old.role = 'admin' and old.active
    and not (new.role = 'admin' and new.active)
  then
    perform pg_advisory_xact_lock(hashtext('public.profiles:last_admin'));
    if not exists (
      select 1
      from public.profiles
      where role = 'admin' and active and id <> old.id
    ) then
      raise exception 'The last active Admin cannot be demoted or deactivated'
        using errcode = 'LP001';
    end if;
  end if;
  return new;
end;
$$;

create trigger profiles_keep_last_admin
  before update of role, active on public.profiles
  for each row execute function public.keep_last_admin();

-- The only ways a signed-in person can change a profile. Each one takes the
-- same lock first, then checks that the caller is still an active Admin.
create function public.set_person_role(person_id uuid, new_role text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtext('public.profiles:last_admin'));
  if not public.is_admin() then
    raise exception 'Only an active Admin can change roles'
      using errcode = '42501';
  end if;
  update public.profiles
  set role = new_role::public.user_role
  where id = person_id and active;
  if not found then
    raise exception 'No active person to change' using errcode = 'P0002';
  end if;
end;
$$;

create function public.set_person_active(person_id uuid, new_active boolean)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtext('public.profiles:last_admin'));
  if not public.is_admin() then
    raise exception 'Only an active Admin can change accounts'
      using errcode = '42501';
  end if;
  update public.profiles
  set active = new_active
  where id = person_id;
  if not found then
    raise exception 'No person to change' using errcode = 'P0002';
  end if;
end;
$$;

revoke execute on function public.copy_google_name()
  from public, anon, authenticated, service_role;
revoke execute on function public.keep_last_admin()
  from public, anon, authenticated, service_role;
revoke execute on function public.set_person_role(uuid, text)
  from public, anon, authenticated, service_role;
revoke execute on function public.set_person_active(uuid, boolean)
  from public, anon, authenticated, service_role;
grant execute on function public.set_person_role(uuid, text)
  to authenticated;
grant execute on function public.set_person_active(uuid, boolean)
  to authenticated;
