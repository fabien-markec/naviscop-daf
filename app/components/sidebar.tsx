'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  LayoutDashboard,
  Wallet,
  TrendingUp,
  FlaskConical,
  ListChecks,
  FileText,
  Upload,
  Settings,
  FileDown,
  Users,
  Coins,
  Building2,
  CalendarClock,
  FilePlus,
  Menu,
  X,
  LogOut,
} from 'lucide-react';
import { useDossier } from '@/lib/dossier-context';
import { LogoMB } from '@/components/logo-mb';
import { nomClient, regrouperParClient } from '@/lib/clients';

const NOUVEAU = { href: '/nouveau', label: 'Nouveau dossier', icon: FilePlus };
const IMPORT = { href: '/import', label: 'Import FEC / balance', icon: Upload };

const MODULES = [
  { href: '/', label: 'Tableau de bord', icon: LayoutDashboard },
  { href: '/tresorerie', label: 'Plan de trésorerie', icon: Wallet },
  { href: '/urssaf', label: 'Échéancier URSSAF', icon: CalendarClock },
  { href: '/rentabilite', label: 'Rentabilité', icon: TrendingUp },
  { href: '/investissements', label: 'Investissements', icon: Building2 },
  { href: '/remuneration', label: 'Capacité de rémunération', icon: Coins },
  { href: '/scenarios', label: 'Scénarios', icon: FlaskConical },
  { href: '/bilan', label: 'Analyse', icon: FileText },
  { href: '/plan-action', label: 'Plan d’action', icon: ListChecks },
  { href: '/rapport', label: 'Rapport / Export', icon: FileDown },
  { href: '/parametres', label: 'Paramétrage', icon: Settings },
];

export function Sidebar() {
  const path = usePathname();
  const router = useRouter();
  const { role, setRole, nom, metier, dossiers, actifId, exercice, dateBilan, ouvrirDossier, creerExerciceSuivant, connecte, deconnexion } = useDossier();
  const [open, setOpen] = useState(false);

  // Un client = plusieurs exercices (un dossier par année) : on choisit le client, puis l'année.
  const clients = regrouperParClient(dossiers);
  const clientActif = clients.find((c) => c.nom === nomClient(nom));
  const exercices = actifId ? (clientActif?.exercices ?? []) : [];
  const choisirClient = (nomChoisi: string) => {
    const c = clients.find((x) => x.nom === nomChoisi);
    if (!c) return;
    // Même année que l'exercice ouvert si le client l'a, sinon son exercice le plus récent.
    const cible = c.exercices.find((d) => d.exercice === exercice) ?? c.exercices[c.exercices.length - 1];
    ouvrirDossier(cible.id);
  };
  const peutCreerSuivant =
    role === 'daf' && !!actifId && !!dateBilan && !exercices.some((d) => d.exercice === (exercice || 0) + 1);

  // Ferme le tiroir à chaque changement de page (mobile).
  useEffect(() => {
    setOpen(false);
  }, [path]);

  // Bloque le scroll du corps quand le tiroir est ouvert (mobile).
  useEffect(() => {
    document.body.style.overflow = open ? 'hidden' : '';
    return () => {
      document.body.style.overflow = '';
    };
  }, [open]);

  // Import placé juste sous Portefeuille clients (vue DAF), en tête sinon.
  // Le client (accès invité) est verrouillé sur son dossier : pas de portefeuille, ni création, ni import.
  const nav =
    role === 'daf'
      ? [{ href: '/clients', label: 'Portefeuille clients', icon: Users }, NOUVEAU, IMPORT, ...MODULES]
      : [...MODULES];

  return (
    <>
      {/* Barre du haut — mobile / tablette uniquement */}
      <header className="app-topbar fixed inset-x-0 top-0 z-30 flex items-center gap-3 border-b border-white/60 bg-white/80 px-4 py-3 backdrop-blur-xl lg:hidden">
        <button
          onClick={() => setOpen(true)}
          aria-label="Ouvrir le menu"
          className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-navy"
        >
          <Menu className="h-5 w-5" />
        </button>
        <div className="flex items-center gap-2">
          <LogoMB className="h-6" />
          <span className="text-[15px] font-semibold tracking-tight text-navy">DAF de poche</span>
        </div>
        <span className="ml-auto max-w-[45%] truncate text-xs font-medium text-slate-700">{nom}</span>
      </header>

      {/* Fond sombre quand le tiroir est ouvert (mobile). */}
      {open && (
        <div
          onClick={() => setOpen(false)}
          className="fixed inset-0 z-40 bg-navy/40 backdrop-blur-sm lg:hidden"
          aria-hidden
        />
      )}

      <aside
        className={`fixed inset-y-0 left-0 z-50 flex w-64 shrink-0 flex-col overflow-y-auto border-r border-slate-200 bg-white p-4 transition-transform duration-300 ease-out lg:static lg:z-auto lg:translate-x-0 ${
          open ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="mb-7 flex items-center gap-2.5 px-2 pt-1">
          <LogoMB className="h-8" />
          <span className="text-[17px] font-semibold tracking-tight text-navy">DAF de poche</span>
          {/* Fermeture — mobile uniquement */}
          <button
            onClick={() => setOpen(false)}
            aria-label="Fermer le menu"
            className="ml-auto flex h-8 w-8 items-center justify-center rounded-lg text-slate-700 hover:bg-slate-100 lg:hidden"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Dossier actif */}
        <div className="mb-5 rounded-2xl border border-slate-200 bg-slate-50 px-3 py-2.5">
          <p className="text-[10px] font-medium uppercase tracking-[0.1em] text-slate-700">
            {role === 'daf' ? 'Dossier client' : 'Mon entreprise'}
          </p>
          {role === 'daf' ? (
            <select
              value={actifId ? nomClient(nom) : ''}
              onChange={(e) => choisirClient(e.target.value)}
              className="-ml-0.5 mt-1 w-full cursor-pointer bg-transparent text-sm font-semibold text-slate-800 outline-none"
            >
              {!actifId && (
                <option value="" disabled className="bg-white">
                  Choisir un dossier…
                </option>
              )}
              {clients.map((c) => (
                <option key={c.nom} value={c.nom} className="bg-white">
                  {c.nom}
                </option>
              ))}
            </select>
          ) : (
            <p className="mt-1 truncate text-sm font-semibold text-slate-800">{nom}</p>
          )}
          {metier && <p className="truncate text-[11px] text-slate-700">{metier}</p>}
        </div>

        {/* Exercice : l'année du client, à choisir (un nouvel exercice ne crée pas de client). */}
        {actifId && exercices.length > 0 && (
          <div className="mb-5 rounded-2xl border border-slate-200 bg-slate-50 px-3 py-2.5">
            <p className="text-[10px] font-medium uppercase tracking-[0.1em] text-slate-700">Exercice</p>
            <div className="mt-1.5 flex flex-wrap gap-1">
              {exercices.map((d) => (
                <button
                  key={d.id}
                  onClick={() => ouvrirDossier(d.id)}
                  className={`rounded-full px-2.5 py-1 text-xs font-semibold transition ${
                    d.id === actifId ? 'bg-brand text-white' : 'bg-white text-slate-600 hover:text-navy'
                  }`}
                >
                  {d.exercice || 'sans année'}
                </button>
              ))}
            </div>
            {peutCreerSuivant && (
              <button
                onClick={() => creerExerciceSuivant()}
                className="mt-2 w-full rounded-full border border-brand/30 bg-white py-1.5 text-[11px] font-semibold text-brand transition hover:bg-brand/5"
              >
                + Créer l'exercice {(exercice || 0) + 1}
              </button>
            )}
          </div>
        )}

        <nav className="flex flex-col gap-0.5">
          {nav.map(({ href, label, icon: Icon }) => {
            const active = path === href;
            return (
              <Link
                key={href}
                href={href}
                className={`group relative flex items-center gap-3 rounded-full px-3.5 py-[9px] text-[13.5px] transition-colors ${
                  active
                    ? 'bg-brand/10 font-medium text-navy'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-navy'
                }`}
              >
                <Icon className={`h-[17px] w-[17px] ${active ? 'text-brand' : 'text-slate-700 group-hover:text-slate-700'}`} />
                {label}
              </Link>
            );
          })}
        </nav>

        {/* Bas de barre : déconnexion (connecté) ou bascule de rôle (démo) */}
        <div className="mt-auto pt-6">
          {connecte ? (
            <button
              onClick={deconnexion}
              className="flex w-full items-center justify-center gap-2 rounded-full border border-slate-200 bg-slate-50 py-2 text-xs font-semibold text-slate-600 transition hover:bg-slate-100 hover:text-navy"
            >
              <LogOut className="h-4 w-4" /> Se déconnecter
            </button>
          ) : (
            <>
              <p className="mb-2 px-1 text-[10px] font-medium uppercase tracking-[0.1em] text-slate-600">Vue (démo)</p>
              <div className="flex gap-1 rounded-full border border-slate-200 bg-slate-50 p-1">
                {(['daf', 'client'] as const).map((r) => (
                  <button
                    key={r}
                    onClick={() => {
                      setRole(r);
                      if (r === 'client') router.push('/');
                    }}
                    className={`flex-1 rounded-full py-1.5 text-xs font-semibold transition ${
                      role === r ? 'bg-brand text-white shadow-[0_4px_12px_-4px_rgba(0,98,184,0.4)]' : 'text-slate-700 hover:text-navy'
                    }`}
                  >
                    {r === 'daf' ? 'DAF' : 'Client'}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      </aside>
    </>
  );
}
