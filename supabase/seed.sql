-- Seed data for the local database. `supabase db reset`, and the first
-- `supabase start`, run this file after the migrations.
-- LOCAL AND CI ONLY. These made-up accounts have a public password, so never
-- load this file into a hosted project. Deploy runs `db push` without
-- `--include-seed`, so it never gets there.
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
