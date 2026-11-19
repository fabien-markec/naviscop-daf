'use client';

import { Fragment, useEffect, useMemo, useState } from 'react';
import { ChevronRight, Pencil, Trash2 } from 'lucide-react';
import {
  MOIS,
  NATURES_INVESTISSEMENT,
  planAmortissement,
  echeancierEmprunt,
  montantTtcInvestissement,
  investissementValide,
  type NatureInvestissement,
  type MouvementPrevisionnel,
  type DetailInvestissement,
} from '@naviscop/finance-engine';
import { useDossier } from '@/lib/dossier-context';
import { eur } from '@/lib/format';
import { KpiCard, PageHeader, Section } from '@/components/ui';

/** AAAA-MM-JJ → JJ/MM/AAAA. */
const dateFr = (d?: string) => {
  const x = /^(\d{4})-(\d{2})-(\d{2})/.exec(d ?? '');
  return x ? `${x[3]}/${x[2]}/${x[1]}` : '—';
};
/** AAAA-MM → « mars 2031 ». */
const moisFr = (d?: string) => {
  const x = /^(\d{4})-(\d{2})/.exec(d ?? '');
  return x ? `${MOIS[Number(x[2]) - 1].toLowerCase()} ${x[1]}` : '—';
};
/** Ajoute des mois à une date AAAA-MM-JJ (jour conservé, borné à 28 pour rester valide). */
const plusMois = (d: string, n: number) => {
  const x = /^(\d{4})-(\d{2})-(\d{2})/.exec(d);
  if (!x) return d;
  const abs = Number(x[1]) * 12 + Number(x[2]) - 1 + n;
  const jour = Math.min(Number(x[3]), 28);
  return `${Math.floor(abs / 12)}-${String((abs % 12) + 1).padStart(2, '0')}-${String(jour).padStart(2, '0')}`;
};
const duree = (mois: number) => {
  const a = Math.floor(mois / 12);
  const m = mois % 12;
  return [a ? `${a} an${a > 1 ? 's' : ''}` : '', m ? `${m} mois` : ''].filter(Boolean).join(' ') || '—';
};

interface Formulaire {
  libelle: string;
  nature: NatureInvestissement;
  montant: number;
  saisiTtc: boolean;
  tva: number;
  dateAchat: string;
  dateMiseEnService: string;
  dureeAns: number;
  tvaRecuperable: boolean;
  avecEmprunt: boolean;
  empruntMontant: number;
  empruntTaux: number;
  empruntDureeMois: number;
  premiereEcheance: string;
}

export default function InvestissementsPage() {
  const { actifId } = useDossier();
  // Formulaire remis à zéro à chaque changement de dossier (sinon « Enregistrer » viserait un
  // investissement de l'ancien dossier).
  return <ContenuInvestissements key={actifId} />;
}

function ContenuInvestissements() {
  const { previsionnels, exercice, profilFiscal, ajouterPrevisionnel, majPrevisionnel, supprimerPrevisionnel } = useDossier();
  const annee = exercice || new Date().getFullYear();
  const assujetti = profilFiscal?.tva.assujetti !== false;
  const investissements = previsionnels.filter((mv) => mv.type === 'investissement');

  const aujourdhui = new Date();
  const dateDefaut =
    aujourdhui.getFullYear() === annee
      ? `${annee}-${String(aujourdhui.getMonth() + 1).padStart(2, '0')}-${String(aujourdhui.getDate()).padStart(2, '0')}`
      : `${annee}-01-01`;
  const vierge = (): Formulaire => ({
    libelle: '',
    nature: 'materiel',
    montant: 0,
    saisiTtc: false,
    tva: 20,
    dateAchat: dateDefaut,
    dateMiseEnService: dateDefaut,
    dureeAns: NATURES_INVESTISSEMENT.materiel.dureeAns,
    tvaRecuperable: assujetti && NATURES_INVESTISSEMENT.materiel.tvaRecuperable,
    avecEmprunt: false,
    empruntMontant: 0,
    empruntTaux: 4,
    empruntDureeMois: 60,
    premiereEcheance: plusMois(dateDefaut, 1),
  });
  const [f, setF] = useState<Formulaire>(vierge);
  const [enEdition, setEnEdition] = useState<string | null>(null);
  const [ouvert, setOuvert] = useState<string | null>(null);
  const [erreur, setErreur] = useState('');
  const maj = (patch: Partial<Formulaire>) => setF((x) => ({ ...x, ...patch }));
  // L'investissement en cours de modification a été supprimé : on repart d'un formulaire vierge
  // au lieu de laisser « Enregistrer » mettre à jour un id qui n'existe plus.
  const editeExiste = !enEdition || investissements.some((mv) => mv.id === enEdition);
  useEffect(() => {
    if (editeExiste) return;
    setEnEdition(null);
    setF(vierge());
    setErreur('');
  }, [editeExiste]);

  const montantHt = f.saisiTtc ? Math.round((f.montant / (1 + f.tva / 100)) * 100) / 100 : f.montant;
  const montantTtc = Math.round(montantHt * (1 + f.tva / 100) * 100) / 100;

  const choisirNature = (nature: NatureInvestissement) => {
    const n = NATURES_INVESTISSEMENT[nature];
    maj({ nature, dureeAns: n.dureeAns, tvaRecuperable: assujetti && n.tvaRecuperable });
  };
  const changerDateAchat = (d: string) =>
    setF((x) => ({
      ...x,
      dateAchat: d,
      // La mise en service et la 1re échéance suivent l'achat tant qu'on ne les a pas changées.
      dateMiseEnService: x.dateMiseEnService === x.dateAchat ? d : x.dateMiseEnService,
      premiereEcheance: x.premiereEcheance === plusMois(x.dateAchat, 1) ? plusMois(d, 1) : x.premiereEcheance,
    }));

  const soumettre = (e: React.FormEvent) => {
    e.preventDefault();
    if (!f.libelle.trim()) return setErreur('Donnez un libellé à l’investissement.');
    if (montantHt <= 0) return setErreur('Indiquez le montant de l’achat.');
    if (!f.dateAchat || !f.dateMiseEnService) return setErreur('Indiquez les dates d’achat et de mise en service.');
    if (f.dureeAns <= 0) return setErreur('Indiquez une durée d’amortissement.');
    if (f.avecEmprunt && (f.empruntMontant <= 0 || f.empruntDureeMois <= 0 || !f.premiereEcheance))
      return setErreur('Complétez l’emprunt : montant, durée et date de 1re échéance.');
    setErreur('');
    const detail: DetailInvestissement = {
      dateAchat: f.dateAchat,
      dateMiseEnService: f.dateMiseEnService,
      dureeMois: Math.max(1, Math.round(f.dureeAns * 12)),
      nature: f.nature,
      tvaRecuperable: f.tvaRecuperable,
      ...(f.avecEmprunt
        ? { emprunt: { montant: f.empruntMontant, tauxAnnuel: f.empruntTaux, dureeMois: Math.round(f.empruntDureeMois), premiereEcheance: f.premiereEcheance } }
        : {}),
    };
    const anneeAchat = Number(f.dateAchat.slice(0, 4));
    const moisIndex = anneeAchat === annee ? Number(f.dateAchat.slice(5, 7)) - 1 : 0;
    const donnees = { libelle: f.libelle.trim(), montantHt, tauxTva: f.tva, moisIndex, investissement: detail };
    if (enEdition) majPrevisionnel(enEdition, donnees);
    else ajouterPrevisionnel({ type: 'investissement', ...donnees });
    setEnEdition(null);
    setF(vierge());
  };

  const modifier = (mv: MouvementPrevisionnel) => {
    const inv = mv.investissement;
    const natureMv = inv?.nature ?? 'autre';
    setEnEdition(mv.id);
    setF({
      libelle: mv.libelle,
      nature: natureMv,
      montant: mv.montantHt,
      saisiTtc: false,
      tva: mv.tauxTva,
      dateAchat: inv?.dateAchat ?? `${annee}-${String(mv.moisIndex + 1).padStart(2, '0')}-01`,
      dateMiseEnService: inv?.dateMiseEnService ?? inv?.dateAchat ?? `${annee}-${String(mv.moisIndex + 1).padStart(2, '0')}-01`,
      dureeAns: inv ? inv.dureeMois / 12 : NATURES_INVESTISSEMENT[natureMv].dureeAns,
      tvaRecuperable: inv?.tvaRecuperable ?? assujetti,
      avecEmprunt: !!inv?.emprunt,
      empruntMontant: inv?.emprunt?.montant ?? 0,
      empruntTaux: inv?.emprunt?.tauxAnnuel ?? 4,
      empruntDureeMois: inv?.emprunt?.dureeMois ?? 60,
      premiereEcheance: inv?.emprunt?.premiereEcheance ?? plusMois(inv?.dateAchat ?? dateDefaut, 1),
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Calculs par investissement, pour la liste et les indicateurs.
  const lignes = useMemo(
    () =>
      investissements.map((mv) => {
        const valide = investissementValide(mv);
        const plan = valide ? planAmortissement(mv, annee) : null;
        const ech = valide && mv.investissement?.emprunt ? echeancierEmprunt(mv.investissement.emprunt, annee) : null;
        const acheteCetteAnnee = valide ? Number(mv.investissement!.dateAchat.slice(0, 4)) === annee : true;
        return { mv, valide, plan, ech, acheteCetteAnnee, dotation: plan ? plan.parMois.reduce((a, b) => a + b, 0) : 0 };
      }),
    [investissements, annee],
  );
  const total = (fn: (l: (typeof lignes)[number]) => number) => lignes.reduce((a, l) => a + fn(l), 0);

  const champ = 'w-full rounded-xl border border-navy/10 bg-white/60 px-3 py-2 text-sm text-navy outline-none focus:border-brand/50';
  const etiquette = 'mb-1 block text-[11.5px] font-medium text-slate-600';

  return (
    <div className="space-y-6">
      <PageHeader
        title="Investissements"
        subtitle={`Achats de matériel, véhicules, travaux : l’app calcule les dotations aux amortissements (résultat), l’achat et l’emprunt (trésorerie). Exercice ${annee}.`}
      />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <KpiCard label={`Achats ${annee} (TTC)`} value={eur(total((l) => (l.acheteCetteAnnee ? montantTtcInvestissement(l.mv) : 0)))} />
        <KpiCard label={`Dotations ${annee}`} value={eur(total((l) => l.dotation))} info="Dotations aux amortissements de l’exercice, reprises automatiquement dans « Dotations aux amortissements » (Rentabilité)." />
        <KpiCard label={`Valeur nette fin ${annee}`} value={eur(total((l) => l.plan?.vncFin ?? 0))} info="Valeur des investissements restant à amortir au 31 décembre." />
        <KpiCard label={`Emprunts restant dus fin ${annee}`} value={eur(total((l) => l.ech?.restantFin ?? 0))} />
      </div>

      <Section title={enEdition ? 'Modifier l’investissement' : 'Ajouter un investissement'}>
        <form onSubmit={soumettre} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
            <label className="md:col-span-4">
              <span className={etiquette}>Libellé</span>
              <input className={champ} placeholder="Ex. Fourgon, ordinateur, travaux du cabinet" value={f.libelle} onChange={(e) => maj({ libelle: e.target.value })} />
            </label>
            <label className="md:col-span-3">
              <span className={etiquette}>Nature</span>
              <select className={champ} value={f.nature} onChange={(e) => choisirNature(e.target.value as NatureInvestissement)}>
                {(Object.keys(NATURES_INVESTISSEMENT) as NatureInvestissement[]).map((k) => (
                  <option key={k} value={k}>
                    {NATURES_INVESTISSEMENT[k].label} ({NATURES_INVESTISSEMENT[k].dureeAns} an{NATURES_INVESTISSEMENT[k].dureeAns > 1 ? 's' : ''})
                  </option>
                ))}
              </select>
            </label>
            <label className="md:col-span-2">
              <span className={etiquette}>Montant</span>
              <input type="number" step="0.01" className={champ} value={f.montant || ''} onChange={(e) => maj({ montant: Number(e.target.value) })} />
            </label>
            <label className="md:col-span-1">
              <span className={etiquette}>HT / TTC</span>
              <select className={champ} value={f.saisiTtc ? 'ttc' : 'ht'} onChange={(e) => maj({ saisiTtc: e.target.value === 'ttc' })}>
                <option value="ht">HT</option>
                <option value="ttc">TTC</option>
              </select>
            </label>
            <label className="md:col-span-2">
              <span className={etiquette}>TVA</span>
              <select className={champ} value={f.tva} onChange={(e) => maj({ tva: Number(e.target.value) })}>
                {[0, 5.5, 10, 20].map((t) => (
                  <option key={t} value={t}>{t} %</option>
                ))}
              </select>
            </label>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
            <label className="md:col-span-3">
              <span className={etiquette}>Date d’achat</span>
              <input type="date" className={champ} value={f.dateAchat} onChange={(e) => changerDateAchat(e.target.value)} />
            </label>
            <label className="md:col-span-3">
              <span className={etiquette}>Mise en service (début d’amortissement)</span>
              <input type="date" className={champ} value={f.dateMiseEnService} onChange={(e) => maj({ dateMiseEnService: e.target.value })} />
            </label>
            <label className="md:col-span-2">
              <span className={etiquette}>Durée (années)</span>
              <input type="number" step="0.5" min="0.5" className={champ} value={f.dureeAns || ''} onChange={(e) => maj({ dureeAns: Number(e.target.value) })} />
            </label>
            <label className="flex items-end gap-2 pb-2 md:col-span-4">
              <input type="checkbox" className="h-4 w-4 accent-[#0062B8]" checked={f.tvaRecuperable} onChange={(e) => maj({ tvaRecuperable: e.target.checked })} />
              <span className="text-sm text-slate-700">
                TVA récupérable <span className="text-xs text-slate-500">(sinon on amortit le TTC)</span>
              </span>
            </label>
          </div>

          <div className="rounded-2xl border border-navy/10 bg-white/40 p-4">
            <label className="flex items-center gap-2">
              <input type="checkbox" className="h-4 w-4 accent-[#0062B8]" checked={f.avecEmprunt} onChange={(e) => maj({ avecEmprunt: e.target.checked, empruntMontant: e.target.checked && !f.empruntMontant ? montantTtc : f.empruntMontant })} />
              <span className="text-sm font-medium text-navy">Financé par un emprunt</span>
            </label>
            {f.avecEmprunt && (
              <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-12">
                <label className="md:col-span-3">
                  <span className={etiquette}>Montant emprunté</span>
                  <input type="number" step="0.01" className={champ} value={f.empruntMontant || ''} onChange={(e) => maj({ empruntMontant: Number(e.target.value) })} />
                </label>
                <label className="md:col-span-2">
                  <span className={etiquette}>Taux annuel (%)</span>
                  <input type="number" step="0.01" className={champ} value={f.empruntTaux} onChange={(e) => maj({ empruntTaux: Number(e.target.value) })} />
                </label>
                <label className="md:col-span-2">
                  <span className={etiquette}>Durée (mois)</span>
                  <input type="number" step="1" className={champ} value={f.empruntDureeMois || ''} onChange={(e) => maj({ empruntDureeMois: Number(e.target.value) })} />
                </label>
                <label className="md:col-span-3">
                  <span className={etiquette}>1re échéance</span>
                  <input type="date" className={champ} value={f.premiereEcheance} onChange={(e) => maj({ premiereEcheance: e.target.value })} />
                </label>
                <p className="self-end pb-2 text-xs text-slate-600 md:col-span-2">
                  {f.empruntMontant > 0 && f.empruntDureeMois > 0
                    ? `≈ ${eur(echeancierEmprunt({ montant: f.empruntMontant, tauxAnnuel: f.empruntTaux, dureeMois: f.empruntDureeMois, premiereEcheance: f.premiereEcheance || dateDefaut }, annee).mensualite, 2)} / mois`
                    : ''}
                </p>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button type="submit" className="rounded-full bg-brand px-5 py-2 text-sm font-medium text-white hover:bg-brand-soft">
              {enEdition ? 'Enregistrer' : 'Ajouter l’investissement'}
            </button>
            {enEdition && (
              <button type="button" onClick={() => { setEnEdition(null); setF(vierge()); setErreur(''); }} className="rounded-full border border-navy/15 px-4 py-2 text-sm text-slate-700 hover:bg-slate-100">
                Annuler
              </button>
            )}
            {montantHt > 0 && (
              <span className="text-xs text-slate-600">
                {eur(montantHt, 2)} HT · {eur(montantTtc, 2)} TTC · base amortie : {eur(f.tvaRecuperable ? montantHt : montantTtc, 2)} sur {duree(Math.round(f.dureeAns * 12))}
              </span>
            )}
            {erreur && <span className="text-xs font-medium text-rose-600">{erreur}</span>}
          </div>
          <p className="text-[11px] text-slate-500">
            Amortissement linéaire, au prorata du 1er mois (année de 360 jours). L’achat sort en trésorerie au mois d’achat (TTC), l’emprunt y entre le même mois puis chaque mensualité en sort ; les intérêts vont en charges financières. Rien n’est ajouté sur les mois clôturés.
          </p>
        </form>
      </Section>

      <Section title={`Vos investissements (${investissements.length})`}>
        {lignes.length === 0 ? (
          <p className="text-sm text-slate-700">Aucun investissement saisi pour l’instant.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-separate border-spacing-0 text-[13px] tabular-nums">
              <thead>
                <tr className="text-[10.5px] uppercase tracking-[0.07em] text-slate-500">
                  <th className="pb-2.5 pl-1 pr-3 text-left font-semibold">Investissement</th>
                  <th className="px-2 pb-2.5 text-left font-semibold">Achat</th>
                  <th className="px-2 pb-2.5 text-right font-semibold">Base amortie</th>
                  <th className="px-2 pb-2.5 text-left font-semibold">Durée</th>
                  <th className="px-2 pb-2.5 text-right font-semibold">Dotation {annee}</th>
                  <th className="px-2 pb-2.5 text-right font-semibold">Valeur nette fin {annee}</th>
                  <th className="px-2 pb-2.5 text-right font-semibold">Emprunt</th>
                  <th className="pb-2.5" />
                </tr>
              </thead>
              <tbody>
                {lignes.map(({ mv, valide, plan, ech, dotation }) => {
                  const inv = mv.investissement;
                  const estOuvert = ouvert === mv.id;
                  return (
                    <Fragment key={mv.id}>
                      <tr className="group">
                        <td className="border-t border-navy/[0.06] py-2 pl-1 pr-3">
                          <button type="button" onClick={() => setOuvert(estOuvert ? null : mv.id)} className="flex items-center gap-1.5 text-left" disabled={!valide}>
                            {valide && <ChevronRight className={`h-3.5 w-3.5 text-slate-400 transition-transform ${estOuvert ? 'rotate-90 text-brand' : ''}`} />}
                            <span>
                              <span className="font-medium text-slate-800">{mv.libelle}</span>
                              <span className="block text-[11px] text-slate-500">
                                {inv?.nature ? NATURES_INVESTISSEMENT[inv.nature].label : 'Investissement'}
                                {inv && !(inv.tvaRecuperable ?? true) ? ' · TVA non récupérable' : ''}
                              </span>
                            </span>
                          </button>
                        </td>
                        <td className="border-t border-navy/[0.06] px-2 py-2 text-slate-700">
                          {inv ? dateFr(inv.dateAchat) : MOIS[mv.moisIndex]}
                          <span className="block text-[11px] text-slate-500">{eur(montantTtcInvestissement(mv))} TTC</span>
                        </td>
                        {valide && plan ? (
                          <>
                            <td className="border-t border-navy/[0.06] px-2 py-2 text-right text-slate-700">{eur(plan.base)}</td>
                            <td className="border-t border-navy/[0.06] px-2 py-2 text-slate-700">
                              {duree(inv!.dureeMois)}
                              <span className="block text-[11px] text-slate-500">jusqu’en {moisFr(plan.dateFin)}</span>
                            </td>
                            <td className="border-t border-navy/[0.06] px-2 py-2 text-right font-medium text-navy">{eur(dotation)}</td>
                            <td className="border-t border-navy/[0.06] px-2 py-2 text-right text-slate-700">{eur(plan.vncFin)}</td>
                            <td className="border-t border-navy/[0.06] px-2 py-2 text-right text-slate-700">
                              {ech ? (
                                <>
                                  {eur(ech.mensualite, 2)} / mois
                                  <span className="block text-[11px] text-slate-500">reste {eur(ech.restantFin)} fin {annee}</span>
                                </>
                              ) : (
                                <span className="text-slate-400">comptant</span>
                              )}
                            </td>
                          </>
                        ) : (
                          <td colSpan={5} className="border-t border-navy/[0.06] px-2 py-2 text-xs text-amber-700">
                            Dates et durée à compléter : cliquez sur le crayon pour calculer l’amortissement.
                          </td>
                        )}
                        <td className="border-t border-navy/[0.06] py-2 pl-2 text-right">
                          <span className="inline-flex gap-1">
                            <button type="button" onClick={() => modifier(mv)} className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-brand" aria-label="Modifier" title="Modifier">
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button type="button" onClick={() => supprimerPrevisionnel(mv.id)} className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-rose-600" aria-label="Supprimer" title="Supprimer">
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </span>
                        </td>
                      </tr>
                      {estOuvert && plan && (
                        <tr>
                          <td colSpan={8} className="bg-navy/[0.025] px-3 pb-4 pt-2">
                            <div className="grid gap-4 lg:grid-cols-2">
                              <div>
                                <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.06em] text-slate-600">Plan d’amortissement</p>
                                <table className="w-full text-[12px] tabular-nums">
                                  <thead>
                                    <tr className="text-[10px] uppercase tracking-[0.06em] text-slate-500">
                                      <th className="py-1 text-left font-semibold">Année</th>
                                      <th className="py-1 text-right font-semibold">Dotation</th>
                                      <th className="py-1 text-right font-semibold">Cumul</th>
                                      <th className="py-1 text-right font-semibold">Valeur nette</th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {plan.parAnnee.map((a) => (
                                      <tr key={a.annee} className={a.annee === annee ? 'bg-brand/[0.10] font-semibold text-brand' : 'text-slate-700'}>
                                        <td className="py-1 pl-1">{a.annee}</td>
                                        <td className="py-1 text-right">{eur(a.dotation, 2)}</td>
                                        <td className="py-1 text-right">{eur(a.cumul, 2)}</td>
                                        <td className="py-1 pr-1 text-right">{eur(a.vnc, 2)}</td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                              {ech && (
                                <div>
                                  <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.06em] text-slate-600">
                                    Emprunt : échéances {annee} · fin {moisFr(ech.dateFin)} · {eur(ech.totalInterets)} d’intérêts au total
                                  </p>
                                  <table className="w-full text-[12px] tabular-nums">
                                    <thead>
                                      <tr className="text-[10px] uppercase tracking-[0.06em] text-slate-500">
                                        <th className="py-1 text-left font-semibold">Mois</th>
                                        <th className="py-1 text-right font-semibold">Échéance</th>
                                        <th className="py-1 text-right font-semibold">Intérêts</th>
                                        <th className="py-1 text-right font-semibold">Capital</th>
                                        <th className="py-1 text-right font-semibold">Restant dû</th>
                                      </tr>
                                    </thead>
                                    <tbody>
                                      {ech.parMois.map((m, i) =>
                                        m.echeance === 0 ? null : (
                                          <tr key={i} className="text-slate-700">
                                            <td className="py-1 pl-1">{MOIS[i]}</td>
                                            <td className="py-1 text-right">{eur(m.echeance, 2)}</td>
                                            <td className="py-1 text-right">{eur(m.interets, 2)}</td>
                                            <td className="py-1 text-right">{eur(m.capital, 2)}</td>
                                            <td className="py-1 pr-1 text-right">{eur(m.restant, 2)}</td>
                                          </tr>
                                        ),
                                      )}
                                    </tbody>
                                  </table>
                                </div>
                              )}
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Section>
    </div>
  );
}
