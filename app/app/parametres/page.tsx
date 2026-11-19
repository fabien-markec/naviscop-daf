'use client';

import { useDossier } from '@/lib/dossier-context';
import { eur } from '@/lib/format';
import { PageHeader, Section, ListeAlertes } from '@/components/ui';
import { InviterClient } from '@/components/inviter-client';
import { FormulaireProfil } from '@/components/formulaire-profil';
import { calculerTableauDeBord, profilFiscalParDefaut } from '@naviscop/finance-engine';
import { useMemo, useRef, useState } from 'react';

/** Lit un nombre saisi à la française : espaces et € ignorés, virgule décimale acceptée. null si illisible. */
function lireNombre(brut: string): number | null {
  const t = brut.replace(/[\s\u00a0\u202f€%]/g, '').replace(',', '.').replace('−', '-');
  if (t === '') return 0;
  const v = Number(t);
  return Number.isFinite(v) ? v : null;
}
const afficherNombre = (v: number) => (Number.isFinite(v) ? String(Math.round(v * 100) / 100).replace('.', ',') : '0');

/**
 * Champ numérique enregistré à la sortie du champ (ou sur Entrée), pas à chaque frappe : une
 * requête par frappe partait en parallèle et la base pouvait garder une valeur intermédiaire.
 * Échap annule la saisie.
 */
function ChampNombre({
  label,
  value,
  onChange,
  suffix,
  hint,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  suffix?: string;
  hint?: string;
}) {
  // null = pas en cours de saisie : on affiche la valeur enregistrée.
  const [texte, setTexte] = useState<string | null>(null);
  const annule = useRef(false);
  const valider = () => {
    if (texte === null) return;
    setTexte(null);
    if (annule.current) return;
    const v = lireNombre(texte);
    if (v !== null && v !== value) onChange(v);
  };
  return (
    <label className="block">
      <span className="text-sm text-slate-700">{label}</span>
      <div className="mt-1 flex items-center gap-2">
        <input
          type="text"
          inputMode="decimal"
          value={texte ?? afficherNombre(value)}
          onFocus={() => {
            annule.current = false;
            setTexte(afficherNombre(value));
          }}
          onChange={(e) => setTexte(e.target.value)}
          onBlur={valider}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur();
            if (e.key === 'Escape') {
              annule.current = true;
              e.currentTarget.blur();
            }
          }}
          className="w-40 rounded-xl border border-navy/10 bg-white/60 px-3 py-2 text-sm tabular-nums text-navy outline-none focus:border-brand/50"
        />
        {suffix && <span className="text-sm text-slate-700">{suffix}</span>}
      </div>
      {hint && <span className="mt-1 block text-xs text-slate-700">{hint}</span>}
    </label>
  );
}

/**
 * Date du solde initial, enregistrée à la sortie du champ. Le moteur ne lit que le mois de la
 * date : une date d'une autre année que l'exercice décalerait toute la trésorerie. Année
 * antérieure : solde pris au 1er janvier (date effacée) ; année postérieure : refusée.
 */
function ChampDateSolde({ value, exercice, onChange }: { value?: string; exercice: number; onChange: (v: string | undefined) => void }) {
  const [texte, setTexte] = useState<string | null>(null);
  const [message, setMessage] = useState<{ ton: 'info' | 'erreur'; texte: string } | null>(null);
  const valider = () => {
    if (texte === null) return;
    const v = texte.trim();
    setTexte(null);
    if (v === (value ?? '')) return;
    if (!v) {
      setMessage(null);
      onChange(undefined);
      return;
    }
    const annee = Number(v.slice(0, 4));
    if (exercice && annee < exercice) {
      setMessage({ ton: 'info', texte: `Date antérieure à l’exercice ${exercice} : le solde est pris au 1er janvier ${exercice}.` });
      onChange(undefined);
      return;
    }
    if (exercice && annee > exercice) {
      setMessage({ ton: 'erreur', texte: `Date postérieure à l’exercice ${exercice} : choisissez une date de ${exercice}. Rien n’a été enregistré.` });
      return;
    }
    setMessage(null);
    onChange(v);
  };
  return (
    <label className="block">
      <span className="text-sm text-slate-700">Date du solde initial</span>
      <div className="mt-1">
        <input
          type="date"
          value={texte ?? value ?? ''}
          min={exercice ? `${exercice}-01-01` : undefined}
          max={exercice ? `${exercice}-12-31` : undefined}
          onFocus={() => setTexte(value ?? '')}
          onChange={(e) => setTexte(e.target.value)}
          onBlur={valider}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur();
          }}
          className="w-44 rounded-xl border border-navy/10 bg-white/60 px-3 py-2 text-sm text-navy outline-none focus:border-brand/50"
        />
      </div>
      {message && (
        <span className={`mt-1 block text-xs ${message.ton === 'erreur' ? 'text-rose-600' : 'text-amber-700'}`}>{message.texte}</span>
      )}
      {!message && value && exercice > 0 && Number(value.slice(0, 4)) !== exercice && (
        <span className="mt-1 block text-xs text-amber-700">
          Cette date n’est pas dans l’exercice {exercice} : corrigez-la, ou videz-la pour prendre le solde au 1er janvier.
        </span>
      )}
      <span className="mt-1 block text-xs text-slate-700">
        Laissez vide pour le 1er janvier. Si vous démarrez en cours d’année, le solde ci-dessus est constaté à cette date
        {exercice ? ` (une date de ${exercice})` : ''}.
      </span>
    </label>
  );
}

export default function ParametresPage() {
  const { entrees, majParametrage, majProfilFiscal, majDateBilan, dateBilan, profilFiscal, majCreances, moisClotureIndex, moisRef, reinitialiser, connecte, exercice, actifId } = useDossier();
  const p = entrees.parametrage;
  // Même mois de référence que le tableau de bord (période choisie), pas le mois du calendrier.
  const tableauDeBord = useMemo(() => calculerTableauDeBord(entrees, moisClotureIndex, moisRef), [entrees, moisClotureIndex, moisRef]);
  const [profilEnregistre, setProfilEnregistre] = useState(false);

  return (
    <div className="space-y-6">
      <PageHeader
        title={exercice ? `Paramétrage — exercice ${exercice}` : 'Paramétrage'}
        subtitle="Objectifs, provisions et seuils. Chaque exercice a son propre paramétrage : changez d'année avec les pastilles de l'exercice dans le menu de gauche. Les alertes et les KPI se recalculent en direct."
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Section title="Profil fiscal & social">
            <p className="mb-4 text-xs text-slate-700">
              Statut juridique, régime fiscal et paramètres URSSAF / impôt / TVA. Quand un profil est renseigné, la TVA,
              l’URSSAF et l’impôt sont calculés automatiquement à partir du chiffre d’affaires et des charges.
            </p>
            {/* Le formulaire lit le profil au montage : on le remonte quand le dossier (ou son profil)
                change, sinon il garde les valeurs par défaut ou celles du dossier précédent. */}
            <FormulaireProfil
              key={`${actifId}-${dateBilan}-${JSON.stringify(profilFiscal ?? null)}`}
              montrerIdentite={false}
              dateBilanInitial={dateBilan || (exercice ? `${exercice}-12-31` : '')}
              profilInitial={profilFiscal ?? profilFiscalParDefaut()}
              labelSubmit={profilEnregistre ? 'Profil enregistré ✓' : 'Enregistrer le profil fiscal'}
              onSubmit={({ profil, dateBilan: date }) => {
                majProfilFiscal(profil);
                if (date && date !== dateBilan) majDateBilan(date);
                setProfilEnregistre(true);
                setTimeout(() => setProfilEnregistre(false), 2500);
              }}
            />
          </Section>

          <Section title="Objectifs">
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
              <ChampNombre
                label="Objectif de CA annuel"
                value={p.objectifCaAnnuel}
                suffix="€"
                onChange={(v) => majParametrage({ objectifCaAnnuel: v })}
              />
              <ChampNombre
                label="Objectif de rémunération"
                value={p.objectifRemunerationMensuelle}
                suffix="€ / mois"
                onChange={(v) => majParametrage({ objectifRemunerationMensuelle: v })}
              />
              <ChampNombre
                label="Objectif de résultat net"
                value={p.objectifResultatNetAnnuel}
                suffix="€ / an"
                onChange={(v) => majParametrage({ objectifResultatNetAnnuel: v })}
              />
            </div>
          </Section>

          <Section title="Trésorerie et sécurité">
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
              <ChampNombre
                label="Solde initial de trésorerie"
                value={p.soldeInitialTresorerie}
                suffix="€"
                onChange={(v) => majParametrage({ soldeInitialTresorerie: v })}
              />
              <ChampDateSolde
                key={actifId}
                value={p.dateSoldeInitial}
                exercice={exercice}
                onChange={(v) => majParametrage({ dateSoldeInitial: v })}
              />
              <ChampNombre
                label="Sécurité de trésorerie"
                value={p.moisSecuriteTresorerie}
                suffix="mois de décaissement"
                hint="Seuil sous lequel la trésorerie est jugée fragile."
                onChange={(v) => majParametrage({ moisSecuriteTresorerie: v })}
              />
              <ChampNombre
                label="Créances clients"
                value={entrees.creancesClients ?? 0}
                suffix="€"
                hint="Factures émises non encore encaissées."
                onChange={(v) => majCreances(v)}
              />
            </div>
          </Section>

          <Section title="Seuils d’alerte">
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
              <ChampNombre
                label="Objectif de taux de marge"
                value={Math.round(p.objectifTauxMarque * 10000) / 100}
                suffix="% du CA"
                hint="En dessous, l’alerte « marge insuffisante » se déclenche."
                onChange={(v) => majParametrage({ objectifTauxMarque: v / 100 })}
              />
              <ChampNombre
                label="Charges fixes maximum"
                value={Math.round(p.seuilChargesFixesPctCa * 10000) / 100}
                suffix="% du CA"
                hint="Au dessus, l’alerte « charges fixes lourdes » se déclenche."
                onChange={(v) => majParametrage({ seuilChargesFixesPctCa: v / 100 })}
              />
            </div>
          </Section>

          {!connecte && (
            <button
              onClick={reinitialiser}
              className="rounded-full border border-navy/15 px-5 py-2 text-sm text-slate-700 hover:bg-slate-100 hover:text-slate-800"
            >
              Réinitialiser le dossier de démo
            </button>
          )}
        </div>

        <div className="space-y-4">
          <InviterClient />
          <Section title="Alertes actuelles">
            <ListeAlertes alertes={tableauDeBord.alertes} />
          </Section>
          <Section title="Repères">
            <dl className="space-y-2 text-sm">
              <div className="flex justify-between">
                <dt className="text-slate-700">Résultat prévisionnel</dt>
                <dd className={tableauDeBord.kpis.resultatPrevisionnel < 0 ? 'text-rose-600' : 'text-emerald-600'}>
                  {eur(tableauDeBord.kpis.resultatPrevisionnel)}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-700">Seuil de rentabilité</dt>
                <dd className="text-slate-800">{eur(tableauDeBord.kpis.seuilRentabilite)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-700">Mois de tréso d’avance</dt>
                <dd className="text-slate-800">{tableauDeBord.kpis.moisTresorerieAvance.toFixed(1)}</dd>
              </div>
            </dl>
          </Section>
        </div>
      </div>
    </div>
  );
}
