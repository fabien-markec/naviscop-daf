'use client';

import { Fragment, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import type { DetailTresorerie, LigneDetailTreso } from '@naviscop/finance-engine';

const MOIS_COURT = ['Jan', 'Fév', 'Mar', 'Avr', 'Mai', 'Juin', 'Juil', 'Aoû', 'Sep', 'Oct', 'Nov', 'Déc'];
const nombre = (v: number) => (Math.abs(v) < 0.5 ? '–' : Math.round(v).toLocaleString('fr-FR').replace('-', '−'));
const somme = (v: number[], jusqua = 11) => v.slice(0, jusqua + 1).reduce((a, b) => a + b, 0);

type Genre = 'solde' | 'fort' | 'total' | 'groupe' | 'detail';

/**
 * Plan de trésorerie détaillé, même présentation que le résultat détaillé de Rentabilité :
 * mois en colonnes, encaissements et décaissements par origine (dépliables jusqu'à la saisie),
 * soldes, prélèvements fiscaux et solde après fiscalité.
 */
export function TableauTresorerie({
  detail,
  moisRef,
  finAnnee,
  moisCritique,
}: {
  detail: DetailTresorerie;
  moisRef: number;
  finAnnee: boolean;
  /** Mois du point bas de trésorerie, s'il est sous le seuil de sécurité. */
  moisCritique?: number;
}) {
  const [ouverts, setOuverts] = useState<Set<string>>(new Set());
  const basculer = (cle: string) =>
    setOuverts((s) => {
      const n = new Set(s);
      if (n.has(cle)) n.delete(cle);
      else n.add(cle);
      return n;
    });

  const ligne = (o: {
    cle: string;
    libelle: React.ReactNode;
    valeurs: number[];
    genre: Genre;
    /** Ligne de solde : « À fin » et « Année » = valeur du mois, pas une somme. */
    solde?: boolean;
    /** Solde de début : la colonne « Année » montre le solde au 1er janvier. */
    debutExercice?: boolean;
    couleur?: string;
    depliable?: boolean;
    ouvert?: boolean;
    trait?: boolean;
  }) => {
    // Solde de début : sur une période cumulée, c'est le solde du premier mois suivi.
    const aFin = o.debutExercice ? o.valeurs[detail.moisDepart] : o.solde ? o.valeurs[moisRef] : somme(o.valeurs, moisRef);
    const annee = o.debutExercice ? o.valeurs[detail.moisDepart] : o.solde ? o.valeurs[11] : somme(o.valeurs);
    const taille = o.genre === 'detail' ? 'text-[12px]' : '';
    const fond = o.genre === 'detail' ? 'bg-navy/[0.025]' : '';
    const graisse = o.genre === 'fort' || o.genre === 'total' ? 'font-semibold' : '';
    const bord = o.trait ? (o.genre === 'fort' ? 'border-t-2 border-navy/15' : 'border-t border-navy/10') : '';
    const vertical = o.genre === 'detail' ? 'py-1' : o.genre === 'groupe' ? 'py-1.5' : 'py-2';
    return (
      <tr key={o.cle} className={`group ${fond} ${taille}`}>
        <td
          onClick={o.depliable ? () => basculer(o.cle) : undefined}
          className={`${bord} ${vertical} whitespace-nowrap pr-4 text-left max-lg:sticky max-lg:left-0 max-lg:z-10 max-lg:bg-white ${o.depliable ? 'cursor-pointer' : ''} ${
            o.genre === 'detail' ? 'max-w-[17rem] truncate pl-9 text-slate-600' : o.genre === 'groupe' ? 'pl-4 text-slate-700 group-hover:text-navy' : `pl-1 ${graisse} text-navy`
          }`}
          title={typeof o.libelle === 'string' ? o.libelle : undefined}
        >
          <span className="inline-flex items-center gap-1">
            {o.depliable && <ChevronRight className={`h-3 w-3 text-slate-400 transition-transform group-hover:text-brand ${o.ouvert ? 'rotate-90 text-brand' : ''}`} />}
            {o.libelle}
          </span>
        </td>
        {o.valeurs.map((v, i) => {
          const aVenir = !finAnnee && i > moisRef;
          const critique = o.cle === 'solde-fin' && moisCritique === i;
          return (
            <td
              key={i}
              className={`${bord} ${vertical} px-1.5 text-right tabular-nums ${aVenir ? 'opacity-50' : ''} ${graisse} ${
                v < -0.5 && o.solde ? 'text-rose-600' : (o.couleur ?? (o.genre === 'detail' ? 'text-slate-600' : 'text-slate-700'))
              } ${!finAnnee && i === moisRef ? 'bg-brand/[0.12] font-semibold' : critique ? 'bg-rose-50' : ''}`}
            >
              {nombre(v)}
            </td>
          );
        })}
        {!finAnnee && (
          <td className={`${bord} ${vertical} bg-brand/[0.07] px-2.5 text-right tabular-nums ${graisse} ${aFin < -0.5 && o.solde ? 'text-rose-600' : 'text-brand'}`}>{nombre(aFin)}</td>
        )}
        <td className={`${bord} ${vertical} pl-3 pr-1 text-right tabular-nums ${graisse} ${annee < -0.5 && o.solde ? 'text-rose-600' : 'text-navy'}`}>{nombre(annee)}</td>
      </tr>
    );
  };

  const groupes = (liste: LigneDetailTreso[], couleur: string) =>
    liste.map((g) => {
      const depliable = !!g.enfants && g.enfants.length > 0;
      const ouvert = ouverts.has(g.cle);
      return (
        <Fragment key={g.cle}>
          {ligne({ cle: g.cle, libelle: g.libelle, valeurs: g.valeurs, genre: 'groupe', couleur, depliable, ouvert })}
          {ouvert && g.enfants!.map((e) => ligne({ cle: `${g.cle}-${e.cle}`, libelle: e.libelle, valeurs: e.valeurs, genre: 'detail' }))}
        </Fragment>
      );
    });

  return (
    <div className="overflow-x-auto">
      <table className="w-full border-separate border-spacing-0 text-[13px] tabular-nums">
        <thead>
          <tr className="text-[10.5px] uppercase tracking-[0.07em] text-slate-500">
            <th className="pb-2.5 pl-1 pr-4 pt-2 text-left font-semibold max-lg:sticky max-lg:left-0 max-lg:z-10 max-lg:bg-white">Poste</th>
            {MOIS_COURT.map((m, i) => (
              <th
                key={m}
                className={`px-1.5 pb-2.5 pt-2 text-right font-semibold ${!finAnnee && i === moisRef ? 'rounded-t-xl bg-brand/[0.12]' : !finAnnee && i > moisRef ? 'text-slate-400' : ''}`}
              >
                {!finAnnee && i === moisRef ? <span className="rounded-full bg-brand px-1.5 py-0.5 text-white">{m}</span> : m}
              </th>
            ))}
            {!finAnnee && <th className="whitespace-nowrap rounded-t-xl bg-brand/[0.07] px-2.5 pb-2.5 pt-2 text-right font-semibold text-brand">À fin {MOIS_COURT[moisRef]}</th>}
            <th className="pb-2.5 pl-3 pr-1 pt-2 text-right font-semibold text-navy">Année</th>
          </tr>
        </thead>
        <tbody>
          {ligne({ cle: 'solde-debut', libelle: 'Solde en début de mois', valeurs: detail.soldeDebut, genre: 'solde', solde: true, debutExercice: true, couleur: 'text-slate-600' })}
          {ligne({ cle: 'enc', libelle: 'Encaissements', valeurs: detail.encaissements.total, genre: 'total', couleur: 'text-emerald-700', trait: true })}
          {groupes(detail.encaissements.groupes, 'text-emerald-700/80')}
          {ligne({ cle: 'dec', libelle: 'Décaissements', valeurs: detail.decaissements.total, genre: 'total', couleur: 'text-rose-700', trait: true })}
          {groupes(detail.decaissements.groupes, 'text-rose-700/80')}
          {ligne({ cle: 'variation', libelle: 'Variation du mois', valeurs: detail.variation, genre: 'total', trait: true, couleur: 'text-slate-700' })}
          {ligne({ cle: 'solde-fin', libelle: 'Solde en fin de mois', valeurs: detail.soldeFin, genre: 'fort', solde: true, couleur: 'text-navy', trait: true })}
          {detail.fiscal && detail.soldeApres && (
            <>
              {ligne({ cle: 'fiscal', libelle: 'Prélèvements fiscaux projetés', valeurs: detail.fiscal.total, genre: 'total', couleur: 'text-rose-700', trait: true })}
              {groupes(detail.fiscal.lignes, 'text-rose-700/80')}
              {ligne({ cle: 'solde-apres', libelle: 'Solde après fiscalité', valeurs: detail.soldeApres, genre: 'fort', solde: true, couleur: 'text-navy', trait: true })}
            </>
          )}
        </tbody>
      </table>
      <p className="mt-2 text-[11px] text-slate-500">
        En euros TTC. Cliquez sur une ligne pour voir les saisies qui la composent. Les prélèvements fiscaux (URSSAF, impôt, TVA) sont projetés à part, sur les mois non clôturés.
      </p>
    </div>
  );
}
