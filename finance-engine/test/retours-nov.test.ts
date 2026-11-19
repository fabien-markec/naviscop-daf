/**
 * Retours de Michaël du 18/11/2026, lot 1 (bugs de calcul), sur un dossier type « Zoé » :
 * EI au réel IR, CA saisi au réel mois par mois, charges fixes et rémunération saisies à la main.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { moisEnCoursExercice, calculerTresorerie } from '../src/cashflow.ts';
import { calculerCashDisponible } from '../src/cash-disponible.ts';
import { calculerEcheancierUrssaf } from '../src/urssaf.ts';
import { calculerKpis } from '../src/kpi.ts';
import { chargesFixesAnnuelles, calculerPnl } from '../src/pnl.ts';
import { evaluerAlertes, evaluerObjectifsAtteints } from '../src/alerts.ts';
import { capaciteRemunerationAnnuelle, calculerCapaciteRemuneration } from '../src/remuneration.ts';
import {
  fusionnerPrevisionnels,
  appliquerChargesSocialesExploitant,
  cotisationsSurBeneficeCumule,
  appliquerCoutDirigeantIS,
  saisiesChargesSocialesManuelles,
  montantSaisieMois,
  saisieIgnoreeParCloture,
  tauxCotisationsSurBenefice,
  profilAvecTauxSurBenefice,
  type MouvementPrevisionnel,
} from '../src/previsionnel.ts';
import { projeterFiscalite, type ProfilFiscal } from '../src/profil-fiscal.ts';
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
  // Formule de Michaël : trésorerie fin d'année 12 561 + 12 × 1 500 = 30 561 ; + 30 000 déjà saisis ;
  // − seuil 2 × 3 500 = 7 000 → enveloppe 53 561 ; 30 000 + 23 561 / 1,45 = 46 249 → 3 854 €/mois.
  assert.ok(!evaluerAlertes(e).some((a) => a.code === 'remuneration_insuffisante'));
  const cap = calculerCapaciteRemuneration(e, 2500, 0.45);
  assert.equal(cap.capaciteActuelleMensuelle, 3854);
  assert.equal(cap.dejaVerseMensuel, 2500);
  assert.equal(cap.lignes[0].financableMaintenant, true);
});

test('rémunération du dirigeant — l’alerte reste si l’activité ne suit pas', () => {
  const e = fusionnerPrevisionnels(base(1500, 2500), [
    charge('zoe', 'Salaire Zoé', 2500, 0, { estFixe: true, categorie: 'remunerationDirigeant' }),
  ]);
  // Trésorerie fin d'année 12 561 − 12 × 1 000 = 561 ; + 30 000 − seuil 5 000 = 25 561 ;
  // 30 000 − 4 439 / 1,45 = 26 939 → 2 245 €/mois < 2 500 visés.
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

const TAUX_BENEFICE = 0.45 / 1.45; // taux TNS 45 % sur la rémunération nette ≈ 31 % du bénéfice
const proche = (a: number, b: number, msg?: string) => assert.ok(Math.abs(a - b) < 0.02, `${msg ?? ''} ${a} ≠ ${b}`);

test('URSSAF à l’IR — le résultat reprend l’échéancier des appels, pas une 2e fois en tréso', () => {
  const e = base(5600, 2500, profilIr());
  const avec = appliquerChargesSocialesExploitant(e, -1);
  for (let i = 0; i < 12; i++) {
    assert.equal(avec.pnl[i].salairesEtCharges, ECHEANCIER_URSSAF[i], `mois ${i}`);
    assert.equal(avec.pnl[i].dontChargesSocialesAuto ?? 0, ECHEANCIER_URSSAF[i]);
  }
  assert.deepEqual(avec.cash, e.cash, 'la trésorerie est inchangée (échéancier prélevé par la fiscalité)');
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

test('estimation sur le bénéfice cumulé — rémunération et appels réintégrés au bénéfice', () => {
  // CA 5 000/mois, loyer 1 000, Zoé se verse 2 500 : bénéfice avant cotisations = 4 000/mois.
  const e = fusionnerPrevisionnels(base(5000, 2500, profilIr()), [
    charge('loyer', 'Loyer', 1000, 0, { estFixe: true, tauxTva: 0 }),
    charge('zoe', 'Salaire Zoé', 2500, 0, { estFixe: true, categorie: 'remunerationDirigeant' }),
  ]);
  proche(cotisationsSurBeneficeCumule(e)[0], 4000 * TAUX_BENEFICE);
  // Même estimation une fois les appels repris au résultat (ils sont réintégrés au bénéfice).
  const avec = appliquerChargesSocialesExploitant(e, -1);
  proche(cotisationsSurBeneficeCumule(avec).reduce((a, b) => a + b, 0), 48000 * TAUX_BENEFICE, 'année');
});

test('estimation sur le bénéfice cumulé — un mois en perte fait baisser l’estimation, jamais sous zéro', () => {
  const e = base(0, 0, profilIr());
  const ca = [6000, 6000, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  e.pnl = e.pnl.map((m, i) => ({ ...m, caHt: ca[i], autresAchatsChargesExternes: 2000 }));
  const cot = cotisationsSurBeneficeCumule(e);
  proche(cot[0], 4000 * TAUX_BENEFICE, 'janvier : bénéfice 4 000');
  proche(cot[2], -2000 * TAUX_BENEFICE, 'mars en perte : reprise');
  proche(cot.slice(0, 6).reduce((a, b) => a + b, 0), 0, 'à fin juin, bénéfice cumulé nul');
  for (let i = 6; i < 12; i++) assert.equal(cot[i], 0, `mois ${i} : bénéfice cumulé négatif`);
});

test('URSSAF à l’IR — les appels repris sont réintégrés dans la capacité de rémunération (CAF)', () => {
  const e = appliquerChargesSocialesExploitant(base(5600, 2500, profilIr()), -1);
  const total = e.pnl.reduce((a, m) => a + (m.dontChargesSocialesAuto ?? 0), 0);
  assert.equal(total, ECHEANCIER_URSSAF.reduce((a, b) => a + b, 0));
  assert.equal(capaciteRemunerationAnnuelle(e), calculerPnl(e.pnl).annuel.caf + total);
});

test('URSSAF en micro — toujours le taux micro sur le CA du mois', () => {
  const micro: ProfilFiscal = { ...profilIr(), regimeFiscal: 'MICRO', chargesSociales: { periodicite: 'mensuel', tauxMicroSocial: 0.246 } };
  const avec = appliquerChargesSocialesExploitant(base(5000, 0, micro), -1);
  proche(avec.pnl[3].dontChargesSocialesAuto ?? 0, 5000 * 0.246);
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

test('charge saisie — un montant propre à un mois remplace le montant de base ce mois-là seulement', () => {
  const montantsMois: (number | null)[] = Array(12).fill(null);
  montantsMois[10] = 80; // la prévoyance passe à 80 € en novembre
  montantsMois[11] = 0; // et elle est résiliée en décembre
  const prevoyance = charge('prev', 'Assurance prévoyance', 70, 0, { estFixe: true, montantsMois });
  assert.equal(montantSaisieMois(prevoyance, 3), 70);
  assert.equal(montantSaisieMois(prevoyance, 10), 80);
  assert.equal(montantSaisieMois(prevoyance, 11), 0);
  const e = fusionnerPrevisionnels(base(0), [prevoyance]);
  assert.equal(e.pnl[9].autresAchatsChargesExternes, 70);
  assert.equal(e.pnl[10].autresAchatsChargesExternes, 80);
  assert.equal(e.pnl[11].autresAchatsChargesExternes, 0);
  assert.equal(e.pnl[10].dontChargesFixes, 80, 'reste une charge fixe');
  proche(e.cash[10].decaissements, 96, 'décaissement TTC du mois modifié');
  assert.equal(e.cash[11].decaissements, 0);
  assert.equal(calculerPnl(e.pnl).annuel.ebe, -(70 * 10 + 80));
});

test('charge saisie — ponctuelle : un montant ajouté sur un autre mois s’ajoute, le mois de base reste', () => {
  const montantsMois: (number | null)[] = Array(12).fill(null);
  montantsMois[7] = 50;
  const e = fusionnerPrevisionnels(base(0), [charge('draps', 'Draps d’examen', 175, 5, { tauxTva: 0, montantsMois })]);
  assert.equal(e.pnl[5].autresAchatsChargesExternes, 175);
  assert.equal(e.pnl[7].autresAchatsChargesExternes, 50);
  assert.equal(e.pnl[6].autresAchatsChargesExternes, 0);
});

test('produit saisi mois par mois — CA et encaissement de chaque mois, même délai d’encaissement', () => {
  const montantsMois: (number | null)[] = Array(12).fill(null);
  montantsMois[2] = 1000;
  montantsMois[3] = 1500;
  const e = fusionnerPrevisionnels(base(0), [
    { id: 'p', type: 'facture_a_venir', libelle: 'Séances de groupe', montantHt: 0, tauxTva: 20, moisIndex: 0, moisEncaissement: 1, montantsMois },
  ]);
  assert.equal(e.pnl[2].caHt, 1000);
  assert.equal(e.pnl[3].caHt, 1500);
  assert.equal(e.pnl[0].caHt, 0);
  proche(e.cash[3].encaissements, 1200, 'mars encaissé en avril (délai d’un mois), TTC');
  proche(e.cash[4].encaissements, 1800);
});

test('ligne libre — charge exceptionnelle saisie mois par mois', () => {
  const montantsMois: (number | null)[] = Array(12).fill(null);
  montantsMois[6] = 400;
  const e = fusionnerPrevisionnels(base(0), [charge('amende', 'Pénalité', 0, 0, { tauxTva: 0, categorie: 'chargesExceptionnelles', montantsMois })]);
  assert.equal(e.pnl[6].chargesExceptionnelles, 400);
  assert.equal(e.cash[6].decaissements, 400);
  assert.equal(e.pnl[5].chargesExceptionnelles, 0);
});

test('dotation aux amortissements saisie — dans le résultat, jamais en trésorerie', () => {
  const e = fusionnerPrevisionnels(base(0), [
    charge('amort', 'Amortissement véhicule', 300, 0, { tauxTva: 20, categorie: 'amortissements', estFixe: true }),
  ]);
  for (let i = 0; i < 12; i++) {
    assert.equal(e.pnl[i].amortissements, 300);
    assert.equal(e.cash[i].decaissements, 0, `mois ${i} : pas de sortie d'argent`);
  }
  assert.ok(!(e.chargesFixes ?? []).some((c) => c.id === 'amort'), 'pas dans les charges fixes à payer (cash disponible)');
  assert.equal(calculerPnl(e.pnl).annuel.resultatNet, -3600);
});

test('alerte — CA prévu de fin d’année sous l’objectif (79 % chez Zoé)', () => {
  const e = base(5600); // 67 200 € sur l'année, objectif 85 000 €
  const a = evaluerAlertes(e).find((x) => x.code === 'ca_sous_objectif');
  assert.ok(a, 'alerte présente');
  assert.equal(a!.niveau, 'orange');
  assert.match(a!.message, /79 %/);
  assert.match(a!.message, /17\s800 €/);
  const atteint = base(7200); // 86 400 € : objectif atteint
  assert.ok(!evaluerAlertes(atteint).some((x) => x.code === 'ca_sous_objectif'));
  const sansObjectif = base(5600);
  sansObjectif.parametrage.objectifCaAnnuel = 0;
  assert.ok(!evaluerAlertes(sansObjectif).some((x) => x.code === 'ca_sous_objectif'));
});

test('taux de cotisations sur le bénéfice — modifiable, prioritaire, taux TNS aligné', () => {
  assert.ok(Math.abs(tauxCotisationsSurBenefice(profilIr()) - 0.45 / 1.45) < 1e-9, 'défaut : 45 % de la rémunération nette ≈ 31 %');
  const p = profilAvecTauxSurBenefice(profilIr(), 0.38);
  assert.equal(tauxCotisationsSurBenefice(p), 0.38);
  const t = p.chargesSociales.tauxTnsSurRemuneration!;
  assert.ok(Math.abs(t / (1 + t) - 0.38) < 1e-3, 'taux TNS cohérent avec 38 % du bénéfice');
  proche(cotisationsSurBeneficeCumule(base(5600, 0, p))[0], 5600 * 0.38, 'estimation = 38 % du bénéfice');
});

test('objectifs atteints — pendant positif des alertes, avec chiffres et « de justesse »', () => {
  // Zoé : charges fixes 1 671 €/mois sur 67 200 € de CA = 29,8 % (seuil 30 %) → atteint de justesse.
  const e = fusionnerPrevisionnels(base(5600, 0), [charge('fixes', 'Charges fixes', 1671.31, 0, { estFixe: true, tauxTva: 0 })]);
  const ok = evaluerObjectifsAtteints(e);
  const cf = ok.find((o) => o.code === 'charges_fixes_maitrisees');
  assert.ok(cf, 'charges fixes maîtrisées');
  assert.equal(cf!.deJustesse, true);
  assert.match(cf!.message, /29,8 %/);
  assert.ok(!ok.some((o) => o.code === 'ca_atteint'), 'CA à 79 % : pas atteint');
  assert.ok(!evaluerAlertes(e).some((a) => a.code === 'charges_fixes_lourdes'), 'pas d’alerte en même temps');
  // CA au-dessus de l'objectif.
  const fort = base(7200);
  assert.ok(evaluerObjectifsAtteints(fort).some((o) => o.code === 'ca_atteint'));
  // Objectif non renseigné : rien.
  fort.parametrage.objectifCaAnnuel = 0;
  assert.ok(!evaluerObjectifsAtteints(fort).some((o) => o.code === 'ca_atteint'));
});

test('cash disponible — analyse : matelas, encaissements à venir, impôt non saisi, régularisation URSSAF', () => {
  // Type Zoé : IR, CA saisi jusqu'en septembre seulement, échéancier URSSAF, pas d'impôt saisi.
  const e = appliquerChargesSocialesExploitant(base(0, 0, profilIr()), -1);
  e.pnl = e.pnl.map((m, i) => ({ ...m, caHt: i < 9 ? 7000 : 0 }));
  e.cash = e.cash.map((c, i) => ({ encaissements: i < 9 ? 7000 : 0, decaissements: 2000 }));
  const avec = appliquerChargesSocialesExploitant({ ...e, pnl: e.pnl.map((m) => ({ ...m, salairesEtCharges: 0, dontChargesSocialesAuto: 0 })) }, -1);
  const cd = calculerCashDisponible(avec, 10);
  const a = cd.analyse;
  assert.equal(a.moisSecurite, 2);
  assert.equal(a.matelas, Math.round(2 * calculerTresorerie(avec.parametrage.soldeInitialTresorerie, avec.cash).decaissementMensuelMoyen));
  assert.equal(a.mobilisable, cd.cashDisponible - a.matelas);
  assert.equal(a.encaissementsAVenir, 0);
  assert.ok(a.points.some((x) => x.ton === 'attention' && /Aucun encaissement/.test(x.texte)), 'pas de recettes saisies d’ici décembre');
  assert.ok(a.points.some((x) => /impôt sur le revenu/.test(x.texte)), 'impôt IR non saisi signalé');
  // Cotisations sur 63 000 € de bénéfice à 31 % ≈ 19 552 € > 17 662 € d'acomptes → complément à prévoir.
  assert.ok(a.regularisationUrssaf! > 0);
  assert.ok(a.points.some((x) => /régularisation l'an prochain/.test(x.texte)));
});

test('TVA — taux devinés à la saisie (catégorie, libellé, assujettissement)', async () => {
  const { devinerTva } = await import('../src/tva.ts');
  const assujetti = { ...profilIr(), tva: { assujetti: true, periodicite: 'mensuel' as const, taux: 0.2 } };
  const t = (libelle: string, nature: 'produit' | 'charge', categorie?: Parameters<typeof devinerTva>[0]['categorie']) =>
    devinerTva({ libelle, nature, categorie, profil: assujetti }).taux;
  assert.equal(t('Assurance RCP', 'charge'), 0);
  assert.equal(t('Frais bancaires', 'charge'), 0);
  assert.equal(t('Loyer bureau', 'charge'), 0);
  assert.equal(t('Loyer voiture', 'charge'), 20);
  assert.equal(t('Carburant', 'charge'), 20);
  assert.equal(t('Abonnement Doctolib', 'charge'), 20);
  assert.equal(t('Billet de train', 'charge'), 10);
  assert.equal(t('Eau', 'charge'), 5.5);
  assert.equal(t('Salaire assistante', 'charge', 'salairesEtCharges'), 0);
  assert.equal(t('Séance de groupe', 'produit'), 20);
  assert.equal(devinerTva({ libelle: 'Carburant', nature: 'charge', profil: profilIr() }).taux, 0, 'Zoé non assujettie');
});

test('TVA — dossier non assujetti : charge au coût TTC, produit sans TVA encaissée', () => {
  const e = fusionnerPrevisionnels(base(0, 0, profilIr()), [
    charge('carbu', 'Carburant', 100, 3, { tauxTva: 20 }),
    { id: 'p', type: 'facture_a_venir', libelle: 'Séances', montantHt: 1000, tauxTva: 20, moisIndex: 4 },
  ]);
  assert.equal(e.pnl[3].autresAchatsChargesExternes, 120, 'TVA non récupérable : coût TTC');
  assert.equal(e.cash[3].decaissements, 120);
  assert.equal(e.cash[4].encaissements, 1000, 'pas de TVA facturée');
  // Dossier assujetti : HT au résultat, TTC en trésorerie.
  const a = fusionnerPrevisionnels(base(0, 0, { ...profilIr(), tva: { assujetti: true, periodicite: 'mensuel', taux: 0.2 } }), [
    charge('carbu', 'Carburant', 100, 3, { tauxTva: 20 }),
  ]);
  assert.equal(a.pnl[3].autresAchatsChargesExternes, 100);
  assert.equal(a.cash[3].decaissements, 120);
});

test('échéancier URSSAF — appels, déjà prélevé, cotisations estimées, régularisation', async () => {
  const { calculerEcheancierUrssaf } = await import('../src/urssaf.ts');
  // Type Zoé : IR, échéancier saisi, bénéfice de 5 600 €/mois → cotisations ≈ 31 % (1 738 €/mois).
  const e = appliquerChargesSocialesExploitant(base(5600, 0, profilIr()), -1);
  const ech = calculerEcheancierUrssaf(e, 10)!;
  assert.equal(ech.origineAppels, 'echeancier');
  assert.equal(ech.jourPrelevement, 5);
  assert.equal(ech.totalAppele, ECHEANCIER_URSSAF.reduce((a, b) => a + b, 0)); // 17 662
  assert.equal(ech.resteAPrelever, 1866, 'seul décembre reste à prélever fin novembre');
  assert.equal(ech.lignes[10].preleve, true);
  assert.equal(ech.lignes[11].preleve, false);
  proche(ech.cotisationsEstimees, 5600 * 12 * TAUX_BENEFICE);
  proche(ech.regularisation!, 5600 * 12 * TAUX_BENEFICE - 17662, 'complément l’an prochain');
  assert.ok(ech.regularisation! > 0);
  assert.equal(calculerEcheancierUrssaf({ ...e, profilFiscal: undefined }), null);
});

test('plan de trésorerie détaillé — les lignes par saisie redonnent exactement la trésorerie du plan', async () => {
  const { calculerDetailTresorerie } = await import('../src/detail-tresorerie.ts');
  const b = base(0, 0, profilIr());
  b.cash = b.cash.map((c, i) => ({ encaissements: i === 0 ? 500 : 0, decaissements: 0 })); // un réalisé importé
  const mvts: MouvementPrevisionnel[] = [
    { id: 'p1', type: 'facture_a_venir', libelle: 'Séances', montantHt: 7000, tauxTva: 0, moisIndex: 2, moisEncaissement: 3 },
    charge('loyer', 'Loyer bureau', 870, 0, { estFixe: true, tauxTva: 0 }),
    charge('zoe', 'Salaire Zoé', 2500, 1, { categorie: 'remunerationDirigeant' }),
    { id: 'b1', type: 'mouvement_bancaire', libelle: 'Apport', montantHt: 3000, tauxTva: 0, moisIndex: 5, sensCash: 'entree' },
  ];
  const entrees = fusionnerPrevisionnels(b, mvts, -1, 2026);
  const d = calculerDetailTresorerie(b, mvts, entrees, -1, 2026);
  const somme = (g: { valeurs: number[] }[]) => Array.from({ length: 12 }, (_, i) => g.reduce((a, x) => a + x.valeurs[i], 0));
  assert.deepEqual(somme(d.encaissements.groupes), d.encaissements.total, 'encaissements');
  assert.deepEqual(somme(d.decaissements.groupes), d.decaissements.total, 'décaissements');
  assert.equal(d.encaissements.groupes.find((g) => g.cle === 'clients')!.valeurs[3], 7000, 'encaissé en avril');
  assert.equal(d.decaissements.groupes.find((g) => g.cle === 'cat-autresAchatsChargesExternes')!.enfants![0].libelle, 'Loyer bureau');
  assert.equal(d.decaissements.groupes.find((g) => g.cle === 'cat-remunerationDirigeant')!.valeurs[1], 2500);
  assert.equal(d.encaissements.groupes.find((g) => g.cle === 'realise-enc')!.valeurs[0], 500);
  assert.ok(d.fiscal && d.fiscal.lignes.some((l) => l.cle === 'urssaf'), 'URSSAF de l’échéancier');
  assert.equal(d.soldeApres![11], d.soldeFin[11] - ECHEANCIER_URSSAF.reduce((a, x) => a + x, 0));
});

test('cash disponible — « Charges à venir » = toutes les sorties prévues des mois suivants, hors rémunération', () => {
  const b = { ...base(0, 3000), chargesFixes: [{ id: 'assu', libelle: 'Assurance déclarée', montant: 100 }] };
  const e = fusionnerPrevisionnels(b, [
    charge('loyer', 'Loyer', 1000, 0, { estFixe: true }), // 1 200 TTC / mois
    charge('carbu', 'Carburant', 280, 11), // 336 TTC en décembre, ponctuelle
    charge('zoe', 'Rémunération', 2500, 0, { estFixe: true, categorie: 'remunerationDirigeant', tauxTva: 0 }),
    { id: 'divi', type: 'mouvement_bancaire', libelle: 'Dividendes', montantHt: 5000, tauxTva: 0, moisIndex: 11, sensCash: 'sortie' },
  ]);
  const cd = calculerCashDisponible(e, 10); // fin novembre : décembre à venir
  const ligne = (l: string) => cd.deductions.find((d) => d.libelle === l)?.montant;
  // 1 200 + 336 + 5 000 du plan, + 100 de charge fixe déclarée à part ; loyer saisi « fixe » pas recompté.
  assert.equal(ligne('Charges à venir'), 6636);
  assert.equal(ligne('Rémunération à venir'), 3000, 'objectif × 1 mois, la rémunération saisie n’est pas recomptée en charges');
  assert.equal(cd.cashDisponible, cd.soldeBancaire - 6636 - 3000);
});

test('TVA à venir — une ligne saisie sans TVA n’en génère pas ; taux du dossier sur le reste', () => {
  const profil: ProfilFiscal = {
    statutJuridique: 'SAS_SASU',
    regimeFiscal: 'REEL_IS',
    chargesSociales: { periodicite: 'mensuel', tauxTnsSurRemuneration: 0.45 },
    impot: { periodicite: 'mensuel', echeancierManuel: Array(12).fill(0) },
    tva: { assujetti: true, periodicite: 'mensuel', taux: 0.2 },
  };
  const facture = (id: string, montantHt: number, moisIndex: number, tauxTva: number): MouvementPrevisionnel => ({
    id, type: 'facture_a_venir', libelle: id, montantHt, tauxTva, moisIndex,
  });
  const e = fusionnerPrevisionnels(base(1000, 0, profil), [
    facture('sans-tva', 1000, 2, 0),
    facture('avec-tva', 1000, 3, 20),
    charge('assurance', 'Assurance', 500, 3, { tauxTva: 0 }),
    charge('fournitures', 'Fournitures', 100, 3),
  ]);
  const tva = projeterFiscalite(e, profil).parMois.map((m) => m.tva);
  assert.equal(tva[2], 200, 'mars : 20 % du CA de base seulement, la facture sans TVA n’ajoute rien');
  assert.equal(tva[3], 380, 'avril : 200 (base) + 200 (facture) − 20 (fournitures) ; l’assurance sans TVA ne déduit rien');
  assert.equal(tva[0], 200, 'mois sans saisie : taux du dossier sur le CA de base');
});

test('échéancier URSSAF — base appelée : régularisation = taux × (revenu estimé − base)', () => {
  const profil = profilAvecTauxSurBenefice(profilIr(), 0.3); // 30 % du bénéfice = 42,86 % du revenu
  const e = appliquerChargesSocialesExploitant(base(7000, 0, profil), -1);
  const sansBase = calculerEcheancierUrssaf(e)!;
  proche(sansBase.cotisationsEstimees, 25200, 'cotisations sur 84 000 € de bénéfice avant cotisations');
  proche(sansBase.revenuEstime!, 58800, 'revenu = bénéfice − cotisations');
  proche(sansBase.regularisation!, 25200 - 17662, 'sans base : cotisations − appels');

  const avecBase = calculerEcheancierUrssaf({ ...e, profilFiscal: { ...profil, chargesSociales: { ...profil.chargesSociales, baseAppelee: 50000 } } })!;
  proche(avecBase.cotisationsSurBase!, 21428.57, 'cotisations provisionnelles sur la base');
  proche(avecBase.regularisation!, 3771.43, '42,86 % × (58 800 − 50 000)');
  const auJusteNiveau = calculerEcheancierUrssaf({ ...e, profilFiscal: { ...profil, chargesSociales: { ...profil.chargesSociales, baseAppelee: 58800 } } })!;
  proche(auJusteNiveau.regularisation!, 0, 'base = revenu estimé : pas de régularisation');
});

test('échéancier URSSAF — à l’IS, un échéancier saisi remplace le calcul sur la rémunération', () => {
  const profil: ProfilFiscal = {
    statutJuridique: 'SARL_EURL',
    regimeFiscal: 'REEL_IS',
    chargesSociales: { periodicite: 'mensuel', tauxTnsSurRemuneration: 0.45, echeancierManuel: [0, 900, 0, 0, 900, 0, 0, 900, 0, 0, 900, 0] },
    impot: { periodicite: 'mensuel', echeancierManuel: Array(12).fill(0) },
    tva: { assujetti: false, periodicite: 'mensuel', taux: 0.2 },
  };
  const e = base(5000, 2000, profil);
  assert.deepEqual(projeterFiscalite(e, profil).parMois.map((m) => m.urssaf), [0, 900, 0, 0, 900, 0, 0, 900, 0, 0, 900, 0]);
  const sansEch = { ...profil, chargesSociales: { ...profil.chargesSociales, echeancierManuel: undefined } };
  assert.equal(projeterFiscalite({ ...e, profilFiscal: sansEch }, sansEch).parMois[1].urssaf, 900, '2 000 × 45 % sans échéancier');
});

test('clôture — une saisie récurrente démarrée avant la clôture garde ses mois à venir', () => {
  const loyer = charge('loyer', 'Loyer', 1000, 0, { estFixe: true });
  const ponctuelle = charge('repa', 'Réparation', 500, 3);
  const e = fusionnerPrevisionnels(base(0), [loyer, ponctuelle], 5); // juin clôturé
  assert.deepEqual(e.pnl.map((m) => m.autresAchatsChargesExternes), [0, 0, 0, 0, 0, 0, 1000, 1000, 1000, 1000, 1000, 1000]);
  assert.equal(e.cash[6].decaissements, 1200);
  assert.deepEqual((e.chargesFixes ?? []).map((c) => c.id), ['loyer']);
  assert.equal(saisieIgnoreeParCloture(loyer, 5), false);
  assert.equal(saisieIgnoreeParCloture(ponctuelle, 5), true, 'ponctuelle d’avril : remplacée par le réalisé');
  // Acompte encaissé avant la facture : s'il tombe dans un mois clôturé, il est déjà dans le réalisé.
  const acompte: MouvementPrevisionnel = { id: 'f', type: 'facture_a_venir', libelle: 'Chantier', montantHt: 1000, tauxTva: 20, moisIndex: 7, moisEncaissement: 4 };
  const e2 = fusionnerPrevisionnels(base(0), [acompte], 5);
  assert.equal(e2.pnl[7].caHt, 1000);
  assert.equal(e2.cash.reduce((a, c) => a + c.encaissements, 0), 0);
});
