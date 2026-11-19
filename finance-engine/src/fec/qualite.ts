/**
 * Contrôle qualité du FEC à l'import : fraîcheur (dernière écriture) et cohérence
 * mensuelle (détection d'un mois au CA anormalement bas → écritures manquantes).
 */
import type { EcritureFec } from './types.ts';
import { MOIS } from '../types.ts';
import { lignesOuverture } from './mapping.ts';
import { ligneRejetee, lireDateFec } from './parse.ts';

export interface MessageQualiteFec {
  niveau: 'info' | 'attention';
  texte: string;
}

export interface DiagnosticFec {
  anneeExercice: number;
  dernierMoisActif: number | null;
  /** Indices des mois jugés incomplets (CA anormalement bas ou vide). */
  moisSuspects: number[];
  messages: MessageQualiteFec[];
}

function chiffres(compteNum: string): string {
  return compteNum.replace(/\D/g, '');
}

function eur(n: number): string {
  return `${Math.round(n).toLocaleString('fr-FR')} €`;
}

const deux = (n: number) => String(n).padStart(2, '0');

/**
 * @param ref date de référence (aujourd'hui) pour juger la fraîcheur — optionnelle.
 */
export function diagnostiquerFec(
  ecritures: EcritureFec[],
  ref?: { annee: number; moisIndex: number },
): DiagnosticFec {
  const caParMois = new Array(12).fill(0);
  const nbParMois = new Array(12).fill(0);
  const compteAnnees: Record<number, number> = {};

  // Lignes à la date illisible : écartées des calculs, signalées ici.
  const rejetees = ecritures.filter(ligneRejetee);
  const messagesRejet: MessageQualiteFec[] = [];
  if (rejetees.length > 0) {
    const n = rejetees.length;
    const exemple = rejetees.find((e) => e.dateBrute.trim() !== '')?.dateBrute.trim();
    messagesRejet.push({
      niveau: 'attention',
      texte: `${n} ligne${n > 1 ? 's' : ''} rejetée${n > 1 ? 's' : ''} : date d'écriture illisible ou invalide${exemple ? ` (ex. « ${exemple} »)` : ' (date vide)'}. Ces lignes ne sont pas prises en compte ; formats attendus : AAAAMMJJ, JJ/MM/AAAA ou AAAA-MM-JJ.`,
    });
  }

  // Première et dernière dates réelles (hors à-nouveaux), clé AAAAMMJJ.
  let premiereDate = Infinity;
  let derniereDate = -Infinity;

  const ouverture = lignesOuverture(ecritures);
  for (const e of ecritures) {
    if (ligneRejetee(e) || ouverture.has(e)) continue;
    if (e.annee) compteAnnees[e.annee] = (compteAnnees[e.annee] || 0) + 1;
    const m = e.moisIndex;
    if (m < 0 || m > 11) continue;
    nbParMois[m] += 1;
    if (chiffres(e.compteNum).startsWith('70')) caParMois[m] += e.credit - e.debit;
    if (e.annee) {
      const cle = e.annee * 10000 + (m + 1) * 100 + (lireDateFec(e.dateBrute)?.jour ?? 1);
      if (cle < premiereDate) premiereDate = cle;
      if (cle > derniereDate) derniereDate = cle;
    }
  }

  const anneeExercice = Number(
    Object.entries(compteAnnees).sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0,
  );

  const actifs: number[] = [];
  for (let i = 0; i < 12; i++) if (nbParMois[i] > 0) actifs.push(i);

  if (actifs.length === 0) {
    return {
      anneeExercice,
      dernierMoisActif: null,
      moisSuspects: [],
      messages: [...messagesRejet, { niveau: 'attention', texte: 'Aucune écriture datée exploitable dans ce fichier.' }],
    };
  }

  const premier = actifs[0];
  const dernier = actifs[actifs.length - 1];
  const messages: MessageQualiteFec[] = [...messagesRejet];
  const moisSuspects: number[] = [];

  // Dates réelles : année, mois (1-12) et jour de la première et de la dernière écriture.
  const dateDe = (cle: number) => ({ a: Math.floor(cle / 10000), m: Math.floor(cle / 100) % 100, j: cle % 100 });
  const debut = Number.isFinite(premiereDate) ? dateDe(premiereDate) : null;
  const fin = Number.isFinite(derniereDate) ? dateDe(derniereDate) : null;
  const derniereEcriture = fin ? `le ${deux(fin.j)}/${deux(fin.m)}/${fin.a}` : `en ${MOIS[dernier]}`;

  // Exercice non civil : les mois sont rangés par mois civil (pas de réindexation), on prévient.
  if (debut && fin && debut.a !== fin.a) {
    const nbMois = (fin.a - debut.a) * 12 + fin.m - debut.m + 1;
    const periode = `${deux(debut.m)}/${debut.a} → ${deux(fin.m)}/${fin.a}`;
    messages.push({
      niveau: 'attention',
      texte: nbMois <= 12
        ? `Exercice décalé (${periode}) : les mois sont rangés par mois civil, la lecture mois par mois est faussée.`
        : `Exercice de ${nbMois} mois (${periode}) : les mois sont rangés par mois civil et ceux de même nom sont additionnés, la lecture mois par mois est faussée.`,
    });
  }

  // Médiane du CA sur les mois actifs, hors dernier mois (souvent partiel).
  const caPourMediane = actifs
    .filter((i) => i !== dernier)
    .map((i) => caParMois[i])
    .filter((v) => v > 0)
    .sort((a, b) => a - b);
  const median = caPourMediane.length ? caPourMediane[Math.floor(caPourMediane.length / 2)] : 0;

  // Trous et creux anormaux dans la plage d'activité.
  for (let m = premier; m <= dernier; m++) {
    if (nbParMois[m] === 0) {
      moisSuspects.push(m);
      messages.push({
        niveau: 'attention',
        texte: `Aucune écriture en ${MOIS[m]}, alors qu'il y a de l'activité avant et après. Il manque probablement des écritures sur ce mois.`,
      });
    } else if (m !== dernier && median > 0 && caParMois[m] < 0.4 * median) {
      moisSuspects.push(m);
      messages.push({
        niveau: 'attention',
        texte: `Le chiffre d'affaires de ${MOIS[m]} (${eur(caParMois[m])}) est très inférieur aux autres mois (médiane ${eur(median)}). Le FEC semble incomplet sur ce mois.`,
      });
    }
  }

  // Dernier mois potentiellement partiel.
  if (median > 0 && caParMois[dernier] >= 0 && caParMois[dernier] < 0.5 * median) {
    messages.push({
      niveau: 'info',
      texte: `Le dernier mois (${MOIS[dernier]}) semble partiel : son chiffre d'affaires est plus faible. C'est normal s'il est en cours.`,
    });
  }

  // Fraîcheur, jugée sur la vraie dernière écriture (et non sur le dernier mois civil rempli).
  const anneeFin = fin?.a ?? anneeExercice;
  const moisFin = fin ? fin.m - 1 : dernier;
  if (ref && anneeFin === ref.annee) {
    const manque = ref.moisIndex - moisFin;
    if (manque >= 2) {
      messages.push({
        niveau: 'attention',
        texte: `Les données s'arrêtent ${derniereEcriture}. Il manque environ ${manque} mois pour être à jour (nous sommes en ${MOIS[ref.moisIndex]}).`,
      });
    } else {
      messages.push({ niveau: 'info', texte: `Données à jour : dernière écriture ${derniereEcriture}.` });
    }
  } else if (ref && anneeFin > 0 && anneeFin < ref.annee) {
    const exercice = debut && fin && debut.a !== fin.a ? `${debut.a}-${fin.a}` : String(anneeFin);
    messages.push({ niveau: 'info', texte: `Exercice clos ${exercice} (dernière écriture ${derniereEcriture}).` });
  }

  return { anneeExercice, dernierMoisActif: dernier, moisSuspects, messages };
}
