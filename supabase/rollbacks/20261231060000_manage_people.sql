-- Rollback of supabase/migrations/20261231060000_manage_people.sql.
--
-- It deletes the saved names, but no account, role or status. Roll the app back
-- first: the new Users page needs the column and the functions. To undo both
-- profile migrations, run this before the rollback of 20261222120000.
--
-- The Supabase CLI never runs this folder. To use it on production, copy it
-- into a new migration, merge it and deploy.

-- "cascade" also removes the triggers, including the one on auth.users,
-- without needing to own that table.
drop function public.copy_google_name() cascade;
drop function public.keep_last_admin() cascade;

drop function public.set_person_role(uuid, text);
drop function public.set_person_active(uuid, boolean);

alter table public.profiles drop column full_name;
