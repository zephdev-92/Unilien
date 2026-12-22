-- Agenda Outlook (PR 3) : 2e fournisseur pour `calendar_connections`.
-- À appliquer AVANT la release : sans elle, connecter Outlook échoue.
begin;

alter table public.calendar_connections drop constraint if exists calendar_connections_provider_check;
alter table public.calendar_connections add constraint calendar_connections_provider_check
  check (provider in ('google', 'outlook'));

-- Le fournisseur part dans le payload : il décide chez qui supprimer l'agenda.
create or replace function public.calendar_connections_cleanup()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.calendar_sync_post(jsonb_build_object(
    'action', 'cleanup',
    'provider', old.provider,
    'calendar_id', old.calendar_id,
    'refresh_token_enc', old.refresh_token_enc
  ));
  return null;
end;
$$;

commit;
