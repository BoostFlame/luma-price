-- Rollback of supabase/migrations/20261231050000_keep_alive.sql.
--
-- It deletes no data. The daily keep-alive fails until it uses another read or
-- is removed (docs/operations/keep-alive.md).
--
-- The Supabase CLI never runs this folder. To use it on production, copy it
-- into a new migration, merge it and deploy.

drop function public.keep_alive();
