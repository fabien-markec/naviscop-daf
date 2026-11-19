/**
 * TVA des saisies : taux proposé à la saisie d'un produit ou d'une charge, d'après la catégorie,
 * le libellé et l'assujettissement du dossier. Règles courantes, à vérifier sur la facture : la
 * proposition reste modifiable ligne par ligne.
 */
import type { ProfilFiscal } from './profil-fiscal.ts';
import type { CategorieCharge } from './previsionnel.ts';

/** Taux de TVA proposés à la saisie (en %). */
export const TAUX_TVA = [0, 2.1, 5.5, 10, 20] as const;

export interface TvaDevinee {
  /** Taux en % (ex. 20). */
  taux: number;
  /** Pourquoi ce taux (affiché à côté du champ). */
  raison: string;
}

/** Minuscules sans accents, pour comparer les libellés. */
function normaliser(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');
}

const REGLES_CHARGES: [RegExp, number, string][] = [
  [/assuranc|mutuelle|prevoyance|\brcp\b|responsabilite civile/, 0, 'assurance : exonérée de TVA'],
  [/urssaf|cotisation|carpimko|cipav|carmf|cavec|retraite|ordre des|syndicat|adhesion/, 0, 'cotisation : pas de TVA'],
  [/impot|taxe|\bcfe\b|cvae|amende|penalite|majoration/, 0, 'impôt, taxe ou pénalité : pas de TVA'],
  [/frais bancaire|banque|agios|interet|commission|\btpe\b|monetique|carte bancaire/, 0, 'services bancaires : exonérés de TVA'],
  [/timbre|affranchissement|la poste|courrier/, 0, 'affranchissement : exonéré de TVA'],
  [/(loyer|location|leasing|\blld\b|\bloa\b).*(voiture|vehicule|auto|camion|utilitaire)|leasing|\blld\b|\bloa\b/, 20, 'location de véhicule : 20 %'],
  [/loyer|\bbail\b|location (de )?(bureau|local|locaux|cabinet)|charges locatives/, 0, 'location de locaux nus : exonérée, sauf option du bailleur (voir le bail)'],
  [/carburant|essence|gazole|diesel|peage|parking/, 20, 'carburant, péage, parking : 20 %'],
  [/\beau\b/, 5.5, 'eau : taux réduit de 5,5 %'],
  [/restaurant|repas|traiteur|hotel|train|sncf|taxi|transport|billet|avion|vtc/, 10, 'transport, restauration, hôtel : 10 %'],
  [/\blivre|ouvrage/, 5.5, 'livres : taux réduit de 5,5 %'],
  [/presse|journal|magazine/, 2.1, 'presse : taux de 2,1 %'],
  [/formation/, 0, 'formation professionnelle : souvent exonérée (vérifiez la facture)'],
];

const REGLES_PRODUITS: [RegExp, number, string][] = [
  [/restauration|repas|traiteur|hebergement|hotel/, 10, 'restauration, hébergement : 10 %'],
  [/\blivre|ouvrage/, 5.5, 'livres : taux réduit de 5,5 %'],
  [/formation/, 0, 'formation professionnelle : exonérée si l’organisme est déclaré (sinon 20 %)'],
];

const RAISON_CATEGORIE: Partial<Record<CategorieCharge, string>> = {
  salairesEtCharges: 'salaires et charges sociales : pas de TVA',
  remunerationDirigeant: 'rémunération du dirigeant : pas de TVA',
  impotsEtTaxes: 'impôts et taxes : pas de TVA',
  amortissements: 'dotation aux amortissements : écriture sans TVA',
  chargesFinancieres: 'intérêts et frais financiers : exonérés de TVA',
};

/** Taux de TVA proposé pour une nouvelle saisie, avec sa raison. */
export function devinerTva(o: {
  libelle: string;
  nature: 'produit' | 'charge';
  categorie?: CategorieCharge;
  profil?: ProfilFiscal;
}): TvaDevinee {
  if (o.profil && o.profil.tva.assujetti === false) {
    return o.nature === 'produit'
      ? { taux: 0, raison: 'dossier non assujetti à la TVA : pas de TVA facturée' }
      : { taux: 0, raison: 'dossier non assujetti : TVA non récupérable, saisissez le montant payé TVA comprise' };
  }
  const lib = normaliser(o.libelle ?? '');
  if (o.nature === 'charge') {
    if (o.categorie && RAISON_CATEGORIE[o.categorie]) return { taux: 0, raison: RAISON_CATEGORIE[o.categorie]! };
    for (const [re, taux, raison] of REGLES_CHARGES) if (re.test(lib)) return { taux, raison };
    return { taux: 20, raison: 'taux normal de 20 %' };
  }
  for (const [re, taux, raison] of REGLES_PRODUITS) if (re.test(lib)) return { taux, raison };
  return { taux: 20, raison: 'taux normal de 20 %' };
}
