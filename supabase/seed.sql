-- Seed data for the local database. `supabase db reset`, and the first
-- `supabase start`, run this file after the migrations.
-- THE WHOLE FILE IS FOR THE LOCAL DATABASE AND CI ONLY. Its made-up accounts
-- have a public password, so never load this file into a hosted project.
-- The part between the two sample-data marks at the end holds only sample
-- categories and products. That part alone is also loaded into SpeedSix-Dev after
-- every merge, by scripts/dev-database.mjs (docs/operations/dev-database.md),
-- never into production.
-- Deploy runs `db push` without `--include-seed`, so nothing here gets there.
-- Never put real store data or real accounts here: this file is committed.

-- Three sign-in accounts, all with the password tienda123:
--   admin@tienda.bo     Admin
--   ayudante@tienda.bo  Helper
--   inactiva@tienda.bo  Helper, deactivated
-- The empty strings matter: the login service can't read a null token column.
insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, recovery_token, email_change, email_change_token_new
)
select
  '00000000-0000-0000-0000-000000000000', account.id, 'authenticated',
  'authenticated', account.email,
  extensions.crypt('tienda123', extensions.gen_salt('bf')), now(),
  '{"provider": "email", "providers": ["email"]}', '{}', now(), now(),
  '', '', '', ''
from (
  values
    ('11111111-1111-4111-8111-111111111111'::uuid, 'admin@tienda.bo'),
    ('22222222-2222-4222-8222-222222222222'::uuid, 'ayudante@tienda.bo'),
    ('33333333-3333-4333-8333-333333333333'::uuid, 'inactiva@tienda.bo')
) as account (id, email)
on conflict do nothing;

insert into auth.identities (
  id, user_id, provider_id, provider, identity_data, created_at, updated_at
)
select
  gen_random_uuid(), id, id::text, 'email',
  jsonb_build_object('sub', id::text, 'email', email), now(), now()
from auth.users
where id in (
  '11111111-1111-4111-8111-111111111111',
  '22222222-2222-4222-8222-222222222222',
  '33333333-3333-4333-8333-333333333333'
)
on conflict do nothing;

-- The trigger made a Helper profile for each one.
update public.profiles set role = 'admin'
where id = '11111111-1111-4111-8111-111111111111';

update public.profiles set active = false
where id = '33333333-3333-4333-8333-333333333333';

-- sample-data:start
-- Real products found in Bolivian shops' online catalogs or the Open Food Facts
-- databases. The prices are sample prices, not the store's.
-- Only inserts into categories and products may go between the marks, with no
-- begin or commit. Loading this again adds only what is missing.
insert into public.categories (name)
values
  ('Abarrotes'),
  ('Bebidas'),
  ('Galletas y dulces'),
  ('Lácteos'),
  ('Limpieza'),
  ('Cuidado personal')
on conflict (name_key) do nothing;

-- Prices are in centavos: 950 is Bs 9,50.
insert into public.products (
  id, name, brand, category_id, box_price_cents, unit_price_cents, units_per_box
)
select
  sample.id::uuid, sample.name, sample.brand, category.id,
  sample.box_price_cents::integer, sample.unit_price_cents::integer,
  sample.units_per_box::integer
from (
  values
    ('aaaaaaaa-0000-4000-8000-000000000001', 'Coca-Cola 2 L', 'Coca-Cola', 'Bebidas', 7200, 1300, 6),
    ('aaaaaaaa-0000-4000-8000-000000000002', 'Cerveza Paceña Pilsener lata 440 ml', 'Paceña', 'Bebidas', 24000, 1120, 24),
    ('aaaaaaaa-0000-4000-8000-000000000003', 'Agua mineral Viscachani 2 L', 'Viscachani', 'Bebidas', 4200, 800, 6),
    ('aaaaaaaa-0000-4000-8000-000000000004', 'Néctar de durazno Pura Vida 2 L', 'Pura Vida', 'Bebidas', null, 1800, null),
    ('aaaaaaaa-0000-4000-8000-000000000005', 'Azúcar extrafina Guabirá 1 kg', 'Guabirá', 'Abarrotes', null, 800, null),
    ('aaaaaaaa-0000-4000-8000-000000000006', 'Aceite Fino Clásico 900 ml', 'Fino', 'Abarrotes', 26400, null, 12),
    ('aaaaaaaa-0000-4000-8000-000000000007', 'Harina de trigo Famosa 1 kg', 'Famosa', 'Abarrotes', 9600, 1030, 10),
    ('aaaaaaaa-0000-4000-8000-000000000008', 'Café Copacabana Tradicional 500 g', 'Copacabana', 'Abarrotes', null, 6000, null),
    ('aaaaaaaa-0000-4000-8000-000000000009', 'Té con canela Windsor 20 sobres', 'Windsor', 'Abarrotes', 9600, 900, 12),
    ('aaaaaaaa-0000-4000-8000-000000000010', 'Huevos marrones grandes Sofía 30 unidades', 'Sofía', 'Abarrotes', null, 3250, null),
    ('aaaaaaaa-0000-4000-8000-000000000011', 'Papa holandesa 1 kg', null, 'Abarrotes', null, 1900, null),
    ('aaaaaaaa-0000-4000-8000-000000000012', 'Cebolla roja 1 kg', null, 'Abarrotes', null, 1700, null),
    ('aaaaaaaa-0000-4000-8000-000000000013', 'Leche fresca natural PIL 946 ml', 'PIL', 'Lácteos', 8400, 750, 12),
    ('aaaaaaaa-0000-4000-8000-000000000014', 'Mantequilla con sal PIL 200 g', 'PIL', 'Lácteos', null, 2400, null),
    ('aaaaaaaa-0000-4000-8000-000000000015', 'Queso criollo San Germán 500 g', 'San Germán', 'Lácteos', null, 3970, null),
    ('aaaaaaaa-0000-4000-8000-000000000016', 'Yogurt de durazno Delizia 2 L', 'Delizia', 'Lácteos', null, 3300, null),
    ('aaaaaaaa-0000-4000-8000-000000000017', 'Wafer sabor chocolate Mabel''s 107 g', 'Mabel''s', 'Galletas y dulces', 6000, 570, 12),
    ('aaaaaaaa-0000-4000-8000-000000000018', 'Galletas Suprem Crackers La Suprema 220 g', 'La Suprema', 'Galletas y dulces', 7800, 700, 12),
    ('aaaaaaaa-0000-4000-8000-000000000019', 'Galletas Trigueñas con salvado La Suprema 1 kg, contiene 4 paquetes de 250 g cada uno', 'La Suprema', 'Galletas y dulces', 12000, 2600, 5),
    ('aaaaaaaa-0000-4000-8000-000000000020', 'Chocolate amargo intenso Para Ti 100 g', 'Para Ti', 'Galletas y dulces', 24000, null, 10),
    ('aaaaaaaa-0000-4000-8000-000000000021', 'Lavandina Bristar 3,8 L', 'Bristar', 'Limpieza', null, 2800, null),
    ('aaaaaaaa-0000-4000-8000-000000000022', 'Jabón Ola limón 220 g', 'Ola', 'Limpieza', 30000, 700, 48),
    ('aaaaaaaa-0000-4000-8000-000000000023', 'Lavavajillas Bristar limón 1050 ml', 'Bristar', 'Limpieza', 21600, 1900, 12),
    ('aaaaaaaa-0000-4000-8000-000000000024', 'Papel higiénico Nacional Selecto 12 rollos', 'Nacional', 'Cuidado personal', null, 3200, null),
    ('aaaaaaaa-0000-4000-8000-000000000025', 'Pañales Huggies Natural Care XXG, 2 paquetes de 38 unidades', 'Huggies', 'Cuidado personal', null, 19900, null)
) as sample (
  id, name, brand, category, box_price_cents, unit_price_cents, units_per_box
)
join public.categories as category
  on category.name_key = public.normalize_text(sample.category)
on conflict (id) do nothing;
-- sample-data:end
