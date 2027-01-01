-- Rollback of supabase/migrations/20270101120000_products_and_categories.sql.
--
-- It deletes every product and category. Once real ones exist, make a backup
-- first (docs/operations/backups.md). Roll back any later app version that
-- reads them before running this.
--
-- Run the 20270101130000 rollback first: the store settings' access rules use
-- is_active_user().
--
-- The Supabase CLI never runs this folder. To use it on production, copy it
-- into a new migration, merge it and deploy.

drop table public.products;
drop table public.categories;

drop function public.is_active_user();
drop function public.normalize_text(text);
