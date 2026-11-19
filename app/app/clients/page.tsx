'use client';

import { useRouter } from 'next/navigation';
import { Plus, Trash2, AlertTriangle } from 'lucide-react';
import { calculerTableauDeBord, preparerEntreesDossier, moisEnCoursExercice } from '@naviscop/finance-engine';
import { useDossier, type DossierEntry } from '@/lib/dossier-context';
import { eur } from '@/lib/format';
import { PageHeader, Section } from '@/components/ui';
import { regrouperParClient } from '@/lib/clients';

function resume(d: DossierEntry) {
  // Mêmes entrées et même mois de référence que le tableau de bord du dossier (« à aujourd'hui ») :
  // coût du dirigeant à l'IS et cotisations de l'exploitant compris.
  const clot = d.moisClotureIndex ?? -1;
  const { entrees } = preparerEntreesDossier(d.entreesBase, d.previsionnels, clot, d.exercice);
  const tdb = calculerTableauDeBord(entrees, clot, moisEnCoursExercice(d.exercice));
  const rouges = tdb.alertes.filter((a) => a.niveau === 'rouge').length;
  const oranges = tdb.alertes.filter((a) => a.niveau === 'orange').length;
  return {
    ca: tdb.pnl.annuel.caHt,
    resultat: tdb.kpis.resultatPrevisionnel,
    treso12: tdb.kpis.tresorerie12Mois,
    moisCritique: tdb.tresorerie.moisCritiqueIndex,
    soldeBas: tdb.tresorerie.soldeFinLePlusBas,
    rouges,
    oranges,
  };
}

export default function ClientsPage() {
  const { role, dossiers, ouvrirDossier, supprimerDossier } = useDossier();
  // Un client = plusieurs exercices : une carte par client (chiffres de son exercice le plus récent).
  const clients = regrouperParClient(dossiers);
  const router = useRouter();

  if (role === 'client') {
    return (
      <div className="space-y-6">
        <PageHeader title="Portefeuille clients" />
        <Section title="Accès réservé">
          <p className="text-sm text-slate-700">Cette vue est réservée au DAF. Vous accédez uniquement à votre entreprise.</p>
        </Section>
      </div>
    );
  }

  const ouvrir = (id: string) => {
    ouvrirDossier(id);
    router.push('/');
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <PageHeader title="Portefeuille clients" subtitle={`${clients.length} clients suivis. Vue d'ensemble et accès rapide.`} />
        <button
          onClick={() => router.push('/nouveau')}
          className="flex items-center gap-2 rounded-full bg-brand px-5 py-2 text-sm font-medium text-white hover:bg-brand-soft"
        >
          <Plus className="h-4 w-4" /> Nouveau client
        </button>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {clients.map((client) => {
          const d = client.exercices[client.exercices.length - 1];
          const r = resume(d);
          const critique = r.soldeBas < 0;
          return (
            <div
              key={client.nom}
              className="card group flex flex-col p-5 transition-all duration-200 hover:-translate-y-0.5 hover:border-slate-300"
            >
              <div className="mb-3 flex items-start justify-between">
                <div>
                  <h3 className="font-semibold text-navy">{client.nom}</h3>
                  <p className="text-xs text-slate-700">{client.metier || 'Activité non précisée'}</p>
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {client.exercices.map((e) => (
                      <button
                        key={e.id}
                        onClick={() => ouvrir(e.id)}
                        className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${e.id === d.id ? 'bg-brand text-white' : 'bg-slate-100 text-slate-600 hover:text-navy'}`}
                        title={`Ouvrir l’exercice ${e.exercice || ''}`}
                      >
                        {e.exercice || 'sans année'}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  {r.rouges > 0 && (
                    <span className="flex items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-xs text-rose-600">
                      <AlertTriangle className="h-3 w-3" /> {r.rouges}
                    </span>
                  )}
                  {r.oranges > 0 && (
                    <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs text-amber-600">{r.oranges}</span>
                  )}
                </div>
              </div>

              <dl className="grid grid-cols-2 gap-y-2 text-sm">
                <dt className="text-slate-700">CA</dt>
                <dd className="text-right tabular-nums text-slate-800">{eur(r.ca)}</dd>
                <dt className="text-slate-700">Résultat</dt>
                <dd className={`text-right tabular-nums ${r.resultat < 0 ? 'text-rose-600' : 'text-emerald-600'}`}>{eur(r.resultat)}</dd>
                <dt className="text-slate-700">Tréso 12 mois</dt>
                <dd className={`text-right tabular-nums ${r.treso12 < 0 ? 'text-rose-600' : 'text-slate-800'}`}>{eur(r.treso12)}</dd>
              </dl>

              {critique && (
                <p className="mt-3 rounded-lg bg-rose-50 px-2 py-1.5 text-xs text-rose-600">
                  Trésorerie négative en cours d’année ({eur(r.soldeBas)})
                </p>
              )}

              <div className="mt-4 flex items-center justify-between border-t border-slate-200 pt-3">
                <button onClick={() => ouvrir(d.id)} className="text-sm font-medium text-brand hover:text-navy">
                  Ouvrir le dossier →
                </button>
                <button
                  onClick={() => {
                    if (confirm(`Supprimer l’exercice ${d.exercice || ''} de ${client.nom} ?`)) supprimerDossier(d.id);
                  }}
                  className="text-slate-600 hover:text-rose-600"
                  aria-label="Supprimer"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
