/**
 * Capacité de rémunération du dirigeant (pilier 2 de NAVISCOP).
 *
 * Part de l'objectif PERSONNEL du dirigeant et remonte la chaîne :
 *   rémunération souhaitée -> charges sociales -> coût total -> marge nécessaire -> CA minimum.
 * Répond à : combien puis-je me payer durablement ? Quel CA pour me payer davantage ?
 */
import type { EntreesMoteur } from './types.ts';
import { calculerPnl } from './pnl.ts';
import { calculerTresorerie, moisDuSolde } from './cashflow.ts';
import { tresorerieApresFiscalite } from './profil-fiscal.ts';

/** Taux de charges sociales par défaut (TNS, ordre de grandeur ~45 % de la rémunération nette). */
export const TAUX_CHARGES_SOCIALES_DEFAUT = 0.45;

export interface LigneRemuneration {
  /** Rémunération nette mensuelle visée. */
  remuNetteMensuelle: number;
  /** Coût total mensuel = rémunération + charges sociales. */
  coutTotalMensuel: number;
  /** Finançable dès maintenant avec le cash généré ? */
  financableMaintenant: boolean;
  /** CA annuel actuel. */
  caActuelAnnuel: number;
  /** CA annuel minimum pour financer durablement cette rémunération. */
  caMinimumAnnuel: number;
  /** CA mensuel supplémentaire à générer (0 si déjà finançable). */
  effortCaMensuel: number;
}

/**
 * Coût du dirigeant déjà déduit dans le résultat : sa rémunération (saisie en catégorie
 * « Rémunération du dirigeant » ou reprise automatiquement à l'IS) et les charges sociales
 * reprises automatiquement du paramétrage. En micro, les cotisations sont dues sur le CA quel
 * que soit le prélèvement : elles ne sont pas réintégrées.
 */
export function coutDirigeantDansResultat(entrees: EntreesMoteur): number {
  const somme = (get: (m: EntreesMoteur['pnl'][number]) => number | undefined) =>
    entrees.pnl.reduce((acc, m) => acc + (get(m) ?? 0), 0);
  const remuneration = somme((m) => m.dontRemunerationDirigeant);
  const chargesSociales =
    entrees.profilFiscal?.regimeFiscal === 'MICRO' ? 0 : somme((m) => m.dontChargesSocialesAuto);
  return remuneration + chargesSociales;
}

/** Taux de charges sociales sur la rémunération du dirigeant (0 en micro : rien de plus à payer). */
export function tauxChargesDirigeant(entrees: EntreesMoteur): number {
  const p = entrees.profilFiscal;
  if (p?.regimeFiscal === 'MICRO') return 0;
  return p?.chargesSociales.tauxTnsSurRemuneration ?? TAUX_CHARGES_SOCIALES_DEFAUT;
}

/**
 * Ce que l'activité peut consacrer au dirigeant sur l'année (rémunération + charges sociales) :
 * cash généré (CAF) + ce qui lui est déjà versé dans le résultat. Sans cette réintégration, une
 * rémunération déjà saisie serait comptée deux fois (une fois en charge, une fois comme besoin).
 */
export function capaciteRemunerationAnnuelle(entrees: EntreesMoteur): number {
  return calculerPnl(entrees.pnl).annuel.caf + coutDirigeantDansResultat(entrees);
}

/**
 * Charges sociales dues sur un SUPPLÉMENT de rémunération : à l'IS, celles du dirigeant sur sa
 * rémunération ; à l'IR et en micro, aucune (les cotisations portent sur le bénéfice ou le CA,
 * que l'entrepreneur se verse plus ou moins).
 */
export function tauxChargesSurSupplement(entrees: EntreesMoteur): number {
  const regime = entrees.profilFiscal?.regimeFiscal;
  if (regime === 'MICRO' || regime === 'REEL_IR') return 0;
  return tauxChargesDirigeant(entrees);
}

export interface DetailCapaciteTresorerie {
  /** Solde de trésorerie prévu fin décembre (après échéances fiscales si le profil est rempli). */
  soldeFinAnnee: number;
  apresFiscalite: boolean;
  /** Rémunération de l'entrepreneur déjà saisie sur l'année (nette). */
  remuDejaSaisie: number;
  /** Seuil minimal de trésorerie = mois de sécurité du paramétrage × décaissement mensuel moyen. */
  seuilMinimal: number;
  /** Enveloppe annuelle = solde fin d'année + rémunération déjà saisie − seuil minimal. */
  enveloppe: number;
  /** Taux de charges sociales sur le supplément de rémunération. */
  tauxCharges: number;
  /** Rémunération concrète annuelle = déjà saisie + (enveloppe − déjà saisie) / (1 + taux). */
  remuConcreteAnnuelle: number;
  /** Capacité mensuelle = rémunération concrète annuelle / 12. */
  mensuelle: number;
}

/**
 * Capacité de rémunération (formule de Michaël, document « Point naviscope », 19/11/2026) :
 *   (solde de trésorerie prévisionnel de fin d'année + rémunération de l'entrepreneur déjà saisie
 *    − seuil minimal de trésorerie du paramétrage) / 12,
 * en tenant compte des charges sociales sur la part de rémunération en plus (ou en moins) de ce
 * qui est déjà saisi, pour afficher une rémunération concrète.
 */
export function capaciteRemunerationTresorerie(entrees: EntreesMoteur, moisClotureIndex = -1): DetailCapaciteTresorerie {
  const p = entrees.parametrage;
  const treso = calculerTresorerie(p.soldeInitialTresorerie, entrees.cash, moisDuSolde(p.dateSoldeInitial));
  const tf = entrees.profilFiscal ? tresorerieApresFiscalite(entrees, moisClotureIndex) : null;
  const soldeFinAnnee = tf ? tf.parMois[11].soldeApres : treso.parMois[11].soldeFin;
  // Rémunération réellement sortie de la trésorerie (saisies, ou objectif versé par la société à
  // l'IS) : c'est elle qui a fait baisser le solde de fin d'année, on la réintègre.
  const remuDejaSaisie = entrees.cash.reduce((a, c) => a + (c.dontRemunerationDirigeant ?? 0), 0);
  const seuilMinimal = (p.moisSecuriteTresorerie || 0) * treso.decaissementMensuelMoyen;
  const enveloppe = soldeFinAnnee + remuDejaSaisie - seuilMinimal;
  const tauxCharges = tauxChargesSurSupplement(entrees);
  const remuConcreteAnnuelle = remuDejaSaisie + (enveloppe - remuDejaSaisie) / (1 + tauxCharges);
  const r = (n: number) => Math.round(n);
  return {
    soldeFinAnnee: r(soldeFinAnnee),
    apresFiscalite: !!tf,
    remuDejaSaisie: r(remuDejaSaisie),
    seuilMinimal: r(seuilMinimal),
    enveloppe: r(enveloppe),
    tauxCharges,
    remuConcreteAnnuelle: r(remuConcreteAnnuelle),
    mensuelle: r(remuConcreteAnnuelle / 12),
  };
}

export interface CapaciteRemuneration {
  /**
   * Rémunération nette que l'entrepreneur peut se verser chaque mois sans descendre sous son
   * seuil minimal de trésorerie (formule de Michaël, voir `capaciteRemunerationTresorerie`).
   */
  capaciteActuelleMensuelle: number;
  /** Rémunération déjà saisie (mensuel moyen). */
  dejaVerseMensuel: number;
  /** Détail du calcul. */
  detail: DetailCapaciteTresorerie;
  tauxChargesSociales: number;
  tauxMarge: number;
  caActuelAnnuel: number;
  /** Simulation : rémunération souhaitée puis + 500, + 1 000, + 2 000 par mois. */
  lignes: LigneRemuneration[];
}

function ligne(
  remuNette: number,
  taux: number,
  capaciteNette: number,
  tauxSupplement: number,
  caActuel: number,
  tauxMarge: number,
): LigneRemuneration {
  const coutTotal = remuNette * (1 + taux);
  // Ce qui manque en rémunération nette, puis ce que cela coûte (charges sur le supplément).
  const manqueNet = Math.max(0, remuNette - capaciteNette);
  const manqueMensuel = manqueNet * (1 + tauxSupplement);
  const effortCaMensuel = tauxMarge > 0 ? manqueMensuel / tauxMarge : 0;
  return {
    remuNetteMensuelle: Math.round(remuNette),
    coutTotalMensuel: Math.round(coutTotal),
    financableMaintenant: manqueMensuel <= 0,
    caActuelAnnuel: Math.round(caActuel),
    caMinimumAnnuel: Math.round(caActuel + effortCaMensuel * 12),
    effortCaMensuel: Math.round(effortCaMensuel),
  };
}

export function calculerCapaciteRemuneration(
  entrees: EntreesMoteur,
  remunerationSouhaitee?: number,
  tauxChargesSociales: number = TAUX_CHARGES_SOCIALES_DEFAUT,
  moisClotureIndex = -1,
): CapaciteRemuneration {
  const pnl = calculerPnl(entrees.pnl);
  const detail = capaciteRemunerationTresorerie(entrees, moisClotureIndex);
  const capaciteActuelle = detail.mensuelle;
  const caActuel = pnl.annuel.caHt;
  const tauxMarge = pnl.annuel.tauxMarqueBrute;

  const souhaitee =
    remunerationSouhaitee ?? entrees.parametrage.objectifRemunerationMensuelle ?? 0;

  const cibles = [souhaitee, souhaitee + 500, souhaitee + 1000, souhaitee + 2000].filter((v) => v > 0);
  return {
    capaciteActuelleMensuelle: Math.round(capaciteActuelle),
    dejaVerseMensuel: Math.round(detail.remuDejaSaisie / 12),
    detail,
    tauxChargesSociales,
    tauxMarge,
    caActuelAnnuel: Math.round(caActuel),
    lignes: cibles.map((r) => ligne(r, tauxChargesSociales, capaciteActuelle, detail.tauxCharges, caActuel, tauxMarge)),
  };
}
