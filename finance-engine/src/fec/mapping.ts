/**
 * Mapping des comptes du Plan Comptable Général (PCG) vers les catégories NAVISCOP.
 * Déterministe : basé sur le préfixe du numéro de compte.
 */
import type { EcritureFec } from './types.ts';
import { lireDateFec, ligneRejetee } from './parse.ts';

export type CategoriePnl =
  | 'caHt'
  | 'autresProduits'
  | 'achatsMarchandisesMp'
  | 'autresAchatsChargesExternes'
  | 'salairesEtCharges'
  | 'impotsEtTaxes'
  | 'chargesFinancieres'
  | 'chargesExceptionnelles'
  | 'amortissements'
  | 'horsResultat';

/** Ne garde que les chiffres du numéro de compte (les comptes auxiliaires ont des lettres). */
function chiffres(compteNum: string): string {
  return compteNum.replace(/\D/g, '');
}

export function categoriePourCompte(compteNum: string): CategoriePnl {
  const c = chiffres(compteNum);
  const p2 = c.slice(0, 2);
  const p3 = c.slice(0, 3);

  // Classe 7 — produits
  // TODO(décision métier en attente) : les comptes 71 à 79 (production stockée/immobilisée,
  // subventions 74, autres produits 75, financiers 76, exceptionnels 77, reprises 78, transferts
  // de charges 79) tombent dans « autresProduits », que le build additionne au CA. Les reprises
  // et transferts ne sont pas du chiffre d'affaires : traitement à trancher, ne pas modifier ici
  // sans cette décision.
  if (p2 === '70') return 'caHt';
  if (c.startsWith('7')) return 'autresProduits';

  // Classe 6 — charges
  // Coût d'achat des marchandises / matières : achats (601, 602, 607), variation de stocks (603)
  // et rabais, remises, ristournes obtenus (609) qui viennent en déduction de ces achats.
  // 6094, 6095, 6096 sont les remises sur 604, 605, 606 : elles suivent leur compte d'achat
  // (charges externes), sinon une remise sur sous-traitance rendrait les achats négatifs.
  if (p3 === '601' || p3 === '602' || p3 === '603' || p3 === '607') return 'achatsMarchandisesMp';
  if (p3 === '609') {
    const p4 = c.slice(0, 4);
    return p4 === '6094' || p4 === '6095' || p4 === '6096' ? 'autresAchatsChargesExternes' : 'achatsMarchandisesMp';
  }
  if (p2 === '60' || p2 === '61' || p2 === '62' || p2 === '65') return 'autresAchatsChargesExternes';
  if (p2 === '63') return 'impotsEtTaxes';
  if (p2 === '64') return 'salairesEtCharges';
  if (p2 === '66') return 'chargesFinancieres';
  if (p2 === '67') return 'chargesExceptionnelles';
  if (p2 === '68') return 'amortissements';
  // TODO(décision métier en attente) : 69 (participation des salariés, impôt sur les bénéfices)
  // reste hors résultat, donc ni dans le résultat net ni dans les décaissements de la balance.

  return 'horsResultat';
}

/** Comptes de trésorerie : banques (51), caisse (53), régies (54). */
export function estTresorerie(compteNum: string): boolean {
  const c = chiffres(compteNum);
  return c.startsWith('51') || c.startsWith('53') || c.startsWith('54');
}

/** Comptes clients (411) — base des créances. */
export function estCompteClient(compteNum: string): boolean {
  return chiffres(compteNum).startsWith('411');
}

/** Classe PCG du compte (1 à 9), 0 si le numéro ne commence par aucun chiffre. */
export function classeDuCompte(compteNum: string): number {
  const c = chiffres(compteNum);
  return c ? Number(c[0]) : 0;
}

/** Majuscules, sans accents ni ponctuation (« A-Nouv. » → « ANOUV »). */
function normaliserCode(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

/**
 * Codes de journal d'à-nouveaux (ouverture d'exercice), liste fermée.
 * Comparaison exacte, insensible à la casse, aux accents et à la ponctuation (« A-N » = « AN »).
 * « ANC », « ANA »… ne sont PAS des à-nouveaux.
 */
const CODES_JOURNAL_OUVERTURE = new Set([
  'AN', 'ANO', 'AN0', 'RAN', 'RANO', 'RANOUV', 'NOUV', 'ANOUV', 'ANOUVEAU', 'ANOUVEAUX',
  'OUV', 'OUVERT', 'OUVERTURE',
]);

/** Journaux d'à-nouveau (ouverture d'exercice) : à exclure des flux de l'année. */
export function estJournalOuverture(journalCode: string): boolean {
  return CODES_JOURNAL_OUVERTURE.has(normaliserCode(journalCode));
}

/**
 * Lignes d'ouverture d'exercice (à-nouveaux) d'un FEC :
 *  - toute ligne d'un journal dont le code est un code d'à-nouveaux connu ;
 *  - toute écriture datée du premier jour de l'exercice (plus petite date du fichier), qui ne porte
 *    que des comptes de bilan (classes 1 à 5), dans un journal dont le libellé contient « nouveau »
 *    ou « ouverture » (code de journal non standard, ex. « REP » libellé « Reprise à nouveaux »).
 */
export function lignesOuverture(ecritures: EcritureFec[]): Set<EcritureFec> {
  const res = new Set<EcritureFec>();
  const cleDate = (e: EcritureFec) => {
    const d = lireDateFec(e.dateBrute);
    return d ? d.annee * 10000 + (d.moisIndex + 1) * 100 + d.jour : NaN;
  };

  let premierJour = Infinity;
  for (const e of ecritures) {
    if (ligneRejetee(e)) continue;
    const k = cleDate(e);
    if (k < premierJour) premierJour = k;
  }

  const groupes = new Map<string, EcritureFec[]>();
  for (const e of ecritures) {
    if (estJournalOuverture(e.journalCode)) {
      res.add(e);
      continue;
    }
    if (ligneRejetee(e) || cleDate(e) !== premierJour) continue;
    const cle = `${e.journalCode}|${e.ecritureNum}|${e.dateBrute}`;
    const g = groupes.get(cle);
    if (g) g.push(e);
    else groupes.set(cle, [e]);
  }

  for (const lignes of groupes.values()) {
    const lib = normaliserCode(lignes.find((e) => e.journalLib)?.journalLib ?? '');
    if (!lib.includes('NOUVEAU') && !lib.includes('OUVERTURE')) continue;
    if (!lignes.every((e) => { const k = classeDuCompte(e.compteNum); return k >= 1 && k <= 5; })) continue;
    for (const e of lignes) res.add(e);
  }
  return res;
}
