/**
 * Investissements (immobilisations) : plan d'amortissement et emprunt associé.
 *
 * - Amortissement linéaire, prorata temporis en convention 30/360 (celle des logiciels
 *   comptables) : dotation mensuelle = base ÷ durée en mois ; le 1er mois est proratisé selon le
 *   jour de mise en service ((30 − jour + 1) / 30), le reliquat tombe sur le dernier mois.
 * - Base amortissable : HT si la TVA est récupérable, TTC sinon (TVA non récupérable = coût).
 * - Emprunt à échéances constantes : mensualité = M·r / (1 − (1 + r)^−n), r = taux annuel / 12.
 *
 * Les mois sont ramenés à l'exercice (année civile, index 0-11) du dossier.
 */
import type { MouvementPrevisionnel } from './previsionnel.ts';

export type NatureInvestissement =
  | 'informatique'
  | 'logiciel'
  | 'vehicule_tourisme'
  | 'vehicule_utilitaire'
  | 'materiel'
  | 'mobilier'
  | 'agencements'
  | 'autre';

/** Natures proposées à la saisie, avec la durée d'usage courante et la récupération de TVA. */
export const NATURES_INVESTISSEMENT: Record<NatureInvestissement, { label: string; dureeAns: number; tvaRecuperable: boolean }> = {
  informatique: { label: 'Matériel informatique', dureeAns: 3, tvaRecuperable: true },
  logiciel: { label: 'Logiciel', dureeAns: 1, tvaRecuperable: true },
  vehicule_tourisme: { label: 'Véhicule de tourisme', dureeAns: 5, tvaRecuperable: false },
  vehicule_utilitaire: { label: 'Véhicule utilitaire', dureeAns: 5, tvaRecuperable: true },
  materiel: { label: 'Matériel et outillage', dureeAns: 5, tvaRecuperable: true },
  mobilier: { label: 'Mobilier', dureeAns: 10, tvaRecuperable: true },
  agencements: { label: 'Agencements et travaux', dureeAns: 10, tvaRecuperable: true },
  autre: { label: 'Autre', dureeAns: 5, tvaRecuperable: true },
};

export interface EmpruntInvestissement {
  /** Capital emprunté. */
  montant: number;
  /** Taux annuel en pourcentage (ex. 4 pour 4 %). */
  tauxAnnuel: number;
  /** Nombre de mensualités. */
  dureeMois: number;
  /** Date de la 1re échéance, AAAA-MM-JJ. */
  premiereEcheance: string;
}

export interface DetailInvestissement {
  /** Date d'achat (trésorerie), AAAA-MM-JJ. */
  dateAchat: string;
  /** Date de mise en service = début de l'amortissement, AAAA-MM-JJ. */
  dateMiseEnService: string;
  /** Durée d'amortissement en mois. */
  dureeMois: number;
  nature?: NatureInvestissement;
  /** TVA récupérable (défaut : oui). Non : la base amortissable est TTC. */
  tvaRecuperable?: boolean;
  /** Financement par emprunt (sinon comptant). */
  emprunt?: EmpruntInvestissement;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Lit une date AAAA-MM-JJ ; `null` si illisible. Mois 0-11. */
export function lireDate(s: string | undefined): { a: number; m: number; j: number } | null {
  const x = /^(\d{4})-(\d{2})-(\d{2})/.exec(s ?? '');
  if (!x) return null;
  const a = Number(x[1]);
  const m = Number(x[2]) - 1;
  const j = Number(x[3]);
  if (m < 0 || m > 11 || j < 1 || j > 31) return null;
  return { a, m, j };
}

/** Investissement exploitable (dates lisibles, durée positive). */
export function investissementValide(mv: MouvementPrevisionnel): boolean {
  const inv = mv.investissement;
  return !!inv && !!lireDate(inv.dateAchat) && !!lireDate(inv.dateMiseEnService || inv.dateAchat) && Math.round(inv.dureeMois) >= 1;
}

/** Montant TTC de l'achat. */
export function montantTtcInvestissement(mv: MouvementPrevisionnel): number {
  return r2(mv.montantHt * (1 + mv.tauxTva / 100));
}

/** Base amortissable : HT si TVA récupérable, TTC sinon. */
export function baseAmortissable(mv: MouvementPrevisionnel): number {
  const recuperable = mv.investissement?.tvaRecuperable ?? true;
  return recuperable ? r2(mv.montantHt) : montantTtcInvestissement(mv);
}

export interface PlanAmortissement {
  base: number;
  /** Dotations de l'exercice, par mois (0-11). */
  parMois: number[];
  /** Dotations des exercices antérieurs. */
  anterieur: number;
  /** Valeur nette comptable au début et à la fin de l'exercice. */
  vncDebut: number;
  vncFin: number;
  /** Dernier mois amorti, AAAA-MM. */
  dateFin: string;
  /** Plan complet par année : dotation, cumul et valeur nette en fin d'année. */
  parAnnee: { annee: number; dotation: number; cumul: number; vnc: number }[];
}

/** Plan d'amortissement linéaire (30/360) d'un investissement, ramené à l'exercice. */
export function planAmortissement(mv: MouvementPrevisionnel, exercice: number): PlanAmortissement {
  const inv = mv.investissement;
  const vide: PlanAmortissement = { base: 0, parMois: Array(12).fill(0), anterieur: 0, vncDebut: 0, vncFin: 0, dateFin: '', parAnnee: [] };
  if (!inv || !investissementValide(mv)) return vide;
  const base = baseAmortissable(mv);
  const debut = lireDate(inv.dateMiseEnService || inv.dateAchat)!;
  const duree = Math.round(inv.dureeMois);
  const mensuel = base / duree;
  const fraction1 = (30 - Math.min(debut.j, 30) + 1) / 30;
  const nb = fraction1 < 1 ? duree + 1 : duree;
  const montants = Array.from({ length: nb }, (_, k) =>
    r2(k === 0 ? mensuel * fraction1 : k === duree ? mensuel * (1 - fraction1) : mensuel),
  );
  // Ajuste le dernier mois pour que la somme tombe juste sur la base, au centime.
  montants[nb - 1] = r2(montants[nb - 1] + base - montants.reduce((s, v) => s + v, 0));

  const premierAbs = debut.a * 12 + debut.m;
  const debutExercice = exercice * 12;
  const parMois = Array(12).fill(0);
  let anterieur = 0;
  const parAnneeMap = new Map<number, number>();
  montants.forEach((v, k) => {
    const abs = premierAbs + k;
    const annee = Math.floor(abs / 12);
    parAnneeMap.set(annee, r2((parAnneeMap.get(annee) ?? 0) + v));
    if (abs < debutExercice) anterieur += v;
    else if (abs < debutExercice + 12) parMois[abs - debutExercice] = v;
  });
  anterieur = r2(anterieur);
  const dotationExercice = r2(parMois.reduce((s, v) => s + v, 0));
  const dernierAbs = premierAbs + nb - 1;
  let cumul = 0;
  const parAnnee = [...parAnneeMap.entries()]
    .sort((x, y) => x[0] - y[0])
    .map(([annee, dotation]) => {
      cumul = r2(cumul + dotation);
      return { annee, dotation, cumul, vnc: r2(base - cumul) };
    });
  // Bien acheté pendant l'exercice : pas encore au bilan au 1er janvier ; acheté après : rien.
  const achat = lireDate(inv.dateAchat)!;
  const detenuDebut = achat.a < exercice;
  const detenuFin = achat.a <= exercice;
  return {
    base,
    parMois,
    anterieur,
    vncDebut: detenuDebut ? r2(base - anterieur) : 0,
    vncFin: detenuFin ? r2(base - anterieur - dotationExercice) : 0,
    dateFin: `${Math.floor(dernierAbs / 12)}-${String((dernierAbs % 12) + 1).padStart(2, '0')}`,
    parAnnee,
  };
}

export interface EcheancierEmprunt {
  mensualite: number;
  /** Échéances de l'exercice par mois (0-11), et capital restant dû après l'échéance. */
  parMois: { capital: number; interets: number; echeance: number; restant: number }[];
  /** Capital restant dû au début et à la fin de l'exercice. */
  restantDebut: number;
  restantFin: number;
  totalInterets: number;
  /** Dernière échéance, AAAA-MM. */
  dateFin: string;
}

/** Échéancier d'un emprunt à mensualités constantes, ramené à l'exercice. */
export function echeancierEmprunt(e: EmpruntInvestissement, exercice: number, deblocage?: string): EcheancierEmprunt {
  const n = Math.round(e.dureeMois);
  const premiere = lireDate(e.premiereEcheance);
  const vide = { mensualite: 0, parMois: Array.from({ length: 12 }, () => ({ capital: 0, interets: 0, echeance: 0, restant: 0 })), restantDebut: 0, restantFin: 0, totalInterets: 0, dateFin: '' };
  if (!premiere || n <= 0 || e.montant <= 0) return vide;
  const t = e.tauxAnnuel / 100 / 12;
  const mensualite = r2(t === 0 ? e.montant / n : (e.montant * t) / (1 - Math.pow(1 + t, -n)));
  const debutExercice = exercice * 12;
  const premierAbs = premiere.a * 12 + premiere.m;
  const parMois = vide.parMois.map((x) => ({ ...x }));
  let restant = e.montant;
  let totalInterets = 0;
  // Déblocage : date fournie (achat), sinon un mois avant la 1re échéance.
  const deb = lireDate(deblocage ?? '');
  const debAbs = deb ? deb.a * 12 + deb.m : premierAbs - 1;
  let restantDebut = debAbs >= debutExercice ? 0 : premierAbs >= debutExercice ? e.montant : 0;
  for (let k = 0; k < n; k++) {
    const abs = premierAbs + k;
    const interets = r2(restant * t);
    const capital = k === n - 1 ? r2(restant) : r2(mensualite - interets);
    restant = r2(restant - capital);
    totalInterets = r2(totalInterets + interets);
    if (abs === debutExercice - 1) restantDebut = restant;
    if (abs >= debutExercice && abs < debutExercice + 12) {
      parMois[abs - debutExercice] = { capital, interets, echeance: r2(capital + interets), restant };
    }
  }
  // Capital restant dû en fin d'exercice : après la dernière échéance payée au plus tard en décembre.
  let restantFin = restantDebut;
  if (debAbs >= debutExercice && debAbs <= debutExercice + 11) restantFin = e.montant;
  for (let i = 0; i < 12; i++) if (parMois[i].echeance > 0) restantFin = parMois[i].restant;
  // Emprunt débloqué après l'exercice : rien dû pendant l'exercice.
  if (debAbs > debutExercice + 11) restantFin = 0;
  const dernierAbs = premierAbs + n - 1;
  return {
    mensualite,
    parMois,
    restantDebut: r2(restantDebut),
    restantFin: r2(restantFin),
    totalInterets,
    dateFin: `${Math.floor(dernierAbs / 12)}-${String((dernierAbs % 12) + 1).padStart(2, '0')}`,
  };
}
