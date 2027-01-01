-- Store settings (spec 002, US-2).
-- Rollback: supabase/rollbacks/20270101130000_store_settings.sql

-- One row only: the key can only be true.
create table public.store_settings (
  id boolean primary key default true
    constraint store_settings_one_row check (id),
  -- CURRENCIES in src/lib/money/format-price.ts is this list's twin; change
  -- them together. Changing the currency never converts a price.
  currency text not null default 'BOB'
    constraint store_settings_currency_supported
    check (currency in ('BOB', 'USD'))
);

insert into public.store_settings default values;

-- Access rules. Active accounts read, only active Admins change the currency.
-- Signed-in people, Admins included, get no insert or delete grant or policy:
-- the store always needs exactly one row.
alter table public.store_settings enable row level security;
revoke all on public.store_settings from public, anon, authenticated;
grant select, insert, update, delete on public.store_settings to service_role;
grant select, update (currency) on public.store_settings to authenticated;

create policy "Active users read store settings"
  on public.store_settings for select
  to authenticated
  using ((select public.is_active_user()));

create policy "Admins change store settings"
  on public.store_settings for update
  to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));
