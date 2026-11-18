/**
 * Retours de Michaël du 18/11/2026, lot 1 (bugs de calcul), sur un dossier type « Zoé » :
 * EI au réel IR, CA saisi au réel mois par mois, charges fixes et rémunération saisies à la main.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { moisEnCoursExercice, calculerTresorerie } from '../src/cashflow.ts';
import { calculerKpis } from '../src/kpi.ts';
import { chargesFixesAnnuelles, calculerPnl } from '../src/pnl.ts';
import { evaluerAlertes } from '../src/alerts.ts';
import { capaciteRemunerationAnnuelle, calculerCapaciteRemuneration } from '../src/remuneration.ts';
import {
  fusionnerPrevisionnels,
  appliquerChargesSocialesExploitant,
  appliquerCoutDirigeantIS,
  saisiesChargesSocialesManuelles,
  type MouvementPrevisionnel,
} from '../src/previsionnel.ts';
import type { ProfilFiscal } from '../src/profil-fiscal.ts';
import type { EntreesMoteur, LignePnlMensuelle } from '../src/types.ts';

const ECHEANCIER_URSSAF = [0, 3233, 0, 0, 3233, 167, 1699, 1866, 1866, 1866, 1866, 1866];

function profilIr(echeancier: number[] = ECHEANCIER_URSSAF): ProfilFiscal {
  return {
    statutJuridique: 'EI',
    regimeFiscal: 'REEL_IR',
    chargesSociales: { periodicite: 'mensuel', echeancierManuel: echeancier },
    impot: { periodicite: 'annuel', echeancierManuel: Array(12).fill(0) },
    tva: { assujetti: false, periodicite: 'mensuel', taux: 0.2 },
  };
}

function base(caMensuel: number, objectifRemu = 0, profil?: ProfilFiscal): EntreesMoteur {
  const pnl: LignePnlMensuelle[] = Array.from({ length: 12 }, () => ({
    caHt: caMensuel,
    achatsMarchandisesMp: 0,
    autresAchatsChargesExternes: 0,
    salairesEtCharges: 0,
    impotsEtTaxes: 0,
    chargesFinancieres: 0,
    chargesExceptionnelles: 0,
    amortissements: 0,
  }));
  return {
    parametrage: {
      soldeInitialTresorerie: 12561,
      objectifCaAnnuel: 85000,
      objectifRemunerationMensuelle: objectifRemu,
      moisSecuriteTresorerie: 2,
      objectifTauxMarque: 0,
      seuilChargesFixesPctCa: 0.3,
      objectifResultatNetAnnuel: 0,
    },
    pnl,
    cash: Array.from({ length: 12 }, () => ({ encaissements: caMensuel, decaissements: 0 })),
    profilFiscal: profil,
  };
}

const charge = (id: string, libelle: string, montantHt: number, moisIndex: number, extra: Partial<MouvementPrevisionnel> = {}): MouvementPrevisionnel => ({
  id, type: 'charge_prevue', libelle, montantHt, tauxTva: 20, moisIndex, ...extra,
});

test('mois en cours — calé sur l’année de l’exercice', () => {
  const le18novembre2026 = new Date(2026, 10, 18);
  assert.equal(moisEnCoursExercice(2026, le18novembre2026), 10);
  assert.equal(moisEnCoursExercice(2025, le18novembre2026), 11, 'exercice terminé : décembre');
  assert.equal(moisEnCoursExercice(2027, le18novembre2026), 0, 'exercice pas commencé : janvier');
  assert.equal(moisEnCoursExercice(0, le18novembre2026), 10, 'exercice non renseigné : mois du calendrier');
});

test('trésorerie à 3 / 6 mois — comptées depuis le mois en cours, plus depuis janvier', () => {
  const e = base(1000);
  const soldes = calculerTresorerie(e.parametrage.soldeInitialTresorerie, e.cash).parMois.map((m) => m.soldeFin);
  // Historique (pas de mois en cours) : 3 mois = fin mars.
  const avant = calculerKpis(e);
  assert.equal(avant.tresorerie3Mois, soldes[2]);
  // En novembre : 3 et 6 mois tombent après l'exercice, on borne à décembre.
  const nov = calculerKpis(e, 10);
  assert.equal(nov.horizon3MoisIndex, 11);
  assert.equal(nov.tresorerie3Mois, soldes[11]);
  assert.equal(nov.tresorerie6Mois, soldes[11]);
  assert.equal(nov.tresorerieDisponible, soldes[10], 'cash à date = fin du mois en cours');
  // En juin : 3 mois = fin septembre.
  assert.equal(calculerKpis(e, 5).tresorerie3Mois, soldes[8]);
});

test('charges fixes — seules les charges saisies « fixe » comptent (pas la rému ni l’URSSAF)', () => {
  const e = fusionnerPrevisionnels(base(5600, 2500), [
    charge('loyer', 'Loyer bureau', 1612, 0, { estFixe: true }),
    charge('carbu', 'Carburant', 280, 8),
    charge('urssaf', 'URSSAF 10', 1866, 9, { categorie: 'impotsEtTaxes' }),
    charge('zoe', 'Salaire Zoé', 2500, 0, { estFixe: true, categorie: 'remunerationDirigeant' }),
  ]);
  const cf = chargesFixesAnnuelles(e);
  assert.equal(cf.declarees, true);
  assert.equal(cf.montant, 1612 * 12);
  // 19 344 / 67 200 = 29 % < 30 % : plus d'alerte « charges fixes lourdes ».
  assert.ok(!evaluerAlertes(e).some((a) => a.code === 'charges_fixes_lourdes'));
  // La rémunération saisie « fixe » ne gonfle pas non plus les charges fixes du cash disponible.
  assert.deepEqual((e.chargesFixes ?? []).map((c) => c.id), ['loyer']);
});

test('charges fixes — sans aucune charge déclarée fixe, on garde l’estimation historique', () => {
  const e = fusionnerPrevisionnels(base(5600), [charge('carbu', 'Carburant', 280, 8)]);
  const cf = chargesFixesAnnuelles(e);
  assert.equal(cf.declarees, false);
  assert.equal(cf.montant, calculerPnl(e.pnl).annuel.chargesFixesTotales);
});

test('rémunération du dirigeant — plus comptée deux fois dans l’alerte et la capacité', () => {
  // CA 5 000/mois, charges fixes 1 000/mois, Zoé se verse 2 500/mois.
  const e = fusionnerPrevisionnels(base(5000, 2500), [
    charge('loyer', 'Loyer', 1000, 0, { estFixe: true, tauxTva: 0 }),
    charge('zoe', 'Salaire Zoé', 2500, 0, { estFixe: true, categorie: 'remunerationDirigeant' }),
  ]);
  const caf = calculerPnl(e.pnl).annuel.caf;
  assert.equal(caf, (5000 - 1000 - 2500) * 12); // 18 000 : la rému est déjà déduite
  assert.equal(capaciteRemunerationAnnuelle(e), caf + 2500 * 12);
  // Coût visé 2 500 × 1,45 × 12 = 43 500 ≤ 48 000 : finançable, pas d'alerte.
  assert.ok(!evaluerAlertes(e).some((a) => a.code === 'remuneration_insuffisante'));
  const cap = calculerCapaciteRemuneration(e, 2500, 0.45);
  assert.equal(cap.capaciteActuelleMensuelle, 4000);
  assert.equal(cap.dejaVerseMensuel, 2500);
  assert.equal(cap.lignes[0].financableMaintenant, true);
});

test('rémunération du dirigeant — l’alerte reste si l’activité ne suit pas', () => {
  const e = fusionnerPrevisionnels(base(3000, 2500), [
    charge('zoe', 'Salaire Zoé', 2500, 0, { estFixe: true, categorie: 'remunerationDirigeant' }),
  ]);
  // Capacité = 3 000 × 12 = 36 000 < 43 500 visés (charges comprises).
  assert.ok(evaluerAlertes(e).some((a) => a.code === 'remuneration_insuffisante'));
});

test('pas de TVA sur une rémunération, une cotisation ou un impôt (même si 20 % a été saisi)', () => {
  const e = fusionnerPrevisionnels(base(0), [
    charge('urssaf', 'URSSAF 10', 1866, 9, { categorie: 'impotsEtTaxes' }),
    charge('zoe', 'Salaire Zoé', 2500, 3, { categorie: 'remunerationDirigeant' }),
    charge('assu', 'Assurance', 100, 3),
  ]);
  assert.equal(e.cash[9].decaissements, 1866);
  assert.equal(e.cash[3].decaissements, 2500 + 120); // l'assurance garde sa TVA
  assert.equal(e.pnl[3].salairesEtCharges, 2500);
  assert.equal(e.pnl[3].dontRemunerationDirigeant, 2500);
});

test('URSSAF à l’IR — l’échéancier du paramétrage entre dans le résultat, pas une 2e fois en tréso', () => {
  const e = base(5600, 2500, profilIr());
  const avec = appliquerChargesSocialesExploitant(e, -1);
  for (let i = 0; i < 12; i++) {
    assert.equal(avec.pnl[i].salairesEtCharges, ECHEANCIER_URSSAF[i]);
    assert.equal(avec.pnl[i].dontChargesSocialesAuto ?? 0, ECHEANCIER_URSSAF[i]);
  }
  assert.deepEqual(avec.cash, e.cash, 'la trésorerie est inchangée (déjà prélevée par la fiscalité)');
  // Mois clôturés : le réalisé contient déjà les cotisations.
  const clot = appliquerChargesSocialesExploitant(e, 4);
  assert.equal(clot.pnl[4].salairesEtCharges, 0);
  assert.equal(clot.pnl[5].salairesEtCharges, 167);
  // À l'IS : rien ici, c'est appliquerCoutDirigeantIS qui s'en charge.
  const is = base(5600, 2500, { ...profilIr(), statutJuridique: 'SAS_SASU', regimeFiscal: 'REEL_IS' });
  assert.deepEqual(appliquerChargesSocialesExploitant(is, -1).pnl, is.pnl);
  const coutIs = appliquerCoutDirigeantIS(is, -1);
  assert.equal(coutIs.pnl[0].dontRemunerationDirigeant, 2500);
  assert.equal(coutIs.pnl[0].dontChargesSocialesAuto, 2500 * 0.45);
});

test('URSSAF à l’IR — les cotisations reprises sont réintégrées dans la capacité de rémunération', () => {
  const e = appliquerChargesSocialesExploitant(base(5600, 2500, profilIr()), -1);
  const total = ECHEANCIER_URSSAF.reduce((a, b) => a + b, 0);
  assert.equal(capaciteRemunerationAnnuelle(e), calculerPnl(e.pnl).annuel.caf + total);
});

test('saisies URSSAF manuelles — repérées pour éviter le double compte avec l’échéancier', () => {
  const trouvees = saisiesChargesSocialesManuelles([
    charge('1', 'URSSAF 02', 3233, 9, { categorie: 'impotsEtTaxes' }),
    charge('2', 'Cotisations sociales T3', 900, 8),
    charge('3', 'Assurance prévoyance', 70, 0, { estFixe: true }),
    { id: '4', type: 'facture_a_venir', libelle: 'Urssaf (remboursement)', montantHt: 50, tauxTva: 0, moisIndex: 1 },
  ]);
  assert.deepEqual(trouvees.map((m) => m.id), ['1', '2']);
});
