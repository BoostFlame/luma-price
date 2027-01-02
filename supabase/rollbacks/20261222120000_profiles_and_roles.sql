-- Rollback of supabase/migrations/20261222120000_profiles_and_roles.sql.
--
-- It deletes every role and active flag, but no login account. After applying
-- the migration again, everyone is a Helper until the first-admin command is
-- run again.
--
-- Run the newer rollbacks first, newest first: 20270101130000, 20270101120000
-- and then 20261231060000. The store settings' and the catalog's rules use
-- is_admin(), and the catalog's triggers use set_updated_at().
--
-- The Supabase CLI never runs this folder. To use it on production, copy it
-- into a new migration, merge it and deploy.

-- "cascade" also removes the on_auth_user_created trigger on auth.users,
-- without needing to own that table.
drop function public.handle_new_user() cascade;

-- Also removes the policies and the updated_at trigger.
drop table public.profiles;

drop function public.is_admin();
drop function public.set_updated_at();
drop type public.user_role;
