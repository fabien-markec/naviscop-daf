/**
 * Échéancier URSSAF de l'exercice : appels (prélèvements) mois par mois, cotisations estimées
 * pour l'exercice, et régularisation probable l'année suivante.
 *
 *  - Appels : l'échéancier du paramétrage (saisi à la main à l'IR) ou, à défaut, la projection
 *    (taux sur la rémunération, taux micro sur le CA).
 *  - Cotisations estimées : à l'IR, sur le bénéfice cumulé (le résultat, lui, reprend les appels) ;
 *    à l'IS, sur la rémunération ; en micro, sur le CA.
 *  - Régularisation : cotisations estimées − appels de l'année. Positive = complément à payer l'an
 *    prochain ; négative = trop versé. Pas de régularisation en micro (cotisations calculées
 *    directement sur le CA déclaré).
 *  - Base appelée (revenu retenu par l'URSSAF pour les appels provisionnels) : si elle est saisie,
 *    la régularisation vaut cotisations estimées − cotisations sur la base, soit le taux appliqué à
 *    l'écart entre le revenu estimé de l'année et la base. C'est le calcul de l'URSSAF, et il reste
 *    juste quand l'échéancier de l'année contient la régularisation de l'année précédente ou un
 *    recalcul en cours d'année.
 */
import type { EntreesMoteur } from './types.ts';
import { projeterFiscalite, type ProfilFiscal } from './profil-fiscal.ts';
import { tauxCotisationsSurBenefice, cotisationsSurBeneficeCumule } from './previsionnel.ts';

export interface LigneEcheanceUrssaf {
  /** Mois (0-11). */
  mois: number;
  /** Montant appelé (prélevé) ce mois-ci. */
  appel: number;
  /** Cotisations de l'exercice estimées pour ce mois (charge du résultat). */
  cotisationEstimee: number;
  cumulAppele: number;
  cumulEstime: number;
  /** Prélèvement déjà passé (mois jusqu'au mois de référence inclus). */
  preleve: boolean;
}

export interface EcheancierUrssaf {
  regime: ProfilFiscal['regimeFiscal'];
  /** Origine des appels : échéancier saisi, taux sur la rémunération, ou CA (micro). */
  origineAppels: 'echeancier' | 'taux' | 'micro';
  /** Jour de prélèvement dans le mois (5 ou 20). */
  jourPrelevement: number;
  lignes: LigneEcheanceUrssaf[];
  totalAppele: number;
  dejaPreleve: number;
  resteAPrelever: number;
  cotisationsEstimees: number;
  /** Cotisations estimées − appels (positif : complément l'an prochain). Absent en micro. */
  regularisation?: number;
  /** Réel IR : part du bénéfice retenue pour les cotisations. */
  tauxSurBenefice?: number;
  /** Taux de cotisations rapporté au revenu (après cotisations), celui que l'URSSAF applique à la base. */
  tauxSurRevenu?: number;
  /** Revenu de l'année estimé (assiette des cotisations définitives). Absent en micro. */
  revenuEstime?: number;
  /** Base appelée saisie, et cotisations provisionnelles correspondantes. */
  baseAppelee?: number;
  cotisationsSurBase?: number;
}

const r = (n: number) => Math.round(n * 100) / 100;

export function calculerEcheancierUrssaf(entrees: EntreesMoteur, moisReference = 11, moisClotureIndex = -1): EcheancierUrssaf | null {
  const profil = entrees.profilFiscal;
  if (!profil) return null;
  const proj = projeterFiscalite(entrees, profil);
  const origineAppels: EcheancierUrssaf['origineAppels'] =
    profil.regimeFiscal === 'MICRO' ? 'micro' : profil.chargesSociales.echeancierManuel?.some((v) => v > 0) ? 'echeancier' : 'taux';
  const surBenefice = profil.regimeFiscal === 'REEL_IR' ? cotisationsSurBeneficeCumule(entrees) : null;
  // IS : les mois clôturés n'ont pas de cotisations « reprises » (elles sont dans le réalisé) ;
  // on les estime au taux sur l'objectif de rémunération, pour comparer aux appels des 12 mois.
  const estimeIS = (objectif: number) => objectif * (profil.chargesSociales.tauxTnsSurRemuneration ?? 0.45);
  let cumulAppele = 0;
  let cumulEstime = 0;
  const lignes: LigneEcheanceUrssaf[] = proj.parMois.map((m, i) => {
    const appel = r(m.urssaf);
    const cotisationEstimee = r(
      surBenefice
        ? surBenefice[i]
        : profil.regimeFiscal === 'REEL_IS' && i <= moisClotureIndex
          ? estimeIS(entrees.parametrage.objectifRemunerationMensuelle || 0)
          : (entrees.pnl[i].dontChargesSocialesAuto ?? 0),
    );
    cumulAppele = r(cumulAppele + appel);
    cumulEstime = r(cumulEstime + cotisationEstimee);
    return { mois: i, appel, cotisationEstimee, cumulAppele, cumulEstime, preleve: i <= moisReference };
  });
  const totalAppele = cumulAppele;
  const dejaPreleve = r(lignes.filter((l) => l.preleve).reduce((a, l) => a + l.appel, 0));
  // Taux sur le revenu : IR, b / (1 − b) avec b la part du bénéfice avant cotisations ; IS, le taux
  // TNS sur la rémunération.
  const micro = profil.regimeFiscal === 'MICRO';
  let tauxSurRevenu: number | undefined;
  if (profil.regimeFiscal === 'REEL_IR') {
    const b = Math.min(0.9, tauxCotisationsSurBenefice(profil));
    tauxSurRevenu = b / (1 - b);
  } else if (profil.regimeFiscal === 'REEL_IS') {
    tauxSurRevenu = profil.chargesSociales.tauxTnsSurRemuneration ?? 0.45;
  }
  const revenuEstime = tauxSurRevenu ? r(cumulEstime / tauxSurRevenu) : undefined;
  const base = profil.chargesSociales.baseAppelee;
  const baseAppelee = !micro && base !== undefined && base > 0 ? base : undefined;
  const cotisationsSurBase = baseAppelee !== undefined && tauxSurRevenu !== undefined ? r(baseAppelee * tauxSurRevenu) : undefined;
  return {
    regime: profil.regimeFiscal,
    origineAppels,
    jourPrelevement: profil.chargesSociales.jourPrelevement ?? 5,
    lignes,
    totalAppele,
    dejaPreleve,
    resteAPrelever: r(totalAppele - dejaPreleve),
    cotisationsEstimees: cumulEstime,
    // À l'IS sans échéancier ni base saisis, les appels sont calculés sur la rémunération elle-même :
    // il n'y a pas de régularisation à estimer (l'écart ne serait que le décalage d'un mois).
    regularisation:
      micro || (profil.regimeFiscal === 'REEL_IS' && origineAppels === 'taux' && cotisationsSurBase === undefined)
        ? undefined
        : r(cumulEstime - (cotisationsSurBase ?? totalAppele)),
    tauxSurBenefice: profil.regimeFiscal === 'REEL_IR' ? tauxCotisationsSurBenefice(profil) : undefined,
    tauxSurRevenu,
    revenuEstime,
    baseAppelee,
    cotisationsSurBase,
  };
}
