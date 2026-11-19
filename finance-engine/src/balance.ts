/**
 * Import d'une BALANCE comptable (alternative au FEC).
 *
 * Une balance donne le solde par compte sur une période, sans le détail des écritures
 * ni la ventilation mensuelle. On reconstruit donc :
 *  - le compte de résultat annuel (classes 6 et 7), réparti à plat sur 12 mois ;
 *  - les créances clients (solde 411) ; le solde de trésorerie (comptes 5) est celui de l'arrêté :
 *    le solde initial (1er janvier) s'en déduit en retirant les flux reconstitués jusqu'à l'arrêté ;
 *  - le détail des charges par poste (un poste = un compte de classe 6).
 * La trésorerie mensuelle est approchée (lissée) faute de dates : à affiner avec un FEC.
 */
import type {
  EntreesMoteur,
  LignePnlMensuelle,
  LigneCashMensuelle,
  ParametrageFinancier,
  DetailFinancier,
  PosteCharge,
} from './types.ts';
import { parseMontant } from './fec/parse.ts';
import { categoriePourCompte, estTresorerie, estCompteClient } from './fec/mapping.ts';

export interface LigneBalance {
  compteNum: string;
  compteLib: string;
  /** Solde net : débit − crédit (positif = débiteur). */
  soldeNet: number;
}

function normaliser(nom: string): string {
  return nom.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z]/g, '');
}

/**
 * Découpe une ligne CSV en respectant les guillemets : « "120 000,00" » ou « "Prestations; services" »
 * restent un seul champ (le séparateur entre guillemets est du texte, « "" » est un guillemet).
 */
function decouperLigne(ligne: string, sep: string): string[] {
  const champs: string[] = [];
  let courant = '';
  let entreGuillemets = false;
  for (let i = 0; i < ligne.length; i++) {
    const ch = ligne[i];
    if (entreGuillemets) {
      if (ch !== '"') courant += ch;
      else if (ligne[i + 1] === '"') {
        courant += '"';
        i++;
      } else entreGuillemets = false;
    } else if (ch === '"' && courant.trim() === '') {
      entreGuillemets = true;
      courant = '';
    } else if (ch === sep) {
      champs.push(courant);
      courant = '';
    } else courant += ch;
  }
  champs.push(courant);
  return champs;
}

function detecterSeparateur(entete: string): string {
  const candidats = ['\t', ';', ',', '|'];
  let best = '\t';
  let max = -1;
  for (const sep of candidats) {
    const n = decouperLigne(entete, sep).length;
    if (n > max) {
      max = n;
      best = sep;
    }
  }
  return best;
}

/** Solde signé (positif = débiteur), avec un sens éventuel : colonne « Sens » ou suffixe « D » / « C ». */
function parseSolde(valeur: string, sensColonne: string): number {
  const v = valeur.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
  const suffixe = /^(.*\d)\s*(D|DB|DEB|DEBIT|DEBITEUR|C|CR|CRED|CREDIT|CREDITEUR)\.?$/i.exec(v);
  const montant = parseMontant(suffixe ? suffixe[1] : valeur);
  const sens = (suffixe ? suffixe[2] : sensColonne).trim().toUpperCase();
  if (sens.startsWith('C')) return -Math.abs(montant);
  if (sens.startsWith('D')) return Math.abs(montant);
  return montant;
}

/**
 * Parse une balance en lignes {compte, libellé, solde net débiteur}.
 * Colonnes de montant, par ordre de préférence :
 *  1. « Solde débiteur » / « Solde créditeur » ;
 *  2. « Solde » signé (ou avec un sens D/C) ;
 *  3. mouvements « Débit » / « Crédit » (« Mouvements débit », « Mvt débit »…), augmentés des
 *     colonnes « Débit antérieur » / « Crédit antérieur » (report, à-nouveaux) si elles existent.
 */
export function parseBalance(contenu: string): LigneBalance[] {
  const lignes = contenu.replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim() !== '');
  if (lignes.length < 2) return [];

  const sep = detecterSeparateur(lignes[0]);
  const entete = decouperLigne(lignes[0], sep).map(normaliser);
  const col = (...noms: string[]) => {
    for (const n of noms) {
      const i = entete.indexOf(n);
      if (i !== -1) return i;
    }
    return -1;
  };

  const iCompte = col('comptenum', 'compte', 'numerodecompte', 'numero', 'ncompte', 'numcompte');
  const iLib = col('comptelib', 'libelle', 'intitule', 'libellecompte', 'nom');
  const iSoldeDeb = col('soldedebiteur', 'soldedebit', 'soldedb');
  const iSoldeCred = col('soldecrediteur', 'soldecredit', 'soldecr');
  const iSolde = col('solde', 'soldenet', 'soldefinal', 'soldefin', 'soldefindeperiode', 'soldecloture');
  const iSens = col('sens', 'senssolde', 'sensdusolde', 'dc');
  const iDebit = col(
    'debit', 'mouvementsdebit', 'mouvementdebit', 'mvtdebit', 'mvtsdebit', 'debitmouvements', 'debitmouvement',
    'debitperiode', 'debitdelaperiode', 'totaldebit', 'debitcumule', 'cumuldebit',
  );
  const iCredit = col(
    'credit', 'mouvementscredit', 'mouvementcredit', 'mvtcredit', 'mvtscredit', 'creditmouvements', 'creditmouvement',
    'creditperiode', 'creditdelaperiode', 'totalcredit', 'creditcumule', 'cumulcredit',
  );
  const iDebitAnt = col('debitanterieur', 'anterieurdebit', 'reportdebit', 'debitreport', 'debitanouveau', 'anouveaudebit');
  const iCreditAnt = col('creditanterieur', 'anterieurcredit', 'reportcredit', 'creditreport', 'creditanouveau', 'anouveaucredit');

  const out: LigneBalance[] = [];
  for (let l = 1; l < lignes.length; l++) {
    const champs = decouperLigne(lignes[l], sep);
    const get = (i: number) => (i >= 0 && i < champs.length ? champs[i].trim() : '');
    const compteNum = get(iCompte);
    if (!compteNum) continue;

    let soldeNet = 0;
    if (iSoldeDeb >= 0 || iSoldeCred >= 0) {
      soldeNet = parseMontant(get(iSoldeDeb)) - parseMontant(get(iSoldeCred));
    } else if (iSolde >= 0) {
      soldeNet = parseSolde(get(iSolde), get(iSens)); // signé : positif = débiteur
    } else if (iDebit >= 0 || iCredit >= 0 || iDebitAnt >= 0 || iCreditAnt >= 0) {
      soldeNet = parseMontant(get(iDebitAnt)) + parseMontant(get(iDebit)) - parseMontant(get(iCreditAnt)) - parseMontant(get(iCredit));
    }
    out.push({ compteNum, compteLib: get(iLib), soldeNet: Math.round(soldeNet * 100) / 100 || 0 });
  }
  return out;
}

export interface EntreesDepuisBalance {
  pnl: LignePnlMensuelle[];
  cash: LigneCashMensuelle[];
  creancesClients: number;
  /** Solde au 1er janvier : solde banque à l'arrêté − flux nets reconstitués des mois 0 à l'arrêté. */
  soldeInitialTresorerie: number;
  detail: DetailFinancier;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Catégories de charges (classe 6), pour figer et cumuler mois par mois. */
/** Lignes agrégées du compte de résultat (hors ventilations optionnelles « dont… »). */
const CATEGORIES: Exclude<keyof LignePnlMensuelle, `dont${string}` | 'tvaDeductibleInvestissements'>[] = [
  'caHt', 'achatsMarchandisesMp', 'autresAchatsChargesExternes', 'salairesEtCharges',
  'impotsEtTaxes', 'chargesFinancieres', 'chargesExceptionnelles', 'amortissements',
];

/** Totaux (cumulés) d'une balance : par catégorie, créances, trésorerie et postes de charges. */
export interface TotauxBalance {
  pnl: LignePnlMensuelle;
  creancesClients: number;
  soldeTresorerie: number;
  charges: PosteCharge[];
  /** Part du CA (pnl.caHt) venant des comptes 70, seule soumise à TVA (le reste : autres produits 71-79). */
  caComptes70: number;
  /** Part des autres achats et charges externes en comptes 60-62, soumise à TVA (hors 65). */
  chargesExternesAvecTva: number;
}

type ProfilFiscalDossier = NonNullable<EntreesMoteur['profilFiscal']>;

/**
 * Taux de TVA pour approcher les flux TTC d'une balance : 0 si le profil dit non assujetti,
 * le taux du profil s'il est renseigné, 20 % sinon.
 */
function tauxTvaFlux(profil?: ProfilFiscalDossier): number {
  if (!profil?.tva) return 0.2;
  if (profil.tva.assujetti === false) return 0;
  const t = profil.tva.taux;
  return typeof t === 'number' && t > 0 && t < 1 ? t : 0.2;
}

/**
 * Lignes de détail d'une balance, sans ses sous-totaux (qui seraient sinon additionnés aux comptes
 * qu'ils totalisent) :
 *  - compte ou libellé contenant le mot « total » / « totaux » (« Total classe 7 », « Sous-total 60 »),
 *    ou compte contenant « classe » ;
 *  - compte préfixe strict d'un autre compte de la même balance (« 60 » ou « 606 » si « 606100 » existe).
 * Le mot est cherché entier : un libellé « TotalEnergies » n'est pas un total.
 */
export function lignesDeDetail(lignes: LigneBalance[]): LigneBalance[] {
  const comptes = [...new Set(lignes.map((l) => l.compteNum.trim()))];
  return lignes.filter((l) => {
    const c = l.compteNum.trim();
    if (/total|classe/i.test(c) || /\b(sous[-\s]?)?tota(l|ux)\b/i.test(l.compteLib)) return false;
    return !comptes.some((autre) => autre.length > c.length && autre.startsWith(c));
  });
}

export function totauxBalance(toutesLignes: LigneBalance[]): TotauxBalance {
  const lignes = lignesDeDetail(toutesLignes);
  const pnl: LignePnlMensuelle = {
    caHt: 0, achatsMarchandisesMp: 0, autresAchatsChargesExternes: 0, salairesEtCharges: 0,
    impotsEtTaxes: 0, chargesFinancieres: 0, chargesExceptionnelles: 0, amortissements: 0,
  };
  let creancesClients = 0;
  let soldeTresorerie = 0;
  let caComptes70 = 0;
  let chargesExternesAvecTva = 0;
  const chargesMap = new Map<string, PosteCharge>();

  for (const e of lignes) {
    if (estCompteClient(e.compteNum)) creancesClients += e.soldeNet;
    if (estTresorerie(e.compteNum)) soldeTresorerie += e.soldeNet;

    const cat = categoriePourCompte(e.compteNum);
    const p2 = e.compteNum.replace(/\D/g, '').slice(0, 2);
    if (cat === 'caHt') caComptes70 += -e.soldeNet;
    if (cat === 'autresAchatsChargesExternes' && (p2 === '60' || p2 === '61' || p2 === '62')) chargesExternesAvecTva += e.soldeNet;
    switch (cat) {
      case 'caHt':
      case 'autresProduits':
        pnl.caHt += -e.soldeNet; // produits = créditeurs
        break;
      case 'achatsMarchandisesMp': pnl.achatsMarchandisesMp += e.soldeNet; break;
      case 'autresAchatsChargesExternes': pnl.autresAchatsChargesExternes += e.soldeNet; break;
      case 'salairesEtCharges': pnl.salairesEtCharges += e.soldeNet; break;
      case 'impotsEtTaxes': pnl.impotsEtTaxes += e.soldeNet; break;
      case 'chargesFinancieres': pnl.chargesFinancieres += e.soldeNet; break;
      case 'chargesExceptionnelles': pnl.chargesExceptionnelles += e.soldeNet; break;
      case 'amortissements': pnl.amortissements += e.soldeNet; break;
      default: break;
    }

    const estCharge =
      cat === 'achatsMarchandisesMp' || cat === 'autresAchatsChargesExternes' ||
      cat === 'salairesEtCharges' || cat === 'impotsEtTaxes' || cat === 'chargesFinancieres' ||
      cat === 'chargesExceptionnelles' || cat === 'amortissements';
    if (estCharge && e.soldeNet > 0) {
      chargesMap.set(e.compteNum, {
        compte: e.compteNum,
        libelle: e.compteLib || e.compteNum,
        montant: e.soldeNet,
        fixe: cat !== 'achatsMarchandisesMp',
      });
    }
  }

  for (const c of CATEGORIES) pnl[c] = r2(pnl[c]);
  const charges = [...chargesMap.values()].map((p) => ({ ...p, montant: r2(p.montant) })).sort((a, b) => b.montant - a.montant);
  return {
    pnl, creancesClients: r2(creancesClients), soldeTresorerie: r2(soldeTresorerie), charges,
    caComptes70: r2(caComptes70), chargesExternesAvecTva: r2(chargesExternesAvecTva),
  };
}

/** Répartit un total sur les `nbMois` premiers mois (le dernier absorbe l'arrondi), reste à 0. */
function repartirSur(annuel: number, nbMois: number): number[] {
  const total = r2(annuel);
  const n = Math.max(1, Math.min(12, nbMois));
  const arr = Array<number>(12).fill(0);
  const base = r2(total / n);
  for (let i = 0; i < n - 1; i++) arr[i] = base;
  arr[n - 1] = r2(total - base * (n - 1));
  return arr;
}

/**
 * Construit les entrées depuis une balance.
 * @param moisArrete Mois d'arrêté (0-11) d'une balance cumulée : le cumulé est réparti sur
 *   les mois écoulés (0..moisArrete), les mois suivants restent à zéro. Défaut : toute l'année.
 * @param profil Profil fiscal du dossier, s'il est connu : non assujetti → flux sans TVA.
 *   La TVA (20 % à défaut) ne s'applique qu'au CA des comptes 70 et aux achats et charges
 *   externes (60, 61, 62) ; salaires, impôts, charges financières, 65 et autres produits restent HT.
 */
export function construireEntreesDepuisBalance(
  lignes: LigneBalance[],
  moisArrete = 11,
  profil?: ProfilFiscalDossier,
): EntreesDepuisBalance {
  const t = totauxBalance(lignes);
  const nb = Math.max(1, Math.min(12, moisArrete + 1));
  const rep = (v: number) => repartirSur(v, nb);
  const caR = rep(t.pnl.caHt), achR = rep(t.pnl.achatsMarchandisesMp), aaceR = rep(t.pnl.autresAchatsChargesExternes),
    salR = rep(t.pnl.salairesEtCharges), impR = rep(t.pnl.impotsEtTaxes), finR = rep(t.pnl.chargesFinancieres),
    excR = rep(t.pnl.chargesExceptionnelles), amoR = rep(t.pnl.amortissements);
  const pnl: LignePnlMensuelle[] = Array.from({ length: 12 }, (_, i) => ({
    caHt: caR[i], achatsMarchandisesMp: achR[i], autresAchatsChargesExternes: aaceR[i], salairesEtCharges: salR[i],
    impotsEtTaxes: impR[i], chargesFinancieres: finR[i], chargesExceptionnelles: excR[i], amortissements: amoR[i],
  }));

  const tva = tauxTvaFlux(profil);
  const chargesTotales = t.pnl.achatsMarchandisesMp + t.pnl.autresAchatsChargesExternes + t.pnl.salairesEtCharges +
    t.pnl.impotsEtTaxes + t.pnl.chargesFinancieres + t.pnl.chargesExceptionnelles;
  const encR = repartirSur(t.pnl.caHt + t.caComptes70 * tva, nb);
  const decR = repartirSur(chargesTotales + (t.pnl.achatsMarchandisesMp + t.chargesExternesAvecTva) * tva, nb);
  const cash: LigneCashMensuelle[] = Array.from({ length: 12 }, (_, i) => ({ encaissements: encR[i], decaissements: decR[i] }));

  // La balance donne le solde banque à l'arrêté, pas au 1er janvier : on retire les flux
  // reconstitués des mois 0..arrêté pour que le solde de fin du mois d'arrêté retombe sur la banque.
  let fluxNet = 0;
  for (let i = 0; i < nb; i++) fluxNet += encR[i] - decR[i];

  return {
    pnl,
    cash,
    creancesClients: t.creancesClients,
    soldeInitialTresorerie: r2(t.soldeTresorerie - fluxNet),
    detail: { charges: t.charges, clients: [] },
  };
}

/**
 * Avance un dossier avec une balance CUMULÉE arrêtée au mois `moisArrete` (0-11), façon logiciel comptable.
 * Les mois AVANT `moisArrete` sont figés ; `moisArrete` reçoit la différence entre le cumulé importé
 * et le cumulé déjà connu ; les mois SUIVANTS (prévisionnel) sont conservés.
 * La trésorerie du nouveau mois est approchée (une balance ne porte pas les flux datés).
 */
export function appliquerBalanceCumulee(
  actuel: EntreesMoteur,
  contenuBalance: string,
  moisArrete: number,
): EntreesMoteur {
  const m = Math.max(0, Math.min(11, moisArrete));
  const t = totauxBalance(parseBalance(contenuBalance));
  const pnl = actuel.pnl.map((x) => ({ ...x }));

  for (const c of CATEGORIES) {
    let cumulPrecedent = 0;
    for (let i = 0; i < m; i++) cumulPrecedent += pnl[i][c];
    pnl[m][c] = r2(t.pnl[c] - cumulPrecedent);
  }

  // Flux TTC du mois : TVA sur la part « comptes 70 » du CA et « 60-62 » des charges externes,
  // estimée par la proportion du cumulé ; achats (60) entièrement soumis ; le reste HT.
  const tva = tauxTvaFlux(actuel.profilFiscal);
  const part = (num: number, den: number) => (Math.abs(den) > 0.005 ? Math.min(1, Math.max(0, num / den)) : 1);
  const partCa70 = part(t.caComptes70, t.pnl.caHt);
  const partAaceTva = part(t.chargesExternesAvecTva, t.pnl.autresAchatsChargesExternes);
  const cash = actuel.cash.map((x) => ({ ...x }));
  const chargesMois = pnl[m].achatsMarchandisesMp + pnl[m].autresAchatsChargesExternes + pnl[m].salairesEtCharges +
    pnl[m].impotsEtTaxes + pnl[m].chargesFinancieres + pnl[m].chargesExceptionnelles;
  cash[m] = {
    encaissements: r2(pnl[m].caHt + pnl[m].caHt * partCa70 * tva),
    decaissements: r2(chargesMois + (pnl[m].achatsMarchandisesMp + pnl[m].autresAchatsChargesExternes * partAaceTva) * tva),
  };

  return {
    ...actuel,
    pnl,
    cash,
    creancesClients: t.creancesClients,
    detail: { charges: t.charges, clients: actuel.detail?.clients ?? [] },
  };
}

/** Chaîne complète : contenu balance → entrées moteur. */
export function entreesMoteurDepuisBalance(
  contenu: string,
  parametrage: Partial<ParametrageFinancier> = {},
  moisArrete = 11,
  profil?: ProfilFiscalDossier,
): { entrees: EntreesMoteur } {
  const bal = construireEntreesDepuisBalance(parseBalance(contenu), moisArrete, profil);
  const param: ParametrageFinancier = {
    soldeInitialTresorerie: bal.soldeInitialTresorerie,
    objectifCaAnnuel: 0,
    objectifRemunerationMensuelle: 0,
    moisSecuriteTresorerie: 2,
    objectifTauxMarque: 0.3,
    seuilChargesFixesPctCa: 0.3,
    objectifResultatNetAnnuel: 0,
    ...parametrage,
  };
  return {
    entrees: { parametrage: param, pnl: bal.pnl, cash: bal.cash, creancesClients: bal.creancesClients, detail: bal.detail },
  };
}
