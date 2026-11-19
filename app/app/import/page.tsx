'use client';

import { useMemo, useState } from 'react';
import {
  parseFec,
  entreesMoteurDepuisFec,
  parseBalance,
  entreesMoteurDepuisBalance,
  calculerTableauDeBord,
  diagnostiquerFec,
  fecExemple,
  MOIS,
  type EntreesMoteur,
  type DiagnosticFec,
} from '@naviscop/finance-engine';

type ModeImport = 'fec' | 'balance';

type ResultatImportEtat =
  | { statut: 'vide' }
  | { statut: 'erreur'; message: string }
  | {
      statut: 'ok';
      tdb: ReturnType<typeof calculerTableauDeBord>;
      entrees: EntreesMoteur;
      diagnostic: DiagnosticFec;
      annee: number;
      nb: number;
    };
import { useRouter } from 'next/navigation';
import { useDossier } from '@/lib/dossier-context';
import { eur, pct } from '@/lib/format';
import { KpiCard, PageHeader, Section, ListeAlertes } from '@/components/ui';
import { TresorerieChart } from '@/components/charts';

const MOIS_COURT = ['Jan', 'Fév', 'Mar', 'Avr', 'Mai', 'Juin', 'Juil', 'Aoû', 'Sep', 'Oct', 'Nov', 'Déc'];

export default function ImportPage() {
  const [contenu, setContenu] = useState('');
  const [nomFichier, setNomFichier] = useState('');
  const [mode, setMode] = useState<ModeImport>('fec');
  const [cumulee, setCumulee] = useState(false);
  const [moisArrete, setMoisArrete] = useState(new Date().getMonth());
  const { activerDossier, avancerDossierCumule, actifId, nom: nomActif } = useDossier();
  const router = useRouter();

  const resultat = useMemo<ResultatImportEtat>(() => {
    if (!contenu.trim()) return { statut: 'vide' };
    try {
      if (mode === 'balance') {
        const lignes = parseBalance(contenu);
        if (lignes.length === 0) return { statut: 'erreur', message: 'Aucune ligne de compte lisible dans cette balance.' };
        // Pas d'objectif de CA inventé : il se renseigne dans le paramétrage (0 = non défini).
        const { entrees } = entreesMoteurDepuisBalance(contenu, { objectifCaAnnuel: 0 }, cumulee ? moisArrete : 11);
        return {
          statut: 'ok',
          tdb: calculerTableauDeBord(entrees),
          entrees,
          diagnostic: { anneeExercice: new Date().getFullYear(), dernierMoisActif: null, moisSuspects: [], messages: [] },
          annee: new Date().getFullYear(),
          nb: lignes.length,
        };
      }
      const ecritures = parseFec(contenu);
      if (ecritures.length === 0) return { statut: 'erreur', message: 'Aucune écriture lisible dans ce fichier.' };
      const { entrees, annee } = entreesMoteurDepuisFec(contenu, { objectifCaAnnuel: 0 });
      const maintenant = new Date();
      const diagnostic = diagnostiquerFec(ecritures, { annee: maintenant.getFullYear(), moisIndex: maintenant.getMonth() });
      return { statut: 'ok', tdb: calculerTableauDeBord(entrees), entrees, diagnostic, annee, nb: ecritures.length };
    } catch (e) {
      return { statut: 'erreur', message: `Erreur de lecture : ${(e as Error).message}` };
    }
  }, [contenu, mode, cumulee, moisArrete]);

  const avancer = () => {
    if (resultat.statut !== 'ok' || !actifId) return;
    avancerDossierCumule(contenu, moisArrete);
    router.push('/');
  };

  const onFichier = async (f: File | undefined) => {
    if (!f) return;
    setNomFichier(f.name.replace(/\.[^.]+$/, ''));
    // Beaucoup de logiciels comptables exportent le FEC en Windows-1252 (ANSI) : lu en UTF-8, les
    // accents deviennent des caractères de remplacement (U+FFFD). Dans ce cas, on relit en windows-1252.
    const octets = await f.arrayBuffer();
    let texte = new TextDecoder('utf-8').decode(octets);
    if (texte.includes('\uFFFD')) texte = new TextDecoder('windows-1252').decode(octets);
    setContenu(texte);
  };

  const activer = () => {
    if (resultat.statut !== 'ok') return;
    const nom = nomFichier || `${mode === 'fec' ? 'Import FEC' : 'Import balance'} ${resultat.annee}`;
    // FEC : l'année du fichier devient l'exercice du dossier. Balance : année inconnue (à renseigner).
    activerDossier(nom, resultat.entrees, mode === 'fec' ? resultat.annee : 0);
    router.push('/');
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Import des données comptables"
        subtitle="Importez un FEC (le plus précis) ou une balance comptable, exportés depuis n’importe quel logiciel (Pennylane, EBP, SAGE, Indy…)."
      />

      <Section title="Type de fichier">
        <div className="inline-flex rounded-full border border-navy/10 bg-slate-50 p-1">
          {(['fec', 'balance'] as const).map((m) => (
            <button
              key={m}
              onClick={() => {
                setMode(m);
                setContenu('');
              }}
              className={`rounded-full px-4 py-1.5 text-sm font-medium transition ${
                mode === m ? 'bg-brand text-white shadow-[0_4px_12px_-4px_rgba(0,98,184,0.4)]' : 'text-slate-700 hover:text-navy'
              }`}
            >
              {m === 'fec' ? 'FEC (écritures)' : 'Balance comptable'}
            </button>
          ))}
        </div>
        <p className="mt-3 text-xs text-slate-700">
          {mode === 'fec'
            ? 'Le FEC contient le détail des écritures : ventilation mensuelle exacte, trésorerie réelle, clients.'
            : 'La balance donne les soldes par compte. Le compte de résultat annuel et le détail des charges sont exacts ; la trésorerie mensuelle est lissée (à affiner avec un FEC).'}
        </p>

        {mode === 'balance' && (
          <div className="mt-4 rounded-xl border border-navy/10 bg-slate-50 p-4">
            <label className="flex items-center gap-2.5 text-sm font-medium text-navy">
              <input
                type="checkbox"
                checked={cumulee}
                onChange={(e) => setCumulee(e.target.checked)}
                className="h-4 w-4 accent-brand"
              />
              Balance cumulée (soldes depuis le début de l’exercice)
            </label>
            {cumulee && (
              <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
                <span className="text-slate-600">Arrêtée à fin</span>
                <select
                  value={moisArrete}
                  onChange={(e) => setMoisArrete(Number(e.target.value))}
                  className="rounded-lg border border-navy/10 bg-white px-2.5 py-1.5 text-sm text-navy outline-none focus:border-brand/50"
                >
                  {MOIS.map((m, i) => (
                    <option key={m} value={i}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <p className="mt-3 text-xs leading-relaxed text-slate-700">
              Une balance cumulée contient les soldes depuis le 1<sup>er</sup> janvier jusqu’au mois choisi. À chaque nouvelle
              balance, DAF de poche <strong>fige les mois déjà validés</strong> : seule la différence avec la balance précédente
              alimente le nouveau mois. Ainsi, si votre comptable corrige une facture d’un mois passé, cela n’écrase pas votre
              historique, la correction tombe sur le mois en cours.
            </p>
          </div>
        )}
      </Section>

      <Section title="Fichier comptable">
        <div className="flex flex-wrap items-center gap-3">
          <label className="cursor-pointer rounded-full bg-brand px-5 py-2 text-sm font-medium text-white hover:bg-brand-soft">
            {mode === 'fec' ? 'Choisir un fichier FEC' : 'Choisir une balance'}
            <input
              type="file"
              accept=".txt,.csv,.tsv"
              className="hidden"
              onChange={(e) => onFichier(e.target.files?.[0])}
            />
          </label>
          {mode === 'fec' && (
            <button
              onClick={() => setContenu(fecExemple)}
              className="rounded-full border border-navy/15 px-5 py-2 text-sm text-slate-700 hover:bg-slate-100"
            >
              Charger un exemple
            </button>
          )}
          {contenu && (
            <button
              onClick={() => setContenu('')}
              className="rounded-lg px-3 py-2 text-sm text-slate-700 hover:text-slate-700"
            >
              Effacer
            </button>
          )}
          {resultat.statut === 'ok' && (
            <span className="text-sm text-emerald-600">
              {mode === 'fec'
                ? `${resultat.nb} écritures lues · exercice ${resultat.annee}`
                : `${resultat.nb} comptes lus`}
            </span>
          )}
          {resultat.statut === 'ok' && mode === 'balance' && cumulee && actifId && (
            <button
              onClick={avancer}
              className="ml-auto rounded-full bg-brand px-5 py-2 text-sm font-medium text-white hover:bg-brand-soft"
            >
              Avancer « {nomActif} » au mois de {MOIS[moisArrete]} →
            </button>
          )}
          {resultat.statut === 'ok' && (
            <button
              onClick={activer}
              className={`rounded-full bg-emerald-600 px-5 py-2 text-sm font-medium text-white hover:bg-emerald-500 ${
                mode === 'balance' && cumulee && actifId ? '' : 'ml-auto'
              }`}
            >
              {mode === 'balance' && cumulee && actifId ? 'Nouveau dossier' : 'Activer ce dossier →'}
            </button>
          )}
        </div>
        <textarea
          value={contenu}
          onChange={(e) => setContenu(e.target.value)}
          placeholder={
            mode === 'fec'
              ? '…ou collez ici le contenu du FEC (tabulations, point-virgules ou pipes).'
              : '…ou collez ici la balance (colonnes CompteNum, Libellé, Solde débiteur / créditeur, ou Débit / Crédit).'
          }
          className="mt-4 h-28 w-full resize-y rounded-xl border border-slate-200 bg-slate-50 p-3 font-mono text-xs text-slate-700 outline-none focus:border-brand/50"
        />
      </Section>

      {resultat.statut === 'erreur' && (
        <Section title="Résultat">
          <p className="text-sm text-rose-600">{resultat.message}</p>
        </Section>
      )}

      {resultat.statut === 'ok' && resultat.diagnostic.messages.length > 0 && (
        <DiagnosticImport diagnostic={resultat.diagnostic} />
      )}

      {resultat.statut === 'ok' && <ResultatImport tdb={resultat.tdb} />}
    </div>
  );
}

function DiagnosticImport({ diagnostic }: { diagnostic: DiagnosticFec }) {
  const alertes = diagnostic.messages.filter((m) => m.niveau === 'attention');
  return (
    <Section title="Contrôle de cohérence">
      {alertes.length > 0 && (
        <p className="mb-3 text-sm text-slate-600">
          {alertes.length === 1 ? 'Un point mérite votre attention' : `${alertes.length} points méritent votre attention`} avant
          d’exploiter ces données.
        </p>
      )}
      <ul className="space-y-2">
        {diagnostic.messages.map((m, i) => {
          const attention = m.niveau === 'attention';
          return (
            <li
              key={i}
              className={`flex items-start gap-3 rounded-xl border px-3.5 py-3 text-sm ${
                attention ? 'border-amber-200 bg-amber-50 text-amber-700' : 'border-navy/10 bg-white/50 text-slate-600'
              }`}
            >
              <span className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${attention ? 'bg-amber-500' : 'bg-brand'}`} />
              <span className="leading-snug">{m.texte}</span>
            </li>
          );
        })}
      </ul>
    </Section>
  );
}

function ResultatImport({ tdb }: { tdb: ReturnType<typeof calculerTableauDeBord> }) {
  const { kpis, tresorerie, pnl, alertes } = tdb;
  const chartData = tresorerie.parMois.map((m, i) => ({ mois: MOIS_COURT[i], solde: m.soldeFin }));

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <KpiCard label="Chiffre d’affaires" value={eur(pnl.annuel.caHt)} />
        <KpiCard label="Marge brute" value={eur(kpis.margeBrute)} hint={`Taux ${pct(kpis.tauxMarque)}`} />
        <KpiCard label="Résultat" value={eur(kpis.resultatPrevisionnel)} tone={kpis.resultatPrevisionnel < 0 ? 'negative' : 'positive'} />
        <KpiCard label="Trésorerie fin d’année" value={eur(kpis.tresorerie12Mois)} tone={kpis.tresorerie12Mois < 0 ? 'negative' : 'positive'} />
        <KpiCard label="EBE" value={eur(kpis.excedentBrutExploitation)} tone={kpis.excedentBrutExploitation < 0 ? 'negative' : 'positive'} />
        <KpiCard label="Créances clients" value={eur(kpis.creancesClients)} tone="warning" />
        <KpiCard label="Trésorerie disponible" value={eur(kpis.tresorerieDisponible)} />
        <KpiCard label="Mois de tréso d’avance" value={kpis.moisTresorerieAvance.toFixed(1)} tone={kpis.moisTresorerieAvance < 2 ? 'warning' : 'positive'} />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <Section title="Trésorerie reconstituée">
            <TresorerieChart data={chartData} />
          </Section>
        </div>
        <Section title="Alertes">
          <ListeAlertes alertes={alertes} />
        </Section>
      </div>
    </div>
  );
}
