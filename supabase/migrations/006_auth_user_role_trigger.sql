-- Trigger auth.users -> role 'authenticated' si vide (contournement bug GoTrue, ex-migration 060).
-- Le baseline (dump du schéma public) contient la fonction mais pas ce trigger sur auth.users :
-- toute base créée depuis le baseline laissait des comptes en role '' (erreur 22023 PostgREST).
-- À appliquer avec psql -U supabase_admin (CREATE TRIGGER sur auth.*). Idempotent.
begin;

drop trigger if exists ensure_auth_user_role_before_write on auth.users;
create trigger ensure_auth_user_role_before_write
before insert or update of role on auth.users
for each row execute function public.ensure_auth_user_role();

-- Comptes déjà cassés
update auth.users set role = 'authenticated' where role is null or role = '';

commit;
