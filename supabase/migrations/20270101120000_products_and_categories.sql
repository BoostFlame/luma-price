-- Products and categories (spec 002, US-1).
-- Rollback: supabase/rollbacks/20270101120000_products_and_categories.sql

-- Lowercase, no accents (ñ becomes n), single spaces and none at the ends.
-- `normalizeText` in src/lib/search-text.ts is its twin; change them together.
create function public.normalize_text(raw text) returns text
language sql
immutable
strict
parallel safe
security invoker
set search_path = ''
as $$
  select btrim(
    regexp_replace(
      lower(regexp_replace(normalize(raw, NFD), '[\u0300-\u036f]', '', 'g')),
      '[ \t\n\r\u00a0]+', ' ', 'g'
    )
  );
$$;

revoke execute on function public.normalize_text(text)
  from public, anon, authenticated, service_role;
grant execute on function public.normalize_text(text)
  to authenticated, service_role;

-- True only when the person calling has an active account. It runs as the
-- table's owner, like is_admin().
create function public.is_active_user() returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles
    where id = auth.uid()
      and active
  );
$$;

revoke execute on function public.is_active_user()
  from public, anon, authenticated, service_role;
grant execute on function public.is_active_user()
  to authenticated, service_role;

create table public.categories (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  -- What makes two names the same: capitals, accents and spaces don't count.
  name_key text not null
    generated always as (public.normalize_text(name)) stored,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint categories_name_key_unique unique (name_key),
  constraint categories_name_not_blank check (name_key <> ''),
  constraint categories_name_length check (char_length(name) <= 60)
);

-- Prices are whole numbers of centavos: Bs 9,50 is 950.
create table public.products (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  brand text,
  category_id uuid not null
    constraint products_category_id_fkey
    references public.categories (id) on delete restrict,
  box_price_cents integer,
  unit_price_cents integer,
  units_per_box integer,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint products_name_not_blank
    check (public.normalize_text(name) <> ''),
  constraint products_brand_not_blank
    check (brand is null or public.normalize_text(brand) <> ''),
  constraint products_box_price_positive check (box_price_cents > 0),
  constraint products_unit_price_positive check (unit_price_cents > 0),
  constraint products_has_price
    check (box_price_cents is not null or unit_price_cents is not null),
  constraint products_units_with_both_prices check (
    box_price_cents is null
    or unit_price_cents is null
    or units_per_box is not null
  ),
  constraint products_units_per_box_min check (units_per_box >= 2)
);

create index products_category_id_idx on public.products (category_id);

-- updated_at moves only when something in the catalog really changes.
create trigger categories_set_updated_at
  before update on public.categories
  for each row
  when (old.name is distinct from new.name)
  execute function public.set_updated_at();

create trigger products_set_updated_at
  before update on public.products
  for each row
  when (
    (old.name, old.brand, old.category_id, old.box_price_cents,
      old.unit_price_cents, old.units_per_box)
    is distinct from
    (new.name, new.brand, new.category_id, new.box_price_cents,
      new.unit_price_cents, new.units_per_box)
  )
  execute function public.set_updated_at();

-- Access rules. Active accounts read, only active Admins write. Signed-in
-- people can't set id, created_at, updated_at or name_key.
alter table public.categories enable row level security;
revoke all on public.categories from public, anon, authenticated;
grant select, insert, update, delete on public.categories to service_role;
grant select, delete on public.categories to authenticated;
grant insert (name), update (name) on public.categories to authenticated;

alter table public.products enable row level security;
revoke all on public.products from public, anon, authenticated;
grant select, insert, update, delete on public.products to service_role;
grant select, delete on public.products to authenticated;
grant
  insert (name, brand, category_id, box_price_cents, unit_price_cents,
    units_per_box),
  update (name, brand, category_id, box_price_cents, unit_price_cents,
    units_per_box)
  on public.products to authenticated;

create policy "Active users read categories"
  on public.categories for select
  to authenticated
  using ((select public.is_active_user()));

create policy "Admins add categories"
  on public.categories for insert
  to authenticated
  with check ((select public.is_admin()));

create policy "Admins change categories"
  on public.categories for update
  to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

create policy "Admins delete categories"
  on public.categories for delete
  to authenticated
  using ((select public.is_admin()));

create policy "Active users read products"
  on public.products for select
  to authenticated
  using ((select public.is_active_user()));

create policy "Admins add products"
  on public.products for insert
  to authenticated
  with check ((select public.is_admin()));

create policy "Admins change products"
  on public.products for update
  to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

create policy "Admins delete products"
  on public.products for delete
  to authenticated
  using ((select public.is_admin()));
