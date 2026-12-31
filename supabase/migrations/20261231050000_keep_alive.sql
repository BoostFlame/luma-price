-- A read for the daily keep-alive (spec 001, US-7).
-- Rollback: supabase/rollbacks/20261231050000_keep_alive.sql

-- It only answers "ok": it reads no table, so it can't show store data. The
-- keep-alive calls it with the publishable key, as someone not signed in.
create or replace function public.keep_alive() returns text
language sql
stable
security invoker
set search_path = ''
as $$
  select 'ok'::text;
$$;

revoke execute on function public.keep_alive()
  from public, anon, authenticated, service_role;
grant execute on function public.keep_alive() to anon;
