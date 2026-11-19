/**
 * Les 11 KPI essentiels (section 9 du cahier des charges).
 */
import type { EntreesMoteur } from './types.ts';
import { calculerPnl, chargesFixesAnnuelles } from './pnl.ts';
import { calculerTresorerie, moisDuSolde } from './cashflow.ts';
import { tresorerieApresFiscalite } from './profil-fiscal.ts';
import { capaciteRemunerationTresorerie } from './remuneration.ts';

export interface Kpis {
  /** 1. Cash disponible à date : solde de fin du mois en cours (ou du dernier mois actif si non précisé). */
  tresorerieDisponible: number;
  /** 2. Projection du solde à 3 / 6 / 12 mois, comptés à partir du mois en cours (bornés à décembre). */
  tresorerie3Mois: number;
  tresorerie6Mois: number;
  tresorerie12Mois: number;
  /** Mois (0-11) réellement retenus pour les horizons 3 et 6 mois (décembre si l'exercice se termine avant). */
  horizon3MoisIndex: number;
  horizon6MoisIndex: number;
  /** 3. Marge brute et taux de marque. */
  margeBrute: number;
  tauxMarque: number;
  /** 4. Résultat prévisionnel (annuel). */
  resultatPrevisionnel: number;
  /** 5. Seuil de rentabilité = charges fixes / taux de marge sur coûts variables. */
  seuilRentabilite: number;
  /**
   * 6. Capacité de rémunération : ce que l'activité peut consacrer chaque mois au dirigeant
   * (rémunération + charges sociales), une fois toutes les autres charges payées.
   */
  capaciteRemunerationMensuelle: number;
  /** 7. Créances clients (factures émises non encaissées). */
  creancesClients: number;
  /** 8. EBE. */
  excedentBrutExploitation: number;
  /** 9. Cashflow généré sur l'année (CAF). */
  cashflowGenere: number;
  /** 10. Nombre de mois de trésorerie d'avance. */
  moisTresorerieAvance: number;
  /** 11. Atteinte de l'objectif de CA. */
  tauxAtteinteObjectifCa: number;
}

/**
 * @param moisCourant Mois en cours (0-11). Les horizons 3 / 6 / 12 mois partent de la fin de ce mois.
 *   -1 (défaut) = début d'exercice : 3 mois = fin mars (comportement historique).
 */
export function calculerKpis(entrees: EntreesMoteur, moisCourant = -1, moisClotureIndex = -1): Kpis {
  const { parametrage: p } = entrees;
  const pnl = calculerPnl(entrees.pnl);
  const treso = calculerTresorerie(p.soldeInitialTresorerie, entrees.cash, moisDuSolde(p.dateSoldeInitial));
  // Soldes réels : prélèvements fiscaux projetés (URSSAF, impôt, TVA) déduits, comme dans le plan
  // de trésorerie « après fiscalité » et le cash disponible.
  const tf = tresorerieApresFiscalite(entrees, moisClotureIndex);
  const soldesFin = tf ? tf.parMois.map((m) => m.soldeApres) : treso.parMois.map((m) => m.soldeFin);
  const dernierActif = entrees.cash.reduce((idx, c, i) => (c.encaissements !== 0 || c.decaissements !== 0 ? i : idx), -1);
  const depart = moisCourant >= 0 && moisCourant <= 11 ? moisCourant : -1;
  const horizon = (nbMois: number) => Math.min(depart + nbMois, soldesFin.length - 1);

  const tmcv = pnl.annuel.tauxMarqueBrute;
  // Seuil de rentabilité : seulement les charges marquées fixes (même définition que l'alerte
  // « charges fixes », décision de Fabien du 19/11). Sans aucune charge marquée fixe (dossier importé
  // sans saisie), estimation sur les charges hors achats.
  const seuilRentabilite = tmcv === 0 ? 0 : chargesFixesAnnuelles(entrees).montant / tmcv;

  const tresorerieDisponible = depart >= 0 ? soldesFin[depart] : dernierActif >= 0 ? soldesFin[dernierActif] : treso.soldeADate;
  const moisTresorerieAvance =
    treso.decaissementMensuelMoyen === 0
      ? 0
      : tresorerieDisponible / treso.decaissementMensuelMoyen;

  return {
    tresorerieDisponible,
    tresorerie3Mois: soldesFin[horizon(3)] ?? 0,
    tresorerie6Mois: soldesFin[horizon(6)] ?? 0,
    tresorerie12Mois: soldesFin[horizon(12)] ?? 0,
    horizon3MoisIndex: horizon(3),
    horizon6MoisIndex: horizon(6),
    margeBrute: pnl.annuel.margeBrute,
    tauxMarque: tmcv,
    resultatPrevisionnel: pnl.annuel.resultatNet,
    seuilRentabilite,
    capaciteRemunerationMensuelle: capaciteRemunerationTresorerie(entrees, moisClotureIndex).mensuelle,
    creancesClients: entrees.creancesClients ?? 0,
    excedentBrutExploitation: pnl.annuel.ebe,
    cashflowGenere: pnl.annuel.caf,
    moisTresorerieAvance,
    tauxAtteinteObjectifCa:
      p.objectifCaAnnuel === 0 ? 0 : pnl.annuel.caHt / p.objectifCaAnnuel,
  };
}
