/**
 * Test de la capacité de rémunération (pilier 2), formule de Michaël (19/11/2026) :
 * (trésorerie prévue fin d'année + rémunération déjà saisie − seuil minimal de trésorerie) / 12,
 * charges sociales du supplément de rémunération comprises.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calculerCapaciteRemuneration, capaciteRemunerationTresorerie } from '../src/remuneration.ts';
import type { EntreesMoteur, LignePnlMensuelle } from '../src/types.ts';

function entrees(caMensuel: number, achatsMensuel: number, objectifRemu: number): EntreesMoteur {
  const pnl: LignePnlMensuelle[] = Array.from({ length: 12 }, () => ({
    caHt: caMensuel,
    achatsMarchandisesMp: achatsMensuel,
    autresAchatsChargesExternes: 0,
    salairesEtCharges: 0,
    impotsEtTaxes: 0,
    chargesFinancieres: 0,
    chargesExceptionnelles: 0,
    amortissements: 0,
  }));
  return {
    parametrage: {
      soldeInitialTresorerie: 0,
      objectifCaAnnuel: 0,
      objectifRemunerationMensuelle: objectifRemu,
      moisSecuriteTresorerie: 2,
      objectifTauxMarque: 0,
      seuilChargesFixesPctCa: 0.3,
      objectifResultatNetAnnuel: 0,
    },
    pnl,
    cash: Array.from({ length: 12 }, () => ({ encaissements: caMensuel, decaissements: achatsMensuel })),
  };
}

test('capacité — formule de Michaël : trésorerie fin d’année + déjà saisi − seuil, charges du supplément', () => {
  // Trésorerie fin d'année 72 000 ; seuil = 2 mois × 4 000 = 8 000 ; rien de déjà saisi.
  // Enveloppe 64 000 ; supplément chargé à 45 % (pas de profil fiscal) → 64 000 / 1,45 / 12 ≈ 3 678 €/mois.
  const d = capaciteRemunerationTresorerie(entrees(10000, 4000, 2000));
  assert.equal(d.soldeFinAnnee, 72000);
  assert.equal(d.seuilMinimal, 8000);
  assert.equal(d.enveloppe, 64000);
  assert.equal(d.mensuelle, Math.round(64000 / 1.45 / 12));
  const r = calculerCapaciteRemuneration(entrees(10000, 4000, 2000), 2000, 0.45);
  assert.equal(r.capaciteActuelleMensuelle, 3678);
  assert.equal(Math.round(r.tauxMarge * 100), 60);
  const l0 = r.lignes[0];
  assert.equal(l0.remuNetteMensuelle, 2000);
  assert.equal(l0.coutTotalMensuel, 2900);
  assert.equal(l0.financableMaintenant, true);
  assert.equal(l0.effortCaMensuel, 0);
});

test('capacité — effort de CA quand la rémunération visée dépasse la capacité', () => {
  const r = calculerCapaciteRemuneration(entrees(10000, 4000, 5000), 5000, 0.45);
  const l0 = r.lignes[0];
  // Manque 5 000 − 3 678 = 1 322 € nets, soit 1 917 € chargés, à couvrir par 60 % de marge.
  assert.equal(l0.financableMaintenant, false);
  assert.equal(l0.effortCaMensuel, Math.round(((5000 - 3678) * 1.45) / 0.6));
});

test('capacité — à l’IR, un supplément de rémunération ne crée pas de cotisations (calculées sur le bénéfice)', () => {
  const e = entrees(10000, 4000, 2000);
  e.profilFiscal = {
    statutJuridique: 'EI', regimeFiscal: 'REEL_IR',
    chargesSociales: { periodicite: 'mensuel' }, impot: { periodicite: 'annuel' },
    tva: { assujetti: false, periodicite: 'mensuel', taux: 0.2 },
  };
  const d = capaciteRemunerationTresorerie(e);
  assert.equal(d.tauxCharges, 0);
  assert.equal(d.apresFiscalite, true, 'trésorerie prise après échéances fiscales');
  assert.equal(d.mensuelle, Math.round(d.enveloppe / 12));
});
