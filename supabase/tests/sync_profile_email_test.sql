-- Migration 010 : profiles.email suit auth.users.email
begin;
select plan(3);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000010a1', 'a10@test.local'),
  ('00000000-0000-0000-0000-0000000010b1', 'b10@test.local');
insert into public.profiles (id, role, first_name, last_name, email) values
  ('00000000-0000-0000-0000-0000000010a1', 'employee', 'Alice', 'Auxi', 'a10@test.local'),
  ('00000000-0000-0000-0000-0000000010b1', 'employee', 'Bea',   'Auxi', 'b10@test.local')
on conflict (id) do update set email = excluded.email;

update auth.users set email = 'a10-new@test.local' where id = '00000000-0000-0000-0000-0000000010a1';

select is((select email from public.profiles where id = '00000000-0000-0000-0000-0000000010a1'),
  'a10-new@test.local', 'le profil suit le nouvel email');
select is((select email from public.profiles where id = '00000000-0000-0000-0000-0000000010b1'),
  'b10@test.local', 'les autres profils ne bougent pas');
select ok(not has_function_privilege('authenticated', 'public.sync_profile_email()', 'execute'),
  'fonction non exécutable par les utilisateurs');

select * from finish();
rollback;
