/**
 * Moteur financier NAVISCOP — point d'entrée.
 *
 * Reproduit la logique de l'outil Excel NAVISCOP Finances v9 :
 *  - plan de trésorerie 12 mois (TTC)
 *  - compte de résultat / plan de marges (HT)
 *  - 11 KPI essentiels
 *  - règles d'alerte
 *  - scénarios de projection
 *
 * Aucune dépendance externe, aucune I/O : 100 % testable.
 */
export * from './types.ts';
export * from './pnl.ts';
export * from './cashflow.ts';
export * from './kpi.ts';
export * from './cash-disponible.ts';
export * from './remuneration.ts';
export * from './synthese.ts';
export * from './alerts.ts';
export * from './scenarios.ts';
export * from './samples.ts';
export * from './fec/index.ts';
export * from './balance.ts';
export * from './analyse/daf.ts';
export * from './previsionnel.ts';
export * from './investissements.ts';
export * from './tva.ts';
export * from './urssaf.ts';
export * from './detail-tresorerie.ts';
export * from './dossier.ts';
export * from './profil-fiscal.ts';

import type { EntreesMoteur } from './types.ts';
import { calculerPnl } from './pnl.ts';
import { calculerTresorerie, moisDuSolde } from './cashflow.ts';
import { calculerKpis } from './kpi.ts';
import { calculerCashDisponible } from './cash-disponible.ts';
import { evaluerAlertes, evaluerObjectifsAtteints } from './alerts.ts';

/**
 * Calcule tout le tableau de bord d'un dossier en une passe.
 * @param moisCourant Mois en cours (0-11) : point de départ des horizons 3 / 6 / 12 mois et du
 *   cash disponible. Non précisé : horizons depuis janvier, cash disponible au mois du calendrier.
 */
export function calculerTableauDeBord(entrees: EntreesMoteur, moisClotureIndex = -1, moisCourant?: number) {
  return {
    pnl: calculerPnl(entrees.pnl),
    tresorerie: calculerTresorerie(entrees.parametrage.soldeInitialTresorerie, entrees.cash, moisDuSolde(entrees.parametrage.dateSoldeInitial)),
    kpis: calculerKpis(entrees, moisCourant ?? -1, moisClotureIndex),
    cashDisponible: calculerCashDisponible(entrees, moisCourant, undefined, moisClotureIndex),
    alertes: evaluerAlertes(entrees, moisClotureIndex, moisCourant),
    objectifsAtteints: evaluerObjectifsAtteints(entrees, moisClotureIndex),
  };
}
