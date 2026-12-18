-- Connexion Google Agenda d'un auxiliaire (synchro de ses interventions).
-- Le refresh token Google est chiffré par l'Edge Function `google-calendar`
-- (AES-GCM, clé CALENDAR_TOKEN_KEY hors base) : un dump de la base seul ne
-- permet pas d'écrire dans les agendas.
-- Écritures : service_role uniquement (Edge Function). Le client ne lit que
-- les colonnes d'état, jamais le token.
begin;

create table if not exists public.calendar_connections (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  provider text not null default 'google' check (provider in ('google')),
  calendar_id text not null,
  refresh_token_enc text not null,
  last_synced_at timestamptz,
  sync_error text,
  created_at timestamptz not null default now()
);

alter table public.calendar_connections enable row level security;

revoke all on public.calendar_connections from anon, authenticated;
grant select (user_id, provider, last_synced_at, sync_error, created_at)
  on public.calendar_connections to authenticated;

drop policy if exists "Users can view own calendar connection" on public.calendar_connections;
create policy "Users can view own calendar connection"
  on public.calendar_connections for select to authenticated
  using (user_id = auth.uid());

commit;
