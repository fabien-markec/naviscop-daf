/**
 * Corrections de l'import comptable (FEC et balance), revue de novembre 2026.
 * Un test (au moins) par correction ; le numéro renvoie au point de la revue.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseMontant, parseFec, parseDate } from '../src/fec/parse.ts';
import { construireEntreesDepuisFec } from '../src/fec/build.ts';
import { calculerTresorerie } from '../src/cashflow.ts';
import { parseBalance, totauxBalance, construireEntreesDepuisBalance, appliquerBalanceCumulee, entreesMoteurDepuisBalance } from '../src/balance.ts';
import type { EntreesMoteur } from '../src/types.ts';
import { diagnostiquerFec } from '../src/fec/qualite.ts';
import { estJournalOuverture, lignesOuverture, categoriePourCompte } from '../src/fec/mapping.ts';

test('#8 — parseMontant : séparateurs mixtes, parenthèses, signe en fin, espaces insécables', () => {
  assert.equal(parseMontant('1.234,56'), 1234.56);
  assert.equal(parseMontant('1,234.56'), 1234.56);
  assert.equal(parseMontant('(1 234,56)'), -1234.56);
  assert.equal(parseMontant('1234,56-'), -1234.56);
  assert.equal(parseMontant('−1234,56'), -1234.56); // signe moins typographique
  assert.equal(parseMontant('1 234,56'), 1234.56); // espace insécable
  assert.equal(parseMontant('1 234,56'), 1234.56); // espace fine insécable
  assert.equal(parseMontant('1.234.567'), 1234567);
  assert.equal(parseMontant('1,234,567.5'), 1234567.5);
  // Inchangés
  assert.equal(parseMontant('1 234,56'), 1234.56);
  assert.equal(parseMontant('-1234,56'), -1234.56);
  assert.equal(parseMontant('1234.56'), 1234.56);
  assert.equal(parseMontant('0,00'), 0);
  assert.equal(parseMontant('-'), 0);
  assert.equal(parseMontant(''), 0);
});

test('#7 — FEC Montant + Sens : « -1 » = crédit, « +1 » / « 1 » = débit', () => {
  const H = 'JournalCode\tEcritureNum\tEcritureDate\tCompteNum\tCompteLib\tEcritureLib\tMontant\tSens';
  const fec = (d: string, c: string) => [H,
    `VT\t1\t20250110\t411000\tClients\tF1\t1200,00\t${d}`,
    `VT\t1\t20250110\t706000\tPresta\tF1\t1000,00\t${c}`,
    `VT\t1\t20250110\t445710\tTVA\tF1\t200,00\t${c}`,
  ].join('\n');
  for (const [d, c] of [['+1', '-1'], ['1', '-1'], ['1', '−1'], ['D', 'C']]) {
    const e = parseFec(fec(d, c));
    assert.equal(e[0].debit, 1200, `sens ${d}`);
    assert.equal(e[1].credit, 1000, `sens ${c}`);
    assert.equal(construireEntreesDepuisFec(e).pnl[0].caHt, 1000, `CA avec ${d}/${c}`);
  }
});

test('#7 — FEC Montant sans Sens : le signe du montant donne le sens', () => {
  const H = 'JournalCode\tEcritureNum\tEcritureDate\tCompteNum\tCompteLib\tEcritureLib\tMontant';
  const e = parseFec([H, 'VT\t1\t20250110\t411000\tClients\tF1\t1200,00', 'VT\t1\t20250110\t706000\tPresta\tF1\t-1000,00'].join('\n'));
  assert.equal(e[0].debit, 1200);
  assert.equal(e[1].credit, 1000);
});

/** En-tête FEC complet (18 colonnes) et fabrique de ligne. */
const ENTETE_FEC = 'JournalCode\tJournalLib\tEcritureNum\tEcritureDate\tCompteNum\tCompteLib\tCompAuxNum\tCompAuxLib\tPieceRef\tPieceDate\tEcritureLib\tDebit\tCredit\tEcritureLet\tDateLet\tValidDate\tMontantdevise\tIdevise';
const LF = (j: string, n: string, d: string, c: string, deb: string, cre: string, o: { aux?: string; auxLib?: string; jLib?: string } = {}) =>
  [j, o.jLib ?? j, n, d, c, c, o.aux ?? '', o.auxLib ?? '', 'P', d, 'lib', deb, cre, '', '', '', '', ''].join('\t');

test('#9 — dates : formats acceptés (heure ignorée, JJ/MM/AA → 20AA)', () => {
  assert.deepEqual(parseDate('20250315'), { annee: 2025, moisIndex: 2 });
  assert.deepEqual(parseDate('20250315 00:00'), { annee: 2025, moisIndex: 2 });
  assert.deepEqual(parseDate('15/03/2025'), { annee: 2025, moisIndex: 2 });
  assert.deepEqual(parseDate('2025-03-15'), { annee: 2025, moisIndex: 2 });
  assert.deepEqual(parseDate('2025-03-15T00:00:00'), { annee: 2025, moisIndex: 2 });
  assert.deepEqual(parseDate('15/03/25'), { annee: 2025, moisIndex: 2 });
});

test('#9 — dates invalides : rejetées (jamais rangées en janvier) et comptées au diagnostic', () => {
  for (const d of ['3/15/2025', '15-mars-2025', '2025-03', '00000000', '19891231', '20251301', '20250132', '']) {
    assert.equal(parseDate(d).moisIndex, -1, `« ${d} » doit être rejetée`);
  }
  const fec = [ENTETE_FEC,
    LF('VT', '1', '20250315', '706000', '0,00', '1000,00'),
    LF('VT', '2', '3/15/2025', '706000', '0,00', '500,00'),
    LF('VT', '3', '15/03/25', '706000', '0,00', '200,00'),
    LF('VT', '4', '20250315 00:00', '706000', '0,00', '300,00'),
  ].join('\n');
  const ecritures = parseFec(fec);
  assert.equal(ecritures.length, 4);
  assert.equal(ecritures.filter((e) => e.dateInvalide).length, 1);
  const r = construireEntreesDepuisFec(ecritures);
  assert.equal(r.annee, 2025);
  assert.equal(r.pnl[0].caHt, 0, 'rien en janvier');
  assert.equal(r.pnl[2].caHt, 1500, 'mars = 1000 + 200 + 300, la ligne illisible est écartée');
  const diag = diagnostiquerFec(ecritures);
  const msg = diag.messages.find((m) => m.texte.includes('rejetée'));
  assert.ok(msg, 'message de rejet attendu');
  assert.equal(msg!.niveau, 'attention');
  assert.match(msg!.texte, /^1 ligne rejetée/);
  assert.match(msg!.texte, /3\/15\/2025/);
});

test('#6 — journal d\'à-nouveaux : liste fermée de codes, comparaison exacte', () => {
  for (const j of ['AN', 'an', 'ANO', 'RAN', 'NOUV', 'ANOUV', 'OUV', 'A-N', 'À-NOUV']) assert.equal(estJournalOuverture(j), true, j);
  for (const j of ['ANC', 'ANA', 'ANNUL', 'BQ', 'VT', '']) assert.equal(estJournalOuverture(j), false, j);

  const fec = [ENTETE_FEC,
    LF('RAN', '0', '20250101', '512000', '10000,00', '0,00'), LF('RAN', '0', '20250101', '110000', '0,00', '10000,00'),
    LF('NOUV', '0', '20250101', '512100', '5000,00', '0,00'), LF('NOUV', '0', '20250101', '110000', '0,00', '5000,00'),
    // « ANC » (ex. journal de frais bancaires) : flux de l'année, pas un à-nouveau.
    LF('ANC', '1', '20250115', '512000', '0,00', '300,00'), LF('ANC', '1', '20250115', '627000', '300,00', '0,00'),
  ].join('\n');
  const r = construireEntreesDepuisFec(parseFec(fec));
  assert.equal(r.soldeInitialTresorerie, 15000);
  assert.equal(r.cash[0].encaissements, 0);
  assert.equal(r.cash[0].decaissements, 300);
  assert.equal(r.pnl[0].autresAchatsChargesExternes, 300);
});

test('#6 — à-nouveaux au code non standard reconnus par le libellé du journal (1er jour, comptes de bilan)', () => {
  const fec = [ENTETE_FEC,
    LF('REP', '0', '20250101', '512000', '8000,00', '0,00', { jLib: 'Reprise à nouveaux' }),
    LF('REP', '0', '20250101', '411000', '2000,00', '0,00', { jLib: 'Reprise à nouveaux' }),
    LF('REP', '0', '20250101', '110000', '0,00', '10000,00', { jLib: 'Reprise à nouveaux' }),
    LF('OD', '1', '20250101', '512000', '700,00', '0,00', { jLib: 'Journal d\'ouverture' }),
    LF('OD', '1', '20250101', '101000', '0,00', '700,00', { jLib: 'Journal d\'ouverture' }),
    // Même journal, le même jour, mais avec un compte de gestion : ce n'est pas une ouverture.
    LF('OD', '2', '20250101', '512000', '0,00', '50,00', { jLib: 'Journal d\'ouverture' }),
    LF('OD', '2', '20250101', '627000', '50,00', '0,00', { jLib: 'Journal d\'ouverture' }),
    // Libellé « nouveau » mais pas le premier jour : flux de l'année.
    LF('REP', '3', '20250210', '512000', '1200,00', '0,00', { jLib: 'Reprise à nouveaux' }),
    LF('REP', '3', '20250210', '411000', '0,00', '1200,00', { jLib: 'Reprise à nouveaux' }),
  ].join('\n');
  const ecritures = parseFec(fec);
  assert.equal(ecritures[0].journalLib, 'Reprise à nouveaux');
  assert.equal(lignesOuverture(ecritures).size, 5);
  const r = construireEntreesDepuisFec(ecritures);
  assert.equal(r.soldeInitialTresorerie, 8700);
  assert.equal(r.cash[0].decaissements, 50);
  assert.equal(r.cash[0].encaissements, 0);
  assert.equal(r.cash[1].encaissements, 1200);
  assert.equal(r.creancesClients, 800); // 2 000 d'ouverture − 1 200 encaissés
});

test('#5 — variation de stocks (603x) et remises obtenues (609x) en achats de marchandises / MP', () => {
  for (const c of ['603100', '603200', '603700', '609100', '609700', '609800', '609000']) {
    assert.equal(categoriePourCompte(c), 'achatsMarchandisesMp', c);
  }
  // Remises sur sous-traitance, matériel, fournitures non stockées : suivent 604 / 605 / 606.
  for (const c of ['609400', '609500', '609600', '604000', '606100']) {
    assert.equal(categoriePourCompte(c), 'autresAchatsChargesExternes', c);
  }
  // Inchangés (décision métier en attente) : 74 à 79 en autres produits, 69 hors résultat.
  for (const c of ['740000', '781500', '791000']) assert.equal(categoriePourCompte(c), 'autresProduits', c);
  assert.equal(categoriePourCompte('695000'), 'horsResultat');

  // Commerce : ventes 200 000, achats 150 000, stock en hausse de 30 000 (6037 au crédit).
  const fec = [ENTETE_FEC,
    LF('VT', '1', '20251231', '707000', '0,00', '200000,00'),
    LF('HA', '2', '20251231', '607000', '150000,00', '0,00'),
    LF('OD', '3', '20251231', '603700', '0,00', '30000,00'),
    LF('HA', '4', '20251231', '609700', '0,00', '2000,00'),
  ].join('\n');
  const r = construireEntreesDepuisFec(parseFec(fec));
  assert.equal(r.pnl[11].achatsMarchandisesMp, 118000); // 150 000 − 30 000 − 2 000
  assert.equal(r.pnl[11].autresAchatsChargesExternes, 0);
});

test('#10 — top clients : un avoir (411 au crédit) est rattaché au client et déduit de son CA', () => {
  const fec = [ENTETE_FEC,
    LF('VT', '1', '20250110', '411000', '1200,00', '0,00', { aux: 'C1', auxLib: 'Client A' }),
    LF('VT', '1', '20250110', '706000', '0,00', '1000,00'), LF('VT', '1', '20250110', '445710', '0,00', '200,00'),
    // Avoir de 500 HT au client A
    LF('VT', '2', '20250120', '411000', '0,00', '600,00', { aux: 'C1', auxLib: 'Client A' }),
    LF('VT', '2', '20250120', '706000', '500,00', '0,00'), LF('VT', '2', '20250120', '445710', '100,00', '0,00'),
    LF('VT', '3', '20250125', '411000', '720,00', '0,00', { aux: 'C2', auxLib: 'Client B' }),
    LF('VT', '3', '20250125', '706000', '0,00', '600,00'), LF('VT', '3', '20250125', '445710', '0,00', '120,00'),
    // Encaissement : 411 au crédit sans ligne de CA, n'ajoute ni ne retire rien.
    LF('BQ', '4', '20250130', '512000', '720,00', '0,00'),
    LF('BQ', '4', '20250130', '411000', '0,00', '720,00', { aux: 'C2', auxLib: 'Client B' }),
  ].join('\n');
  const r = construireEntreesDepuisFec(parseFec(fec));
  assert.equal(r.pnl[0].caHt, 1100);
  assert.deepEqual(r.detail.clients, [
    { id: 'C2', nom: 'Client B', caHt: 600 },
    { id: 'C1', nom: 'Client A', caHt: 500 },
  ]);
  const somme = r.detail.clients.reduce((t, c) => t + c.caHt, 0);
  assert.equal(somme, r.pnl[0].caHt, 'la somme des clients égale le CA');
});

test('#11 — virement interne banque → banque neutralisé dans les flux, solde inchangé', () => {
  const fec = [ENTETE_FEC,
    LF('AN', '0', '20250101', '512000', '60000,00', '0,00'), LF('AN', '0', '20250101', '101000', '0,00', '60000,00'),
    // Virement direct 512000 → 512100
    LF('BQ', '1', '20251215', '512000', '0,00', '50000,00'), LF('BQ', '1', '20251215', '512100', '50000,00', '0,00'),
    // Virement en deux temps via 580 (virements internes)
    LF('BQ', '2', '20251216', '512000', '0,00', '5000,00'), LF('BQ', '2', '20251216', '580000', '5000,00', '0,00'),
    LF('BQ', '3', '20251217', '512100', '5000,00', '0,00'), LF('BQ', '3', '20251217', '580000', '0,00', '5000,00'),
    // Retrait d'espèces : banque → caisse
    LF('CA', '4', '20251218', '530000', '200,00', '0,00'), LF('CA', '4', '20251218', '512000', '0,00', '200,00'),
    // Vraie dépense
    LF('BQ', '5', '20251220', '627000', '30,00', '0,00'), LF('BQ', '5', '20251220', '512000', '0,00', '30,00'),
  ].join('\n');
  const r = construireEntreesDepuisFec(parseFec(fec));
  assert.equal(r.cash[11].encaissements, 0);
  assert.equal(r.cash[11].decaissements, 30, 'seuls les frais sortent');
  const t = calculerTresorerie(r.soldeInitialTresorerie, r.cash);
  assert.equal(t.soldeFinAnnee, 59970, 'solde de fin = Σ comptes 51/53 (60 000 − 30)');
});

test('#11 — achat de VMP (512 → 503) : écriture en classe 5 mais vrai décaissement, le solde suit la banque', () => {
  const fec = [ENTETE_FEC,
    LF('AN', '0', '20250101', '512000', '20000,00', '0,00'), LF('AN', '0', '20250101', '101000', '0,00', '20000,00'),
    LF('BQ', '1', '20250610', '503000', '10000,00', '0,00'), LF('BQ', '1', '20250610', '512000', '0,00', '10000,00'),
  ].join('\n');
  const r = construireEntreesDepuisFec(parseFec(fec));
  assert.equal(r.cash[5].encaissements, 0);
  assert.equal(r.cash[5].decaissements, 10000);
  assert.equal(calculerTresorerie(r.soldeInitialTresorerie, r.cash).soldeFinAnnee, 10000);
});

test('#12 — exercice décalé (juillet → juin) : avertissement explicite et vraie dernière date', () => {
  const lignes = [ENTETE_FEC, LF('AN', '0', '20240701', '512000', '10000,00', '0,00'), LF('AN', '0', '20240701', '110000', '0,00', '10000,00')];
  for (let k = 0; k < 12; k++) {
    const a = k < 6 ? 2024 : 2025;
    const mo = ((6 + k) % 12) + 1;
    const d = `${a}${String(mo).padStart(2, '0')}${k === 11 ? '27' : '15'}`;
    lignes.push(LF('BQ', String(k + 1), d, '512000', '1200,00', '0,00'), LF('BQ', String(k + 1), d, '706000', '0,00', '1000,00'), LF('BQ', String(k + 1), d, '445710', '0,00', '200,00'));
  }
  const ecritures = parseFec(lignes.join('\n'));
  const d = diagnostiquerFec(ecritures, { annee: 2026, moisIndex: 10 });
  const decale = d.messages.find((m) => m.texte.startsWith('Exercice décalé'));
  assert.ok(decale, 'avertissement exercice décalé attendu');
  assert.equal(decale!.niveau, 'attention');
  assert.equal(decale!.texte, 'Exercice décalé (07/2024 → 06/2025) : les mois sont rangés par mois civil, la lecture mois par mois est faussée.');
  assert.ok(d.messages.some((m) => m.texte === 'Exercice clos 2024-2025 (dernière écriture le 27/06/2025).'), JSON.stringify(d.messages));
  assert.ok(!d.messages.some((m) => m.texte.includes('Décembre')));
  // Pas de réindexation : les mois restent civils (décision en attente).
  const r = construireEntreesDepuisFec(ecritures);
  assert.equal(r.pnl[6].caHt, 1000); // juillet 2024 en index 6
  assert.equal(r.pnl[5].caHt, 1000); // juin 2025 en index 5
});

test('#12 — exercice de plus de 12 mois signalé ; exercice civil ou année en cours : rien', () => {
  const long = parseFec([ENTETE_FEC,
    LF('VT', '1', '20240115', '706000', '0,00', '1000,00'),
    LF('VT', '2', '20250620', '706000', '0,00', '1000,00'),
  ].join('\n'));
  const dl = diagnostiquerFec(long);
  assert.ok(dl.messages.some((m) => m.niveau === 'attention' && m.texte.startsWith('Exercice de 18 mois (01/2024 → 06/2025)')), JSON.stringify(dl.messages));

  const civil = parseFec([ENTETE_FEC,
    LF('VT', '1', '20250115', '706000', '0,00', '1000,00'),
    LF('VT', '2', '20251220', '706000', '0,00', '1000,00'),
  ].join('\n'));
  const dc = diagnostiquerFec(civil, { annee: 2026, moisIndex: 10 });
  assert.ok(!dc.messages.some((m) => m.texte.includes('Exercice décalé') || m.texte.includes('mois (')));
  assert.ok(dc.messages.some((m) => m.texte === 'Exercice clos 2025 (dernière écriture le 20/12/2025).'));

  const enCours = parseFec([ENTETE_FEC,
    LF('VT', '1', '20260115', '706000', '0,00', '1000,00'),
    LF('VT', '2', '20261005', '706000', '0,00', '1000,00'),
  ].join('\n'));
  const de = diagnostiquerFec(enCours, { annee: 2026, moisIndex: 10 });
  assert.ok(!de.messages.some((m) => m.texte.includes('Exercice')));
  assert.ok(de.messages.some((m) => m.texte === 'Données à jour : dernière écriture le 05/10/2026.'));
});

test('#3 — balance : les lignes de sous-total ne sont pas additionnées', () => {
  const b = ['Compte;Intitulé;Débit;Crédit',
    '606100;Fournitures;1000;0', '606400;Petit matériel;500;0', 'Total 606;;1500;0', '60;Total achats;1500;0',
    'Total classe 6;;1500;0', '706000;Prestations;0;10000', 'Total classe 7;;0;10000',
    '6;Charges;1500;0', '7;Produits;0;10000',
    '606;Fournitures et petit matériel;1500;0', // sous-total sans le mot « total » : préfixe de 606100
    '411000;Clients;300;0', '411100;Clients douteux;50;0', '41;Sous-total clients;350;0', 'TOTAL GENERAL;;11850;11850',
    '625100;Carburant TotalEnergies;80;0',
  ].join('\n');
  const t = totauxBalance(parseBalance(b));
  assert.equal(t.pnl.autresAchatsChargesExternes, 1580); // 1 500 + 80 (TotalEnergies n'est pas un total)
  assert.equal(t.pnl.caHt, 10000);
  assert.equal(t.creancesClients, 350);
  assert.deepEqual(t.charges.map((c) => c.compte), ['606100', '606400', '625100']);
});

test('#4 — balance CSV : guillemets respectés (séparateur virgule ou point-virgule dans un champ)', () => {
  const virgule = ['Compte,Libellé,Débit,Crédit', '706000,Prestations,"0,00","120 000,00"', '641000,Salaires,"60 000,00","0,00"'].join('\n');
  assert.deepEqual(parseBalance(virgule), [
    { compteNum: '706000', compteLib: 'Prestations', soldeNet: -120000 },
    { compteNum: '641000', compteLib: 'Salaires', soldeNet: 60000 },
  ]);
  const pv = ['"Compte";"Libellé";"Débit";"Crédit"', '"706000";"Prestations; services ""premium""";"0,00";"120000,00"'].join('\n');
  assert.deepEqual(parseBalance(pv), [{ compteNum: '706000', compteLib: 'Prestations; services "premium"', soldeNet: -120000 }]);
});

test('#4 — balance : en-têtes Mouvements / Mvt débit-crédit, Solde préféré, antérieur + période', () => {
  for (const [d, c] of [['Mouvements débit', 'Mouvements crédit'], ['Mvt débit', 'Mvt crédit'], ['Mvts Débit', 'Mvts Crédit']]) {
    const b = [`Compte;Libellé;${d};${c}`, '706000;Prestations;0;120000'].join('\n');
    assert.equal(parseBalance(b)[0].soldeNet, -120000, d);
  }
  // Solde présent : préféré aux mouvements de la période (qui ignorent l'antérieur).
  const avecSolde = ['Compte;Libellé;Débit antérieur;Crédit antérieur;Débit;Crédit;Solde', '512000;Banque;8000;0;50000;48000;10000', '401000;Fournisseurs;0;0;3000;5000;-2000'].join('\n');
  assert.deepEqual(parseBalance(avecSolde).map((l) => l.soldeNet), [10000, -2000]);
  const soldeDebCred = ['Compte;Libellé;Débit;Crédit;Solde débit;Solde crédit', '512000;Banque;50000;48000;10000;'].join('\n');
  assert.equal(parseBalance(soldeDebCred)[0].soldeNet, 10000);
  // Solde avec sens (colonne ou suffixe)
  const sens = ['Compte;Libellé;Solde;Sens', '706000;Prestations;120 000,00;C', '512000;Banque;10 000,00;D'].join('\n');
  assert.deepEqual(parseBalance(sens).map((l) => l.soldeNet), [-120000, 10000]);
  const suffixe = ['Compte;Libellé;Solde', '706000;Prestations;120 000,00 C', '512000;Banque;10 000,00 D'].join('\n');
  assert.deepEqual(parseBalance(suffixe).map((l) => l.soldeNet), [-120000, 10000]);
  // Sans solde : antérieur + période.
  const ant = ['Compte;Libellé;Débit antérieur;Crédit antérieur;Débit;Crédit', '512000;Banque;8000;0;50000;48000'].join('\n');
  assert.equal(parseBalance(ant)[0].soldeNet, 10000);
});

const BAL_TVA = ['Compte;Intitulé;Solde débiteur;Solde créditeur',
  '512000;Banque;10000,00;', '411000;Clients;5000,00;',
  '706000;Prestations;;120000,00', '641000;Salaires;60000,00;', '607000;Achats;40000,00;',
  '613200;Loyer;6000,00;', '651000;Redevances;1000,00;', '635000;Impôts;2000,00;', '661000;Intérêts;500,00;',
  '758000;Produits divers;;3000,00',
].join('\n');
const somme = (a: number[]) => Math.round(a.reduce((t, v) => t + v, 0) * 100) / 100;

test('#2 — balance : TVA (×1,2) seulement sur le CA 70 et les achats / charges externes 60-62', () => {
  const b = construireEntreesDepuisBalance(parseBalance(BAL_TVA));
  // Encaissements : 120 000 × 1,2 + 3 000 (autres produits, sans TVA)
  assert.equal(somme(b.cash.map((c) => c.encaissements)), 147000);
  // Décaissements : (40 000 + 6 000) × 1,2 + 60 000 + 1 000 + 2 000 + 500
  assert.equal(somme(b.cash.map((c) => c.decaissements)), 118700);
  // Profil non assujetti : flux = HT partout.
  const na = { tva: { assujetti: false, periodicite: 'mensuel', taux: 0.2 } } as unknown as NonNullable<EntreesMoteur['profilFiscal']>;
  const bna = construireEntreesDepuisBalance(parseBalance(BAL_TVA), 11, na);
  assert.equal(somme(bna.cash.map((c) => c.encaissements)), 123000);
  assert.equal(somme(bna.cash.map((c) => c.decaissements)), 109500);
});

test('#2 — balance cumulée : TVA du mois limitée au CA 70 et aux charges 60-62, rien si non assujetti', () => {
  const vide = () => ({ caHt: 0, achatsMarchandisesMp: 0, autresAchatsChargesExternes: 0, salairesEtCharges: 0,
    impotsEtTaxes: 0, chargesFinancieres: 0, chargesExceptionnelles: 0, amortissements: 0 });
  const actuel: EntreesMoteur = {
    parametrage: { soldeInitialTresorerie: 0, objectifCaAnnuel: 0, objectifRemunerationMensuelle: 0,
      moisSecuriteTresorerie: 2, objectifTauxMarque: 0, seuilChargesFixesPctCa: 0.3, objectifResultatNetAnnuel: 0 },
    pnl: Array.from({ length: 12 }, vide),
    cash: Array.from({ length: 12 }, () => ({ encaissements: 0, decaissements: 0 })),
  };
  // Mois d'arrêté = janvier : le mois reçoit tout le cumulé.
  const maj = appliquerBalanceCumulee(actuel, BAL_TVA, 0);
  assert.equal(maj.cash[0].encaissements, 147000);
  assert.equal(maj.cash[0].decaissements, 118700);
  const na = { ...actuel, profilFiscal: { tva: { assujetti: false, periodicite: 'mensuel', taux: 0.2 } } } as unknown as EntreesMoteur;
  const majNa = appliquerBalanceCumulee(na, BAL_TVA, 0);
  assert.equal(majNa.cash[0].encaissements, 123000);
  assert.equal(majNa.cash[0].decaissements, 109500);
});

test('#1 — balance : le solde banque est celui de l\'arrêté, le solde de fin retombe dessus', () => {
  const bal = ['Compte;Intitulé;Solde débiteur;Solde créditeur',
    '512000;Banque;10000,00;', '411000;Clients;5000,00;', '706000;Prestations;;120000,00',
    '641000;Salaires;60000,00;', '607000;Achats;40000,00;'].join('\n');
  // Balance annuelle : banque 10 000 au 31/12.
  const { entrees } = entreesMoteurDepuisBalance(bal);
  // Flux : 144 000 encaissés − (60 000 + 48 000) décaissés = +36 000 → 1er janvier : −26 000.
  assert.equal(entrees.parametrage.soldeInitialTresorerie, -26000);
  const t = calculerTresorerie(entrees.parametrage.soldeInitialTresorerie, entrees.cash);
  assert.equal(Math.round(t.soldeFinAnnee * 100) / 100, 10000);
  // Balance cumulée arrêtée à fin juin : banque 10 000 au 30/06.
  const { entrees: e6 } = entreesMoteurDepuisBalance(bal, {}, 5);
  const t6 = calculerTresorerie(e6.parametrage.soldeInitialTresorerie, e6.cash);
  assert.equal(Math.round(t6.parMois[5].soldeFin * 100) / 100, 10000);
  assert.equal(e6.parametrage.soldeInitialTresorerie, -26000);
  // Un solde initial saisi au paramétrage reste prioritaire.
  assert.equal(entreesMoteurDepuisBalance(bal, { soldeInitialTresorerie: 1234 }).entrees.parametrage.soldeInitialTresorerie, 1234);
});
