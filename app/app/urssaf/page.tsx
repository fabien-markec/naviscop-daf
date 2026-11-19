'use client';

import { useMemo } from 'react';
import Link from 'next/link';
import { MOIS, calculerEcheancierUrssaf } from '@naviscop/finance-engine';
import { useDossier } from '@/lib/dossier-context';
import { eur } from '@/lib/format';
import { KpiCard, PageHeader, Section } from '@/components/ui';

const date = (jour: number, mois: number, annee: number) => `${String(jour).padStart(2, '0')}/${String(mois + 1).padStart(2, '0')}/${annee}`;

export default function UrssafPage() {
  const { entrees, profilFiscal, majProfilFiscal, moisCourant, exercice, moisClotureIndex } = useDossier();
  const annee = exercice || new Date().getFullYear();
  const ech = useMemo(() => calculerEcheancierUrssaf(entrees, moisCourant, moisClotureIndex), [entrees, moisCourant, moisClotureIndex]);

  if (!profilFiscal || !ech) {
    return (
      <div className="space-y-6">
        <PageHeader title="Échéancier URSSAF" />
        <Section title="Profil fiscal à compléter">
          <p className="text-sm text-slate-700">
            Renseignez le statut, le régime et les cotisations du dossier dans{' '}
            <Link href="/parametres" className="font-medium text-brand underline">
              Paramétrage
            </Link>{' '}
            pour afficher l’échéancier.
          </p>
        </Section>
      </div>
    );
  }

  // Au réel (IR ou IS, dirigeant TNS), l'échéancier et la base appelée se saisissent ici.
  const modifiable = profilFiscal.regimeFiscal !== 'MICRO';
  const saisi = ech.origineAppels === 'echeancier';
  const majCotisations = (maj: Partial<typeof profilFiscal.chargesSociales>) =>
    majProfilFiscal({ ...profilFiscal, chargesSociales: { ...profilFiscal.chargesSociales, ...maj } });
  const changerJour = (jour: number) => majCotisations({ jourPrelevement: jour });
  // Saisir un appel : l'échéancier devient celui saisi à la main. Premier montant saisi : les autres
  // mois partent de zéro (on recopie l'échéancier de l'URSSAF, pas l'estimation).
  const changerAppel = (mois: number, montant: number) => {
    const ech12 = saisi ? ech.lignes.map((l) => l.appel) : Array(12).fill(0);
    ech12[mois] = Math.max(0, Math.round(montant * 100) / 100);
    majCotisations({ echeancierManuel: ech12.some((v) => v > 0) ? ech12 : undefined });
  };
  const changerBase = (montant: number) => majCotisations({ baseAppelee: montant > 0 ? Math.round(montant) : undefined });
  const revenirAuCalcul = () => majCotisations({ echeancierManuel: undefined });
  const ecartAppelsBase =
    ech.cotisationsSurBase !== undefined && ech.cotisationsSurBase > 0 ? Math.abs(ech.totalAppele - ech.cotisationsSurBase) / ech.cotisationsSurBase : 0;
  const reg = ech.regularisation;
  const ecartTotal = Math.round((ech.cotisationsEstimees - ech.totalAppele) * 100) / 100;
  const avecBase = ech.baseAppelee !== undefined;
  const moisNom = MOIS[moisCourant].toLowerCase();
  const assiette =
    profilFiscal.regimeFiscal === 'REEL_IR'
      ? `${Math.round((ech.tauxSurBenefice ?? 0) * 100)} % de votre bénéfice, rémunération de l’exploitant réintégrée`
      : profilFiscal.regimeFiscal === 'REEL_IS'
        ? 'sur la rémunération du dirigeant'
        : 'sur le chiffre d’affaires (taux micro)';

  return (
    <div className="space-y-6">
      <PageHeader
        title="Échéancier URSSAF"
        subtitle={`Vos appels de cotisations ${annee}, leurs dates de prélèvement, et la régularisation à prévoir l’année suivante.`}
      />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <KpiCard label={`Appels ${annee}`} value={eur(ech.totalAppele)} hint={ech.origineAppels === 'echeancier' ? 'échéancier saisi' : ech.origineAppels === 'micro' ? 'calculés sur le CA' : 'calculés sur la rémunération'} />
        <KpiCard label={`Déjà prélevé (fin ${moisNom})`} value={eur(ech.dejaPreleve)} />
        <KpiCard label="Reste à prélever" value={eur(ech.resteAPrelever)} hint={`d’ici fin ${annee}`} tone={ech.resteAPrelever > 0 ? 'warning' : 'neutral'} />
        {reg !== undefined ? (
          <KpiCard
            label="Régularisation estimée"
            value={`${reg > 0 ? '+' : reg < 0 ? '−' : ''}${eur(Math.abs(reg))}`}
            hint={reg > 0 ? `complément à payer en ${annee + 1}` : reg < 0 ? 'trop versé, en votre faveur' : 'appels au juste niveau'}
            tone={reg > 300 ? 'negative' : reg < -300 ? 'positive' : 'neutral'}
            info={
              ech.baseAppelee !== undefined
                ? 'Cotisations estimées pour l’exercice moins cotisations calculées sur la base appelée. L’URSSAF régularise l’année suivante, après votre déclaration de revenus.'
                : 'Cotisations estimées pour l’exercice moins appels de l’année. Saisissez la base appelée pour un calcul plus juste. L’URSSAF régularise l’année suivante, après votre déclaration de revenus.'
            }
          />
        ) : (
          <KpiCard label="Régularisation" value="—" hint={profilFiscal.regimeFiscal === 'MICRO' ? 'pas de régularisation en micro' : 'saisissez l’échéancier ou la base appelée'} />
        )}
      </div>

      <Section
        title={`Votre échéancier ${annee}`}
        action={
          <label className="flex items-center gap-2 text-xs text-slate-600">
            Prélevé le
            <select
              value={ech.jourPrelevement}
              onChange={(e) => changerJour(Number(e.target.value))}
              className="rounded-lg border border-navy/10 bg-white/70 px-2 py-1 text-xs text-navy outline-none"
            >
              <option value={5}>5 du mois</option>
              <option value={20}>20 du mois</option>
            </select>
          </label>
        }
      >
        {modifiable && (
          <div className="mb-4 flex flex-wrap items-end gap-x-5 gap-y-3 rounded-xl border border-navy/[0.08] bg-slate-50/80 px-3.5 py-3">
            <label className="flex flex-col gap-1">
              <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-navy">Base appelée</span>
              <input
                key={ech.baseAppelee ?? 0}
                type="number"
                min="0"
                step="1"
                defaultValue={ech.baseAppelee || ''}
                placeholder="ex. 42 000"
                onBlur={(e) => {
                  const v = Number(e.target.value) || 0;
                  if (v !== (ech.baseAppelee ?? 0)) changerBase(v);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') e.currentTarget.blur();
                }}
                className="w-36 rounded-lg border border-navy/15 bg-white px-2.5 py-1.5 text-right text-sm text-navy outline-none focus:border-brand/50"
                title="Revenu retenu par l’URSSAF pour calculer vos appels de l’année"
              />
            </label>
            <p className="min-w-[14rem] flex-1 text-[11.5px] leading-snug text-slate-600">
              Revenu retenu par l’URSSAF pour calculer vos appels provisionnels, indiqué sur votre échéancier.
              {ech.baseAppelee !== undefined && ech.tauxSurRevenu !== undefined && (
                <>
                  {' '}
                  Cotisations correspondantes : <strong className="text-navy">{eur(ech.cotisationsSurBase ?? 0)}</strong> ({Math.round(ech.tauxSurRevenu * 100)} % de la base).
                </>
              )}
              <br />
              {saisi
                ? 'Échéancier saisi : ce sont ces montants qui sortent de votre trésorerie.'
                : 'Montants estimés : saisissez ceux de votre échéancier URSSAF dans la colonne « Appel URSSAF ».'}
            </p>
            {saisi && (
              <button
                onClick={revenirAuCalcul}
                className="rounded-full border border-navy/15 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:border-brand/40 hover:text-brand"
              >
                Revenir au calcul automatique
              </button>
            )}
          </div>
        )}
        <div className="overflow-x-auto">
          <table className="w-full border-separate border-spacing-0 text-[13px] tabular-nums">
            <thead>
              <tr className="text-[10.5px] uppercase tracking-[0.07em] text-slate-500">
                <th className="pb-2.5 pl-2 text-left font-semibold">Mois</th>
                <th className="pb-2.5 text-left font-semibold">Date de prélèvement</th>
                <th className="pb-2.5 text-right font-semibold">Appel URSSAF</th>
                <th className="pb-2.5 pl-4 text-left font-semibold">Statut</th>
                <th className="pb-2.5 text-right font-semibold">Cotisations estimées</th>
                <th className="pb-2.5 pr-2 text-right font-semibold">Écart cumulé</th>
              </tr>
            </thead>
            <tbody>
              {ech.lignes.map((l) => {
                const enCours = l.mois === moisCourant;
                const ecart = l.cumulEstime - l.cumulAppele;
                return (
                  <tr key={l.mois} className={enCours ? 'bg-brand/[0.10] font-semibold' : ''}>
                    <td className="border-t border-navy/[0.06] py-1.5 pl-2 text-slate-800">
                      {MOIS[l.mois]}
                      {enCours && <span className="ml-2 rounded-full bg-brand px-1.5 py-px text-[9.5px] font-semibold text-white">en cours</span>}
                    </td>
                    <td className="border-t border-navy/[0.06] py-1.5 text-slate-600">{l.appel > 0 ? date(ech.jourPrelevement, l.mois, annee) : '—'}</td>
                    <td className="border-t border-navy/[0.06] py-1.5 text-right">
                      {modifiable ? (
                        <input
                          key={l.appel}
                          type="number"
                          step="1"
                          defaultValue={saisi ? l.appel || '' : ''}
                          placeholder={saisi || !l.appel ? '0' : String(Math.round(l.appel))}
                          onBlur={(e) => {
                            const v = Number(e.target.value) || 0;
                            if (v !== l.appel) changerAppel(l.mois, v);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') e.currentTarget.blur();
                          }}
                          className="w-28 rounded-lg border border-navy/15 bg-white px-2 py-1 text-right text-navy outline-none placeholder:text-slate-400 focus:border-brand/50"
                          title="Montant appelé ce mois-ci, à reprendre de votre échéancier URSSAF"
                        />
                      ) : (
                        <span className="text-navy">{l.appel ? eur(l.appel) : '—'}</span>
                      )}
                    </td>
                    <td className="border-t border-navy/[0.06] py-1.5 pl-4">
                      {l.appel > 0 ? (
                        l.preleve ? (
                          <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">prélevé</span>
                        ) : (
                          <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-700">à venir</span>
                        )
                      ) : (
                        <span className="text-[11px] text-slate-400">pas d’appel</span>
                      )}
                    </td>
                    <td className="border-t border-navy/[0.06] py-1.5 text-right text-slate-600">{l.cotisationEstimee ? eur(l.cotisationEstimee) : '—'}</td>
                    <td className={`border-t border-navy/[0.06] py-1.5 pr-2 text-right ${ecart > 0 ? 'text-rose-600' : ecart < 0 ? 'text-emerald-600' : 'text-slate-500'}`}>
                      {ecart === 0 ? '—' : `${ecart > 0 ? '+' : '−'}${eur(Math.abs(ecart))}`}
                    </td>
                  </tr>
                );
              })}
              <tr className="font-semibold text-navy">
                <td className="border-t-2 border-navy/15 py-2 pl-2" colSpan={2}>
                  Total {annee}
                </td>
                <td className="border-t-2 border-navy/15 py-2 text-right">{eur(ech.totalAppele)}</td>
                <td className="border-t-2 border-navy/15 py-2" />
                <td className="border-t-2 border-navy/15 py-2 text-right">{eur(ech.cotisationsEstimees)}</td>
                <td className="border-t-2 border-navy/15 py-2 pr-2 text-right">{ecartTotal === 0 ? '—' : `${ecartTotal > 0 ? '+' : '−'}${eur(Math.abs(ecartTotal))}`}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-[11px] text-slate-500">
          Écart cumulé = cotisations estimées − appels, de janvier au mois indiqué. En rouge : vous versez moins que ce que vous devrez ; en vert : vous versez plus.
          {modifiable && ' Les montants appelés se saisissent directement ; ils sont repris dans le plan de trésorerie et dans Paramétrage.'}
        </p>
      </Section>

      <Section title="Régularisation">
        {reg === undefined ? (
          <p className="text-sm text-slate-700">
            {profilFiscal.regimeFiscal === 'MICRO'
              ? 'En micro-entreprise, les cotisations sont calculées directement sur le chiffre d’affaires déclaré : il n’y a pas de régularisation.'
              : 'Vos appels sont ici calculés sur votre rémunération : saisissez votre échéancier URSSAF ou la base appelée pour estimer la régularisation de l’an prochain.'}
          </p>
        ) : (
          <div className="space-y-2 text-sm text-slate-700">
            {ech.baseAppelee !== undefined ? (
              <p>
                Vos cotisations {annee} sont estimées à <strong className="text-navy">{eur(ech.cotisationsEstimees)}</strong> ({assiette}), sur un revenu estimé de{' '}
                <strong className="text-navy">{eur(ech.revenuEstime ?? 0)}</strong>. L’URSSAF vous appelle sur une base de <strong className="text-navy">{eur(ech.baseAppelee)}</strong>, soit{' '}
                <strong className="text-navy">{eur(ech.cotisationsSurBase ?? 0)}</strong> de cotisations provisionnelles : la régularisation porte sur l’écart.
              </p>
            ) : (
              <p>
                Vos cotisations {annee} sont estimées à <strong className="text-navy">{eur(ech.cotisationsEstimees)}</strong> ({assiette}). Vos appels de l’année
                totalisent <strong className="text-navy">{eur(ech.totalAppele)}</strong>. Saisissez la base appelée (en haut de l’échéancier) pour un calcul plus juste.
              </p>
            )}
            {ecartAppelsBase > 0.1 && (
              <p className="text-xs text-slate-600">
                Vos appels de l’année ({eur(ech.totalAppele)}) s’écartent des cotisations calculées sur la base ({eur(ech.cotisationsSurBase ?? 0)}) : votre échéancier
                contient sans doute la régularisation de l’année précédente, ou un recalcul en cours d’année. La régularisation ci-dessous se calcule sur la base.
              </p>
            )}
            {reg > 0 ? (
              <p className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-rose-800">
                {avecBase ? 'Votre revenu estimé dépasse la base appelée. ' : ''}Prévoyez environ <strong>{eur(reg)}</strong> de complément en {annee + 1} : l’URSSAF régularise après votre
                déclaration de revenus. Mettez cette somme de côté dès maintenant.
              </p>
            ) : reg < 0 ? (
              <p className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-emerald-800">
                {avecBase ? (
                  <>
                    Votre revenu estimé est inférieur à la base appelée : régularisation probable en votre faveur d’environ <strong>{eur(-reg)}</strong> en {annee + 1}.
                  </>
                ) : (
                  <>
                    Vous versez environ <strong>{eur(-reg)}</strong> de plus que vos cotisations estimées : régularisation probable en votre faveur en {annee + 1}.
                  </>
                )}
              </p>
            ) : (
              <p className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5">Vos appels correspondent à vos cotisations estimées.</p>
            )}
            <p className="text-xs text-slate-600">
              Si l’écart est important, vous pouvez demander à l’URSSAF d’ajuster vos acomptes sur une estimation de votre revenu. Le taux de cotisations se règle dans{' '}
              <Link href="/parametres" className="font-medium text-brand underline">
                Paramétrage
              </Link>{' '}
              ou sur la ligne « Cotisations sociales » de Rentabilité.
            </p>
          </div>
        )}
      </Section>
    </div>
  );
}
