-- Couleur de l'auxiliaire sur le calendrier de l'employeur (choisie par contrat).
-- Valeurs = palettes Chakra (tokens .subtle/.solid compatibles dark mode).
begin;

alter table public.contracts
  add column if not exists calendar_color text
  check (calendar_color in ('blue', 'teal', 'green', 'purple', 'pink', 'orange', 'cyan', 'yellow'));

commit;
