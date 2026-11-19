/**
 * Corrections de l'import comptable (FEC et balance), revue de novembre 2026.
 * Un test (au moins) par correction ; le numéro renvoie au point de la revue.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseMontant, parseFec } from '../src/fec/parse.ts';
import { construireEntreesDepuisFec } from '../src/fec/build.ts';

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
