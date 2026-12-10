-- Remplacement d'absence : une intervention peut remplacer une intervention
-- annulée suite à l'absence approuvée d'un auxiliaire.
-- Pas de nouvelle policy : l'INSERT passe par les policies shifts existantes
-- (employeur propriétaire du contrat du remplaçant).

begin;

alter table public.shifts
  add column if not exists replaces_shift_id uuid
    references public.shifts(id) on delete set null;

-- Une intervention annulée ne peut être couverte que par un seul remplacement actif
create unique index if not exists shifts_replaces_shift_id_active_key
  on public.shifts (replaces_shift_id)
  where replaces_shift_id is not null and status <> 'cancelled';

commit;
