/**
 * Profil fiscal & social du dossier + projection automatique des charges
 * sociales (URSSAF), de l'impôt (IR/IS) et de la TVA à partir du CA et des
 * charges saisies (compte de résultat mensuel).
 *
 * Principe : le statut juridique + le régime fiscal déterminent COMMENT chaque
 * prélèvement se calcule. Tout est calculé en projection sur les 12 mois, sauf
 * ce que l'entrepreneur doit saisir à la main (échéanciers réel IR / IS).
 *
 * Tous les taux ont une valeur par défaut (barèmes 2025/2026) mais restent
 * éditables dans le formulaire de création du dossier : les taux réels varient.
 */

import type { EntreesMoteur } from './types.ts';
import { calculerTresorerie, moisDuSolde } from './cashflow.ts';

export type StatutJuridique = 'EI' | 'SARL_EURL' | 'SAS_SASU';
export type RegimeFiscal = 'MICRO' | 'REEL_IR' | 'REEL_IS';
export type Periodicite = 'mensuel' | 'trimestriel' | 'annuel';
/** Nature de l'activité en micro (détermine le taux de cotisations et de versement libératoire). */
export type NatureMicro = 'BIC_VENTE' | 'BIC_PRESTA' | 'BNC';

/** Charges sociales (URSSAF / cotisations). */
export interface ProfilChargesSociales {
  /** Périodicité de paiement (micro et TNS au réel). */
  periodicite: Periodicite;
  /** Nature de l'activité (micro uniquement). */
  natureMicro?: NatureMicro;
  /** Taux de cotisations sociales micro (fraction du CA). Défaut selon la nature. */
  tauxMicroSocial?: number;
  /** Réel (gérant TNS EI/EURL) : taux appliqué à la rémunération de M-1. Défaut 0,45. */
  tauxTnsSurRemuneration?: number;
  /**
   * Réel IR : part du bénéfice (avant cotisations, rémunération de l'exploitant réintégrée) qui
   * part en cotisations, ex. 0,38. Prioritaire ; à défaut, déduite du taux TNS (t / (1 + t)).
   */
  tauxSurBenefice?: number;
  /** Réel (IR ou IS, dirigeant TNS) : montants d'échéancier saisis à la main (12 mois). */
  echeancierManuel?: number[];
  /** Jour de prélèvement URSSAF dans le mois (5 ou 20). Défaut 5. */
  jourPrelevement?: number;
  /**
   * Réel : base appelée, c'est-à-dire le revenu retenu par l'URSSAF pour calculer les appels
   * provisionnels de l'année (indiqué sur l'échéancier). Sert à estimer la régularisation.
   */
  baseAppelee?: number;
}

/** Impôt (sur le revenu ou sur les sociétés). */
export interface ProfilImpot {
  /** Périodicité de paiement. */
  periodicite: Periodicite;
  /** Micro : option versement libératoire de l'IR. */
  versementLiberatoire?: boolean;
  /** Taux du versement libératoire (fraction du CA). Défaut selon la nature. */
  tauxVersementLiberatoire?: number;
  /** Réel IR / acomptes IS : montants saisis à la main (12 mois). */
  echeancierManuel?: number[];
}

/** TVA. */
export interface ProfilTva {
  /** Assujetti à la TVA (faux en franchise en base / micro sous les seuils). */
  assujetti: boolean;
  periodicite: Periodicite;
  /** Taux de TVA (défaut 0,20). */
  taux: number;
  /**
   * Exigibilité : « débits » (TVA due à la facturation, cas des ventes de biens) ou
   * « encaissements » (due au paiement du client, cas des prestations de services). Défaut : débits.
   */
  exigibilite?: 'debits' | 'encaissements';
}

/** Profil fiscal complet d'un dossier. */
export interface ProfilFiscal {
  /** Raison sociale / nom du dossier. */
  raisonSociale?: string;
  /** Nom et prénom du dirigeant. */
  dirigeant?: string;
  statutJuridique: StatutJuridique;
  regimeFiscal: RegimeFiscal;
  chargesSociales: ProfilChargesSociales;
  impot: ProfilImpot;
  tva: ProfilTva;
}

/** Taux de cotisations sociales micro par défaut (URSSAF 2025/2026). */
export const TAUX_MICRO_SOCIAL: Record<NatureMicro, number> = {
  BIC_VENTE: 0.123,
  BIC_PRESTA: 0.212,
  BNC: 0.246,
};

/** Taux de versement libératoire de l'IR par défaut (option micro). */
export const TAUX_VERSEMENT_LIBERATOIRE: Record<NatureMicro, number> = {
  BIC_VENTE: 0.01,
  BIC_PRESTA: 0.017,
  BNC: 0.022,
};

/** Profil fiscal par défaut (SASU à l'IS, TVA mensuelle) — point de départ éditable. */
export function profilFiscalParDefaut(): ProfilFiscal {
  return {
    statutJuridique: 'SAS_SASU',
    regimeFiscal: 'REEL_IS',
    chargesSociales: { periodicite: 'mensuel', tauxTnsSurRemuneration: 0.45 },
    impot: { periodicite: 'trimestriel', echeancierManuel: Array(12).fill(0) },
    tva: { assujetti: true, periodicite: 'mensuel', taux: 0.2 },
  };
}

const r = (n: number) => Math.round(n * 100) / 100;
const MOIS_FIN_TRIMESTRE = new Set([2, 5, 8, 11]); // Mars, Juin, Sept, Déc

/**
 * Répartit une série d'accumulations mensuelles selon la périodicité de paiement.
 *  - mensuel : chaque mois paie son accumulation ;
 *  - trimestriel : l'accumulation du trimestre tombe à la fin du trimestre ;
 *  - annuel : tout tombe en décembre.
 */
/** Échéancier saisi : 12 montants, mois par mois (complété par des zéros s'il est plus court). */
function douzeMois(ech: number[]): number[] {
  return Array.from({ length: 12 }, (_, i) => Number(ech[i]) || 0);
}

/**
 * Un prélèvement fiscal projeté porte-t-il sur ce mois ? Pas sur un mois clôturé (le réalisé le
 * contient), ni avant le mois du solde initial (le dossier ne suit pas encore la trésorerie).
 */
export function moisFiscalOuvert(mois: number, moisClotureIndex: number, moisDepart = 0): boolean {
  return mois > moisClotureIndex && mois >= moisDepart;
}

/** TVA : le crédit d'un mois s'impute sur les autres mois de la même déclaration ; plancher à 0 par déclaration. */
function echelonnerTva(solde: number[], periodicite: Periodicite): number[] {
  if (periodicite === 'mensuel') return solde.map((v) => r(Math.max(0, v)));
  const out = Array(12).fill(0);
  if (periodicite === 'trimestriel') {
    let cumul = 0;
    for (let i = 0; i < 12; i++) {
      cumul += solde[i];
      if (MOIS_FIN_TRIMESTRE.has(i)) {
        out[i] = r(Math.max(0, cumul));
        cumul = 0;
      }
    }
    return out;
  }
  out[11] = r(Math.max(0, solde.reduce((s, v) => s + v, 0)));
  return out;
}

function echelonner(accrual: number[], periodicite: Periodicite): number[] {
  if (periodicite === 'mensuel') return accrual.map(r);
  const out = Array(12).fill(0);
  if (periodicite === 'trimestriel') {
    let cumul = 0;
    for (let i = 0; i < 12; i++) {
      cumul += accrual[i];
      if (MOIS_FIN_TRIMESTRE.has(i)) {
        out[i] = r(cumul);
        cumul = 0;
      }
    }
    return out;
  }
  // annuel
  out[11] = r(accrual.reduce((s, v) => s + v, 0));
  return out;
}

export interface ProjectionFiscale {
  /** Montant à payer par mois (aux échéances) pour chaque prélèvement. */
  parMois: { urssaf: number; impot: number; tva: number; total: number }[];
  annuel: { urssaf: number; impot: number; tva: number; total: number };
  /** Provision mensuelle moyenne à mettre de côté (annuel / 12). */
  provisionMensuelle: { urssaf: number; impot: number; tva: number };
}

/**
 * Projette URSSAF + impôt + TVA sur 12 mois à partir du CA et des charges.
 * Les montants saisis à la main (échéanciers réel IR/IS) sont repris tels quels.
 */
export function projeterFiscalite(entrees: EntreesMoteur, profil: ProfilFiscal): ProjectionFiscale {
  const ca = entrees.pnl.map((m) => m.caHt);
  const achats = entrees.pnl.map((m) => m.achatsMarchandisesMp + m.autresAchatsChargesExternes);
  const remuMensuelle = entrees.parametrage.objectifRemunerationMensuelle || 0;

  // ---------- Charges sociales ----------
  let urssafAccrual = Array(12).fill(0);
  if (profil.regimeFiscal === 'MICRO') {
    const nature = profil.chargesSociales.natureMicro ?? 'BIC_PRESTA';
    const taux = profil.chargesSociales.tauxMicroSocial ?? TAUX_MICRO_SOCIAL[nature];
    urssafAccrual = ca.map((c) => c * taux);
  } else if (profil.regimeFiscal === 'REEL_IR') {
    // Gérant TNS : soit un échéancier saisi à la main, soit un taux sur la rémunération.
    if (profil.chargesSociales.echeancierManuel?.some((v) => v > 0)) {
      urssafAccrual = douzeMois(profil.chargesSociales.echeancierManuel);
    } else {
      const taux = profil.chargesSociales.tauxTnsSurRemuneration ?? 0.45;
      urssafAccrual = Array(12).fill(remuMensuelle * taux);
    }
  } else if (profil.chargesSociales.echeancierManuel?.some((v) => v > 0)) {
    // REEL_IS avec un échéancier URSSAF saisi (gérant TNS) : repris tel quel.
    urssafAccrual = douzeMois(profil.chargesSociales.echeancierManuel);
  } else {
    // REEL_IS : cotisations du gérant TNS calculées sur la rémunération de M-1.
    const taux = profil.chargesSociales.tauxTnsSurRemuneration ?? 0.45;
    urssafAccrual = Array.from({ length: 12 }, (_, i) => (i === 0 ? 0 : remuMensuelle * taux));
  }
  // Échéancier saisi : chaque montant tombe le mois où il est prélevé (pas de regroupement par
  // périodicité, qui le décalerait). Sinon, estimation regroupée selon la périodicité.
  const urssafSaisi = profil.regimeFiscal !== 'MICRO' && !!profil.chargesSociales.echeancierManuel?.some((v) => v > 0);
  const urssaf = urssafSaisi ? urssafAccrual.map(r) : echelonner(urssafAccrual, profil.chargesSociales.periodicite);

  // ---------- Impôt ----------
  let impotAccrual = Array(12).fill(0);
  if (profil.regimeFiscal === 'MICRO' && profil.impot.versementLiberatoire) {
    const nature = profil.chargesSociales.natureMicro ?? 'BIC_PRESTA';
    const taux = profil.impot.tauxVersementLiberatoire ?? TAUX_VERSEMENT_LIBERATOIRE[nature];
    impotAccrual = ca.map((c) => c * taux);
  }
  // Réel IR / IS (et micro au barème) : échéancier saisi à la main, repris tel quel.
  const echImpot = profil.impot.echeancierManuel;
  const impot =
    profil.regimeFiscal === 'MICRO' && profil.impot.versementLiberatoire
      ? echelonner(impotAccrual, profil.impot.periodicite)
      : echImpot && echImpot.length > 0
        ? douzeMois(echImpot).map(r)
        : Array(12).fill(0);

  // ---------- TVA ----------
  let tva = Array(12).fill(0);
  if (profil.tva.assujetti) {
    const taux = profil.tva.taux ?? 0.2;
    // Saisies : TVA au taux de chaque ligne (une ligne sans TVA n'en génère pas). Taux du dossier
    // sur le reste (réalisé importé ou saisi dans le plan). TVA récupérable sur les investissements
    // du mois déduite (crédit au-delà non reporté).
    const tvaAccrual = entrees.pnl.map((m, i) => {
      const collectee = (ca[i] - (m.dontCaSaisi ?? 0)) * taux + (m.dontTvaCollecteeSaisie ?? 0);
      const deductible =
        (achats[i] - (m.dontAchatsSaisis ?? 0)) * taux + (m.dontTvaDeductibleSaisie ?? 0) + (m.tvaDeductibleInvestissements ?? 0);
      return collectee - deductible;
    });
    tva = echelonnerTva(tvaAccrual, profil.tva.periodicite);
  }

  const parMois = urssaf.map((u, i) => {
    const total = r(u + impot[i] + tva[i]);
    return { urssaf: r(u), impot: r(impot[i]), tva: r(tva[i]), total };
  });
  const somme = (arr: number[]) => r(arr.reduce((s, v) => s + v, 0));
  const annuel = {
    urssaf: somme(urssaf),
    impot: somme(impot),
    tva: somme(tva),
    total: somme(parMois.map((m) => m.total)),
  };
  return {
    parMois,
    annuel,
    provisionMensuelle: {
      urssaf: r(annuel.urssaf / 12),
      impot: r(annuel.impot / 12),
      tva: r(annuel.tva / 12),
    },
  };
}

export interface TresorerieFiscale {
  /** Par mois : le prélèvement fiscal projeté et le solde de trésorerie une fois ces prélèvements payés. */
  parMois: { fiscal: number; soldeAvant: number; soldeApres: number }[];
  /** Solde de fin d'année après paiement de tous les prélèvements projetés. */
  soldeFinApres: number;
  /** Solde de fin d'année avant prélèvements (trésorerie de base). */
  soldeFinAvant: number;
  /** Premier mois où la trésorerie après prélèvements passe sous zéro (-1 si jamais). */
  moisNegatifApres: number;
}

/**
 * Superpose les prélèvements fiscaux projetés (URSSAF + impôt + TVA) à la trésorerie de base,
 * pour montrer ce qu'il reste réellement une fois les échéances payées.
 * Les prélèvements ne sont appliqués qu'aux mois NON clôturés (les mois réalisés contiennent
 * déjà leurs paiements réels ; on ne compte donc pas deux fois).
 */
export function tresorerieApresFiscalite(entrees: EntreesMoteur, moisClotureIndex = -1): TresorerieFiscale | null {
  if (!entrees.profilFiscal) return null;
  const depart = moisDuSolde(entrees.parametrage.dateSoldeInitial);
  const treso = calculerTresorerie(entrees.parametrage.soldeInitialTresorerie, entrees.cash, depart);
  const proj = projeterFiscalite(entrees, entrees.profilFiscal);
  let cumulFiscal = 0;
  let moisNegatifApres = -1;
  const parMois = treso.parMois.map((m, i) => {
    const fiscal = moisFiscalOuvert(i, moisClotureIndex, depart) ? proj.parMois[i].total : 0;
    cumulFiscal += fiscal;
    const soldeApres = r(m.soldeFin - cumulFiscal);
    if (moisNegatifApres === -1 && soldeApres < 0) moisNegatifApres = i;
    return { fiscal: r(fiscal), soldeAvant: r(m.soldeFin), soldeApres };
  });
  // Rien à projeter (dossier entièrement clôturé, ou aucune fiscalité) : pas de superposition utile.
  if (parMois.every((m) => m.fiscal === 0)) return null;
  return {
    parMois,
    soldeFinApres: parMois[11].soldeApres,
    soldeFinAvant: parMois[11].soldeAvant,
    moisNegatifApres,
  };
}
