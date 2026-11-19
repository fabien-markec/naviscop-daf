-- 0013 : retours Michaël (18/11/2026), point 14.
-- Charge saisie : montant HT propre à certains mois, modifiable dans le détail du résultat
-- (ex. assurance à 70 €/mois qui passe à 80 € en novembre). Tableau de 12 valeurs (index 0-11),
-- null = montant de base ce mois-là.

alter table public.previsionnels
  add column if not exists montants_mois jsonb;
