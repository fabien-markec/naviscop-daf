'use client';

import { useMemo, useState } from 'react';
import { calculerCapaciteRemuneration, TAUX_CHARGES_SOCIALES_DEFAUT } from '@naviscop/finance-engine';
import { useDossier } from '@/lib/dossier-context';
import { eur, pct } from '@/lib/format';
import { PageHeader, Section, KpiCard } from '@/components/ui';

export default function RemunerationPage() {
  const { actifId } = useDossier();
  // Les champs de simulation sont initialisés depuis le dossier : on les remonte à chaque changement
  // de dossier, sinon ils gardent les valeurs du dossier précédent.
  return <ContenuRemuneration key={actifId} />;
}

function ContenuRemuneration() {
  const { entrees, profilFiscal, moisClotureIndex } = useDossier();
  const [remuSouhaitee, setRemuSouhaitee] = useState(
    entrees.parametrage.objectifRemunerationMensuelle || 3000,
  );
  // Taux prérempli depuis le profil fiscal si disponible (cotisations gérant TNS ou micro),
  // sinon valeur par défaut du moteur.
  const tauxProfil =
    profilFiscal?.chargesSociales.tauxTnsSurRemuneration ??
    profilFiscal?.chargesSociales.tauxMicroSocial;
  const [tauxPct, setTauxPct] = useState(
    Math.round((tauxProfil ?? TAUX_CHARGES_SOCIALES_DEFAUT) * 100),
  );

  const capacite = useMemo(
    () => calculerCapaciteRemuneration(entrees, remuSouhaitee, tauxPct / 100, moisClotureIndex),
    [entrees, remuSouhaitee, tauxPct, moisClotureIndex],
  );

  const champ =
    'w-40 rounded-xl border border-navy/10 bg-white/60 px-3 py-2 text-sm tabular-nums text-navy outline-none focus:border-brand/50';

  return (
    <div className="space-y-6">
      <PageHeader
        title="Capacité de rémunération"
        subtitle="Combien pouvez-vous vous payer sans mettre l'entreprise en tension, et quel chiffre d'affaires pour vous payer davantage ?"
      />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-3">
        <KpiCard
          label="Finançable durablement"
          value={`${eur(capacite.capaciteActuelleMensuelle)} / mois`}
          tone={capacite.capaciteActuelleMensuelle <= 0 ? 'negative' : 'positive'}
          hint={capacite.dejaVerseMensuel > 0 ? `rémunération nette, dont ${eur(capacite.dejaVerseMensuel)} / mois déjà saisis` : 'rémunération nette'}
          info="Ce que vous pouvez vous verser chaque mois sans faire descendre votre trésorerie de fin d'année sous votre matelas de sécurité : (trésorerie prévue fin d'année + rémunération déjà saisie − seuil minimal) ÷ 12, en tenant compte des charges sociales qu'entraînerait un supplément."
        />
        <KpiCard label="Taux de marge" value={pct(capacite.tauxMarge)} info="Part du chiffre d'affaires qui reste après les achats directs. C'est ce qui finance vos charges et votre rémunération." />
        <KpiCard label="CA annuel actuel" value={eur(capacite.caActuelAnnuel)} />
      </div>

      <Section title="Comment est calculée votre capacité">
        <dl className="grid grid-cols-1 gap-x-8 gap-y-1.5 text-sm sm:grid-cols-2">
          {[
            [`Trésorerie prévue fin décembre${capacite.detail.apresFiscalite ? ' (après URSSAF, impôt, TVA)' : ''}`, eur(capacite.detail.soldeFinAnnee)],
            ['+ Rémunération déjà saisie sur l’année', eur(capacite.detail.remuDejaSaisie)],
            [`− Seuil minimal de trésorerie (${entrees.parametrage.moisSecuriteTresorerie} mois de charges)`, eur(capacite.detail.seuilMinimal)],
            ['= Enveloppe annuelle', eur(capacite.detail.enveloppe)],
            [
              capacite.detail.tauxCharges > 0
                ? `Rémunération concrète (supplément ÷ ${(1 + capacite.detail.tauxCharges).toLocaleString('fr-FR')} pour les charges sociales)`
                : 'Rémunération concrète (à l’IR et en micro, se verser plus ne change pas les cotisations)',
              eur(capacite.detail.remuConcreteAnnuelle),
            ],
            ['÷ 12 = capacité mensuelle', `${eur(capacite.detail.mensuelle)} / mois`],
          ].map(([l, v]) => (
            <div key={l} className="flex items-baseline justify-between gap-4 border-b border-navy/[0.06] py-1">
              <dt className="text-slate-700">{l}</dt>
              <dd className="tabular-nums font-medium text-navy">{v}</dd>
            </div>
          ))}
        </dl>
      </Section>

      <Section title="Votre objectif de rémunération">
        <div className="flex flex-wrap items-end gap-6">
          <label className="block">
            <span className="text-sm text-slate-700">Rémunération nette souhaitée</span>
            <div className="mt-1 flex items-center gap-2">
              <input
                type="number"
                step={100}
                value={remuSouhaitee}
                onChange={(e) => setRemuSouhaitee(Number(e.target.value))}
                className={champ}
              />
              <span className="text-sm text-slate-700">€ / mois</span>
            </div>
          </label>
          <label className="block">
            <span className="text-sm text-slate-700">Taux de charges sociales</span>
            <div className="mt-1 flex items-center gap-2">
              <input
                type="number"
                step={1}
                value={tauxPct}
                onChange={(e) => setTauxPct(Number(e.target.value))}
                className={champ}
              />
              <span className="text-sm text-slate-700">%</span>
            </div>
            <span className="mt-1 block text-xs text-slate-700">TNS ≈ 45 %, assimilé salarié ≈ 80 %.</span>
          </label>
        </div>
      </Section>

      <Section title="Simulation : quel CA pour quelle rémunération ?">
        <div className="overflow-x-auto">
          <table className="data-table">
            <thead>
              <tr>
                <th>Rémunération nette</th>
                <th className="!text-right">Coût total (avec charges)</th>
                <th>Finançable aujourd’hui ?</th>
                <th className="!text-right">CA annuel minimum</th>
                <th className="!text-right">CA à générer en plus</th>
              </tr>
            </thead>
            <tbody>
              {capacite.lignes.map((l, i) => (
                <tr key={l.remuNetteMensuelle + '-' + i}>
                  <td className="font-medium text-slate-800">
                    {eur(l.remuNetteMensuelle)} / mois
                    {i === 0 && <span className="ml-2 rounded-full bg-brand/10 px-2 py-0.5 text-[10px] font-semibold text-brand">souhaité</span>}
                  </td>
                  <td className="num text-slate-700">{eur(l.coutTotalMensuel)} / mois</td>
                  <td>
                    {l.financableMaintenant ? (
                      <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">Oui</span>
                    ) : (
                      <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-700">Pas encore</span>
                    )}
                  </td>
                  <td className="num text-slate-700">{eur(l.caMinimumAnnuel)}</td>
                  <td className={`num font-medium ${l.effortCaMensuel > 0 ? 'text-amber-700' : 'text-slate-600'}`}>
                    {l.effortCaMensuel > 0 ? `+ ${eur(l.effortCaMensuel)} / mois` : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-4 rounded-xl border border-navy/[0.08] bg-slate-50 px-3.5 py-2.5 text-xs leading-snug text-slate-600">
          {capacite.lignes[0]?.financableMaintenant
            ? `Vous pouvez vous verser ${eur(capacite.lignes[0].remuNetteMensuelle)} par mois dès maintenant, l'activité le finance. Gardez votre matelas de sécurité de trésorerie avant d'augmenter.`
            : `Pour vous verser ${eur(capacite.lignes[0]?.remuNetteMensuelle ?? 0)} par mois durablement, il faut générer environ ${eur(capacite.lignes[0]?.effortCaMensuel ?? 0)} de chiffre d'affaires en plus chaque mois. En attendant, une rémunération supérieure puise dans la trésorerie.`}
        </p>
      </Section>
    </div>
  );
}
