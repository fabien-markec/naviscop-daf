/**
 * Préparation des entrées d'un dossier, identique pour tous les écrans (tableau de bord,
 * portefeuille clients…) : réalisé + saisies, coût du dirigeant à l'IS, cotisations de
 * l'exploitant à l'IR et en micro (sauf URSSAF déjà saisie à la main, signalée en doublon).
 */
import type { EntreesMoteur } from './types.ts';
import {
  fusionnerPrevisionnels,
  appliquerCoutDirigeantIS,
  appliquerChargesSocialesExploitant,
  saisiesChargesSocialesManuelles,
  type MouvementPrevisionnel,
} from './previsionnel.ts';
import { projeterFiscalite } from './profil-fiscal.ts';

export interface EntreesDossier {
  /** Entrées complètes, celles de tous les calculs. */
  entrees: EntreesMoteur;
  /** Saisies manuelles qui ressemblent à de l'URSSAF alors que les cotisations sont reprises automatiquement. */
  saisiesUrssafEnDoublon: MouvementPrevisionnel[];
}

export function preparerEntreesDossier(
  base: EntreesMoteur,
  previsionnels: MouvementPrevisionnel[],
  moisClotureIndex = -1,
  exercice?: number,
): EntreesDossier {
  const fusion = appliquerCoutDirigeantIS(fusionnerPrevisionnels(base, previsionnels, moisClotureIndex, exercice), moisClotureIndex);
  const profil = base.profilFiscal;
  const urssafProjetee = profil ? projeterFiscalite(fusion, profil).annuel.urssaf : 0;
  // À l'IR, les cotisations sont toujours reprises : une URSSAF saisie à la main fait doublon.
  const urssafAuto = profil?.regimeFiscal === 'REEL_IR' || urssafProjetee > 0;
  const saisiesUrssafEnDoublon = urssafAuto ? saisiesChargesSocialesManuelles(previsionnels) : [];
  const entrees = saisiesUrssafEnDoublon.length === 0 ? appliquerChargesSocialesExploitant(fusion, moisClotureIndex) : fusion;
  return { entrees, saisiesUrssafEnDoublon };
}
