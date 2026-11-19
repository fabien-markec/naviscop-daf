/**
 * Le cash réellement disponible à la fin du mois (pilier 1 de NAVISCOP).
 *
 * Principe (retours Michael) : on part du solde bancaire PRÉVISIONNEL à la fin du mois en
 * cours, puis on retranche TOUTES les échéances certaines à venir jusqu'à la fin de
 * l'exercice — pas une moyenne mensuelle. Ce qui reste est le cash réellement disponible :
 *   solde fin de mois − (TVA + URSSAF + impôt + rémunération + charges) des mois suivants.
 * « Charges à venir » = toutes les sorties prévues au plan de trésorerie des mois suivants
 * (charges saisies ou importées, investissements, mensualités d'emprunt, opérations bancaires),
 * hors rémunération du dirigeant qui a sa propre ligne.
 */
import type { EntreesMoteur } from './types.ts';
import { calculerTresorerie, moisDuSolde } from './cashflow.ts';
import { projeterFiscalite, moisFiscalOuvert } from './profil-fiscal.ts';
import { tauxCotisationsSurBenefice } from './previsionnel.ts';
import { calculerEcheancierUrssaf } from './urssaf.ts';

/** Une ligne de la cascade (un engagement à venir déduit du solde bancaire). */
export interface LigneCashDisponible {
  libelle: string;
  montant: number;
  /** true = saisi à la main, false = estimé/projeté par le moteur. */
  saisi: boolean;
}

export interface CashDisponible {
  /** Mois de référence (0-11) : « à la fin de ce mois ». */
  moisReference: number;
  /** Solde bancaire prévisionnel à la fin du mois de référence. */
  soldeBancaire: number;
  /** Engagements certains à venir (des mois suivants jusqu'à décembre). */
  deductions: LigneCashDisponible[];
  /** Total des engagements à venir. */
  totalEngage: number;
  /** Cash réellement disponible = solde de fin de mois − engagements à venir. */
  cashDisponible: number;
  /** Lecture DAF du cash disponible : matelas, autonomie, encaissements à venir, points d'attention. */
  analyse: AnalyseCash;
}

export interface PointAnalyseCash {
  ton: 'ok' | 'attention' | 'info';
  texte: string;
}

export interface AnalyseCash {
  /** Matelas de sécurité = mois de sécurité du paramétrage × décaissement mensuel moyen. */
  matelas: number;
  moisSecurite: number;
  /** Cash disponible au-delà du matelas (négatif = matelas pas couvert). */
  mobilisable: number;
  /** Mois de charges couverts par le cash disponible, sans aucune rentrée. */
  autonomieMois: number;
  /** Encaissements prévus des mois suivants jusqu'à décembre. */
  encaissementsAVenir: number;
  /** Solde bancaire prévu fin décembre. */
  soldeFinExercice: number;
  /**
   * Réel IR avec échéancier URSSAF saisi : cotisations calculées sur le bénéfice − acomptes de
   * l'année. Positif = complément à payer l'an prochain ; négatif = trop versé.
   */
  regularisationUrssaf?: number;
  points: PointAnalyseCash[];
}

const eurTxt = (n: number) => `${Math.round(n).toLocaleString('fr-FR')} €`;

function analyserCash(
  entrees: EntreesMoteur,
  moisRef: number,
  cashDisponible: number,
  treso: ReturnType<typeof calculerTresorerie>,
  /** Solde prévu fin décembre, prélèvements fiscaux projetés déduits. */
  soldeFinExercice: number,
): AnalyseCash {
  const p = entrees.parametrage;
  const points: PointAnalyseCash[] = [];
  const decMoyen = treso.decaissementMensuelMoyen;
  const moisSecurite = p.moisSecuriteTresorerie || 0;
  const matelas = Math.round(moisSecurite * decMoyen);
  const mobilisable = cashDisponible - matelas;
  const autonomieMois = decMoyen > 0 ? Math.max(0, cashDisponible) / decMoyen : 0;
  const encaissementsAVenir = Math.round(entrees.cash.slice(moisRef + 1).reduce((a, c) => a + c.encaissements, 0));

  // 1. Matelas de sécurité.
  if (moisSecurite > 0 && decMoyen > 0) {
    if (mobilisable >= 0) {
      points.push({
        ton: 'ok',
        texte: `Après votre matelas de sécurité (${moisSecurite} mois de charges, soit ${eurTxt(matelas)}), ${eurTxt(mobilisable)} restent mobilisables : rémunération complémentaire, investissement ou épargne.`,
      });
    } else {
      points.push({
        ton: 'attention',
        texte: `Votre cash disponible ne couvre pas votre matelas de sécurité (${moisSecurite} mois de charges, soit ${eurTxt(matelas)}) : il manque ${eurTxt(-mobilisable)}. Évitez toute dépense non prévue.`,
      });
    }
  }
  // 2. Autonomie.
  if (cashDisponible > 0 && decMoyen > 0) {
    points.push({
      ton: 'info',
      texte: `Sans aucune rentrée d'argent, ce cash libre couvre ${autonomieMois.toLocaleString('fr-FR', { maximumFractionDigits: 1 })} mois de charges.`,
    });
  }
  // 3. Encaissements à venir et créances.
  if (moisRef < 11) {
    if (encaissementsAVenir > 0) {
      points.push({
        ton: 'info',
        texte: `D'ici décembre, ${eurTxt(encaissementsAVenir)} d'encaissements sont prévus en plus (solde prévu fin décembre : ${eurTxt(soldeFinExercice)}).`,
      });
    } else {
      points.push({
        ton: 'attention',
        texte: `Aucun encaissement n'est prévu d'ici décembre : saisissez vos recettes à venir (Rentabilité, « + » du chiffre d'affaires) pour une projection juste.`,
      });
    }
  }
  if ((entrees.creancesClients ?? 0) > 0) {
    points.push({ ton: 'info', texte: `${eurTxt(entrees.creancesClients!)} déjà facturés restent à encaisser : à relancer pour les faire rentrer.` });
  }
  // 4. Impôt non renseigné.
  const profil = entrees.profilFiscal;
  if (profil && profil.regimeFiscal !== 'MICRO') {
    const impotAnnuel = (profil.impot.echeancierManuel ?? []).reduce((a, v) => a + (v || 0), 0);
    if (impotAnnuel === 0) {
      points.push({
        ton: 'attention',
        texte:
          profil.regimeFiscal === 'REEL_IR'
            ? `Aucun prélèvement d'impôt sur le revenu n'est saisi dans le paramétrage : s'il y en a, il n'est pas déduit de ce cash.`
            : `Aucun acompte d'impôt sur les sociétés n'est saisi dans le paramétrage : s'il y en a, il n'est pas déduit de ce cash.`,
      });
    }
  }
  // 5. Régularisation URSSAF de l'an prochain (réel IR, échéancier saisi, dossier sans import) :
  // même calcul que la page Échéancier URSSAF (base appelée si elle est saisie).
  let regularisationUrssaf: number | undefined;
  const ech = profil?.chargesSociales.echeancierManuel;
  const echeancier = profil?.regimeFiscal === 'REEL_IR' ? calculerEcheancierUrssaf(entrees) : null;
  if (echeancier && ech?.some((v) => v > 0) && echeancier.cotisationsEstimees > 0 && !entrees.detail && echeancier.regularisation !== undefined) {
    regularisationUrssaf = Math.round(echeancier.regularisation);
    const taux = `${Math.round(tauxCotisationsSurBenefice(profil!) * 100)} % du bénéfice`;
    const cotisations = echeancier.cotisationsEstimees;
    const reference =
      echeancier.baseAppelee !== undefined
        ? `Votre revenu estimé (${eurTxt(echeancier.revenuEstime ?? 0)}) ${regularisationUrssaf > 0 ? 'dépasse' : 'est inférieur à'} la base appelée par l'URSSAF (${eurTxt(echeancier.baseAppelee)})`
        : `Vos acomptes URSSAF de l'année (${eurTxt(echeancier.totalAppele)}) ${regularisationUrssaf > 0 ? 'sont inférieurs aux' : 'dépassent les'} cotisations estimées sur votre bénéfice (${eurTxt(cotisations)}, à ${taux})`;
    if (regularisationUrssaf > 300) {
      points.push({ ton: 'attention', texte: `${reference} : prévoyez environ ${eurTxt(regularisationUrssaf)} de régularisation l'an prochain.` });
    } else if (regularisationUrssaf < -300) {
      points.push({ ton: 'ok', texte: `${reference} : régularisation probable en votre faveur, environ ${eurTxt(-regularisationUrssaf)} l'an prochain.` });
    }
  }
  return { matelas, moisSecurite, mobilisable, autonomieMois, encaissementsAVenir, soldeFinExercice, regularisationUrssaf, points };
}

const r = (n: number) => Math.round(n);
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

/**
 * @param moisReference mois « en cours » (0-11). Défaut : mois calendaire courant.
 * @param soldeOverride force le solde bancaire de fin de mois (sinon pris du plan de trésorerie).
 * @param moisClotureIndex dernier mois réalisé : ses sorties réelles (impôts compris) sont dans le
 *   relevé ; seuls les mois suivants reçoivent la fiscalité et la rémunération projetées.
 */
export function calculerCashDisponible(
  entrees: EntreesMoteur,
  moisReference?: number,
  soldeOverride?: number,
  moisClotureIndex = -1,
): CashDisponible {
  const p = entrees.parametrage;
  const depart = moisDuSolde(p.dateSoldeInitial);
  const treso = calculerTresorerie(p.soldeInitialTresorerie, entrees.cash, depart);
  const moisRef = clamp(moisReference ?? new Date().getMonth(), 0, 11);
  const proj = entrees.profilFiscal ? projeterFiscalite(entrees, entrees.profilFiscal) : null;
  const ouvert = (m: number) => !!proj && moisFiscalOuvert(m, moisClotureIndex, depart);

  // Solde bancaire à la fin du mois de référence : les prélèvements fiscaux projetés des mois déjà
  // passés (non clôturés) en sont déduits, comme dans le plan de trésorerie « après fiscalité ».
  let fiscalPasse = 0;
  for (let m = 0; m <= moisRef; m++) if (ouvert(m)) fiscalPasse += proj!.parMois[m].total;
  const soldeBancaire = r(soldeOverride ?? treso.parMois[moisRef].soldeFin - fiscalPasse);

  // Mois à venir jusqu'à décembre. Mois déjà clôturés (vue sur un mois antérieur à la clôture) :
  // leurs sorties réelles, impôts et rémunération compris. Mois projetés : sorties du plan, plus
  // fiscalité et rémunération projetées.
  let tvaFutur = 0, urssafFutur = 0, impotFutur = 0, remuPlan = 0, chargesFutur = 0, moisProjetes = 0;
  for (let m = moisRef + 1; m <= 11; m++) {
    const c = entrees.cash[m];
    if (m <= moisClotureIndex) {
      chargesFutur += c.decaissements;
      continue;
    }
    moisProjetes++;
    if (ouvert(m)) {
      tvaFutur += proj!.parMois[m].tva;
      urssafFutur += proj!.parMois[m].urssaf;
      impotFutur += proj!.parMois[m].impot;
    }
    // La rémunération du dirigeant a sa propre ligne : hors « Charges à venir ».
    const remu = c.dontRemunerationDirigeant ?? 0;
    remuPlan += remu;
    chargesFutur += Math.max(0, c.decaissements - remu);
  }
  // Rémunération à venir : celle prévue au plan, ou l'objectif mensuel s'il est plus élevé.
  const remuFutur = Math.max((p.objectifRemunerationMensuelle || 0) * moisProjetes, remuPlan);
  // Charges fixes déclarées à part (hors saisies) : absentes du plan de trésorerie.
  const chargesFixesDeclarees = (entrees.chargesFixes ?? []).filter((c) => c.origine !== 'saisie').reduce((acc, c) => acc + c.montant, 0);
  chargesFutur += chargesFixesDeclarees * moisProjetes;

  const deductions: LigneCashDisponible[] = [
    { libelle: 'TVA à venir', montant: r(tvaFutur), saisi: false },
    { libelle: 'URSSAF / charges sociales à venir', montant: r(urssafFutur), saisi: false },
    { libelle: 'Impôts à venir', montant: r(impotFutur), saisi: false },
    { libelle: 'Rémunération à venir', montant: r(remuFutur), saisi: false },
    { libelle: 'Charges à venir', montant: r(chargesFutur), saisi: false },
  ].filter((d) => d.montant !== 0);

  const totalEngage = deductions.reduce((acc, d) => acc + d.montant, 0);
  const cashDisponible = soldeBancaire - totalEngage;
  let fiscalAnnee = 0;
  for (let m = 0; m <= 11; m++) if (ouvert(m)) fiscalAnnee += proj!.parMois[m].total;
  return {
    moisReference: moisRef,
    soldeBancaire,
    deductions,
    totalEngage,
    cashDisponible,
    analyse: analyserCash(entrees, moisRef, cashDisponible, treso, Math.round(treso.parMois[11].soldeFin - fiscalAnnee)),
  };
}
