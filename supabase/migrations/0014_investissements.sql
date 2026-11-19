-- 0014 : module « Investissements » (19/11/2026).
-- Détail d'un investissement (type = 'investissement') : dates d'achat et de mise en service,
-- durée d'amortissement en mois, nature, TVA récupérable, emprunt éventuel (montant, taux,
-- durée, 1re échéance). Objet JSON ; mois_index reste 0 pour un achat d'une année précédente.

alter table public.previsionnels
  add column if not exists investissement jsonb;
