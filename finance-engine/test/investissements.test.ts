/**
 * Module « Investissements » (19/11/2026) : plan d'amortissement linéaire 30/360, emprunt à
 * mensualités constantes, effets sur le résultat, la trésorerie et la TVA projetée.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planAmortissement, echeancierEmprunt, type DetailInvestissement } from '../src/investissements.ts';
import { fusionnerPrevisionnels, type MouvementPrevisionnel } from '../src/previsionnel.ts';
import { projeterFiscalite, type ProfilFiscal } from '../src/profil-fiscal.ts';
import type { EntreesMoteur } from '../src/types.ts';

const proche = (a: number, b: number, msg = '') => assert.ok(Math.abs(a - b) < 0.02, `${msg} ${a} ≠ ${b}`);
const somme = (t: number[]) => t.reduce((s, v) => s + v, 0);

const invest = (detail: Partial<DetailInvestissement>, montantHt = 18000, tauxTva = 20): MouvementPrevisionnel => ({
  id: 'inv',
  type: 'investissement',
  libelle: 'Véhicule utilitaire',
  montantHt,
  tauxTva,
  moisIndex: 2,
  investissement: { dateAchat: '2026-03-15', dateMiseEnService: '2026-03-15', dureeMois: 60, tvaRecuperable: true, ...detail },
});

function base(): EntreesMoteur {
  return {
    parametrage: {
      soldeInitialTresorerie: 0, objectifCaAnnuel: 0, objectifRemunerationMensuelle: 0, moisSecuriteTresorerie: 2,
      objectifTauxMarque: 0, seuilChargesFixesPctCa: 0.3, objectifResultatNetAnnuel: 0,
    },
    pnl: Array.from({ length: 12 }, () => ({
      caHt: 0, achatsMarchandisesMp: 0, autresAchatsChargesExternes: 0, salairesEtCharges: 0,
      impotsEtTaxes: 0, chargesFinancieres: 0, chargesExceptionnelles: 0, amortissements: 0,
    })),
    cash: Array.from({ length: 12 }, () => ({ encaissements: 0, decaissements: 0 })),
  };
}

test('plan linéaire 30/360 — 1er mois proratisé, puis dotation pleine, somme = base', () => {
  const p = planAmortissement(invest({}), 2026);
  assert.equal(p.base, 18000);
  proche(p.parMois[2], 160, 'mars : 300 × 16/30');
  for (let m = 3; m < 12; m++) proche(p.parMois[m], 300, `mois ${m}`);
  assert.equal(p.parMois[1], 0);
  proche(p.vncFin, 18000 - 160 - 2700);
  assert.equal(p.dateFin, '2031-03', 'reliquat sur le 61e mois');
  proche(somme(p.parAnnee.map((a) => a.dotation)), 18000, 'somme sur la vie');
  proche(p.parAnnee.at(-1)!.dotation, 300 + 300 + 140, '2031 : janvier, février, puis reliquat de mars (300 × 14/30)');
  assert.equal(p.parAnnee.at(-1)!.vnc, 0);
});

test('mise en service le 1er du mois : pas de reliquat, durée exacte', () => {
  const p = planAmortissement(invest({ dateMiseEnService: '2026-01-01', dureeMois: 36 }, 3600), 2026);
  for (let m = 0; m < 12; m++) proche(p.parMois[m], 100);
  assert.equal(p.dateFin, '2028-12');
});

test('TVA non récupérable : base amortissable TTC', () => {
  const p = planAmortissement(invest({ tvaRecuperable: false, dateMiseEnService: '2026-01-01' }), 2026);
  assert.equal(p.base, 21600);
  proche(p.parMois[0], 360);
});

test('achat d’une année précédente : dotations de l’exercice, fin d’amortissement en cours d’année', () => {
  const mv = invest({ dateAchat: '2024-07-01', dateMiseEnService: '2024-07-01', dureeMois: 24 }, 2400);
  const p = planAmortissement(mv, 2026);
  proche(p.anterieur, 600 + 1200, 'juil. 2024 → déc. 2025');
  for (let m = 0; m < 6; m++) proche(p.parMois[m], 100);
  for (let m = 6; m < 12; m++) assert.equal(p.parMois[m], 0, `mois ${m} : amorti`);
  assert.equal(p.vncFin, 0);
  // Fusion : dotations de l'exercice, aucune trésorerie (achat en 2024).
  const e = fusionnerPrevisionnels(base(), [{ ...mv, moisIndex: 0 }], -1, 2026);
  proche(e.pnl[0].amortissements, 100);
  assert.equal(somme(e.cash.map((c) => c.decaissements)), 0);
});

test('emprunt : mensualité constante, intérêts du 1er mois, capital restant dû', () => {
  const ech = echeancierEmprunt({ montant: 15000, tauxAnnuel: 4, dureeMois: 48, premiereEcheance: '2026-04-15' }, 2026);
  proche(ech.mensualite, 338.69);
  assert.equal(ech.parMois[2].echeance, 0, 'pas d’échéance en mars');
  proche(ech.parMois[3].interets, 50, 'avril : 15 000 × 4 % / 12');
  proche(ech.parMois[3].capital, 288.69);
  proche(ech.parMois[3].restant, 15000 - 288.69);
  assert.equal(ech.restantFin, ech.parMois[11].restant);
  assert.ok(ech.restantFin > 0 && ech.restantFin < 15000);
  assert.equal(ech.dateFin, '2030-03');
  const zero = echeancierEmprunt({ montant: 1200, tauxAnnuel: 0, dureeMois: 12, premiereEcheance: '2026-01-10' }, 2026);
  assert.equal(zero.mensualite, 100);
  assert.equal(zero.restantFin, 0);
  assert.equal(zero.totalInterets, 0);
});

test('fusion : achat TTC, déblocage, mensualités, intérêts, dotations, TVA déductible', () => {
  const mv = invest({ emprunt: { montant: 15000, tauxAnnuel: 4, dureeMois: 48, premiereEcheance: '2026-04-15' } });
  const e = fusionnerPrevisionnels(base(), [mv], -1, 2026);
  proche(e.cash[2].decaissements, 21600, 'achat TTC en mars');
  proche(e.cash[2].encaissements, 15000, 'déblocage de l’emprunt en mars');
  proche(e.cash[3].decaissements, 338.69, 'mensualité d’avril');
  proche(e.pnl[3].chargesFinancieres, 50, 'intérêts d’avril');
  proche(e.pnl[2].amortissements, 160);
  proche(e.pnl[2].tvaDeductibleInvestissements ?? 0, 3600);
  assert.ok((e.chargesFixes ?? []).some((c) => c.id === 'inv-emprunt' && Math.abs(c.montant - 338.69) < 0.02 && c.origine === 'saisie'));
  // TVA projetée : la TVA de l'achat vient en déduction le mois de l'achat.
  const profil: ProfilFiscal = {
    statutJuridique: 'EI', regimeFiscal: 'REEL_IR',
    chargesSociales: { periodicite: 'mensuel' }, impot: { periodicite: 'annuel' },
    tva: { assujetti: true, periodicite: 'mensuel', taux: 0.2 },
  };
  e.pnl[2].caHt = 30000;
  proche(projeterFiscalite(e, profil).parMois[2].tva, 6000 - 3600);
});

test('fusion : mois clôturés ignorés, ancien investissement sans détail inchangé', () => {
  const mv = invest({ emprunt: { montant: 15000, tauxAnnuel: 4, dureeMois: 48, premiereEcheance: '2026-04-15' } });
  const clot = fusionnerPrevisionnels(base(), [mv], 5, 2026);
  assert.equal(clot.cash[2].decaissements, 0, 'achat en mars, mois clôturé');
  assert.equal(clot.pnl[3].chargesFinancieres, 0);
  proche(clot.pnl[6].amortissements, 300);
  assert.ok(clot.pnl[6].chargesFinancieres > 0);
  const ancien: MouvementPrevisionnel = { id: 'old', type: 'investissement', libelle: 'Machine', montantHt: 1000, tauxTva: 20, moisIndex: 4 };
  const e = fusionnerPrevisionnels(base(), [ancien], -1, 2026);
  assert.equal(e.cash[4].decaissements, 1200);
  assert.equal(somme(e.pnl.map((m) => m.amortissements)), 0);
});
