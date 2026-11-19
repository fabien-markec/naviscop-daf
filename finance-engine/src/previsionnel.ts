/**
 * Saisie prévisionnelle : mouvements futurs saisis à la main (devis en cours,
 * factures à venir, charges prévues, investissements) qui n'existent pas encore
 * dans la comptabilité (le FEC ne contient que le réalisé).
 * Ils se superposent aux entrées de base pour projeter la trésorerie et le résultat.
 */
import type { EntreesMoteur, LignePnlMensuelle, LigneCashMensuelle } from './types.ts';
import { projeterFiscalite, type ProfilFiscal } from './profil-fiscal.ts';
import { resultatNet } from './pnl.ts';
import {
  planAmortissement,
  echeancierEmprunt,
  investissementValide,
  lireDate,
  montantTtcInvestissement,
  type DetailInvestissement,
} from './investissements.ts';

export type TypePrevisionnel = 'facture_a_venir' | 'charge_prevue' | 'investissement' | 'mouvement_bancaire';

export type CategorieCharge =
  | 'achatsMarchandisesMp'
  | 'autresAchatsChargesExternes'
  | 'salairesEtCharges'
  | 'remunerationDirigeant'
  | 'impotsEtTaxes'
  | 'chargesFinancieres'
  | 'chargesExceptionnelles'
  | 'amortissements';

/** Ligne du compte de résultat alimentée par une catégorie de saisie. */
export function categoriePnl(
  cat: CategorieCharge,
): Exclude<CategorieCharge, 'remunerationDirigeant'> {
  // La rémunération du dirigeant reste dans « Salaires et charges », suivie à part.
  return cat === 'remunerationDirigeant' ? 'salairesEtCharges' : cat;
}

/** Catégories jamais soumises à TVA (salaires, rémunération, cotisations, impôts et taxes). */
export const CATEGORIES_SANS_TVA: ReadonlySet<CategorieCharge> = new Set<CategorieCharge>([
  'salairesEtCharges',
  'remunerationDirigeant',
  'impotsEtTaxes',
  'amortissements',
]);

/** Libellés qui désignent des cotisations sociales (URSSAF, caisses de retraite des libéraux). */
const MOTIF_CHARGES_SOCIALES = /urssaf|cotisations?\s+(sociales|urssaf)|carpimko|cipav|carmf|cavec|carcdsf/i;

/**
 * Charges saisies à la main qui ressemblent à des cotisations URSSAF. Si l'échéancier URSSAF
 * du paramétrage est aussi rempli, elles feraient double compte.
 */
export function saisiesChargesSocialesManuelles(mouvements: MouvementPrevisionnel[]): MouvementPrevisionnel[] {
  return mouvements.filter((mv) => mv.type === 'charge_prevue' && MOTIF_CHARGES_SOCIALES.test(mv.libelle));
}

export interface MouvementPrevisionnel {
  id: string;
  type: TypePrevisionnel;
  libelle: string;
  /** Montant HT (facture, charge) ou montant de l'investissement. */
  montantHt: number;
  /** Taux de TVA en pourcentage (ex 20). */
  tauxTva: number;
  /** Mois concerné, 0-11. Pour une facture à venir : mois de facturation (impact CA). */
  moisIndex: number;
  /** Catégorie de charge (pour type = charge_prevue). */
  categorie?: CategorieCharge;
  /** Mois d'encaissement (0-11), pour une facture à venir. Défaut : le mois de facturation. */
  moisEncaissement?: number;
  /** Statut d'une commande : signée (sûre) ou seulement prévue. */
  statut?: 'signee' | 'prevue';
  /** Charge fixe récurrente : le montant se répète chaque mois du mois de départ jusqu'à décembre. */
  estFixe?: boolean;
  /** Délai de paiement d'une charge en jours (0, 30, 45, 60). Décale le décaissement, pas le résultat. */
  delaiPaiementJours?: number;
  /** Pour un mouvement bancaire hors compte de résultat : sens du flux de trésorerie. */
  sensCash?: 'entree' | 'sortie';
  /**
   * Charge ou produit : montant HT propre à un mois (index 0-11), qui remplace le montant de base
   * ce mois-là (ex. assurance à 70 €/mois qui passe à 80 € en novembre). `null` ou absent = montant
   * de base. Une ligne saisie librement mois par mois a un montant de base à 0.
   */
  montantsMois?: (number | null)[];
  /**
   * Investissement (type = investissement) : dates, durée d'amortissement, TVA récupérable et
   * emprunt éventuel. Renseigné, il pilote tout (dotations, achat, emprunt) ; `moisIndex` est
   * alors ignoré (0 pour un achat d'une année précédente).
   */
  investissement?: DetailInvestissement;
}

/**
 * Montant HT d'une charge saisie pour un mois : le montant propre à ce mois s'il a été modifié,
 * sinon le montant de base (chaque mois dès le mois de départ si la charge est fixe, une seule
 * fois sinon).
 */
export function montantSaisieMois(mv: MouvementPrevisionnel, mois: number): number {
  const propre = mv.montantsMois?.[mois];
  if (propre !== undefined && propre !== null) return propre;
  if (mv.estFixe) return mois >= mv.moisIndex ? mv.montantHt : 0;
  return mois === mv.moisIndex ? mv.montantHt : 0;
}

/**
 * Une saisie est-elle entièrement remplacée par le réalisé ? Oui si aucun mois après la clôture ne
 * porte de montant. Une charge fixe ou une ligne saisie mois par mois qui a démarré avant la
 * clôture garde donc ses mois à venir (seuls les mois clôturés sont ignorés). Investissement
 * détaillé : jamais, il est piloté par ses dates.
 */
export function saisieIgnoreeParCloture(mv: MouvementPrevisionnel, moisClotureIndex: number): boolean {
  if (mv.type === 'investissement' && investissementValide(mv)) return false;
  if (mv.moisIndex < 0 || mv.moisIndex > 11) return true;
  if (mv.type === 'facture_a_venir' || mv.type === 'charge_prevue') {
    for (let m = moisClotureIndex + 1; m < 12; m++) if (montantSaisieMois(mv, m) !== 0) return false;
    return true;
  }
  return mv.moisIndex <= moisClotureIndex;
}

/** Convertit un délai de paiement (jours) en décalage de mois pour le décaissement. */
function decalageMois(delaiJours = 0): number {
  return Math.round((delaiJours || 0) / 30); // 0j→0, 30j→1, 45j→2 (1,5 arrondi), 60j→2
}

/**
 * Fusionne des mouvements prévisionnels dans une copie des entrées de base.
 * @param moisClotureIndex Dernier mois clôturé (réalisé connu). Les prévisions portant sur un
 *   mois déjà clôturé sont ignorées : le réalisé remplace la prévision, sans double compte.
 */
export function fusionnerPrevisionnels(
  base: EntreesMoteur,
  mouvements: MouvementPrevisionnel[],
  moisClotureIndex = -1,
  /** Année de l'exercice (pour situer les dates des investissements). Défaut : année en cours. */
  exercice?: number,
): EntreesMoteur {
  const pnl: LignePnlMensuelle[] = base.pnl.map((m) => ({ ...m }));
  const cash: LigneCashMensuelle[] = base.cash.map((m) => ({ ...m }));
  // Les charges saisies « fixe » alimentent aussi la liste des charges fixes (cash réellement disponible).
  const chargesFixes = [...(base.chargesFixes ?? [])];

  const annee = exercice || new Date().getFullYear();
  // Dossier non assujetti à la TVA : il ne facture pas de TVA et ne la récupère pas sur ses achats
  // (la TVA payée fait partie du coût).
  const assujetti = base.profilFiscal?.tva.assujetti !== false;
  // TVA sur les encaissements (prestations de services) : la TVA collectée est due au mois où le
  // client paie, la TVA déductible au mois où l'on paie le fournisseur. Sur les débits : au mois
  // de la facture.
  const surEncaissements = assujetti && base.profilFiscal?.tva.exigibilite === 'encaissements';
  const ajouterTva = (champ: 'dontTvaCollecteeSaisie' | 'dontTvaDeductibleSaisie', mois: number, montant: number) => {
    if (mois <= moisClotureIndex || mois < 0 || mois > 11) return; // mois clôturé : dans le réalisé
    pnl[mois][champ] = (pnl[mois][champ] ?? 0) + montant;
  };

  for (const mv of mouvements) {
    // Investissement détaillé : piloté par ses dates, y compris acheté une année précédente.
    if (mv.type === 'investissement' && investissementValide(mv)) {
      const inv = assujetti ? mv : { ...mv, investissement: { ...mv.investissement!, tvaRecuperable: false } };
      appliquerInvestissement(inv, annee, moisClotureIndex, pnl, cash, chargesFixes);
      continue;
    }
    const i = mv.moisIndex;
    // Remplacée par le réalisé (aucun mois à venir) : on ignore le mouvement. Les mois clôturés
    // d'une saisie récurrente sont ignorés plus bas, mois par mois.
    if (saisieIgnoreeParCloture(mv, moisClotureIndex)) continue;
    const ttc = mv.montantHt * (1 + mv.tauxTva / 100);

    switch (mv.type) {
      case 'facture_a_venir': {
        // CA au mois de facturation, encaissement (TTC) au mois d'encaissement (défaut : facturation).
        // Un montant propre à un mois (saisie mois par mois) garde le même délai d'encaissement.
        const delaiEncaissement = (mv.moisEncaissement ?? i) - i;
        for (let m = 0; m < 12; m++) {
          if (m <= moisClotureIndex) continue;
          const montant = montantSaisieMois(mv, m);
          if (montant === 0) continue;
          pnl[m].caHt += montant;
          pnl[m].dontCaSaisi = (pnl[m].dontCaSaisi ?? 0) + montant;
          const j = m + delaiEncaissement;
          if (assujetti) ajouterTva('dontTvaCollecteeSaisie', surEncaissements ? j : m, (montant * mv.tauxTva) / 100);
          // Un acompte qui tomberait dans un mois clôturé est déjà dans le réalisé.
          if (j > moisClotureIndex && j <= 11) cash[j].encaissements += assujetti ? montant * (1 + mv.tauxTva / 100) : montant;
        }
        break;
      }
      case 'charge_prevue': {
        const catSaisie = mv.categorie ?? 'autresAchatsChargesExternes';
        const cat = categoriePnl(catSaisie);
        const estRemuneration = catSaisie === 'remunerationDirigeant';
        // Pas de TVA sur un salaire, une rémunération, une cotisation ou un impôt, même si un taux a été saisi.
        const sansTva = CATEGORIES_SANS_TVA.has(catSaisie);
        // Non assujetti : la TVA payée n'est pas récupérable, elle entre dans le coût (résultat TTC).
        const coef = sansTva ? 1 : 1 + mv.tauxTva / 100;
        const coutResultat = (montant: number) => (assujetti ? montant : montant * coef);
        const dec = decalageMois(mv.delaiPaiementJours);
        // La rémunération du dirigeant a sa propre ligne « Rémunération à venir » : pas dans les charges fixes.
        // Dotation aux amortissements : charge du résultat sans sortie d'argent (l'achat du bien se
        // saisit à part, en investissement ou en mouvement bancaire).
        const sansTresorerie = catSaisie === 'amortissements';
        // Entreprise individuelle à l'IR (réel ou micro) : la rémunération de l'exploitant est un
        // prélèvement, pas une charge déductible. Elle sort de la trésorerie, pas du résultat
        // (décision de Fabien du 19/11). À l'IS, c'est un salaire : charge du résultat.
        const regime = base.profilFiscal?.regimeFiscal;
        const horsResultat = estRemuneration && (regime === 'REEL_IR' || regime === 'MICRO');
        const compteCommeFixe = !!mv.estFixe && !estRemuneration;
        if (compteCommeFixe && !sansTresorerie) {
          chargesFixes.push({ id: mv.id, libelle: mv.libelle, montant: assujetti ? mv.montantHt : mv.montantHt * coef, origine: 'saisie' });
        }
        // Mois d'application : une seule fois, ou chaque mois (charge fixe) du mois de départ à décembre,
        // avec le montant propre au mois quand il a été modifié dans le tableau.
        for (let m = 0; m < 12; m++) {
          if (m <= moisClotureIndex) continue;
          const montant = montantSaisieMois(mv, m);
          if (montant === 0) continue;
          if (!horsResultat) pnl[m][cat] += coutResultat(montant);
          if (cat === 'achatsMarchandisesMp' || cat === 'autresAchatsChargesExternes') {
            pnl[m].dontAchatsSaisis = (pnl[m].dontAchatsSaisis ?? 0) + coutResultat(montant);
          }
          if (assujetti && !sansTva && !sansTresorerie) {
            ajouterTva('dontTvaDeductibleSaisie', surEncaissements ? m + dec : m, (montant * mv.tauxTva) / 100);
          }
          if (compteCommeFixe) pnl[m].dontChargesFixes = (pnl[m].dontChargesFixes ?? 0) + coutResultat(montant);
          if (estRemuneration && !horsResultat) pnl[m].dontRemunerationDirigeant = (pnl[m].dontRemunerationDirigeant ?? 0) + montant;
          const p = m + dec;
          if (!sansTresorerie && p >= 0 && p <= 11) {
            cash[p].decaissements += montant * coef;
            if (estRemuneration) cash[p].dontRemunerationDirigeant = (cash[p].dontRemunerationDirigeant ?? 0) + montant * coef;
          }
        }
        break;
      }
      case 'investissement':
        // Décaissement de trésorerie sans impact sur le résultat (immobilisation) ; la TVA de l'achat
        // est récupérable si le dossier est assujetti.
        cash[i].decaissements += ttc;
        if (assujetti) pnl[i].tvaDeductibleInvestissements = (pnl[i].tvaDeductibleInvestissements ?? 0) + (ttc - mv.montantHt);
        break;

      case 'mouvement_bancaire':
        // Opération bancaire pure (dividendes, épargne, remboursement d'emprunt, apport,
        // obtention de prêt…) : touche la trésorerie, jamais le compte de résultat. Pas de TVA.
        if (mv.sensCash === 'entree') cash[i].encaissements += mv.montantHt;
        else cash[i].decaissements += mv.montantHt;
        break;
    }
  }

  return { ...base, pnl, cash, chargesFixes };
}

/**
 * Effets d'un investissement sur les mois non clôturés de l'exercice :
 *  - résultat : dotations aux amortissements (plan linéaire) et intérêts de l'emprunt ;
 *  - trésorerie : achat TTC au mois d'achat, déblocage de l'emprunt le même mois, mensualités ;
 *  - TVA récupérable de l'achat, déduite de la TVA projetée ;
 *  - mensualité de l'emprunt dans les charges fixes à payer (cash disponible).
 */
function appliquerInvestissement(
  mv: MouvementPrevisionnel,
  annee: number,
  moisClotureIndex: number,
  pnl: LignePnlMensuelle[],
  cash: LigneCashMensuelle[],
  chargesFixes: NonNullable<EntreesMoteur['chargesFixes']>,
): void {
  const inv = mv.investissement!;
  const plan = planAmortissement(mv, annee);
  for (let m = moisClotureIndex + 1; m < 12; m++) pnl[m].amortissements += plan.parMois[m];

  const achat = lireDate(inv.dateAchat)!;
  if (achat.a === annee && achat.m > moisClotureIndex) {
    const ttc = montantTtcInvestissement(mv);
    cash[achat.m].decaissements += ttc;
    if (inv.tvaRecuperable ?? true) {
      pnl[achat.m].tvaDeductibleInvestissements = (pnl[achat.m].tvaDeductibleInvestissements ?? 0) + (ttc - mv.montantHt);
    }
    if (inv.emprunt && inv.emprunt.montant > 0) cash[achat.m].encaissements += inv.emprunt.montant;
  }

  if (inv.emprunt && inv.emprunt.montant > 0) {
    const ech = echeancierEmprunt(inv.emprunt, annee, inv.dateAchat);
    let resteAPayer = false;
    for (let m = moisClotureIndex + 1; m < 12; m++) {
      const e = ech.parMois[m];
      if (e.echeance === 0) continue;
      pnl[m].chargesFinancieres += e.interets;
      cash[m].decaissements += e.echeance;
      resteAPayer = true;
    }
    if (resteAPayer) {
      chargesFixes.push({ id: `${mv.id}-emprunt`, libelle: `Échéance emprunt ${mv.libelle}`, montant: ech.mensualite, origine: 'saisie' });
    }
  }
}

/**
 * Pour un dossier à l'IS : reporte automatiquement dans le résultat (rentabilité) la
 * rémunération du dirigeant et ses charges sociales (URSSAF), calculées sur la rémunération.
 * N'affecte que les mois non clôturés (les mois réalisés contiennent déjà les vrais salaires).
 */
export function appliquerCoutDirigeantIS(entrees: EntreesMoteur, moisClotureIndex = -1): EntreesMoteur {
  const p = entrees.profilFiscal;
  const objectif = entrees.parametrage.objectifRemunerationMensuelle || 0;
  if (!p || p.regimeFiscal !== 'REEL_IS' || objectif <= 0) return entrees;
  const taux = p.chargesSociales.tauxTnsSurRemuneration ?? 0.45;
  const cash = entrees.cash.map((c) => ({ ...c }));
  const pnl = entrees.pnl.map((m, i) => {
    if (i <= moisClotureIndex) return m;
    // Une rémunération déjà saisie ce mois-ci n'est pas recomptée : on ne complète que l'écart.
    const dejaSaisie = m.dontRemunerationDirigeant ?? 0;
    const complement = Math.max(0, objectif - dejaSaisie);
    const charges = Math.max(objectif, dejaSaisie) * taux;
    // La société verse la rémunération : elle sort de la trésorerie (les charges sociales sortent
    // avec les prélèvements URSSAF projetés).
    cash[i].decaissements += complement;
    cash[i].dontRemunerationDirigeant = (cash[i].dontRemunerationDirigeant ?? 0) + complement;
    return {
      ...m,
      salairesEtCharges: m.salairesEtCharges + complement + charges,
      dontRemunerationDirigeant: dejaSaisie + complement,
      dontChargesSocialesAuto: (m.dontChargesSocialesAuto ?? 0) + charges,
    };
  });
  return { ...entrees, pnl, cash };
}

/**
 * Réel IR : part du bénéfice (avant cotisations, rémunération de l'exploitant réintégrée) qui part
 * en cotisations sociales. Le taux TNS du paramétrage (défaut 45 %) porte sur la rémunération
 * nette : un bénéfice B finance R + t·R, donc cotisations = B × t / (1 + t) (≈ 31 % à 45 %).
 * Même convention que la capacité de rémunération (coût = rémunération × (1 + t)).
 */
export function tauxCotisationsSurBenefice(profil: ProfilFiscal): number {
  const direct = profil.chargesSociales.tauxSurBenefice;
  if (direct !== undefined && direct !== null && direct >= 0) return direct;
  const t = profil.chargesSociales.tauxTnsSurRemuneration ?? 0.45;
  return t / (1 + t);
}

/**
 * Règle le taux de cotisations sur le bénéfice (IR) et aligne le taux TNS sur la rémunération
 * (t = b / (1 − b)), pour que la capacité de rémunération reste cohérente avec le résultat.
 */
export function profilAvecTauxSurBenefice(profil: ProfilFiscal, tauxSurBenefice: number): ProfilFiscal {
  const b = Math.min(0.9, Math.max(0, tauxSurBenefice));
  return {
    ...profil,
    chargesSociales: {
      ...profil.chargesSociales,
      tauxSurBenefice: Math.round(b * 10000) / 10000,
      tauxTnsSurRemuneration: Math.round((b / (1 - b)) * 10000) / 10000,
    },
  };
}

/**
 * Réel IR : cotisations estimées sur le **bénéfice cumulé** depuis janvier, mois par mois (sert à
 * estimer la régularisation URSSAF, pas au résultat). Bénéfice avant cotisations = résultat +
 * rémunération de l'exploitant (non déductible à l'IR) + cotisations déjà reprises au résultat.
 * Cotisation d'un mois = cotisations sur le bénéfice cumulé à fin du mois − celles déjà comptées :
 * un mois en perte fait baisser l'estimation (jamais sous zéro sur le cumul).
 */
export function cotisationsSurBeneficeCumule(entrees: EntreesMoteur, moisClotureIndex = -1): number[] {
  const p = entrees.profilFiscal;
  if (!p) return Array(12).fill(0);
  const taux = tauxCotisationsSurBenefice(p);
  let beneficeCumule = 0;
  let dejaCompte = 0;
  return entrees.pnl.map((m, i) => {
    if (i <= moisClotureIndex) return 0;
    beneficeCumule += resultatNet(m) + (m.dontRemunerationDirigeant ?? 0) + (m.dontChargesSocialesAuto ?? 0);
    const cible = Math.round(Math.max(0, beneficeCumule) * taux * 100) / 100;
    const cotisation = Math.round((cible - dejaCompte) * 100) / 100;
    dejaCompte = cible;
    return cotisation;
  });
}

/**
 * Pour un dossier à l'IR ou en micro : reporte dans le résultat (« Salaires et charges ») les
 * appels URSSAF du paramétrage, mois par mois (décision de Fabien du 19/11, demande de Michaël) :
 *  - Réel IR : l'échéancier saisi à la main (à défaut, taux sur la rémunération) ;
 *  - Micro : taux micro sur le CA du mois.
 * L'écart avec les cotisations réellement dues (estimées sur le bénéfice cumulé) est la
 * régularisation de l'année suivante, suivie sur la page « Échéancier URSSAF ».
 * À l'IS, elles sont déjà reprises par `appliquerCoutDirigeantIS`. Seuls les mois non clôturés
 * sont concernés (les mois réalisés contiennent déjà les vraies cotisations). La trésorerie
 * n'est pas touchée : le paiement est déjà superposé par la fiscalité projetée.
 */
export function appliquerChargesSocialesExploitant(entrees: EntreesMoteur, moisClotureIndex = -1): EntreesMoteur {
  const p = entrees.profilFiscal;
  if (!p || (p.regimeFiscal !== 'REEL_IR' && p.regimeFiscal !== 'MICRO')) return entrees;
  const proj = projeterFiscalite(entrees, p);
  const pnl = entrees.pnl.map((m, i) => {
    const urssaf = proj.parMois[i].urssaf;
    if (i <= moisClotureIndex || urssaf <= 0) return m;
    return {
      ...m,
      salairesEtCharges: m.salairesEtCharges + urssaf,
      dontChargesSocialesAuto: (m.dontChargesSocialesAuto ?? 0) + urssaf,
    };
  });
  return { ...entrees, pnl };
}
