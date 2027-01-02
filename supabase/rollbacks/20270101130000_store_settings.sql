-- Rollback of supabase/migrations/20270101130000_store_settings.sql.
--
-- It loses the store's currency choice. Roll back any later app version that
-- reads it before running this.
--
-- The Supabase CLI never runs this folder. To use it on production, copy it
-- into a new migration, merge it and deploy.

drop table public.store_settings;
