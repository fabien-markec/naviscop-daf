/**
 * Corrections de l'import comptable (FEC et balance), revue de novembre 2026.
 * Un test (au moins) par correction ; le numéro renvoie au point de la revue.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseMontant } from '../src/fec/parse.ts';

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
