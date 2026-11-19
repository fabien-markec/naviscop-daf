/**
 * Règles d'alerte (section 10 du cahier des charges).
 * Formulées en langage dirigeant, sans jargon comptable. Les seuils sont paramétrables.
 */
import type { EntreesMoteur } from './types.ts';
import { MOIS } from './types.ts';
import { calculerPnl, chargesFixesAnnuelles } from './pnl.ts';
import { calculerTresorerie, moisDuSolde } from './cashflow.ts';
import { capaciteRemunerationTresorerie } from './remuneration.ts';
import { calculerCashDisponible } from './cash-disponible.ts';
import { tresorerieApresFiscalite } from './profil-fiscal.ts';

export type NiveauAlerte = 'rouge' | 'orange';

export interface Alerte {
  code: string;
  niveau: NiveauAlerte;
  message: string;
  /** Mois concerné, si l'alerte est datée. */
  mois?: string;
}

function eur(n: number): string {
  return `${Math.round(n).toLocaleString('fr-FR')} €`;
}
function pct(n: number): string {
  return `${Math.round(n * 100)} %`;
}

/** @param moisReference mois affiché (cash disponible à la fin de ce mois). Défaut : mois du calendrier. */
export function evaluerAlertes(entrees: EntreesMoteur, moisClotureIndex = -1, moisReference?: number): Alerte[] {
  const { parametrage: p } = entrees;
  const pnl = calculerPnl(entrees.pnl);
  const treso = calculerTresorerie(p.soldeInitialTresorerie, entrees.cash, moisDuSolde(p.dateSoldeInitial));
  const alertes: Alerte[] = [];

  const seuilSecurite = p.moisSecuriteTresorerie * treso.decaissementMensuelMoyen;

  // 1. Trésorerie sous le seuil de sécurité (avec les causes probables).
  if (treso.soldeFinLePlusBas < 0) {
    alertes.push({
      code: 'tresorerie_critique',
      niveau: 'rouge',
      message: `En ${MOIS[treso.moisCritiqueIndex]}, votre trésorerie passe dans le rouge. Les leviers : accélérer vos encaissements, étaler vos charges (TVA, URSSAF), ou lisser vos gros décaissements.`,
      mois: MOIS[treso.moisCritiqueIndex],
    });
  } else if (treso.soldeFinLePlusBas < seuilSecurite) {
    alertes.push({
      code: 'tresorerie_fragile',
      niveau: 'orange',
      message: `Votre matelas de sécurité est mince en ${MOIS[treso.moisCritiqueIndex]}. Un imprévu et la trésorerie se tend. Reconstituez une réserve avant tout nouvel engagement.`,
      mois: MOIS[treso.moisCritiqueIndex],
    });
  }

  // 2. Cash réellement disponible faible malgré un solde bancaire positif.
  const cd = calculerCashDisponible(entrees, moisReference, undefined, moisClotureIndex);
  if (cd.soldeBancaire > 0 && cd.cashDisponible < 0) {
    alertes.push({
      code: 'cash_disponible_faible',
      niveau: 'rouge',
      message: `Votre compte affiche ${eur(cd.soldeBancaire)}, mais une fois vos provisions déduites (TVA, URSSAF, charges), il ne reste rien de réellement disponible. Ne prenez pas cet argent pour du cash libre.`,
    });
  } else if (cd.soldeBancaire > 0 && cd.cashDisponible < cd.soldeBancaire * 0.15) {
    alertes.push({
      code: 'cash_disponible_faible',
      niveau: 'orange',
      message: `Votre solde bancaire est positif, mais votre cash réellement disponible est faible (${eur(cd.cashDisponible)}) après provisions. Prudence avant toute dépense.`,
    });
  }

  // 2 bis. Échéance fiscale non couverte : la trésorerie tient, mais plus une fois les
  // cotisations et taxes projetées payées.
  const tf = tresorerieApresFiscalite(entrees, moisClotureIndex);
  if (tf && tf.moisNegatifApres >= 0 && treso.parMois[tf.moisNegatifApres].soldeFin >= 0) {
    const mois = MOIS[tf.moisNegatifApres];
    alertes.push({
      code: 'echeance_fiscale_tendue',
      niveau: 'rouge',
      message: `Votre trésorerie tient, mais elle ne couvre pas vos échéances fiscales : en ${mois}, une fois l'URSSAF, l'impôt et la TVA payés, vous passez dans le rouge. Provisionnez ces montants dès maintenant.`,
      mois,
    });
  }

  // 3. Marge : sous l'objectif, et/ou en baisse alors que le CA monte.
  if (pnl.annuel.caHt > 0 && pnl.annuel.tauxMarqueBrute < p.objectifTauxMarque) {
    alertes.push({
      code: 'marge_insuffisante',
      niveau: pnl.annuel.tauxMarqueBrute < p.objectifTauxMarque * 0.75 ? 'rouge' : 'orange',
      message: `Sur chaque euro facturé, vous gardez ${pct(pnl.annuel.tauxMarqueBrute)}, sous votre objectif de ${pct(p.objectifTauxMarque)}. Le problème n'est pas de vendre plus, mais de mieux vendre (prix ou coûts d'achat).`,
    });
  }
  // Tendance : CA en hausse mais marge en baisse (2e semestre vs 1er).
  const som = (arr: typeof entrees.pnl, get: (m: (typeof entrees.pnl)[number]) => number) => arr.reduce((a, m) => a + get(m), 0);
  const h1 = entrees.pnl.slice(0, 6);
  const h2 = entrees.pnl.slice(6);
  const caH1 = som(h1, (m) => m.caHt);
  const caH2 = som(h2, (m) => m.caHt);
  const margeRate = (arr: typeof entrees.pnl) => {
    const ca = som(arr, (m) => m.caHt);
    return ca > 0 ? (ca - som(arr, (m) => m.achatsMarchandisesMp)) / ca : 0;
  };
  if (caH1 > 0 && caH2 > caH1 * 1.02 && margeRate(h2) < margeRate(h1) - 0.02) {
    alertes.push({
      code: 'marge_en_baisse',
      niveau: 'orange',
      message: `Vous vendez plus qu'en début d'année, mais vous gardez moins sur chaque euro facturé. Votre croissance ne se transforme pas en résultat : à surveiller.`,
    });
  }

  // 4. Charges fixes trop lourdes : seules les charges déclarées « fixe » comptent
  // (pas la rémunération du dirigeant, l'URSSAF ou les charges ponctuelles).
  const chargesFixes = chargesFixesAnnuelles(entrees).montant;
  if (pnl.annuel.caHt > 0 && chargesFixes / pnl.annuel.caHt > p.seuilChargesFixesPctCa) {
    alertes.push({
      code: 'charges_fixes_lourdes',
      niveau: 'orange',
      message: `Vos charges fixes pèsent ${pct(chargesFixes / pnl.annuel.caHt)} de votre chiffre d'affaires. Votre modèle est rigide : chaque euro de charge en moins tombe direct dans votre poche.`,
    });
  }

  // 5. Dépendance à un client (risque commercial).
  const clients = entrees.detail?.clients ?? [];
  const caClients = clients.reduce((a, c) => a + c.caHt, 0);
  if (clients.length > 0 && caClients > 0 && clients[0].caHt / caClients >= 0.35) {
    alertes.push({
      code: 'dependance_client',
      niveau: 'orange',
      message: `${clients[0].nom} représente ${pct(clients[0].caHt / caClients)} de votre chiffre d'affaires. Perdre ce client fragiliserait fortement l'entreprise : sécurisez la relation et développez d'autres comptes.`,
    });
  }

  // Rémunération visée au-delà de la capacité (formule de Michaël : trésorerie de fin d'année
  // + rémunération déjà saisie − seuil minimal, charges sociales du supplément comprises).
  const cap = capaciteRemunerationTresorerie(entrees, moisClotureIndex);
  if (p.objectifRemunerationMensuelle > 0 && cap.mensuelle < p.objectifRemunerationMensuelle) {
    alertes.push({
      code: 'remuneration_insuffisante',
      niveau: 'orange',
      message: `Votre trésorerie ne permet pas de vous verser durablement ${eur(p.objectifRemunerationMensuelle)} par mois : votre capacité est d'environ ${eur(cap.mensuelle)} par mois (trésorerie prévue fin d'année + rémunération déjà saisie − matelas de sécurité).`,
    });
  }

  // Chiffre d'affaires prévu à fin d'année sous l'objectif (retour Michaël du 18/11, n° 13).
  if (p.objectifCaAnnuel > 0 && pnl.annuel.caHt < p.objectifCaAnnuel) {
    alertes.push({
      code: 'ca_sous_objectif',
      niveau: 'orange',
      message: `Le chiffre d'affaires prévu à fin d'année (${eur(pnl.annuel.caHt)}) n'atteint que ${pct(pnl.annuel.caHt / p.objectifCaAnnuel)} de votre objectif de ${eur(p.objectifCaAnnuel)} : il manque ${eur(p.objectifCaAnnuel - pnl.annuel.caHt)}.`,
    });
  }

  // Résultat sous l'objectif.
  if (pnl.annuel.resultatNet < p.objectifResultatNetAnnuel) {
    alertes.push({
      code: 'rentabilite_faible',
      niveau: 'orange',
      message: `Votre activité ne dégage pas le résultat attendu (${eur(pnl.annuel.resultatNet)} contre ${eur(p.objectifResultatNetAnnuel)} visés).`,
    });
  }

  return alertes;
}

/** Objectif atteint : pendant positif d'une alerte, avec le chiffre et l'objectif. */
export interface ObjectifAtteint {
  code: string;
  message: string;
  /** Atteint de justesse (à surveiller). */
  deJustesse?: boolean;
}

/** Pourcentage à une décimale (« 29,8 % »), pour les comparaisons serrées avec un seuil. */
function pct1(n: number): string {
  return `${(Math.round(n * 1000) / 10).toLocaleString('fr-FR')} %`;
}

/**
 * Ce qui va bien : mêmes contrôles que `evaluerAlertes`, quand l'objectif est tenu. Un contrôle
 * sans objectif renseigné (0) ne produit rien.
 */
export function evaluerObjectifsAtteints(entrees: EntreesMoteur, moisClotureIndex = -1): ObjectifAtteint[] {
  const { parametrage: p } = entrees;
  const pnl = calculerPnl(entrees.pnl);
  const treso = calculerTresorerie(p.soldeInitialTresorerie, entrees.cash, moisDuSolde(p.dateSoldeInitial));
  const ok: ObjectifAtteint[] = [];

  // Trésorerie : jamais sous le matelas de sécurité.
  const seuilSecurite = p.moisSecuriteTresorerie * treso.decaissementMensuelMoyen;
  if (p.moisSecuriteTresorerie > 0 && treso.soldeFinLePlusBas >= seuilSecurite) {
    ok.push({
      code: 'tresorerie_solide',
      message: `Votre trésorerie ne descend jamais sous votre matelas de sécurité de ${p.moisSecuriteTresorerie} mois de charges (point bas : ${eur(treso.soldeFinLePlusBas)} en ${MOIS[treso.moisCritiqueIndex].toLowerCase()}).`,
      deJustesse: treso.soldeFinLePlusBas < seuilSecurite * 1.1,
    });
  }

  // Échéances fiscales couvertes toute l'année.
  const tf = tresorerieApresFiscalite(entrees, moisClotureIndex);
  if (tf && tf.moisNegatifApres < 0 && treso.soldeFinLePlusBas >= 0) {
    ok.push({ code: 'echeances_couvertes', message: `Vos échéances URSSAF, impôt et TVA sont couvertes par la trésorerie toute l'année.` });
  }

  // Marge au-dessus de l'objectif.
  if (p.objectifTauxMarque > 0 && pnl.annuel.caHt > 0 && pnl.annuel.tauxMarqueBrute >= p.objectifTauxMarque) {
    ok.push({
      code: 'marge_atteinte',
      message: `Marge tenue : vous gardez ${pct(pnl.annuel.tauxMarqueBrute)} de chaque euro facturé, pour un objectif de ${pct(p.objectifTauxMarque)}.`,
      deJustesse: pnl.annuel.tauxMarqueBrute < p.objectifTauxMarque + 0.02,
    });
  }

  // Charges fixes sous le seuil.
  const chargesFixes = chargesFixesAnnuelles(entrees).montant;
  if (p.seuilChargesFixesPctCa > 0 && pnl.annuel.caHt > 0 && chargesFixes / pnl.annuel.caHt <= p.seuilChargesFixesPctCa) {
    const poids = chargesFixes / pnl.annuel.caHt;
    const juste = poids > p.seuilChargesFixesPctCa - 0.02;
    ok.push({
      code: 'charges_fixes_maitrisees',
      message: `Charges fixes maîtrisées : ${pct1(poids)} du chiffre d'affaires, sous votre seuil de ${pct(p.seuilChargesFixesPctCa)}${juste ? ', mais tout près : une charge fixe de plus et l’alerte revient' : ''}.`,
      deJustesse: juste,
    });
  }

  // Clientèle diversifiée.
  const clients = entrees.detail?.clients ?? [];
  const caClients = clients.reduce((a, c) => a + c.caHt, 0);
  if (clients.length > 1 && caClients > 0 && clients[0].caHt / caClients < 0.35) {
    ok.push({
      code: 'clientele_diversifiee',
      message: `Clientèle diversifiée : votre premier client (${clients[0].nom}) pèse ${pct(clients[0].caHt / caClients)} du chiffre d'affaires.`,
    });
  }

  // Rémunération visée finançable par la trésorerie (formule de Michaël).
  const cap = capaciteRemunerationTresorerie(entrees, moisClotureIndex);
  if (p.objectifRemunerationMensuelle > 0 && cap.mensuelle >= p.objectifRemunerationMensuelle) {
    ok.push({
      code: 'remuneration_financee',
      message: `Votre trésorerie finance votre rémunération de ${eur(p.objectifRemunerationMensuelle)} par mois : capacité d'environ ${eur(cap.mensuelle)} par mois.`,
      deJustesse: cap.mensuelle < p.objectifRemunerationMensuelle * 1.1,
    });
  }

  // Chiffre d'affaires de fin d'année.
  if (p.objectifCaAnnuel > 0 && pnl.annuel.caHt >= p.objectifCaAnnuel) {
    ok.push({
      code: 'ca_atteint',
      message: `Chiffre d'affaires prévu à fin d'année : ${eur(pnl.annuel.caHt)}, votre objectif de ${eur(p.objectifCaAnnuel)} est atteint (${pct(pnl.annuel.caHt / p.objectifCaAnnuel)}).`,
    });
  }

  // Résultat de fin d'année.
  if (p.objectifResultatNetAnnuel > 0 && pnl.annuel.resultatNet >= p.objectifResultatNetAnnuel) {
    ok.push({
      code: 'resultat_atteint',
      message: `Résultat prévu à fin d'année : ${eur(pnl.annuel.resultatNet)}, au-dessus de votre objectif de ${eur(p.objectifResultatNetAnnuel)}.`,
    });
  }

  return ok;
}
