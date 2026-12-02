-- =============================================================================
-- 001 — PCH : plusieurs dispositifs par employeur
-- =============================================================================
-- Un plan de compensation peut combiner plusieurs modes d'aide humaine
-- (ex. 500 h emploi direct + 100 h aidant familial). `pch_type` (un seul
-- dispositif) est remplacé par `pch_allocations` : [{ "type", "hours" }].
-- `pch_monthly_hours` reste le TOTAL des heures (écrit par l'app), lu par
-- les stats et le planning.
--
-- Pas de nouvelle policy : la colonne hérite des RLS existantes de `employers`
-- (mêmes lecteurs que `pch_type` avant).
-- =============================================================================

begin;

alter table public.employers
  add column pch_allocations jsonb not null default '[]'::jsonb,
  add constraint employers_pch_allocations_is_array
    check (jsonb_typeof(pch_allocations) = 'array');

-- Reprise de l'existant : un dispositif unique → une allocation
update public.employers
set pch_allocations = jsonb_build_array(
  jsonb_build_object('type', pch_type, 'hours', pch_monthly_hours)
)
where pch_type is not null
  and pch_monthly_hours is not null;

alter table public.employers drop column pch_type;  -- supprime aussi employers_pch_type_check

commit;
