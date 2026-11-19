/**
 * Corrections issues de la revue complète du moteur (19/11/2026) : trésorerie, fiscalité, IS,
 * alertes, investissements, scénarios.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calculerCashDisponible } from '../src/cash-disponible.ts';
import { projeterFiscalite, tresorerieApresFiscalite, type ProfilFiscal } from '../src/profil-fiscal.ts';
import { fusionnerPrevisionnels, appliquerCoutDirigeantIS, type MouvementPrevisionnel } from '../src/previsionnel.ts';
import { capaciteRemunerationTresorerie } from '../src/remuneration.ts';
import { calculerEcheancierUrssaf } from '../src/urssaf.ts';
import { evaluerAlertes } from '../src/alerts.ts';
import { appliquerScenario } from '../src/scenarios.ts';
import { planAmortissement, echeancierEmprunt } from '../src/investissements.ts';
import { calculerDetailTresorerie } from '../src/detail-tresorerie.ts';
import type { EntreesMoteur, LignePnlMensuelle } from '../src/types.ts';

const proche = (a: number, b: number, msg?: string, tol = 0.02) => assert.ok(Math.abs(a - b) < tol, `${msg ?? ''} ${a} ≠ ${b}`);

function entrees(ca = 0, dec = 0, profil?: ProfilFiscal, extra: Partial<EntreesMoteur['parametrage']> = {}): EntreesMoteur {
  const pnl: LignePnlMensuelle[] = Array.from({ length: 12 }, () => ({
    caHt: ca, achatsMarchandisesMp: 0, autresAchatsChargesExternes: 0, salairesEtCharges: 0,
    impotsEtTaxes: 0, chargesFinancieres: 0, chargesExceptionnelles: 0, amortissements: 0,
  }));
  return {
    parametrage: {
      soldeInitialTresorerie: 10000, objectifCaAnnuel: 0, objectifRemunerationMensuelle: 0, moisSecuriteTresorerie: 0,
      objectifTauxMarque: 0, seuilChargesFixesPctCa: 0.3, objectifResultatNetAnnuel: 0, ...extra,
    },
    pnl,
    cash: Array.from({ length: 12 }, () => ({ encaissements: ca, decaissements: dec })),
    profilFiscal: profil,
  };
}

const profilIs = (taux = 0.45): ProfilFiscal => ({
  statutJuridique: 'SAS_SASU', regimeFiscal: 'REEL_IS',
  chargesSociales: { periodicite: 'mensuel', tauxTnsSurRemuneration: taux },
  impot: { periodicite: 'mensuel', echeancierManuel: Array(12).fill(0) },
  tva: { assujetti: false, periodicite: 'mensuel', taux: 0.2 },
});
const profilIr = (ech: number[], periodicite: 'mensuel' | 'trimestriel' = 'mensuel'): ProfilFiscal => ({
  statutJuridique: 'EI', regimeFiscal: 'REEL_IR',
  chargesSociales: { periodicite, echeancierManuel: ech },
  impot: { periodicite: 'mensuel', echeancierManuel: Array(12).fill(0) },
  tva: { assujetti: false, periodicite: 'mensuel', taux: 0.2 },
});

test('IS — la rémunération objectif sort de la trésorerie, sans doublon avec une saisie', () => {
  const e = appliquerCoutDirigeantIS(entrees(0, 0, profilIs(), { objectifRemunerationMensuelle: 3000 }));
  assert.equal(e.cash[0].decaissements, 3000);
  assert.equal(e.cash[0].dontRemunerationDirigeant, 3000);
  const saisie: MouvementPrevisionnel = { id: 'r', type: 'charge_prevue', libelle: 'Salaire', montantHt: 3000, tauxTva: 0, moisIndex: 0, estFixe: true, categorie: 'remunerationDirigeant' };
  const b = entrees(0, 0, profilIs(), { objectifRemunerationMensuelle: 3000 });
  const e2 = appliquerCoutDirigeantIS(fusionnerPrevisionnels(b, [saisie]));
  assert.equal(e2.pnl[0].dontRemunerationDirigeant, 3000, 'pas 6 000');
  proche(e2.pnl[0].salairesEtCharges, 3000 + 1350);
  assert.equal(e2.cash[0].decaissements, 3000, 'versée une seule fois');
});

test('IS — la capacité de rémunération ne monte plus avec l’objectif saisi', () => {
  const cap = (objectif: number) => capaciteRemunerationTresorerie(appliquerCoutDirigeantIS(entrees(0, 0, profilIs(), { objectifRemunerationMensuelle: objectif, soldeInitialTresorerie: 10000 }))).mensuelle;
  const sans = cap(0);
  // Seul écart : les cotisations de décembre, payées en janvier suivant (objectif × t / (1 + t) / 12).
  // Avant correction : 575 € sans objectif, 4 868 € avec un objectif de 6 000 €.
  for (const objectif of [1000, 3000, 6000]) proche(cap(objectif) - sans, (objectif * 0.45) / 1.45 / 12, `objectif ${objectif}`, 1.5);
});

test('cash disponible — l’URSSAF déjà prélevée est déduite du solde ; rien de compté deux fois avec une clôture', () => {
  const ech = [0, 3000, 0, 0, 3000, 0, 0, 3000, 0, 0, 3000, 0];
  const e = entrees(5000, 1000, profilIr(ech), { soldeInitialTresorerie: 0 });
  const nov = calculerCashDisponible(e, 10);
  const tf = tresorerieApresFiscalite(e)!;
  assert.equal(nov.soldeBancaire, Math.round(tf.parMois[10].soldeApres), 'même solde que « après fiscalité »');
  assert.equal(nov.soldeBancaire, 11 * 4000 - 12000);
  // Vue en avril, clôture fin septembre : les mois réalisés mai-septembre comptent leurs sorties réelles seulement.
  const avril = calculerCashDisponible(e, 3, undefined, 8);
  const urssaf = avril.deductions.find((d) => d.libelle.startsWith('URSSAF'))?.montant ?? 0;
  assert.equal(urssaf, 3000, 'seule l’URSSAF de novembre (mois projeté) est projetée');
  assert.equal(avril.deductions.find((d) => d.libelle === 'Charges à venir')?.montant, 8 * 1000);
});

test('cash disponible — une rémunération saisie compte même sans objectif', () => {
  const remu: MouvementPrevisionnel = { id: 'r', type: 'charge_prevue', libelle: 'Prélèvement', montantHt: 2500, tauxTva: 0, moisIndex: 0, estFixe: true, categorie: 'remunerationDirigeant' };
  const e = fusionnerPrevisionnels(entrees(0, 0, undefined, { soldeInitialTresorerie: 30000 }), [remu]);
  const cd = calculerCashDisponible(e, 5);
  assert.equal(cd.deductions.find((d) => d.libelle === 'Rémunération à venir')?.montant, 6 * 2500);
});

test('TVA trimestrielle — un crédit d’un mois s’impute sur la même déclaration', () => {
  const profil: ProfilFiscal = { ...profilIs(), tva: { assujetti: true, periodicite: 'trimestriel', taux: 0.2 } };
  const e = entrees(5000, 0, profil);
  e.pnl[1].tvaDeductibleInvestissements = 2400; // machine de 12 000 HT en février
  const tva = projeterFiscalite(e, profil).parMois.map((m) => m.tva);
  assert.equal(tva[2], 600, '3 × 1 000 − 2 400');
});

test('URSSAF — un échéancier saisi n’est pas déplacé par la périodicité', () => {
  const ech = [0, 3000, 0, 0, 3000, 0, 0, 3000, 0, 0, 3000, 0];
  const profil = profilIr(ech, 'trimestriel');
  assert.deepEqual(projeterFiscalite(entrees(5000, 0, profil), profil).parMois.map((m) => m.urssaf), ech);
  // Échéancier incomplet en base : complété par des zéros, sans planter.
  const court = profilIr([0, 1000]);
  assert.equal(projeterFiscalite(entrees(0, 0, court), court).parMois[11].urssaf, 0);
});

test('solde initial en cours d’année — pas de fiscalité avant le démarrage du dossier', () => {
  const profil: ProfilFiscal = { ...profilIs(), impot: { periodicite: 'mensuel', echeancierManuel: [0, 0, 2000, 0, 0, 2000, 0, 0, 0, 0, 0, 0] } };
  const e = entrees(0, 0, profil, { soldeInitialTresorerie: 20000, dateSoldeInitial: '2026-07-01' });
  assert.equal(tresorerieApresFiscalite(e)?.soldeFinApres ?? 20000, 20000);
});

test('alertes — le cash disponible est celui du mois affiché', () => {
  const e = entrees(0, 2000, undefined, { soldeInitialTresorerie: 20000 });
  const janvier = evaluerAlertes(e, -1, 0).some((a) => a.code.includes('cash'));
  const decembre = evaluerAlertes(e, -1, 11).some((a) => a.code.includes('cash'));
  assert.notEqual(janvier, decembre, 'le résultat dépend du mois passé, pas de la date du jour');
});

test('scénario — le réalisé ne bouge pas, et seuls les encaissements clients varient', () => {
  const e = entrees(10000, 0);
  e.cash[10].encaissements += 50000; // emprunt débloqué
  const res = appliquerScenario(e, { variationPrixPct: 0.1, moisClotureIndex: 9 });
  assert.equal(res.parMois[9].caHt, 10000, 'octobre clôturé inchangé');
  assert.equal(res.parMois[10].caHt, 11000);
  proche(res.ecart.soldeFinAnnee, 2 * 1000 * 1.2, 'pas de variation sur l’emprunt');
});

test('investissement — bien et emprunt d’un exercice futur : rien en cours', () => {
  const mv: MouvementPrevisionnel = {
    id: 'i', type: 'investissement', libelle: 'Machine', montantHt: 12000, tauxTva: 20, moisIndex: 0,
    investissement: { dateAchat: '2027-03-01', dateMiseEnService: '2027-03-01', dureeMois: 60, emprunt: { montant: 10000, tauxAnnuel: 4, dureeMois: 48, premiereEcheance: '2027-04-01' } },
  };
  assert.equal(planAmortissement(mv, 2026).vncFin, 0);
  assert.equal(echeancierEmprunt(mv.investissement!.emprunt!, 2026, '2027-03-01').restantFin, 0);
  assert.equal(echeancierEmprunt(mv.investissement!.emprunt!, 2027, '2027-03-01').restantDebut, 0, 'débloqué en cours d’année');
});

test('investissement sans détail — la TVA de l’achat est déduite', () => {
  const profil: ProfilFiscal = { ...profilIs(), tva: { assujetti: true, periodicite: 'mensuel', taux: 0.2 } };
  const pc: MouvementPrevisionnel = { id: 'pc', type: 'investissement', libelle: 'PC', montantHt: 2000, tauxTva: 20, moisIndex: 3 };
  const e = fusionnerPrevisionnels(entrees(5000, 0, profil), [pc]);
  assert.equal(projeterFiscalite(e, profil).parMois[3].tva, 600);
});

test('URSSAF IS — pas de régularisation fictive sur un calcul au taux, même avec une clôture', () => {
  const e = appliquerCoutDirigeantIS(entrees(0, 0, profilIs(), { objectifRemunerationMensuelle: 3000 }), 8);
  assert.equal(calculerEcheancierUrssaf(e, 11, 8)!.regularisation, undefined);
});

test('plan détaillé — à l’IS, la rémunération objectif a sa ligne et le total reste juste', () => {
  const base = entrees(0, 0, profilIs(), { objectifRemunerationMensuelle: 3000 });
  const e = appliquerCoutDirigeantIS(base);
  const d = calculerDetailTresorerie(base, [], e);
  const somme = d.decaissements.groupes.reduce((acc, g) => acc.map((v, i) => v + g.valeurs[i]), Array(12).fill(0));
  assert.deepEqual(somme, d.decaissements.total);
  assert.ok(d.decaissements.groupes.some((g) => g.libelle === 'Rémunération du dirigeant'));
});

test('IR et micro — la rémunération de l’exploitant sort de la trésorerie, pas du résultat', () => {
  const remu: MouvementPrevisionnel = { id: 'r', type: 'charge_prevue', libelle: 'Prélèvement', montantHt: 2500, tauxTva: 0, moisIndex: 0, estFixe: true, categorie: 'remunerationDirigeant' };
  const ir = fusionnerPrevisionnels(entrees(5000, 0, profilIr(Array(12).fill(0))), [remu]);
  assert.equal(ir.pnl[0].salairesEtCharges, 0, 'pas une charge à l’IR');
  assert.equal(ir.cash[0].decaissements, 2500, 'mais bien un décaissement');
  assert.equal(ir.cash[0].dontRemunerationDirigeant, 2500);
  const is = fusionnerPrevisionnels(entrees(5000, 0, profilIs()), [remu]);
  assert.equal(is.pnl[0].salairesEtCharges, 2500, 'à l’IS, c’est un salaire');
});

test('TVA sur les encaissements — due au mois du paiement, pas de la facture', () => {
  const facture: MouvementPrevisionnel = { id: 'f', type: 'facture_a_venir', libelle: 'Mission', montantHt: 10000, tauxTva: 20, moisIndex: 2, moisEncaissement: 4 };
  const achat: MouvementPrevisionnel = { id: 'a', type: 'charge_prevue', libelle: 'Logiciel', montantHt: 1000, tauxTva: 20, moisIndex: 2, delaiPaiementJours: 30 };
  const tvaParMois = (exigibilite: 'debits' | 'encaissements') => {
    const profil: ProfilFiscal = { ...profilIs(), tva: { assujetti: true, periodicite: 'mensuel', taux: 0.2, exigibilite } };
    return projeterFiscalite(fusionnerPrevisionnels(entrees(0, 0, profil), [facture, achat]), profil).parMois.map((m) => m.tva);
  };
  const debits = tvaParMois('debits');
  assert.equal(debits[2], 1800, 'débits : 2 000 collectés − 200 déductibles en mars');
  const enc = tvaParMois('encaissements');
  assert.equal(enc[2], 0);
  assert.equal(enc[3], 0, 'crédit de 200 en avril (achat payé), non reporté');
  assert.equal(enc[4], 2000, 'TVA collectée en mai, au paiement du client');
});
