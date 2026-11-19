'use client';

import { usePathname } from 'next/navigation';
import { Sidebar } from '@/components/sidebar';
import { AssistantBulle } from '@/components/assistant-bulle';
import { Tutoriel } from '@/components/tutoriel';
import { ChoixDossier } from '@/components/choix-dossier';
import { ModuleDateBilan } from '@/components/date-bilan';
import { LogoMB } from '@/components/logo-mb';
import { useDossier } from '@/lib/dossier-context';

/** Écran plein, centré, sans barre latérale (chargement, erreur). */
function EcranCentre({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen items-center justify-center px-4">
      <div className="card w-full max-w-sm p-8">
        <div className="mb-6 flex items-center gap-2.5">
          <LogoMB className="h-9" />
          <span className="text-lg font-semibold tracking-tight text-navy">DAF de poche</span>
        </div>
        {children}
      </div>
    </div>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const {
    role,
    connecte,
    chargement,
    erreurChargement,
    erreurEnregistrement,
    effacerErreurEnregistrement,
    actifId,
    dateBilan,
    profilFiscal,
  } = useDossier();
  const path = usePathname();

  // La page d'invitation est autonome (plein écran, sans barre latérale ni bulle).
  if (path?.startsWith('/invite')) return <>{children}</>;

  // Mode connecté : rien ne s'affiche (ni dossier, ni saisie possible) tant que les dossiers ne
  // sont pas chargés ; si le chargement échoue, on le dit au lieu d'afficher un workspace vide.
  if (connecte && chargement) {
    return (
      <EcranCentre>
        <p className="text-sm text-slate-700" role="status">Chargement de vos dossiers…</p>
      </EcranCentre>
    );
  }
  if (connecte && erreurChargement) {
    return (
      <EcranCentre>
        <h1 className="mb-1 text-xl font-semibold text-navy">Chargement impossible</h1>
        <p className="text-sm text-slate-700">
          Vos dossiers n’ont pas pu être chargés. Aucune saisie n’est possible tant qu’ils ne sont pas chargés, pour ne rien
          enregistrer au mauvais endroit.
        </p>
        <p className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">{erreurChargement}</p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="mt-5 inline-flex items-center justify-center rounded-full bg-brand px-5 py-2 text-sm font-medium text-white hover:bg-brand-soft"
        >
          Réessayer
        </button>
      </EcranCentre>
    );
  }

  // En mode connecté, tant qu'aucun dossier n'est choisi, on impose la sélection.
  // Exception : /import et /nouveau servent justement à créer un dossier.
  const horsCreation = path !== '/import' && path !== '/nouveau';
  const imposerChoix = connecte && !actifId && horsCreation;
  // Dossier choisi mais non configuré (date de bilan ou profil fiscal manquant) : on impose la config
  // au DAF. Un client invité ne peut pas modifier le dossier (RLS) : il attend son conseiller.
  const imposerDateBilan = connecte && !!actifId && (!dateBilan || !profilFiscal) && horsCreation;
  const bloque = imposerChoix || imposerDateBilan;

  return (
    <div className="relative flex min-h-screen">
      <Sidebar />
      <main className="flex-1 overflow-x-hidden px-4 pb-10 pt-20 sm:px-6 lg:px-10 lg:py-8">
        <div className="rise mx-auto max-w-6xl">
          {erreurEnregistrement && (
            <div role="alert" className="mb-5 flex items-start justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
              <span>
                <b className="font-semibold">Enregistrement impossible.</b> {erreurEnregistrement} La modification affichée n’a
                pas été conservée : rechargez la page pour revoir les données enregistrées.
              </span>
              <button type="button" onClick={effacerErreurEnregistrement} className="flex-none text-xs font-medium underline">
                Fermer
              </button>
            </div>
          )}
          {imposerChoix ? (
            <ChoixDossier />
          ) : imposerDateBilan ? (
            role === 'client' ? (
              <div className="card mx-auto max-w-xl p-6">
                <h1 className="mb-1 text-lg font-semibold text-navy">Dossier en cours de préparation</h1>
                <p className="text-sm text-slate-700">
                  Votre conseiller doit d’abord configurer le dossier (date de clôture et profil fiscal). Vous pourrez suivre
                  votre pilotage dès que c’est fait.
                </p>
              </div>
            ) : (
              <ModuleDateBilan key={actifId} />
            )
          ) : (
            children
          )}
        </div>
      </main>
      {!bloque && <AssistantBulle />}
      {!bloque && <Tutoriel />}
    </div>
  );
}
