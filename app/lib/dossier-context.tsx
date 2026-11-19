'use client';

import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import {
  calculerTableauDeBord,
  preparerEntreesDossier,
  moisEnCoursExercice,
  appliquerBalanceCumulee,
  dernierMoisActif,
  type EntreesMoteur,
  type ParametrageFinancier,
  type MouvementPrevisionnel,
  type LignePnlMensuelle,
  type LigneCashMensuelle,
  type ChargeFixe,
  type ProfilFiscal,
} from '@naviscop/finance-engine';
import { dossiersDemo } from './demo-data';
import { supabase, supabaseConfigured } from './supabase';
import type { ActionItem, StatutAction } from './use-plan-action';
import {
  chargerDossiers,
  chargerRoleUtilisateur,
  creerDossier,
  supprimerDossier as supprimerDossierDb,
  majParametrageDb,
  majPnlMoisDb,
  majCashMoisDb,
  avancerDossierDb,
  majMoisClotureDb,
  majChargesFixesDb,
  majDateBilanDb,
  majProfilFiscalDb,
  renommerDossierDb,
  majCreancesDb,
  ajouterPrevisionnelDb,
  majPrevisionnelDb,
  supprimerPrevisionnelDb,
  ajouterActionDb,
  majStatutActionDb,
  majActionDb,
  supprimerActionDb,
  type DossierRow,
} from './naviscop-db';

const CLE_STORAGE = 'naviscop.workspace.v3';

export type Role = 'daf' | 'client';

export interface DossierEntry {
  id: string;
  nom: string;
  metier: string;
  entreesBase: EntreesMoteur;
  previsionnels: MouvementPrevisionnel[];
  planActions: ActionItem[];
  /** Dernier mois clôturé (réalisé connu). -1 = aucun. */
  moisClotureIndex: number;
  /** Date de clôture (bilan), ex. "2025-12-31". Vide = à renseigner à la 1re connexion. */
  dateBilan: string;
  /** Année de l'exercice comptable, ex. 2025. 0 = non défini. */
  exercice: number;
}

export type VuePeriode = 'aujourdhui' | 'annee' | 'perso';

interface Workspace {
  role: Role;
  dossiers: DossierEntry[];
  actifId: string;
}

interface DossierContextValue {
  role: Role;
  setRole: (r: Role) => void;
  dossiers: DossierEntry[];
  actifId: string;
  nom: string;
  metier: string;
  entrees: EntreesMoteur;
  /** Entrées réalisées seules (base, sans les mouvements prévisionnels). Pour la vue « à aujourd'hui ». */
  entreesReel: EntreesMoteur;
  /** Charges fixes mensuelles saisies. */
  chargesFixes: ChargeFixe[];
  /** Compte de résultat réalisé (données de base, sans les mouvements prévisionnels). */
  pnlReel: LignePnlMensuelle[];
  previsionnels: MouvementPrevisionnel[];
  planActions: ActionItem[];
  /** Dernier mois clôturé (réalisé). Les prévisions de ces mois sont ignorées. */
  moisClotureIndex: number;
  /** Mois en cours de l'exercice (0-11), à la date du jour. */
  moisCourant: number;
  /**
   * Période affichée, commune à toutes les pages : fin du mois en cours (« à aujourd'hui »),
   * fin d'année (projeté) ou fin d'un mois choisi.
   */
  vuePeriode: VuePeriode;
  /** Mois de référence (0-11) : les indicateurs sont cumulés de janvier à la fin de ce mois. */
  moisRef: number;
  choisirVuePeriode: (vue: VuePeriode) => void;
  /** Se place à la fin d'un mois donné (vue « Personnalisé »). */
  choisirMoisRef: (mois: number) => void;
  /**
   * Charges saisies à la main qui ressemblent à de l'URSSAF alors que l'échéancier URSSAF du
   * paramétrage est rempli : double compte. Tant qu'il en reste, l'échéancier n'est pas repris
   * automatiquement dans le résultat (on n'ajoute pas un 2e double compte).
   */
  saisiesUrssafEnDoublon: MouvementPrevisionnel[];
  tableauDeBord: ReturnType<typeof calculerTableauDeBord>;
  chargement: boolean;
  /** Message d'erreur si le chargement des dossiers (mode connecté) a échoué, sinon null. */
  erreurChargement: string | null;
  connecte: boolean;
  ouvrirDossier: (id: string) => void;
  ajouterDossier: (nom: string, entreesBase: EntreesMoteur, metier?: string) => void;
  supprimerDossier: (id: string) => void;
  activerDossier: (nom: string, entreesBase: EntreesMoteur) => void;
  majParametrage: (patch: Partial<ParametrageFinancier>) => void;
  /** Corrige le réalisé d'un mois à la main (factures manquantes, compte pas à jour). */
  majReelMois: (moisIndex: number, patch: Partial<LignePnlMensuelle>) => void;
  /** Saisit / corrige la trésorerie d'un mois (encaissements / décaissements TTC). */
  majCashMois: (moisIndex: number, patch: Partial<LigneCashMensuelle>) => void;
  /** Saisit les créances clients (facturé non encaissé) à la main. */
  majCreances: (montant: number) => void;
  /** Avance le dossier actif avec une balance cumulée : mois figés, nouveau mois = différence. */
  avancerDossierCumule: (contenuBalance: string, moisArrete: number) => void;
  /** Ajoute une charge fixe mensuelle. */
  ajouterChargeFixe: (charge: Omit<ChargeFixe, 'id'>) => void;
  /** Supprime une charge fixe mensuelle. */
  supprimerChargeFixe: (id: string) => void;
  /** Définit le dernier mois clôturé (réalisé) du dossier actif. */
  majMoisCloture: (moisClotureIndex: number) => void;
  /** Date de clôture (bilan) du dossier actif, ex. "2025-12-31". */
  dateBilan: string;
  /** Année de l'exercice comptable du dossier actif. */
  exercice: number;
  /** Renseigne la date de bilan (et déduit l'année d'exercice) du dossier actif. */
  majDateBilan: (dateBilan: string) => void;
  /** Crée l'exercice suivant (N+1) pour le même client et bascule dessus. */
  creerExerciceSuivant: () => void;
  /** Profil fiscal & social du dossier actif (statut, régime, URSSAF/impôt/TVA). */
  profilFiscal: ProfilFiscal | undefined;
  /** Enregistre le profil fiscal du dossier actif. */
  majProfilFiscal: (profil: ProfilFiscal) => void;
  /** Renomme le dossier actif. */
  renommerDossier: (nom: string) => void;
  /** Crée un dossier vierge (sans import) avec son identité et son profil fiscal, puis bascule dessus. */
  creerDossierVierge: (nom: string, profil: ProfilFiscal, dateBilan: string) => void;
  ajouterPrevisionnel: (mv: Omit<MouvementPrevisionnel, 'id'>) => void;
  majPrevisionnel: (id: string, patch: Partial<MouvementPrevisionnel>) => void;
  supprimerPrevisionnel: (id: string) => void;
  ajouterAction: (a: Omit<ActionItem, 'id' | 'statut'>) => void;
  majStatutAction: (id: string, statut: StatutAction) => void;
  majAction: (id: string, patch: Partial<ActionItem>) => void;
  supprimerAction: (id: string) => void;
  reinitialiser: () => void;
  deconnexion: () => void;
}

function entreesVides(): EntreesMoteur {
  return {
    parametrage: {
      soldeInitialTresorerie: 0,
      objectifCaAnnuel: 0,
      objectifRemunerationMensuelle: 0,
      moisSecuriteTresorerie: 2,
      objectifTauxMarque: 0,
      seuilChargesFixesPctCa: 0.3,
      objectifResultatNetAnnuel: 0,
    },
    pnl: Array.from({ length: 12 }, () => ({
      caHt: 0, achatsMarchandisesMp: 0, autresAchatsChargesExternes: 0, salairesEtCharges: 0,
      impotsEtTaxes: 0, chargesFinancieres: 0, chargesExceptionnelles: 0, amortissements: 0,
    })),
    cash: Array.from({ length: 12 }, () => ({ encaissements: 0, decaissements: 0 })),
    creancesClients: 0,
  };
}

/** Workspace du mode connecté avant chargement : aucun dossier (jamais les dossiers de démo). */
function workspaceVide(): Workspace {
  return { role: 'daf', dossiers: [], actifId: '' };
}

function messageErreur(e: unknown): string {
  if (e && typeof e === 'object' && 'message' in e && typeof (e as { message: unknown }).message === 'string') {
    return (e as { message: string }).message;
  }
  return String(e);
}

function defautWorkspace(): Workspace {
  const dossiers: DossierEntry[] = dossiersDemo.map((d) => ({ ...d, previsionnels: [], planActions: [], moisClotureIndex: -1, dateBilan: '2025-12-31', exercice: 2025 }));
  return { role: 'daf', dossiers, actifId: dossiers[0].id };
}

const DossierContext = createContext<DossierContextValue | null>(null);

export function DossierProvider({ children }: { children: React.ReactNode }) {
  // Mode connecté : on part d'un workspace vide. Les dossiers de démo ne doivent jamais
  // s'afficher pendant le chargement, ni rester (et recevoir des saisies) s'il échoue.
  const [ws, setWs] = useState<Workspace>(() => (supabaseConfigured ? workspaceVide() : defautWorkspace()));
  const [chargement, setChargement] = useState<boolean>(supabaseConfigured);
  const [erreurChargement, setErreurChargement] = useState<string | null>(null);
  // Mode démo : tant que le localStorage n'a pas été relu, on n'y écrit rien (sinon le
  // workspace par défaut écrase les dossiers enregistrés si la page plante au 1er rendu).
  const [restaure, setRestaure] = useState(false);
  const [vuePeriode, setVuePeriode] = useState<VuePeriode>('aujourdhui');
  const [moisPerso, setMoisPerso] = useState<number | null>(null);

  // --- Mode Supabase : charge les vrais dossiers ---
  useEffect(() => {
    if (!supabaseConfigured) return;
    let annule = false;
    (async () => {
      try {
        const [dossiers, role] = await Promise.all([chargerDossiers(), chargerRoleUtilisateur()]);
        // Un client (accès invité) est verrouillé sur son dossier : sélection auto, pas de choix multiple.
        const actifId = role === 'client' && dossiers.length > 0 ? dossiers[0].id : '';
        if (!annule) setWs({ role, dossiers, actifId });
      } catch (e) {
        console.error('Chargement des dossiers échoué', e);
        if (!annule) setErreurChargement(messageErreur(e));
      } finally {
        if (!annule) setChargement(false);
      }
    })();
    return () => {
      annule = true;
    };
  }, []);

  // --- Mode démo : restauration localStorage ---
  useEffect(() => {
    if (supabaseConfigured) return;
    try {
      const brut = window.localStorage.getItem(CLE_STORAGE);
      if (brut) {
        const parsed = JSON.parse(brut) as Partial<Workspace>;
        if (parsed.dossiers && parsed.dossiers.length > 0 && parsed.actifId) {
          setWs({ role: parsed.role ?? 'daf', dossiers: parsed.dossiers, actifId: parsed.actifId });
        }
      }
    } catch {
      /* ignore */
    }
    setRestaure(true);
  }, []);

  // --- Mode démo : persistance localStorage ---
  useEffect(() => {
    if (supabaseConfigured || !restaure) return;
    try {
      window.localStorage.setItem(CLE_STORAGE, JSON.stringify(ws));
    } catch {
      /* ignore */
    }
  }, [ws, restaure]);

  const majActif = (fn: (d: DossierEntry) => DossierEntry) =>
    setWs((s) => ({ ...s, dossiers: s.dossiers.map((d) => (d.id === s.actifId ? fn(d) : d)) }));

  const value = useMemo<DossierContextValue>(() => {
    const actif = ws.dossiers.find((d) => d.id === ws.actifId) ?? null;
    const base = actif ? actif.entreesBase : entreesVides();
    const clot = actif?.moisClotureIndex ?? -1;
    const moisCourant = moisEnCoursExercice(actif?.exercice);
    const moisRef = vuePeriode === 'annee' ? 11 : vuePeriode === 'perso' ? (moisPerso ?? moisCourant) : moisCourant;
    // Même préparation que le portefeuille clients : réalisé + saisies, coût du dirigeant à l'IS,
    // cotisations de l'exploitant (sauf URSSAF déjà saisie à la main, signalée en doublon).
    const { entrees, saisiesUrssafEnDoublon } = actif
      ? preparerEntreesDossier(actif.entreesBase, actif.previsionnels, clot, actif.exercice)
      : { entrees: base, saisiesUrssafEnDoublon: [] };

    return {
      role: ws.role,
      setRole: (role) => setWs((s) => ({ ...s, role })),
      dossiers: ws.dossiers,
      actifId: actif ? actif.id : '',
      nom: actif ? actif.nom : '',
      metier: actif ? actif.metier : '',
      entrees,
      entreesReel: base,
      chargesFixes: entrees.chargesFixes ?? [],
      pnlReel: base.pnl,
      previsionnels: actif ? actif.previsionnels : [],
      planActions: actif?.planActions ?? [],
      moisClotureIndex: actif?.moisClotureIndex ?? -1,
      moisCourant,
      vuePeriode,
      moisRef,
      choisirVuePeriode: (vue) => setVuePeriode(vue),
      choisirMoisRef: (mois) => {
        setMoisPerso(mois);
        setVuePeriode('perso');
      },
      saisiesUrssafEnDoublon,
      dateBilan: actif?.dateBilan ?? '',
      exercice: actif?.exercice ?? 0,
      profilFiscal: actif?.entreesBase.profilFiscal,
      tableauDeBord: calculerTableauDeBord(entrees, actif?.moisClotureIndex ?? -1, moisCourant),
      chargement,
      erreurChargement,
      connecte: supabaseConfigured,
      ouvrirDossier: (id) => setWs((s) => ({ ...s, actifId: id })),

      ajouterDossier: async (nom, entreesBase, metier = '') => {
        const clot = dernierMoisActif(entreesBase);
        if (supabaseConfigured) {
          const id = await creerDossier(nom, entreesBase, metier, clot);
          setWs((s) => ({ ...s, dossiers: [...s.dossiers, { id, nom, metier, entreesBase, previsionnels: [], planActions: [], moisClotureIndex: clot, dateBilan: '', exercice: 0 }], actifId: id }));
        } else {
          const id = crypto.randomUUID();
          setWs((s) => ({ ...s, dossiers: [...s.dossiers, { id, nom, metier, entreesBase, previsionnels: [], planActions: [], moisClotureIndex: clot, dateBilan: '', exercice: 0 }], actifId: id }));
        }
      },

      supprimerDossier: async (id) => {
        if (supabaseConfigured) {
          try {
            await supprimerDossierDb(id);
          } catch (e) {
            console.error('Suppression échouée', e);
            return;
          }
        }
        setWs((s) => {
          const restants = s.dossiers.filter((d) => d.id !== id);
          if (restants.length === 0) return s;
          return { ...s, dossiers: restants, actifId: s.actifId === id ? restants[0].id : s.actifId };
        });
      },

      activerDossier: async (nom, entreesBase) => {
        const clot = dernierMoisActif(entreesBase);
        if (supabaseConfigured) {
          const id = await creerDossier(nom, entreesBase, '', clot);
          setWs((s) => ({ ...s, dossiers: [...s.dossiers, { id, nom, metier: '', entreesBase, previsionnels: [], planActions: [], moisClotureIndex: clot, dateBilan: '', exercice: 0 }], actifId: id }));
        } else {
          const id = crypto.randomUUID();
          setWs((s) => ({ ...s, dossiers: [...s.dossiers, { id, nom, metier: '', entreesBase, previsionnels: [], planActions: [], moisClotureIndex: clot, dateBilan: '', exercice: 0 }], actifId: id }));
        }
      },

      majParametrage: (patch) => {
        majActif((d) => ({ ...d, entreesBase: { ...d.entreesBase, parametrage: { ...d.entreesBase.parametrage, ...patch } } }));
        if (supabaseConfigured) majParametrageDb(ws.actifId, patch).catch((e) => console.error('MAJ paramétrage échouée', e));
      },

      majReelMois: (moisIndex, patch) => {
        majActif((d) => ({
          ...d,
          entreesBase: {
            ...d.entreesBase,
            pnl: d.entreesBase.pnl.map((m, i) => (i === moisIndex ? { ...m, ...patch } : m)),
          },
        }));
        if (supabaseConfigured) majPnlMoisDb(ws.actifId, moisIndex, patch).catch((e) => console.error('MAJ réalisé échouée', e));
      },

      majCashMois: (moisIndex, patch) => {
        majActif((d) => ({
          ...d,
          entreesBase: {
            ...d.entreesBase,
            cash: d.entreesBase.cash.map((m, i) => (i === moisIndex ? { ...m, ...patch } : m)),
          },
        }));
        if (supabaseConfigured) majCashMoisDb(ws.actifId, moisIndex, patch).catch((e) => console.error('MAJ trésorerie échouée', e));
      },

      majCreances: (montant) => {
        majActif((d) => ({ ...d, entreesBase: { ...d.entreesBase, creancesClients: montant } }));
        if (supabaseConfigured) majCreancesDb(ws.actifId, montant).catch((e) => console.error('MAJ créances échouée', e));
      },

      avancerDossierCumule: (contenuBalance, moisArrete) => {
        const actifCourant = ws.dossiers.find((d) => d.id === ws.actifId);
        if (!actifCourant) return;
        const maj = appliquerBalanceCumulee(actifCourant.entreesBase, contenuBalance, moisArrete);
        majActif((d) => ({ ...d, entreesBase: maj, moisClotureIndex: moisArrete }));
        if (supabaseConfigured) avancerDossierDb(ws.actifId, maj, moisArrete).catch((e) => console.error('Avancement balance cumulée échoué', e));
      },

      majMoisCloture: (moisClotureIndex) => {
        majActif((d) => ({ ...d, moisClotureIndex }));
        if (supabaseConfigured) majMoisClotureDb(ws.actifId, moisClotureIndex).catch((e) => console.error('MAJ clôture échouée', e));
      },

      majDateBilan: (dateBilan) => {
        const annee = Number((dateBilan || '').slice(0, 4)) || 0;
        majActif((d) => ({ ...d, dateBilan, exercice: annee }));
        if (supabaseConfigured) majDateBilanDb(ws.actifId, dateBilan, annee).catch((e) => console.error('MAJ date de bilan échouée', e));
      },

      majProfilFiscal: (profil) => {
        majActif((d) => ({ ...d, entreesBase: { ...d.entreesBase, profilFiscal: profil } }));
        if (supabaseConfigured) majProfilFiscalDb(ws.actifId, profil).catch((e) => console.error('MAJ profil fiscal échouée', e));
      },

      renommerDossier: (nomDossier) => {
        // Le nom est celui du client : on renomme tous ses exercices.
        const actifCourant = ws.dossiers.find((d) => d.id === ws.actifId);
        const base = actifCourant ? actifCourant.nom.replace(/\s+\d{4}$/, '').trim() : '';
        const ids = ws.dossiers.filter((d) => d.id === ws.actifId || (base && d.nom.replace(/\s+\d{4}$/, '').trim() === base)).map((d) => d.id);
        setWs((s) => ({ ...s, dossiers: s.dossiers.map((d) => (ids.includes(d.id) ? { ...d, nom: nomDossier } : d)) }));
        if (supabaseConfigured) for (const id of ids) renommerDossierDb(id, nomDossier).catch((e) => console.error('Renommage dossier échoué', e));
      },

      creerDossierVierge: async (nomDossier, profil, dateBilan) => {
        const annee = Number((dateBilan || '').slice(0, 4)) || 0;
        const base: EntreesMoteur = { ...entreesVides(), profilFiscal: profil };
        if (supabaseConfigured) {
          const id = await creerDossier(nomDossier, base, '', -1, dateBilan, annee);
          setWs((s) => ({ ...s, dossiers: [...s.dossiers, { id, nom: nomDossier, metier: '', entreesBase: base, previsionnels: [], planActions: [], moisClotureIndex: -1, dateBilan, exercice: annee }], actifId: id }));
        } else {
          const id = crypto.randomUUID();
          setWs((s) => ({ ...s, dossiers: [...s.dossiers, { id, nom: nomDossier, metier: '', entreesBase: base, previsionnels: [], planActions: [], moisClotureIndex: -1, dateBilan, exercice: annee }], actifId: id }));
        }
      },

      creerExerciceSuivant: async () => {
        const actifCourant = ws.dossiers.find((d) => d.id === ws.actifId);
        if (!actifCourant || !actifCourant.dateBilan) return;
        const anneeN = actifCourant.exercice || Number(actifCourant.dateBilan.slice(0, 4)) || 0;
        const anneeSuiv = anneeN + 1;
        const dateSuiv = `${anneeSuiv}${actifCourant.dateBilan.slice(4)}`;
        // Déjà créé ? On bascule simplement dessus.
        const nomBase = actifCourant.nom.replace(/\s+\d{4}$/, '').trim();
        const existant = ws.dossiers.find((d) => d.nom.replace(/\s+\d{4}$/, '').trim() === nomBase && d.exercice === anneeSuiv);
        if (existant) {
          setWs((s) => ({ ...s, actifId: existant.id }));
          return;
        }
        // Nouvel exercice : structure vide, on conserve le paramétrage et le solde de clôture N comme solde d'ouverture.
        const soldeOuverture = actifCourant.entreesBase.parametrage.soldeInitialTresorerie;
        const nouvelles: EntreesMoteur = {
          ...entreesVides(),
          parametrage: { ...actifCourant.entreesBase.parametrage, soldeInitialTresorerie: soldeOuverture },
          chargesFixes: actifCourant.entreesBase.chargesFixes,
          profilFiscal: actifCourant.entreesBase.profilFiscal,
        };
        // Même client : l'exercice N+1 garde le nom du client (l'année se choisit dans « Exercice »).
        const nom = nomBase;
        if (supabaseConfigured) {
          const id = await creerDossier(nom, nouvelles, actifCourant.metier, -1, dateSuiv, anneeSuiv);
          setWs((s) => ({ ...s, dossiers: [...s.dossiers, { id, nom, metier: actifCourant.metier, entreesBase: nouvelles, previsionnels: [], planActions: [], moisClotureIndex: -1, dateBilan: dateSuiv, exercice: anneeSuiv }], actifId: id }));
        } else {
          const id = crypto.randomUUID();
          setWs((s) => ({ ...s, dossiers: [...s.dossiers, { id, nom, metier: actifCourant.metier, entreesBase: nouvelles, previsionnels: [], planActions: [], moisClotureIndex: -1, dateBilan: dateSuiv, exercice: anneeSuiv }], actifId: id }));
        }
      },

      ajouterChargeFixe: (charge) => {
        const actifCourant = ws.dossiers.find((d) => d.id === ws.actifId);
        const liste = [...(actifCourant?.entreesBase.chargesFixes ?? []), { ...charge, id: crypto.randomUUID() }];
        majActif((d) => ({ ...d, entreesBase: { ...d.entreesBase, chargesFixes: liste } }));
        if (supabaseConfigured) majChargesFixesDb(ws.actifId, liste).catch((e) => console.error('Ajout charge fixe échoué', e));
      },

      supprimerChargeFixe: (id) => {
        const actifCourant = ws.dossiers.find((d) => d.id === ws.actifId);
        const liste = (actifCourant?.entreesBase.chargesFixes ?? []).filter((c) => c.id !== id);
        majActif((d) => ({ ...d, entreesBase: { ...d.entreesBase, chargesFixes: liste } }));
        if (supabaseConfigured) majChargesFixesDb(ws.actifId, liste).catch((e) => console.error('Suppression charge fixe échouée', e));
      },

      ajouterPrevisionnel: async (mv) => {
        if (supabaseConfigured) {
          try {
            const cree = await ajouterPrevisionnelDb(ws.actifId, mv);
            majActif((d) => ({ ...d, previsionnels: [cree, ...d.previsionnels] }));
          } catch (e) {
            console.error('Ajout prévisionnel échoué', e);
          }
        } else {
          majActif((d) => ({ ...d, previsionnels: [{ ...mv, id: crypto.randomUUID() }, ...d.previsionnels] }));
        }
      },

      majPrevisionnel: (idmv, patch) => {
        majActif((d) => ({ ...d, previsionnels: d.previsionnels.map((m) => (m.id === idmv ? { ...m, ...patch } : m)) }));
        if (supabaseConfigured) majPrevisionnelDb(idmv, patch).catch((e) => console.error('MAJ prévisionnel échouée', e));
      },

      supprimerPrevisionnel: (idmv) => {
        majActif((d) => ({ ...d, previsionnels: d.previsionnels.filter((m) => m.id !== idmv) }));
        if (supabaseConfigured) supprimerPrevisionnelDb(idmv).catch((e) => console.error('Suppression prévisionnel échouée', e));
      },

      ajouterAction: async (a) => {
        if (supabaseConfigured) {
          try {
            const cree = await ajouterActionDb(ws.actifId, a);
            majActif((d) => ({ ...d, planActions: [cree, ...(d.planActions ?? [])] }));
          } catch (e) {
            console.error('Ajout action échoué', e);
          }
        } else {
          majActif((d) => ({ ...d, planActions: [{ ...a, id: crypto.randomUUID(), statut: 'a_faire' }, ...(d.planActions ?? [])] }));
        }
      },

      majStatutAction: (id, statut) => {
        majActif((d) => ({ ...d, planActions: (d.planActions ?? []).map((i) => (i.id === id ? { ...i, statut } : i)) }));
        if (supabaseConfigured) majStatutActionDb(id, statut).catch((e) => console.error('MAJ statut action échouée', e));
      },

      majAction: (id, patch) => {
        majActif((d) => ({ ...d, planActions: (d.planActions ?? []).map((i) => (i.id === id ? { ...i, ...patch } : i)) }));
        if (supabaseConfigured) majActionDb(id, patch).catch((e) => console.error('MAJ action échouée', e));
      },

      supprimerAction: (id) => {
        majActif((d) => ({ ...d, planActions: (d.planActions ?? []).filter((i) => i.id !== id) }));
        if (supabaseConfigured) supprimerActionDb(id).catch((e) => console.error('Suppression action échouée', e));
      },

      reinitialiser: () => {
        if (!supabaseConfigured) setWs(defautWorkspace());
      },

      deconnexion: () => {
        supabase?.auth.signOut();
      },
    };
  }, [ws, chargement, erreurChargement, vuePeriode, moisPerso]);

  return <DossierContext.Provider value={value}>{children}</DossierContext.Provider>;
}

export function useDossier(): DossierContextValue {
  const ctx = useContext(DossierContext);
  if (!ctx) throw new Error('useDossier doit être utilisé dans un DossierProvider');
  return ctx;
}
