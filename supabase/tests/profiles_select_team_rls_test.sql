-- =============================================================================
-- Tests RLS — lecture des profils limitée à l'équipe (migration 003)
-- =============================================================================
-- Bug : la policy "Users can view profiles" (auth.role() = 'authenticated')
-- laissait tout utilisateur connecté lire tous les profils (email, téléphone).
-- Fix : policy shares_team_with() + RPC find_profile_by_email réservé aux employeurs.
-- =============================================================================

begin;
select plan(10);

-- ─── Fixtures ────────────────────────────────────────────────────────────────
-- Équipe 1 : employeur E, salariées A et B, aidant C. Hors équipe : employeur F, salarié S.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000003e1', 'e03@test.local'),
  ('00000000-0000-0000-0000-0000000003a1', 'a03@test.local'),
  ('00000000-0000-0000-0000-0000000003b1', 'b03@test.local'),
  ('00000000-0000-0000-0000-0000000003c1', 'c03@test.local'),
  ('00000000-0000-0000-0000-0000000003f1', 'f03@test.local'),
  ('00000000-0000-0000-0000-0000000003d1', 's03@test.local');

insert into public.profiles (id, role, first_name, last_name, email) values
  ('00000000-0000-0000-0000-0000000003e1', 'employer',  'Emma',  'Ployeur', 'e03@test.local'),
  ('00000000-0000-0000-0000-0000000003a1', 'employee',  'Alice', 'Auxi',    'a03@test.local'),
  ('00000000-0000-0000-0000-0000000003b1', 'employee',  'Bea',   'Auxi',    'b03@test.local'),
  ('00000000-0000-0000-0000-0000000003c1', 'caregiver', 'Carl',  'Aidant',  'c03@test.local'),
  ('00000000-0000-0000-0000-0000000003f1', 'employer',  'Fred',  'Autre',   'f03@test.local'),
  ('00000000-0000-0000-0000-0000000003d1', 'employee',  'Sam',   'Etranger','s03@test.local');

insert into public.employers (profile_id, address) values
  ('00000000-0000-0000-0000-0000000003e1', '{}'::jsonb),
  ('00000000-0000-0000-0000-0000000003f1', '{}'::jsonb);
insert into public.employees (profile_id) values
  ('00000000-0000-0000-0000-0000000003a1'),
  ('00000000-0000-0000-0000-0000000003b1'),
  ('00000000-0000-0000-0000-0000000003d1');

insert into public.contracts
  (employer_id, employee_id, contract_type, start_date, weekly_hours, hourly_rate, status)
values
  ('00000000-0000-0000-0000-0000000003e1', '00000000-0000-0000-0000-0000000003a1', 'CDI', '2026-01-01', 35, 15, 'active'),
  ('00000000-0000-0000-0000-0000000003e1', '00000000-0000-0000-0000-0000000003b1', 'CDI', '2026-01-01', 10, 15, 'active');

insert into public.caregivers (profile_id, employer_id, permissions) values
  ('00000000-0000-0000-0000-0000000003c1', '00000000-0000-0000-0000-0000000003e1', '{}'::jsonb);

-- ─── Helpers : exécutent une requête sous l'identité d'un user ──────────────
create function tests_set_user(p_uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', p_uid::text, true);
end;
$$;

-- Nombre de profils de fixtures (ids ...0003..) visibles par p_uid
create function tests_visible_profiles(p_uid uuid) returns bigint language plpgsql as $$
declare n bigint;
begin
  perform tests_set_user(p_uid);
  set local role authenticated;
  select count(*) into n from public.profiles where id::text like '00000000-0000-0000-0000-0000000003%';
  reset role;
  return n;
end;
$$;

create function tests_find_as(p_uid uuid, p_email text, p_role text) returns text language plpgsql as $$
declare r text;
begin
  perform tests_set_user(p_uid);
  set local role authenticated;
  select first_name into r from public.find_profile_by_email(p_email, p_role);
  reset role;
  return coalesce(r, 'none');
exception when others then
  reset role;
  return sqlstate;
end;
$$;

-- ─── Tests ───────────────────────────────────────────────────────────────────
select is(tests_visible_profiles('00000000-0000-0000-0000-0000000003e1'), 4::bigint,
  'employeur : lui + ses 2 salariees + son aidant');
select is(tests_visible_profiles('00000000-0000-0000-0000-0000000003a1'), 4::bigint,
  'salariee : son employeur, sa collegue, l''aidant et elle-meme');
select is(tests_visible_profiles('00000000-0000-0000-0000-0000000003c1'), 4::bigint,
  'aidant : toute l''equipe de son employeur');
select is(tests_visible_profiles('00000000-0000-0000-0000-0000000003d1'), 1::bigint,
  'salarie sans contrat : uniquement son propre profil');
select is(tests_visible_profiles('00000000-0000-0000-0000-0000000003f1'), 1::bigint,
  'autre employeur : ne voit pas l''equipe d''un autre');

select is(tests_find_as('00000000-0000-0000-0000-0000000003f1', ' S03@test.local ', 'employee'), 'Sam',
  'find_profile_by_email : un employeur trouve un salarie non lie (email normalise)');
select is(tests_find_as('00000000-0000-0000-0000-0000000003f1', 's03@test.local', 'caregiver'), 'none',
  'find_profile_by_email : filtre sur le role');
select is(tests_find_as('00000000-0000-0000-0000-0000000003a1', 's03@test.local', 'employee'), '42501',
  'find_profile_by_email : refuse pour un non-employeur');
select is(tests_find_as('00000000-0000-0000-0000-0000000003f1', 'e03@test.local', 'employer'), '22023',
  'find_profile_by_email : role employer interdit');

select ok(
  not exists (select 1 from pg_policies
              where tablename = 'profiles' and policyname = 'Users can view profiles'),
  'la policy trop large a disparu');

select * from finish();
rollback;
