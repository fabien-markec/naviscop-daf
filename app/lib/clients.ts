import type { DossierEntry } from './dossier-context';

/**
 * Nom du client d'un dossier d'exercice. Les anciens exercices N+1 étaient créés sous le nom
 * « Client 2027 » : on retire l'année finale pour les regrouper avec le même client.
 */
export const nomClient = (nom: string) => nom.replace(/\s+\d{4}$/, '').trim();

export interface Client {
  nom: string;
  metier: string;
  /** Exercices du client, du plus ancien au plus récent. */
  exercices: DossierEntry[];
}

/** Regroupe les dossiers (un par exercice) en clients, chacun avec ses exercices. */
export function regrouperParClient(dossiers: DossierEntry[]): Client[] {
  const parNom = new Map<string, Client>();
  for (const d of dossiers) {
    const nom = nomClient(d.nom);
    const client = parNom.get(nom) ?? { nom, metier: d.metier, exercices: [] };
    client.exercices.push(d);
    if (!client.metier && d.metier) client.metier = d.metier;
    parNom.set(nom, client);
  }
  for (const c of parNom.values()) c.exercices.sort((a, b) => (a.exercice || 0) - (b.exercice || 0));
  return [...parNom.values()];
}
