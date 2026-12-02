-- =============================================================================
-- 002 — Salariés ajoutés sans invitation (comptes « en attente »)
-- =============================================================================
-- L'employeur peut créer la fiche d'un salarié (compte auth créé par l'Edge
-- Function `invite-employee`, sans email envoyé) pour le planifier avant qu'il
-- ne s'inscrive. `account_pending` = le salarié ne s'est encore jamais connecté.
-- Repassé à false par le client à la première connexion (update de son propre
-- profil, déjà autorisé par la RLS de `profiles`).
--
-- Pas de nouvelle policy : colonne lue avec le reste du profil (mêmes lecteurs).
-- =============================================================================

alter table public.profiles
  add column account_pending boolean not null default false;

comment on column public.profiles.account_pending is
  'true tant que le salarié créé par son employeur ne s''est jamais connecté (pas d''emails applicatifs envoyés).';
