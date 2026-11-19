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
}

const r = (n: number) => Math.round(n * 100) / 100;

export function calculerEcheancierUrssaf(entrees: EntreesMoteur, moisReference = 11): EcheancierUrssaf | null {
  const profil = entrees.profilFiscal;
  if (!profil) return null;
  const proj = projeterFiscalite(entrees, profil);
  const origineAppels: EcheancierUrssaf['origineAppels'] =
    profil.regimeFiscal === 'MICRO' ? 'micro' : profil.chargesSociales.echeancierManuel?.some((v) => v > 0) ? 'echeancier' : 'taux';
  const surBenefice = profil.regimeFiscal === 'REEL_IR' ? cotisationsSurBeneficeCumule(entrees) : null;
  let cumulAppele = 0;
  let cumulEstime = 0;
  const lignes: LigneEcheanceUrssaf[] = proj.parMois.map((m, i) => {
    const appel = r(m.urssaf);
    const cotisationEstimee = r(surBenefice ? surBenefice[i] : (entrees.pnl[i].dontChargesSocialesAuto ?? 0));
    cumulAppele = r(cumulAppele + appel);
    cumulEstime = r(cumulEstime + cotisationEstimee);
    return { mois: i, appel, cotisationEstimee, cumulAppele, cumulEstime, preleve: i <= moisReference };
  });
  const totalAppele = cumulAppele;
  const dejaPreleve = r(lignes.filter((l) => l.preleve).reduce((a, l) => a + l.appel, 0));
  return {
    regime: profil.regimeFiscal,
    origineAppels,
    jourPrelevement: profil.chargesSociales.jourPrelevement ?? 5,
    lignes,
    totalAppele,
    dejaPreleve,
    resteAPrelever: r(totalAppele - dejaPreleve),
    cotisationsEstimees: cumulEstime,
    regularisation: profil.regimeFiscal === 'MICRO' ? undefined : r(cumulEstime - totalAppele),
    tauxSurBenefice: profil.regimeFiscal === 'REEL_IR' ? tauxCotisationsSurBenefice(profil) : undefined,
  };
}
