'use client';

import { MOIS } from '@naviscop/finance-engine';
import { useDossier, type VuePeriode } from '@/lib/dossier-context';

const VUES: [VuePeriode, string][] = [
  ['aujourdhui', 'À aujourd’hui'],
  ['annee', 'Prévision fin d’année'],
  ['perso', 'Personnalisé'],
];

/**
 * Choix de la période, commun au tableau de bord et à la rentabilité :
 * les chiffres sont cumulés de janvier à la fin du mois choisi.
 */
export function SelecteurPeriode() {
  const { vuePeriode, moisRef, moisCourant, choisirVuePeriode, choisirMoisRef } = useDossier();
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="inline-flex rounded-full border border-navy/10 bg-white/70 p-1">
        {VUES.map(([v, label]) => (
          <button
            key={v}
            onClick={() => (v === 'perso' ? choisirMoisRef(moisRef) : choisirVuePeriode(v))}
            className={`rounded-full px-3.5 py-1.5 text-sm font-medium transition ${
              vuePeriode === v ? 'bg-brand text-white shadow-[0_4px_12px_-4px_rgba(0,98,184,0.4)]' : 'text-slate-700 hover:text-navy'
            }`}
          >
            {label}
          </button>
        ))}
      </div>
      <label className="inline-flex items-center gap-2 text-xs text-slate-700">
        Je me situe à fin
        <select
          value={moisRef}
          onChange={(e) => choisirMoisRef(Number(e.target.value))}
          className="rounded-full border border-navy/10 bg-white/70 px-3 py-1.5 text-sm font-medium text-navy outline-none focus:border-brand/50"
          aria-label="Mois de référence"
        >
          {MOIS.map((m, i) => (
            <option key={m} value={i}>
              {m}
              {i === moisCourant ? ' (mois en cours)' : ''}
            </option>
          ))}
        </select>
        <span className="text-slate-500">
          {vuePeriode === 'annee' ? 'projeté sur l’année' : `cumul de janvier à fin ${MOIS[moisRef].toLowerCase()}`}
        </span>
      </label>
    </div>
  );
}
