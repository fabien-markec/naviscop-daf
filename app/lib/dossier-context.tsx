'use client';

import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  calculerTableauDeBord,
  preparerEntreesDossier,
  tresorerieApresFiscalite,
  calculerTresorerie,
  moisDuSolde,
  investissementValide,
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

/**
 * Exercice N à prolonger par « créer l'exercice suivant ». Les valeurs passées l'emportent sur
 * celles du dossier : elles viennent d'être saisies et l'état n'est peut-être pas encore à jour.
 */
export interface SourceExerciceSuivant {
  /** Id du dossier de l'exercice N. */
  dossierId: string;
  /** Date de bilan de N (ex. "2025-12-31"). */
  dateBilan?: string;
  /** Profil fiscal de N. */
  profil?: ProfilFiscal;
  /** Nom du client. */
  nom?: string;
  /** Basculer sur N+1 une fois créé (défaut : oui). */
  basculer?: boolean;
}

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
  /** Dernier enregistrement refusé ou échoué (affiché à l'utilisateur), sinon null. */
  erreurEnregistrement: string | null;
  effacerErreurEnregistrement: () => void;
  connecte: boolean;
  ouvrirDossier: (id: string) => void;
  ajouterDossier: (nom: string, entreesBase: EntreesMoteur, metier?: string) => void;
  supprimerDossier: (id: string) => void;
  /**
   * Crée un dossier à partir d'un import et bascule dessus. `exercice` : année du fichier (FEC),
   * enregistrée comme exercice avec une date de bilan au 31/12 ; 0 si inconnue (balance).
   */
  activerDossier: (nom: string, entreesBase: EntreesMoteur, exercice?: number) => void;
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
  /**
   * Crée l'exercice suivant (N+1) du même client et bascule dessus. Sans paramètre : à partir du
   * dossier actif. Solde d'ouverture = solde de fin de décembre N (après URSSAF, impôt et TVA
   * projetés), créances reportées, investissements détaillés recopiés.
   */
  creerExerciceSuivant: (source?: SourceExerciceSuivant) => Promise<void>;
  /** Profil fiscal & social du dossier actif (statut, régime, URSSAF/impôt/TVA). */
  profilFiscal: ProfilFiscal | undefined;
  /** Enregistre le profil fiscal du dossier actif. */
  majProfilFiscal: (profil: ProfilFiscal) => void;
  /** Renomme le dossier actif. */
  renommerDossier: (nom: string) => void;
  /** Crée un dossier vierge (sans import) avec son identité et son profil fiscal, bascule dessus et renvoie son id. */
  creerDossierVierge: (nom: string, profil: ProfilFiscal, dateBilan: string) => Promise<string>;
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
  const [ws, setWsEtat] = useState<Workspace>(() => (supabaseConfigured ? workspaceVide() : defautWorkspace()));
  // Copie toujours à jour du workspace. Toutes les modifications passent par majWs, qui la met
  // à jour tout de suite : une action lancée après un await, ou juste après une autre dans le même
  // clic, lit l'état réel et non celui du dernier rendu.
  const wsRef = useRef(ws);
  const majWs = (fn: (s: Workspace) => Workspace) => {
    const suivant = fn(wsRef.current);
    wsRef.current = suivant;
    setWsEtat(suivant);
  };
  const [chargement, setChargement] = useState<boolean>(supabaseConfigured);
  const [erreurChargement, setErreurChargement] = useState<string | null>(null);
  const [erreurEnregistrement, setErreurEnregistrement] = useState<string | null>(null);
  /** Échec d'écriture en base : tracé en console ET signalé à l'utilisateur (plus de perte silencieuse). */
  const echec = (libelle: string) => (e: unknown) => {
    console.error(libelle, e);
    setErreurEnregistrement(`${libelle} : ${messageErreur(e)}.`);
  };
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
        if (!annule) majWs(() => ({ role, dossiers, actifId }));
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
          const restaureWs: Workspace = { role: parsed.role ?? 'daf', dossiers: parsed.dossiers, actifId: parsed.actifId };
          majWs(() => restaureWs);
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

  /** Met à jour UN dossier précis (et pas « le dossier actif du moment », qui a pu changer). */
  const majDossier = (id: string, fn: (d: DossierEntry) => DossierEntry) =>
    majWs((s) => ({ ...s, dossiers: s.dossiers.map((d) => (d.id === id ? fn(d) : d)) }));
  /** Id du dossier actif à l'instant de l'action (à capturer AVANT tout await). */
  const idActif = () => wsRef.current.actifId;
  const ajouterAuWorkspace = (entree: DossierEntry) =>
    majWs((s) => ({ ...s, dossiers: [...s.dossiers, entree], actifId: entree.id }));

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
      setRole: (role) => majWs((s) => ({ ...s, role })),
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
      erreurEnregistrement,
      effacerErreurEnregistrement: () => setErreurEnregistrement(null),
      connecte: supabaseConfigured,
      ouvrirDossier: (id) => majWs((s) => ({ ...s, actifId: id })),

      ajouterDossier: async (nom, entreesBase, metier = '') => {
        const clot = dernierMoisActif(entreesBase);
        let id: string;
        try {
          id = supabaseConfigured ? await creerDossier(nom, entreesBase, metier, clot) : crypto.randomUUID();
        } catch (e) {
          echec('Création du dossier échouée')(e);
          return;
        }
        ajouterAuWorkspace({ id, nom, metier, entreesBase, previsionnels: [], planActions: [], moisClotureIndex: clot, dateBilan: '', exercice: 0 });
      },

      supprimerDossier: async (id) => {
        if (supabaseConfigured) {
          try {
            await supprimerDossierDb(id);
          } catch (e) {
            echec('Suppression échouée')(e);
            return;
          }
        }
        // Le dossier supprimé quitte toujours l'état, même s'il était le dernier.
        majWs((s) => {
          const restants = s.dossiers.filter((d) => d.id !== id);
          const actifId = s.actifId === id ? (restants[0]?.id ?? '') : s.actifId;
          return { ...s, dossiers: restants, actifId };
        });
      },

      activerDossier: async (nom, entreesBase, exercice = 0) => {
        const clot = dernierMoisActif(entreesBase);
        // Année du fichier = exercice du dossier (investissements, mois en cours), bilan au 31/12.
        const annee = exercice > 0 ? exercice : 0;
        const dateBilan = annee ? `${annee}-12-31` : '';
        let id: string;
        try {
          id = supabaseConfigured ? await creerDossier(nom, entreesBase, '', clot, dateBilan, annee) : crypto.randomUUID();
        } catch (e) {
          echec('Création du dossier échouée')(e);
          return;
        }
        ajouterAuWorkspace({ id, nom, metier: '', entreesBase, previsionnels: [], planActions: [], moisClotureIndex: clot, dateBilan, exercice: annee });
      },

      majParametrage: (patch) => {
        const id = idActif();
        majDossier(id, (d) => ({ ...d, entreesBase: { ...d.entreesBase, parametrage: { ...d.entreesBase.parametrage, ...patch } } }));
        if (supabaseConfigured) majParametrageDb(id, patch).catch(echec('Mise à jour paramétrage échouée'));
      },

      majReelMois: (moisIndex, patch) => {
        const id = idActif();
        majDossier(id, (d) => ({
          ...d,
          entreesBase: {
            ...d.entreesBase,
            pnl: d.entreesBase.pnl.map((m, i) => (i === moisIndex ? { ...m, ...patch } : m)),
          },
        }));
        if (supabaseConfigured) majPnlMoisDb(id, moisIndex, patch).catch(echec('Mise à jour réalisé échouée'));
      },

      majCashMois: (moisIndex, patch) => {
        const id = idActif();
        majDossier(id, (d) => ({
          ...d,
          entreesBase: {
            ...d.entreesBase,
            cash: d.entreesBase.cash.map((m, i) => (i === moisIndex ? { ...m, ...patch } : m)),
          },
        }));
        if (supabaseConfigured) majCashMoisDb(id, moisIndex, patch).catch(echec('Mise à jour trésorerie échouée'));
      },

      majCreances: (montant) => {
        const id = idActif();
        majDossier(id, (d) => ({ ...d, entreesBase: { ...d.entreesBase, creancesClients: montant } }));
        if (supabaseConfigured) majCreancesDb(id, montant).catch(echec('Mise à jour créances échouée'));
      },

      avancerDossierCumule: (contenuBalance, moisArrete) => {
        const id = idActif();
        const actifCourant = wsRef.current.dossiers.find((d) => d.id === id);
        if (!actifCourant) return;
        const maj = appliquerBalanceCumulee(actifCourant.entreesBase, contenuBalance, moisArrete);
        majDossier(id, (d) => ({ ...d, entreesBase: maj, moisClotureIndex: moisArrete }));
        if (supabaseConfigured) avancerDossierDb(id, maj, moisArrete).catch(echec('Avancement balance cumulée échoué'));
      },

      majMoisCloture: (moisClotureIndex) => {
        const id = idActif();
        majDossier(id, (d) => ({ ...d, moisClotureIndex }));
        if (supabaseConfigured) majMoisClotureDb(id, moisClotureIndex).catch(echec('Mise à jour clôture échouée'));
      },

      majDateBilan: (dateBilan) => {
        const id = idActif();
        const annee = Number((dateBilan || '').slice(0, 4)) || 0;
        majDossier(id, (d) => ({ ...d, dateBilan, exercice: annee }));
        if (supabaseConfigured) majDateBilanDb(id, dateBilan, annee).catch(echec('Mise à jour date de bilan échouée'));
      },

      majProfilFiscal: (profil) => {
        const id = idActif();
        majDossier(id, (d) => ({ ...d, entreesBase: { ...d.entreesBase, profilFiscal: profil } }));
        if (supabaseConfigured) majProfilFiscalDb(id, profil).catch(echec('Mise à jour profil fiscal échouée'));
      },

      renommerDossier: (nomDossier) => {
        // Le nom est celui du client : on renomme tous ses exercices.
        const { dossiers, actifId } = wsRef.current;
        const actifCourant = dossiers.find((d) => d.id === actifId);
        const base = actifCourant ? actifCourant.nom.replace(/\s+\d{4}$/, '').trim() : '';
        const ids = dossiers.filter((d) => d.id === actifId || (base && d.nom.replace(/\s+\d{4}$/, '').trim() === base)).map((d) => d.id);
        majWs((s) => ({ ...s, dossiers: s.dossiers.map((d) => (ids.includes(d.id) ? { ...d, nom: nomDossier } : d)) }));
        if (supabaseConfigured) for (const id of ids) renommerDossierDb(id, nomDossier).catch(echec('Renommage dossier échoué'));
      },

      creerDossierVierge: async (nomDossier, profil, dateBilan) => {
        const annee = Number((dateBilan || '').slice(0, 4)) || 0;
        const base: EntreesMoteur = { ...entreesVides(), profilFiscal: profil };
        const id = supabaseConfigured ? await creerDossier(nomDossier, base, '', -1, dateBilan, annee) : crypto.randomUUID();
        ajouterAuWorkspace({ id, nom: nomDossier, metier: '', entreesBase: base, previsionnels: [], planActions: [], moisClotureIndex: -1, dateBilan, exercice: annee });
        return id;
      },

      creerExerciceSuivant: async (source) => {
        const { dossiers, actifId } = wsRef.current;
        const dossierN = dossiers.find((d) => d.id === (source?.dossierId ?? actifId));
        if (!dossierN) return;
        const dateBilanN = source?.dateBilan || dossierN.dateBilan;
        if (!dateBilanN) return;
        const anneeN = (source?.dateBilan ? 0 : dossierN.exercice) || Number(dateBilanN.slice(0, 4)) || 0;
        if (!anneeN) return;
        const baseN: EntreesMoteur = source?.profil ? { ...dossierN.entreesBase, profilFiscal: source.profil } : dossierN.entreesBase;
        const anneeSuiv = anneeN + 1;
        const dateSuiv = `${anneeSuiv}${dateBilanN.slice(4)}`;
        const basculer = source?.basculer ?? true;
        // Déjà créé ? On bascule simplement dessus.
        const nomBase = (source?.nom || dossierN.nom).replace(/\s+\d{4}$/, '').trim();
        const existant = dossiers.find((d) => d.nom.replace(/\s+\d{4}$/, '').trim() === nomBase && d.exercice === anneeSuiv);
        if (existant) {
          if (basculer) majWs((s) => ({ ...s, actifId: existant.id }));
          return;
        }
        // Solde d'ouverture N+1 = solde de fin de décembre N, une fois payés l'URSSAF, l'impôt et la
        // TVA projetés (s'il y a un profil fiscal), calculé sur les mêmes entrées que le tableau de bord.
        const clotN = dossierN.moisClotureIndex ?? -1;
        const { entrees: entreesN } = preparerEntreesDossier(baseN, dossierN.previsionnels, clotN, anneeN);
        const soldeFinN =
          tresorerieApresFiscalite(entreesN, clotN)?.soldeFinApres ??
          calculerTresorerie(entreesN.parametrage.soldeInitialTresorerie, entreesN.cash, moisDuSolde(entreesN.parametrage.dateSoldeInitial)).soldeFinAnnee;
        const nouvelles: EntreesMoteur = {
          ...entreesVides(),
          // Le solde d'ouverture est celui du 1er janvier : la date du solde de N n'est pas recopiée
          // (moisDuSolde ignore l'année, une date de juin décalerait toute la trésorerie N+1).
          parametrage: { ...baseN.parametrage, soldeInitialTresorerie: Math.round(soldeFinN), dateSoldeInitial: undefined },
          creancesClients: baseN.creancesClients ?? 0,
          chargesFixes: baseN.chargesFixes,
          profilFiscal: baseN.profilFiscal,
        };
        // Investissements détaillés : recopiés pour que dotations et mensualités d'emprunt continuent
        // les années suivantes (ils sont pilotés par leurs dates, pas par le mois de saisie).
        const investissements: Omit<MouvementPrevisionnel, 'id'>[] = dossierN.previsionnels
          .filter((mv) => mv.type === 'investissement' && investissementValide(mv))
          .map((mv) => {
            const copie: Partial<MouvementPrevisionnel> = { ...mv, moisIndex: 0 };
            delete copie.id;
            return copie as Omit<MouvementPrevisionnel, 'id'>;
          });
        // Même client : l'exercice N+1 garde le nom du client (l'année se choisit dans « Exercice »).
        const nom = nomBase;
        let id: string;
        let previsionnels: MouvementPrevisionnel[];
        if (supabaseConfigured) {
          try {
            id = await creerDossier(nom, nouvelles, dossierN.metier, -1, dateSuiv, anneeSuiv);
          } catch (e) {
            echec('Création de l’exercice suivant échouée')(e);
            return;
          }
          const copies = await Promise.allSettled(investissements.map((mv) => ajouterPrevisionnelDb(id, mv)));
          previsionnels = copies.flatMap((c) => (c.status === 'fulfilled' ? [c.value] : []));
          for (const c of copies) if (c.status === 'rejected') echec('Copie d’un investissement vers l’exercice suivant échouée')(c.reason);
        } else {
          id = crypto.randomUUID();
          previsionnels = investissements.map((mv) => ({ ...mv, id: crypto.randomUUID() }));
        }
        const entree: DossierEntry = { id, nom, metier: dossierN.metier, entreesBase: nouvelles, previsionnels, planActions: [], moisClotureIndex: -1, dateBilan: dateSuiv, exercice: anneeSuiv };
        if (basculer) ajouterAuWorkspace(entree);
        else majWs((s) => ({ ...s, dossiers: [...s.dossiers, entree] }));
      },

      ajouterChargeFixe: (charge) => {
        const id = idActif();
        const actifCourant = wsRef.current.dossiers.find((d) => d.id === id);
        const liste = [...(actifCourant?.entreesBase.chargesFixes ?? []), { ...charge, id: crypto.randomUUID() }];
        majDossier(id, (d) => ({ ...d, entreesBase: { ...d.entreesBase, chargesFixes: liste } }));
        if (supabaseConfigured) majChargesFixesDb(id, liste).catch(echec('Ajout charge fixe échoué'));
      },

      supprimerChargeFixe: (idCharge) => {
        const id = idActif();
        const actifCourant = wsRef.current.dossiers.find((d) => d.id === id);
        const liste = (actifCourant?.entreesBase.chargesFixes ?? []).filter((c) => c.id !== idCharge);
        majDossier(id, (d) => ({ ...d, entreesBase: { ...d.entreesBase, chargesFixes: liste } }));
        if (supabaseConfigured) majChargesFixesDb(id, liste).catch(echec('Suppression charge fixe échouée'));
      },

      ajouterPrevisionnel: async (mv) => {
        // Id capturé AVANT l'await : si l'utilisateur change d'exercice pendant l'insertion, la
        // ligne reste rattachée au dossier où elle a été saisie.
        const id = idActif();
        if (!id) return;
        if (supabaseConfigured) {
          try {
            const cree = await ajouterPrevisionnelDb(id, mv);
            majDossier(id, (d) => ({ ...d, previsionnels: [cree, ...d.previsionnels] }));
          } catch (e) {
            echec('Ajout prévisionnel échoué')(e);
          }
        } else {
          majDossier(id, (d) => ({ ...d, previsionnels: [{ ...mv, id: crypto.randomUUID() }, ...d.previsionnels] }));
        }
      },

      majPrevisionnel: (idmv, patch) => {
        const id = idActif();
        majDossier(id, (d) => ({ ...d, previsionnels: d.previsionnels.map((m) => (m.id === idmv ? { ...m, ...patch } : m)) }));
        if (supabaseConfigured) majPrevisionnelDb(idmv, patch).catch(echec('Mise à jour prévisionnel échouée'));
      },

      supprimerPrevisionnel: (idmv) => {
        const id = idActif();
        majDossier(id, (d) => ({ ...d, previsionnels: d.previsionnels.filter((m) => m.id !== idmv) }));
        if (supabaseConfigured) supprimerPrevisionnelDb(idmv).catch(echec('Suppression prévisionnel échouée'));
      },

      ajouterAction: async (a) => {
        const id = idActif();
        if (!id) return;
        if (supabaseConfigured) {
          try {
            const cree = await ajouterActionDb(id, a);
            majDossier(id, (d) => ({ ...d, planActions: [cree, ...(d.planActions ?? [])] }));
          } catch (e) {
            echec('Ajout action échoué')(e);
          }
        } else {
          majDossier(id, (d) => ({ ...d, planActions: [{ ...a, id: crypto.randomUUID(), statut: 'a_faire' }, ...(d.planActions ?? [])] }));
        }
      },

      majStatutAction: (idAction, statut) => {
        const id = idActif();
        majDossier(id, (d) => ({ ...d, planActions: (d.planActions ?? []).map((i) => (i.id === idAction ? { ...i, statut } : i)) }));
        if (supabaseConfigured) majStatutActionDb(idAction, statut).catch(echec('Mise à jour statut action échouée'));
      },

      majAction: (idAction, patch) => {
        const id = idActif();
        majDossier(id, (d) => ({ ...d, planActions: (d.planActions ?? []).map((i) => (i.id === idAction ? { ...i, ...patch } : i)) }));
        if (supabaseConfigured) majActionDb(idAction, patch).catch(echec('Mise à jour action échouée'));
      },

      supprimerAction: (idAction) => {
        const id = idActif();
        majDossier(id, (d) => ({ ...d, planActions: (d.planActions ?? []).filter((i) => i.id !== idAction) }));
        if (supabaseConfigured) supprimerActionDb(idAction).catch(echec('Suppression action échouée'));
      },

      reinitialiser: () => {
        if (!supabaseConfigured) majWs(() => defautWorkspace());
      },

      deconnexion: () => {
        supabase?.auth.signOut();
      },
    };
  }, [ws, chargement, erreurChargement, erreurEnregistrement, vuePeriode, moisPerso]);

  return <DossierContext.Provider value={value}>{children}</DossierContext.Provider>;
}

export function useDossier(): DossierContextValue {
  const ctx = useContext(DossierContext);
  if (!ctx) throw new Error('useDossier doit être utilisé dans un DossierProvider');
  return ctx;
}
