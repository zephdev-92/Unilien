-- Changement d'email : `profiles.email` suit `auth.users.email`.
-- L'utilisateur change son email via GoTrue (Paramètres > Profil) : sans ce trigger,
-- l'équipe, la recherche par email et les notifications garderaient l'ancienne adresse.
-- À appliquer avec psql -U supabase_admin (CREATE TRIGGER sur auth.*). Idempotent.
begin;

create or replace function public.sync_profile_email()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.profiles set email = nullif(new.email, '') where id = new.id;
  return null;
end;
$$;

revoke all on function public.sync_profile_email() from public, anon, authenticated;

drop trigger if exists on_auth_user_email_changed on auth.users;
create trigger on_auth_user_email_changed
after update on auth.users
for each row when (old.email is distinct from new.email)
execute function public.sync_profile_email();

-- Salariés invités avant `account_pending` (002) et jamais connectés : ils sont bien
-- « en attente », sinon leur employeur ne peut ni corriger l'email ni les réinviter.
update public.profiles p
set account_pending = true
from auth.users u
where u.id = p.id
  and p.role = 'employee'
  and u.last_sign_in_at is null
  and not p.account_pending;

commit;
