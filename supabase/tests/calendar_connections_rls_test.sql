-- =============================================================================
-- Tests RLS — calendar_connections (migration 007)
-- =============================================================================
-- Le refresh token Google (chiffré) ne doit jamais être lisible côté client,
-- et un utilisateur ne voit que sa propre connexion.
-- =============================================================================

begin;
select plan(4);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000007a1', 'cal-a@test.local'),
  ('00000000-0000-0000-0000-0000000007b1', 'cal-b@test.local');

insert into public.profiles (id, role, first_name, last_name) values
  ('00000000-0000-0000-0000-0000000007a1', 'employee', 'Alice', 'Agenda'),
  ('00000000-0000-0000-0000-0000000007b1', 'employee', 'Bob', 'Agenda');

insert into public.calendar_connections (user_id, calendar_id, refresh_token_enc) values
  ('00000000-0000-0000-0000-0000000007a1', 'cal-a', 'secret-a'),
  ('00000000-0000-0000-0000-0000000007b1', 'cal-b', 'secret-b');

create function tests_as(p_uid uuid, p_sql text) returns text language plpgsql as $$
declare r text;
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  set local role authenticated;
  execute p_sql into r;
  reset role;
  return coalesce(r, 'none');
exception when others then
  reset role;
  return sqlstate;
end;
$$;

select is(
  tests_as('00000000-0000-0000-0000-0000000007a1', 'select count(*)::text from public.calendar_connections'),
  '1', 'un auxiliaire ne voit que sa propre connexion');
select is(
  tests_as('00000000-0000-0000-0000-0000000007a1', 'select provider from public.calendar_connections'),
  'google', 'les colonnes d''etat sont lisibles');
select is(
  tests_as('00000000-0000-0000-0000-0000000007a1', 'select refresh_token_enc from public.calendar_connections'),
  '42501', 'le token chiffre n''est jamais lisible cote client');
select is(
  tests_as('00000000-0000-0000-0000-0000000007a1',
    'delete from public.calendar_connections returning user_id::text'),
  '42501', 'aucune ecriture cote client');

select * from finish();
rollback;
