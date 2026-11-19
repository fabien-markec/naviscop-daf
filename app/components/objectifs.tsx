import { Check } from 'lucide-react';
import type { ObjectifAtteint } from '@naviscop/finance-engine';

/** Ce qui va bien : objectifs du paramétrage tenus (pendant positif des alertes). */
export function ListeObjectifs({ objectifs }: { objectifs: ObjectifAtteint[] }) {
  if (objectifs.length === 0)
    return (
      <p className="rounded-xl border border-slate-200 bg-white/60 px-3.5 py-3 text-sm text-slate-600">
        Aucun objectif atteint pour l’instant. Les objectifs se règlent dans le paramétrage (CA, résultat, marge, matelas de sécurité).
      </p>
    );
  return (
    <ul className="space-y-2">
      {objectifs.map((o) => (
        <li
          key={o.code}
          className={`flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-sm leading-snug ${
            o.deJustesse ? 'border-amber-200 bg-amber-50/70 text-slate-800' : 'border-emerald-200 bg-emerald-50/70 text-slate-800'
          }`}
        >
          <span
            className={`mt-0.5 flex h-4 w-4 flex-none items-center justify-center rounded-full ${o.deJustesse ? 'bg-amber-100 text-amber-700' : 'bg-emerald-100 text-emerald-700'}`}
          >
            <Check className="h-3 w-3" strokeWidth={3} />
          </span>
          <span>
            {o.message}
            {o.deJustesse && <span className="ml-1 text-[11px] font-medium text-amber-700">(de justesse)</span>}
          </span>
        </li>
      ))}
    </ul>
  );
}
