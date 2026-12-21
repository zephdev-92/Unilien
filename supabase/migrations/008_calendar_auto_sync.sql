-- Synchro automatique Google Agenda (PR 2) : chaque écriture sur `shifts`
-- (service, RPC, remplacement, suppression de compte…) déclenche un appel
-- asynchrone (pg_net, après commit) à l'Edge Function `google-calendar`,
-- qui réconcilie l'événement avec l'état courant de l'intervention.
-- La suppression d'une connexion (déconnexion, compte supprimé en cascade)
-- supprime l'agenda « Unilien » chez Google et révoque le token.
--
-- Prérequis par stack (cf. docs/GOOGLE_CALENDAR_SYNC.md) : secret Vault
-- `calendar_sync_secret`, dérivé de CALENDAR_TOKEN_KEY. Sans lui, les triggers
-- ne font rien (stack non configurée).
begin;

create extension if not exists pg_net;

-- Appel interne DB → Edge Function. Ne bloque jamais l'écriture d'origine.
create or replace function public.calendar_sync_post(payload jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_secret text;
begin
  select decrypted_secret into v_secret
  from vault.decrypted_secrets
  where name = 'calendar_sync_secret';
  if v_secret is null then
    return;
  end if;

  perform net.http_post(
    url := 'http://kong:8000/functions/v1/google-calendar',
    body := payload,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-calendar-sync-secret', v_secret),
    timeout_milliseconds := 10000
  );
exception when others then
  raise warning 'calendar_sync_post: %', sqlerrm;
end;
$$;

revoke all on function public.calendar_sync_post(jsonb) from public, anon, authenticated;

create or replace function public.shifts_calendar_sync()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_shift_id uuid;
  v_contract_ids uuid[];
  v_user_ids uuid[];
begin
  if tg_op = 'DELETE' then
    v_shift_id := old.id;
    v_contract_ids := array[old.contract_id];
  elsif tg_op = 'INSERT' then
    v_shift_id := new.id;
    v_contract_ids := array[new.contract_id];
  else
    -- Seuls les champs visibles dans l'agenda déclenchent une synchro
    if (new.date, new.start_time, new.end_time, new.status, new.shift_type, new.contract_id)
       is not distinct from (old.date, old.start_time, old.end_time, old.status, old.shift_type, old.contract_id) then
      return null;
    end if;
    v_shift_id := new.id;
    v_contract_ids := array[old.contract_id, new.contract_id];
  end if;

  -- Parties (auxi + employeur) ayant connecté leur agenda : la plupart des écritures s'arrêtent ici
  select array_agg(distinct cc.user_id) into v_user_ids
  from public.contracts c
  join public.calendar_connections cc on cc.user_id in (c.employee_id, c.employer_id)
  where c.id = any(v_contract_ids);

  if v_user_ids is not null then
    perform public.calendar_sync_post(jsonb_build_object(
      'action', 'sync-shift',
      'shift_id', v_shift_id,
      'user_ids', to_jsonb(v_user_ids)
    ));
  end if;
  return null;
end;
$$;

drop trigger if exists shifts_calendar_sync on public.shifts;
create trigger shifts_calendar_sync
  after insert or update or delete on public.shifts
  for each row execute function public.shifts_calendar_sync();

-- Le token chiffré part dans le payload : la ligne n'existe plus quand la fonction s'exécute.
-- Après un « Déconnecter » (déjà nettoyé en direct), ce 2e passage est sans effet (404 / révocation ignorés).
create or replace function public.calendar_connections_cleanup()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.calendar_sync_post(jsonb_build_object(
    'action', 'cleanup',
    'calendar_id', old.calendar_id,
    'refresh_token_enc', old.refresh_token_enc
  ));
  return null;
end;
$$;

drop trigger if exists calendar_connections_cleanup on public.calendar_connections;
create trigger calendar_connections_cleanup
  after delete on public.calendar_connections
  for each row execute function public.calendar_connections_cleanup();

revoke all on function public.shifts_calendar_sync() from public, anon, authenticated;
revoke all on function public.calendar_connections_cleanup() from public, anon, authenticated;

commit;
