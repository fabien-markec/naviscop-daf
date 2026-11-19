/**
 * Plan de trésorerie détaillé (même présentation que le résultat détaillé) : encaissements et
 * décaissements par origine, chaque saisie dépliable, puis prélèvements fiscaux et solde après
 * fiscalité. Montants TTC, mois 0-11.
 *
 * La contribution de chaque saisie est obtenue en la fusionnant seule sur une base vide : la
 * fusion étant additive, la somme des lignes redonne exactement la trésorerie du plan.
 */
import type { EntreesMoteur } from './types.ts';
import { fusionnerPrevisionnels, type MouvementPrevisionnel, type CategorieCharge } from './previsionnel.ts';
import { calculerTresorerie, moisDuSolde } from './cashflow.ts';
import { projeterFiscalite, moisFiscalOuvert } from './profil-fiscal.ts';

export interface LigneDetailTreso {
  cle: string;
  libelle: string;
  valeurs: number[];
  /** Saisies qui composent la ligne (dépliables). */
  enfants?: LigneDetailTreso[];
}

export interface DetailTresorerie {
  /** Premier mois suivi (mois du solde initial). */
  moisDepart: number;
  soldeDebut: number[];
  soldeFin: number[];
  variation: number[];
  encaissements: { total: number[]; groupes: LigneDetailTreso[] };
  decaissements: { total: number[]; groupes: LigneDetailTreso[] };
  /** Prélèvements fiscaux projetés (URSSAF, impôt, TVA), mois non clôturés. Absent sans profil. */
  fiscal?: { total: number[]; lignes: LigneDetailTreso[] };
  soldeApres?: number[];
}

const zero = () => Array(12).fill(0) as number[];
const r = (n: number) => Math.round(n * 100) / 100;
const plus = (a: number[], b: number[]) => a.map((v, i) => r(v + b[i]));
const nonNul = (v: number[]) => v.some((x) => Math.abs(x) >= 0.005);

const LIBELLE_CATEGORIE: Record<CategorieCharge, string> = {
  achatsMarchandisesMp: 'Achats',
  autresAchatsChargesExternes: 'Charges externes',
  salairesEtCharges: 'Salaires et charges',
  remunerationDirigeant: 'Rémunération du dirigeant',
  impotsEtTaxes: 'Impôts et taxes',
  chargesFinancieres: 'Charges financières',
  chargesExceptionnelles: 'Charges exceptionnelles',
  amortissements: 'Dotations aux amortissements',
};

/** Groupe de lignes : total = somme des enfants ; groupes vides écartés. */
function groupe(cle: string, libelle: string, enfants: LigneDetailTreso[]): LigneDetailTreso | null {
  const utiles = enfants.filter((e) => nonNul(e.valeurs));
  if (utiles.length === 0) return null;
  return { cle, libelle, valeurs: utiles.reduce((acc, e) => plus(acc, e.valeurs), zero()), enfants: utiles };
}

/**
 * @param base entrées de base du dossier (réalisé importé ou saisi dans le plan)
 * @param entrees entrées complètes (base + saisies), celles du plan de trésorerie
 */
export function calculerDetailTresorerie(
  base: EntreesMoteur,
  mouvements: MouvementPrevisionnel[],
  entrees: EntreesMoteur,
  moisClotureIndex = -1,
  exercice?: number,
): DetailTresorerie {
  const vide: EntreesMoteur = { ...base, pnl: base.pnl.map((m) => ({ ...m, ...zeroPnl })), cash: base.cash.map(() => ({ encaissements: 0, decaissements: 0 })), chargesFixes: [] };
  const flux = (mv: MouvementPrevisionnel) => fusionnerPrevisionnels(vide, [mv], moisClotureIndex, exercice).cash;

  const enc = { clients: [] as LigneDetailTreso[], emprunts: [] as LigneDetailTreso[], banque: [] as LigneDetailTreso[] };
  const dec = { investissements: [] as LigneDetailTreso[], banque: [] as LigneDetailTreso[] };
  const parCategorie = new Map<CategorieCharge, LigneDetailTreso[]>();

  for (const mv of mouvements) {
    const c = flux(mv);
    const e = c.map((x) => r(x.encaissements));
    const d = c.map((x) => r(x.decaissements));
    const ligne = (valeurs: number[]): LigneDetailTreso => ({ cle: mv.id, libelle: mv.libelle || 'Sans libellé', valeurs });
    switch (mv.type) {
      case 'facture_a_venir':
        enc.clients.push(ligne(e));
        break;
      case 'charge_prevue': {
        const cat = mv.categorie ?? 'autresAchatsChargesExternes';
        parCategorie.set(cat, [...(parCategorie.get(cat) ?? []), ligne(d)]);
        break;
      }
      case 'investissement':
        dec.investissements.push(ligne(d));
        if (nonNul(e)) enc.emprunts.push({ cle: `${mv.id}-emprunt`, libelle: `Emprunt ${mv.libelle}`, valeurs: e });
        break;
      case 'mouvement_bancaire':
        if (mv.sensCash === 'entree') enc.banque.push(ligne(e));
        else dec.banque.push(ligne(d));
        break;
    }
  }

  const realiseEnc = base.cash.map((c) => r(c.encaissements));
  const realiseDec = base.cash.map((c) => r(c.decaissements));
  // Sorties ajoutées après les saisies (à l'IS : rémunération objectif versée par la société).
  const sommeSaisies = (liste: LigneDetailTreso[]) => liste.reduce((acc, l) => plus(acc, l.valeurs), zero());
  const dejaVentile = plus(
    plus(realiseDec, sommeSaisies([...parCategorie.values()].flat())),
    plus(sommeSaisies(dec.investissements), sommeSaisies(dec.banque)),
  );
  const remuParametrage = entrees.cash.map((c, i) => r(c.decaissements - dejaVentile[i]));
  if (nonNul(remuParametrage)) {
    parCategorie.set('remunerationDirigeant', [
      ...(parCategorie.get('remunerationDirigeant') ?? []),
      { cle: 'remu-objectif', libelle: 'Rémunération (objectif du paramétrage)', valeurs: remuParametrage },
    ]);
  }
  const groupesEnc = [
    nonNul(realiseEnc) ? { cle: 'realise-enc', libelle: 'Réalisé (import ou saisie du plan)', valeurs: realiseEnc } : null,
    groupe('clients', 'Encaissements clients', enc.clients),
    groupe('emprunts', 'Emprunts débloqués', enc.emprunts),
    groupe('banque-enc', 'Opérations bancaires (entrées)', enc.banque),
  ].filter(Boolean) as LigneDetailTreso[];
  const groupesDec = [
    nonNul(realiseDec) ? { cle: 'realise-dec', libelle: 'Réalisé (import ou saisie du plan)', valeurs: realiseDec } : null,
    ...(Object.keys(LIBELLE_CATEGORIE) as CategorieCharge[]).map((cat) => groupe(`cat-${cat}`, LIBELLE_CATEGORIE[cat], parCategorie.get(cat) ?? [])),
    groupe('investissements', 'Investissements et mensualités d’emprunt', dec.investissements),
    groupe('banque-dec', 'Opérations bancaires (sorties)', dec.banque),
  ].filter(Boolean) as LigneDetailTreso[];

  const p = entrees.parametrage;
  const depart = moisDuSolde(p.dateSoldeInitial);
  const treso = calculerTresorerie(p.soldeInitialTresorerie, entrees.cash, depart);
  const detail: DetailTresorerie = {
    moisDepart: depart,
    soldeDebut: treso.parMois.map((m) => r(m.soldeDebut)),
    soldeFin: treso.parMois.map((m) => r(m.soldeFin)),
    variation: treso.parMois.map((m) => r(m.variation)),
    encaissements: { total: entrees.cash.map((c) => r(c.encaissements)), groupes: groupesEnc },
    decaissements: { total: entrees.cash.map((c) => r(c.decaissements)), groupes: groupesDec },
  };

  if (entrees.profilFiscal) {
    const proj = projeterFiscalite(entrees, entrees.profilFiscal);
    const ouvert = (i: number) => moisFiscalOuvert(i, moisClotureIndex, depart);
    const lignes: LigneDetailTreso[] = [
      { cle: 'urssaf', libelle: 'URSSAF', valeurs: proj.parMois.map((m, i) => (ouvert(i) ? r(m.urssaf) : 0)) },
      { cle: 'impot', libelle: 'Impôt', valeurs: proj.parMois.map((m, i) => (ouvert(i) ? r(m.impot) : 0)) },
      { cle: 'tva', libelle: 'TVA', valeurs: proj.parMois.map((m, i) => (ouvert(i) ? r(m.tva) : 0)) },
    ].filter((l) => nonNul(l.valeurs));
    if (lignes.length > 0) {
      const total = lignes.reduce((acc, l) => plus(acc, l.valeurs), zero());
      let cumul = 0;
      detail.fiscal = { total, lignes };
      detail.soldeApres = detail.soldeFin.map((s, i) => {
        cumul += total[i];
        return r(s - cumul);
      });
    }
  }
  return detail;
}

const zeroPnl = {
  caHt: 0,
  achatsMarchandisesMp: 0,
  autresAchatsChargesExternes: 0,
  salairesEtCharges: 0,
  impotsEtTaxes: 0,
  chargesFinancieres: 0,
  chargesExceptionnelles: 0,
  amortissements: 0,
  dontChargesFixes: undefined,
  dontRemunerationDirigeant: undefined,
  dontChargesSocialesAuto: undefined,
  tvaDeductibleInvestissements: undefined,
  dontCaSaisi: undefined,
  dontTvaCollecteeSaisie: undefined,
  dontAchatsSaisis: undefined,
  dontTvaDeductibleSaisie: undefined,
};
