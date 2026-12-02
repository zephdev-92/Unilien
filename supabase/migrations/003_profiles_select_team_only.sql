-- Fuite RLS : la policy "Users can view profiles" (auth.role() = 'authenticated')
-- laissait tout utilisateur connecté lire TOUS les profils (email, téléphone).
-- Remplacée par : son propre profil + les membres de ses équipes
-- (employeur, salariés sous contrat, aidants). La recherche par email d'un
-- compte pas encore lié passe par un RPC réservé aux employeurs.

begin;

-- Vrai si l'utilisateur courant et p_target appartiennent à une même équipe employeur.
-- SECURITY DEFINER : lit contracts/caregivers sans repasser par leurs RLS (et évite la récursion).
create or replace function public.shares_team_with(p_target uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  with my_employers as (
    select auth.uid() as employer_id
    union
    select c.employer_id from public.contracts c
     where c.employee_id = auth.uid() or c.caregiver_id = auth.uid()
    union
    select g.employer_id from public.caregivers g where g.profile_id = auth.uid()
  )
  select exists (
    select 1 from my_employers m
     where m.employer_id = p_target
        or exists (select 1 from public.contracts c
                    where c.employer_id = m.employer_id
                      and (c.employee_id = p_target or c.caregiver_id = p_target))
        or exists (select 1 from public.caregivers g
                    where g.employer_id = m.employer_id and g.profile_id = p_target)
  );
$$;

revoke all on function public.shares_team_with(uuid) from public, anon;
grant execute on function public.shares_team_with(uuid) to authenticated;

drop policy if exists "Users can view profiles" on public.profiles;

create policy "Users can read team profiles" on public.profiles
  for select to authenticated
  using (public.shares_team_with(id));

-- Recherche exacte par email d'un salarié/aidant à ajouter : employeurs uniquement,
-- ne renvoie que l'identité minimale (pas de téléphone ni d'adresse).
create or replace function public.find_profile_by_email(p_email text, p_role text)
returns table (id uuid, first_name text, last_name text, email text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.employers e where e.profile_id = auth.uid()) then
    raise exception 'Réservé aux employeurs' using errcode = '42501';
  end if;
  if p_role not in ('employee', 'caregiver') then
    raise exception 'Rôle invalide' using errcode = '22023';
  end if;

  return query
    select p.id, p.first_name, p.last_name, p.email
      from public.profiles p
     where p.email = lower(trim(p_email)) and p.role = p_role
     limit 1;
end;
$$;

revoke all on function public.find_profile_by_email(text, text) from public, anon;
grant execute on function public.find_profile_by_email(text, text) to authenticated;

commit;

notify pgrst, 'reload schema';
