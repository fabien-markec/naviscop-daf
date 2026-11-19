'use client';

import { Fragment, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { ChevronRight, Plus, Trash2, Upload } from 'lucide-react';
import {
  MOIS,
  calculerPnl,
  resultatMensuel,
  categoriePnl,
  CATEGORIES_SANS_TVA,
  devinerTva,
  TAUX_TVA,
  montantSaisieMois,
  saisieIgnoreeParCloture,
  planAmortissement,
  echeancierEmprunt,
  investissementValide,
  type MouvementPrevisionnel,
  type LignePnlMensuelle,
  type CategorieCharge,
} from '@naviscop/finance-engine';
import { useDossier } from '@/lib/dossier-context';
import { eur, pct } from '@/lib/format';
import { KpiCard, PageHeader, Section } from '@/components/ui';
import { ResultatChart } from '@/components/charts';
import { SelecteurPeriode } from '@/components/periode';

const MOIS_COURT = ['Jan', 'Fév', 'Mar', 'Avr', 'Mai', 'Juin', 'Juil', 'Aoû', 'Sep', 'Oct', 'Nov', 'Déc'];

function formatDateFec(d: string): string {
  const v = (d ?? '').trim();
  if (/^\d{8}$/.test(v)) return `${v.slice(6, 8)}/${v.slice(4, 6)}/${v.slice(0, 4)}`;
  return v;
}

/** Catégorie NAVISCOP d'un numéro de compte (aligné sur le moteur). */
function categorieDeCompte(compte: string): keyof LignePnlMensuelle | null {
  const c = (compte ?? '').replace(/\D/g, '');
  const p2 = c.slice(0, 2);
  const p3 = c.slice(0, 3);
  if (p3 === '601' || p3 === '602' || p3 === '607') return 'achatsMarchandisesMp';
  if (p2 === '60' || p2 === '61' || p2 === '62' || p2 === '65') return 'autresAchatsChargesExternes';
  if (p2 === '63') return 'impotsEtTaxes';
  if (p2 === '64') return 'salairesEtCharges';
  if (p2 === '66') return 'chargesFinancieres';
  if (p2 === '67') return 'chargesExceptionnelles';
  if (p2 === '68') return 'amortissements';
  return null;
}

/**
 * `cumul` : ligne cumulée depuis janvier (la valeur d'un mois est déjà le total à fin de ce mois).
 * `dont` : sous-ligne d'information d'une charge (ex. cotisations comprises dans les salaires).
 */
type KindSIG = 'produit' | 'charge' | 'solde' | 'cumul' | 'dont';
/** Catégorie d'une ligne du tableau : un poste du compte de résultat, ou les prélèvements de
 *  l'exploitant (IR et micro), qui sortent de la trésorerie mais pas du résultat. */
type CatTableau = keyof LignePnlMensuelle | 'prelevements';
interface LigneSIG {
  key: string;
  label: string;
  kind: KindSIG;
  /** Champ du compte de résultat : modifiable dans le tableau (CA, charges), détaillable pour les charges. */
  cat?: CatTableau;
  val: (i: number) => number;
  fort?: boolean;
}

/**
 * Lit un montant saisi ou importé, à la française ou à l'anglaise : « 1 234,56 », « 1.234,56 »,
 * « 1234.56 », « 1,234.56 », « 12 500 € ». Le dernier séparateur (virgule ou point) est la
 * décimale quand les deux sont présents ; un point seul suivi de 3 chiffres (« 12.500 ») est un
 * séparateur de milliers. NaN si illisible.
 */
function lireMontant(brut: string): number {
  let t = brut.replace(/[\s\u00a0\u202f€]/g, '').replace(/[−–]/g, '-');
  if (t === '') return NaN;
  const virgule = t.lastIndexOf(',');
  const point = t.lastIndexOf('.');
  if (virgule >= 0 && point >= 0) {
    t = virgule > point ? t.replace(/\./g, '').replace(',', '.') : t.replace(/,/g, '');
  } else if (virgule >= 0) {
    t = t.split(',').length > 2 ? t.replace(/,/g, '') : t.replace(',', '.');
  } else if (point >= 0 && (t.split('.').length > 2 || /^-?[1-9]\d{0,2}\.\d{3}$/.test(t))) {
    t = t.replace(/\./g, '');
  }
  return Number(t);
}

/** Découpe une ligne CSV sur UN séparateur, en respectant les champs entre guillemets. */
function decouperCsv(ligne: string, sep: string): string[] {
  const cols: string[] = [];
  let courant = '';
  let entreGuillemets = false;
  for (const c of ligne) {
    if (c === '"') entreGuillemets = !entreGuillemets;
    else if (c === sep && !entreGuillemets) {
      cols.push(courant.trim());
      courant = '';
    } else courant += c;
  }
  cols.push(courant.trim());
  return cols;
}

/**
 * Montant modifiable en place dans le tableau : s'affiche comme du texte, devient un champ
 * au clic ou à la tabulation. Entrée ou sortie du champ valide, Échap annule.
 */
function CelluleSaisie({ valeur, onValider, titre, children }: { valeur: number; onValider: (v: number) => void; titre: string; children: React.ReactNode }) {
  const [texte, setTexte] = useState<string | null>(null);
  const [illisible, setIllisible] = useState(false);
  const annule = useRef(false);
  const ouvrir = () => {
    annule.current = false;
    setIllisible(false);
    setTexte(String(Math.round(valeur * 100) / 100).replace('.', ','));
  };
  const valider = () => {
    if (texte === null) return;
    if (annule.current) {
      setTexte(null);
      setIllisible(false);
      return;
    }
    const v = texte.trim() === '' ? 0 : lireMontant(texte);
    // Montant illisible : le champ reste ouvert, encadré en rouge, au lieu d'ignorer la saisie sans rien dire.
    if (!Number.isFinite(v)) {
      setIllisible(true);
      return;
    }
    setTexte(null);
    setIllisible(false);
    onValider(v);
  };
  if (texte === null)
    return (
      <button
        type="button"
        title={titre}
        onFocus={ouvrir}
        onClick={(e) => {
          e.stopPropagation();
          ouvrir();
        }}
        className="-mr-1 w-[calc(100%+0.25rem)] cursor-text rounded-md py-0.5 pr-1 text-right tabular-nums transition hover:bg-white/90 hover:ring-1 hover:ring-navy/10 focus:outline-none"
      >
        {children}
      </button>
    );
  // Le champ se pose par-dessus la case (le montant reste en place, invisible, pour garder la
  // largeur de colonne) : le tableau ne bouge pas pendant la frappe.
  return (
    <span className="relative block">
      <span className="invisible block py-0.5 pr-1">{children}</span>
      <input
        autoFocus
        size={1}
        inputMode="decimal"
        value={texte}
        aria-invalid={illisible}
        title={illisible ? 'Montant illisible : tapez par exemple 1234,56 (Échap pour annuler)' : undefined}
        onChange={(e) => {
          setTexte(e.target.value);
          setIllisible(false);
        }}
        onFocus={(e) => e.target.select()}
        onBlur={valider}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
          if (e.key === 'Escape') {
            annule.current = true;
            e.currentTarget.blur();
          }
        }}
        className={`absolute -right-1 top-1/2 z-20 w-[4.75rem] -translate-y-1/2 rounded-md bg-white py-0.5 pr-1 text-right tabular-nums text-navy shadow-[0_4px_14px_-6px_rgba(0,4,40,0.35)] outline-none ${illisible ? 'ring-2 ring-rose-500' : 'ring-1 ring-brand/60'}`}
      />
    </span>
  );
}

/** Libellé modifiable en place ; une ligne qui vient d'être ajoutée (libellé vide) prend le focus. */
function ChampLibelle({ valeur, onValider }: { valeur: string; onValider: (v: string) => void }) {
  return (
    <input
      key={valeur}
      defaultValue={valeur}
      autoFocus={valeur === ''}
      placeholder="Libellé…"
      size={1}
      onBlur={(e) => {
        const v = e.target.value.trim() || 'Nouvelle ligne';
        if (v !== valeur) onValider(v);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
      }}
      title={valeur || 'Libellé de la ligne'}
      className="-mx-1 min-w-0 flex-1 truncate rounded-md bg-transparent px-1 py-0.5 text-slate-700 outline-none placeholder:text-slate-400 hover:bg-white/80 focus:bg-white focus:ring-1 focus:ring-brand/50"
    />
  );
}

/** Catégorie de saisie créée par le « + » d'une ligne du compte de résultat. */
const DELAIS_PROPOSES = [0, 30, 45, 60, 90];
/** Délai de paiement : délais courants, ou nombre de jours saisi à la main (« Autre… »). */
function ChampDelai({ valeur, onChange, className }: { valeur: number; onChange: (jours: number) => void; className: string }) {
  const [libre, setLibre] = useState(!DELAIS_PROPOSES.includes(valeur));
  if (libre)
    return (
      <span className="inline-flex items-center gap-1">
        <input
          key={valeur}
          type="number"
          min={0}
          max={365}
          autoFocus={DELAIS_PROPOSES.includes(valeur)}
          defaultValue={valeur}
          onBlur={(e) => onChange(Math.max(0, Math.min(365, Math.round(Number(e.target.value) || 0))))}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur();
          }}
          className={`${className} w-16 text-right`}
          title="Délai de paiement en jours"
        />
        <span className="text-[11px] text-slate-500">jours</span>
        <button type="button" onClick={() => setLibre(false)} className="text-[11px] text-slate-400 hover:text-brand" title="Revenir aux délais proposés">
          ↺
        </button>
      </span>
    );
  return (
    <select
      value={valeur}
      onChange={(e) => (e.target.value === 'autre' ? setLibre(true) : onChange(Number(e.target.value)))}
      className={className}
      title="Délai de paiement (décale le décaissement)"
    >
      {DELAIS_PROPOSES.map((d) => (
        <option key={d} value={d}>
          {d === 0 ? 'Comptant' : `${d} jours`}
        </option>
      ))}
      <option value="autre">Autre…</option>
    </select>
  );
}

const CATEGORIE_DE_LIGNE: Partial<Record<keyof LignePnlMensuelle, CategorieCharge>> = {
  achatsMarchandisesMp: 'achatsMarchandisesMp',
  autresAchatsChargesExternes: 'autresAchatsChargesExternes',
  impotsEtTaxes: 'impotsEtTaxes',
  salairesEtCharges: 'salairesEtCharges',
  chargesFinancieres: 'chargesFinancieres',
  chargesExceptionnelles: 'chargesExceptionnelles',
  amortissements: 'amortissements',
};

const CATEGORIES_SAISIE: { valeur: CategorieCharge; label: string }[] = [
  { valeur: 'autresAchatsChargesExternes', label: 'Charges externes' },
  { valeur: 'achatsMarchandisesMp', label: 'Achats / matières' },
  { valeur: 'salairesEtCharges', label: 'Salaires et charges' },
  { valeur: 'remunerationDirigeant', label: 'Rémunération du dirigeant' },
  { valeur: 'impotsEtTaxes', label: 'Impôts et taxes' },
  { valeur: 'chargesFinancieres', label: 'Charges financières' },
  { valeur: 'chargesExceptionnelles', label: 'Charges exceptionnelles' },
  { valeur: 'amortissements', label: 'Dotations aux amortissements' },
];

export default function RentabilitePage() {
  const { entrees, entreesReel, majReelMois, tableauDeBord, previsionnels, ajouterPrevisionnel, supprimerPrevisionnel, majPrevisionnel, saisiesUrssafEnDoublon, vuePeriode, moisRef, profilFiscal, moisClotureIndex, exercice } = useDossier();
  const annee = exercice || new Date().getFullYear();
  const { pnl } = tableauDeBord;
  const a = pnl.annuel;
  const pnlMensuel = entrees.pnl;
  // Indicateurs cumulés de janvier à la fin du mois de référence (période commune au tableau de bord).
  const finAnnee = vuePeriode === 'annee';
  const nomMoisRef = MOIS[moisRef].toLowerCase();
  const cumulRef = useMemo(() => calculerPnl(pnlMensuel.slice(0, moisRef + 1)).annuel, [pnlMensuel, moisRef]);
  const k = finAnnee ? a : cumulRef;
  const libelleKpi = (nom: string) => (finAnnee ? `${nom} (année)` : `${nom} à fin ${nomMoisRef}`);
  const rappelAnnee = (v: number) => (finAnnee ? 'projection sur l’année' : `cumulé · année : ${eur(v)}`);
  const postes = entrees.detail?.charges ?? [];
  // Saisies qui concernent le compte de résultat (hors mouvements bancaires purs, saisis dans Trésorerie).
  // Les investissements se gèrent sur leur page ; les mouvements bancaires dans Trésorerie.
  const previsionnelsResultat = previsionnels.filter((mv) => mv.type !== 'mouvement_bancaire' && mv.type !== 'investissement');

  const [catOuverte, setCatOuverte] = useState<CatTableau | null>(null);
  // Saisies manuelles : menus déroulants repliés par défaut (document de Michaël, 19/11).
  const [produitsOuverts, setProduitsOuverts] = useState(false);
  const [chargesOuvertes, setChargesOuvertes] = useState(false);
  const [posteOuvert, setPosteOuvert] = useState<string | null>(null);

  // Saisie manuelle produit / charge.
  const [typeSaisie, setTypeSaisie] = useState<'produit' | 'charge'>('produit');
  const [libelle, setLibelle] = useState('');
  const [montant, setMontant] = useState(0);
  const [tvaChoisie, setTvaChoisie] = useState<number | null>(null);
  const [saisiTtc, setSaisiTtc] = useState(false);
  const [moisFact, setMoisFact] = useState(new Date().getMonth());
  const [moisEnc, setMoisEnc] = useState(new Date().getMonth());
  const [statut, setStatut] = useState<'signee' | 'prevue'>('signee');
  const [categorie, setCategorie] = useState<CategorieCharge>('autresAchatsChargesExternes');
  const [estFixe, setEstFixe] = useState(false);
  const [delaiPaiement, setDelaiPaiement] = useState(0);
  const [importMsg, setImportMsg] = useState('');

  const rm = useMemo(() => pnlMensuel.map((m) => resultatMensuel(m)), [pnlMensuel]);
  // Cumuls depuis janvier (fin de chaque mois) des grands soldes du compte de résultat.
  const cumuls = useMemo(() => {
    const cumuler = (f: (i: number) => number) => {
      let c = 0;
      return Array.from({ length: 12 }, (_, i) => (c += f(i)));
    };
    return {
      ca: cumuler((i) => pnlMensuel[i].caHt),
      marge: cumuler((i) => rm[i].margeBrute),
      ebe: cumuler((i) => rm[i].ebe),
      resultat: cumuler((i) => rm[i].resultatNet),
    };
  }, [pnlMensuel, rm]);
  const cumul = cumuls.resultat;

  // Entreprise individuelle à l'IR ou en micro : la rémunération de l'exploitant est un prélèvement.
  const prelevementsHorsResultat = profilFiscal?.regimeFiscal === 'REEL_IR' || profilFiscal?.regimeFiscal === 'MICRO';
  const prelevementsMois = Array.from({ length: 12 }, (_, i) =>
    i <= moisClotureIndex
      ? 0
      : previsionnels
          .filter((mv) => mv.type === 'charge_prevue' && mv.categorie === 'remunerationDirigeant')
          .reduce((acc, mv) => acc + montantSaisieMois(mv, i), 0),
  );
  const lignes: LigneSIG[] = [
    { key: 'ca', label: "Chiffre d'affaires HT", kind: 'produit', cat: 'caHt', val: (i) => pnlMensuel[i].caHt },
    { key: 'caCumul', label: 'CA cumulé', kind: 'cumul', val: (i) => cumuls.ca[i] },
    { key: 'achats', label: 'Achats consommés', kind: 'charge', cat: 'achatsMarchandisesMp', val: (i) => pnlMensuel[i].achatsMarchandisesMp },
    { key: 'marge', label: 'Marge brute', kind: 'solde', fort: true, val: (i) => rm[i].margeBrute },
    { key: 'margeCumul', label: 'Marge brute cumulée', kind: 'cumul', val: (i) => cumuls.marge[i] },
    { key: 'externes', label: 'Charges externes', kind: 'charge', cat: 'autresAchatsChargesExternes', val: (i) => pnlMensuel[i].autresAchatsChargesExternes },
    { key: 'impots', label: 'Impôts et taxes', kind: 'charge', cat: 'impotsEtTaxes', val: (i) => pnlMensuel[i].impotsEtTaxes },
    { key: 'salaires', label: 'Salaires et charges', kind: 'charge', cat: 'salairesEtCharges', val: (i) => pnlMensuel[i].salairesEtCharges },
    // Cotisations sociales calculées automatiquement (à l'IR : sur le bénéfice cumulé), comprises ci-dessus.
    ...(pnlMensuel.some((m) => (m.dontChargesSocialesAuto ?? 0) !== 0)
      ? [{ key: 'cotisations', label: 'dont cotisations (appels URSSAF)', kind: 'dont' as const, val: (i: number) => pnlMensuel[i].dontChargesSocialesAuto ?? 0 }]
      : []),
    { key: 'ebe', label: "Excédent brut d'exploitation (EBE)", kind: 'solde', fort: true, val: (i) => rm[i].ebe },
    { key: 'ebeCumul', label: 'EBE cumulé', kind: 'cumul', val: (i) => cumuls.ebe[i] },
    { key: 'fin', label: 'Charges financières', kind: 'charge', cat: 'chargesFinancieres', val: (i) => pnlMensuel[i].chargesFinancieres },
    { key: 'exc', label: 'Charges exceptionnelles', kind: 'charge', cat: 'chargesExceptionnelles', val: (i) => pnlMensuel[i].chargesExceptionnelles },
    { key: 'amort', label: 'Dotations aux amortissements', kind: 'charge', cat: 'amortissements', val: (i) => pnlMensuel[i].amortissements },
    { key: 'resultat', label: 'Résultat net', kind: 'solde', fort: true, val: (i) => rm[i].resultatNet },
    { key: 'cumul', label: 'Résultat cumulé', kind: 'cumul', val: (i) => cumul[i] },
    // IR et micro : la rémunération de l'exploitant est un prélèvement, hors résultat (trésorerie seulement).
    ...(prelevementsHorsResultat
      ? [{ key: 'prelevements', label: 'Prélèvements de l’exploitant (hors résultat)', kind: 'charge' as const, cat: 'prelevements' as const, val: (i: number) => prelevementsMois[i] }]
      : []),
  ];

  /** Total d'une ligne de janvier à la fin du mois `n` (une ligne cumulée se lit telle quelle). */
  const cumulLigne = (l: LigneSIG, n: number) =>
    l.kind === 'cumul' ? l.val(n) : Array.from({ length: n + 1 }, (_, i) => l.val(i)).reduce((x, y) => x + y, 0);
  const totalLigne = (l: LigneSIG) => cumulLigne(l, 11);
  const nbColonnes = finAnnee ? 14 : 15;

  // Saisie directe dans le tableau : l'écart avec le montant affiché est enregistré comme une
  // correction du réalisé du mois (même effet que l'ancienne grille « Corriger le compte de
  // résultat »). Les saisies, l'URSSAF automatique et la trésorerie restent inchangées.
  const saisirMontant = (l: LigneSIG, i: number, nouveau: number) => {
    if (!l.cat || l.cat === 'prelevements') return;
    const ecart = nouveau - l.val(i);
    if (Math.abs(ecart) < 0.005) return;
    const reel = entreesReel.pnl[i][l.cat] ?? 0;
    majReelMois(i, { [l.cat]: Math.round((reel + ecart) * 100) / 100 });
  };
  /** Corrections saisies dans le tableau pour une catégorie (réalisé), quand aucun import ne les détaille. */
  const correctionsTableau = (cat: CatTableau) =>
    cat === 'prelevements' || postesCategorie(cat).length > 0
      ? []
      : entreesReel.pnl.map((m, i) => ({ mois: i, montant: m[cat] ?? 0 })).filter((c) => Math.abs(c.montant) >= 0.005);

  const chartData = pnl.parMois.map((m, i) => ({ mois: MOIS_COURT[i], resultat: m.resultatNet, cumule: pnl.resultatCumule[i] }));
  const postesCategorie = (cat: CatTableau) => postes.filter((p) => categorieDeCompte(p.compte) === cat);

  const champ = 'rounded-xl border border-navy/10 bg-white/60 px-3 py-2 text-sm text-navy outline-none focus:border-brand/50';
  // TVA proposée d'après le libellé, la catégorie et l'assujettissement du dossier ; le taux choisi
  // à la main l'emporte jusqu'à la prochaine saisie.
  const tvaProposee = devinerTva({ libelle, nature: typeSaisie, categorie: typeSaisie === 'charge' ? categorie : undefined, profil: profilFiscal });
  const tva = tvaChoisie ?? tvaProposee.taux;
  const soumettre = (e: React.FormEvent) => {
    e.preventDefault();
    if (!libelle.trim() || montant <= 0) return;
    // Le compte de résultat est tenu en HT. Si l'utilisateur saisit un montant TTC,
    // on le reconvertit en HT (montant / (1 + taux)). Le TTC sert à la trésorerie.
    const montantHt = saisiTtc ? Math.round((montant / (1 + tva / 100)) * 100) / 100 : montant;
    if (typeSaisie === 'produit') {
      ajouterPrevisionnel({ type: 'facture_a_venir', libelle: libelle.trim(), montantHt, tauxTva: tva, moisIndex: moisFact, moisEncaissement: moisEnc, statut });
    } else {
      ajouterPrevisionnel({ type: 'charge_prevue', libelle: libelle.trim(), montantHt, tauxTva: tva, moisIndex: moisFact, categorie, estFixe, delaiPaiementJours: delaiPaiement });
    }
    setLibelle('');
    setMontant(0);
    setTvaChoisie(null);
  };

  // Import de produits depuis un CSV : colonnes libellé, montant HT, mois facturation (1-12),
  // mois encaissement (1-12, optionnel), taux TVA (optionnel). Le séparateur est détecté sur la
  // 1re ligne (tabulation, sinon « ; » s'il y en a, sinon « , ») et c'est le seul utilisé : la
  // virgule décimale de « 1234,56 » n'est plus prise pour un séparateur.
  const importerCsv = async (f: File | undefined) => {
    if (!f) return;
    const octets = await f.arrayBuffer();
    let txt = new TextDecoder('utf-8').decode(octets);
    // Export Excel en ANSI : relu en windows-1252 si l'UTF-8 donne des caractères de remplacement.
    if (txt.includes('\uFFFD')) txt = new TextDecoder('windows-1252').decode(octets);
    const lignesCsv = txt.replace(/^\uFEFF/, '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const entete = lignesCsv[0] ?? '';
    const sep = entete.includes('\t') ? '\t' : entete.includes(';') ? ';' : ',';
    let n = 0;
    for (const [idx, ligne] of lignesCsv.entries()) {
      const cols = decouperCsv(ligne, sep);
      const mnt = lireMontant(cols[1] ?? '');
      // Ignore un éventuel en-tête (première ligne non numérique en 2e colonne).
      if (idx === 0 && !Number.isFinite(mnt)) continue;
      const lib = cols[0];
      if (!lib || !Number.isFinite(mnt) || mnt <= 0) continue;
      const mFact = Math.min(11, Math.max(0, (Number(cols[2]) || 1) - 1));
      const mEnc = cols[3] ? Math.min(11, Math.max(0, (Number(cols[3]) || 1) - 1)) : mFact;
      // Taux TVA : tolère « 20 », « 20% », « 5,5 » ; défaut 20 si vide ou illisible.
      const tParse = lireMontant(String(cols[4] ?? '').replace(/%/g, ''));
      const t = cols[4] !== undefined && cols[4] !== '' && Number.isFinite(tParse) ? tParse : 20;
      ajouterPrevisionnel({ type: 'facture_a_venir', libelle: lib, montantHt: mnt, tauxTva: t, moisIndex: mFact, moisEncaissement: mEnc, statut: 'signee' });
      n++;
    }
    setImportMsg(n > 0 ? `${n} produit(s) importé(s).` : 'Aucune ligne exploitable. Colonnes attendues : libellé, montant, mois.');
    setTimeout(() => setImportMsg(''), 5000);
  };

  // Saisies manuelles rattachées à une catégorie de charge (pour le détail sous « Résultat détaillé »).
  // Saisies d'une ligne du compte de résultat (produits pour le CA), dans l'ordre : charges fixes,
  // ponctuelles, puis lignes libres mois par mois ; chacune dans l'ordre de création (la plus
  // récente en bas, juste au-dessus du « + »).
  const libre = (mv: MouvementPrevisionnel) => mv.montantHt === 0;
  const saisiesCategorie = (cat: CatTableau) => {
    const estPrelevement = (mv: MouvementPrevisionnel) => prelevementsHorsResultat && mv.type === 'charge_prevue' && mv.categorie === 'remunerationDirigeant';
    const liste = previsionnels.filter((mv) =>
      cat === 'caHt'
        ? mv.type === 'facture_a_venir'
        : cat === 'prelevements'
          ? estPrelevement(mv)
          : mv.type === 'charge_prevue' && !estPrelevement(mv) && categoriePnl(mv.categorie ?? 'autresAchatsChargesExternes') === cat,
    );
    const groupe = (mv: MouvementPrevisionnel) => (libre(mv) ? 2 : mv.estFixe ? 0 : 1);
    return liste
      .map((mv, k) => ({ mv, k }))
      .sort((a, b) => groupe(a.mv) - groupe(b.mv) || b.k - a.k)
      .map((x) => x.mv);
  };
  /** « + » : nouvelle ligne libre (libellé à saisir, montants mois par mois) dans la catégorie. */
  const ajouterLigneLibre = (cat: CatTableau) => {
    const depart = Math.min(11, Math.max(0, moisClotureIndex + 1));
    const montantsMois: (number | null)[] = Array(12).fill(null);
    if (cat === 'caHt') {
      ajouterPrevisionnel({ type: 'facture_a_venir', libelle: '', montantHt: 0, tauxTva: devinerTva({ libelle: '', nature: 'produit', profil: profilFiscal }).taux, moisIndex: depart, moisEncaissement: depart, statut: 'signee', montantsMois });
      return;
    }
    const c = cat === 'prelevements' ? 'remunerationDirigeant' : CATEGORIE_DE_LIGNE[cat];
    if (!c) return;
    ajouterPrevisionnel({ type: 'charge_prevue', libelle: '', montantHt: 0, tauxTva: devinerTva({ libelle: '', nature: 'charge', categorie: c, profil: profilFiscal }).taux, moisIndex: depart, categorie: c, estFixe: false, montantsMois });
  };
  // Charges sociales reprises automatiquement du paramétrage (échéancier ou taux URSSAF).
  const chargesSocialesAuto = entrees.pnl.reduce((acc, m) => acc + (m.dontChargesSocialesAuto ?? 0), 0);
  const ligneAuto = (cat: CatTableau) => cat === 'salairesEtCharges' && chargesSocialesAuto !== 0;
  // D'où viennent ces cotisations (affiché dans le détail de « Salaires et charges »).
  const sourceCotisations =
    profilFiscal?.regimeFiscal === 'REEL_IR'
      ? 'appels URSSAF de l’échéancier du paramétrage'
      : profilFiscal?.regimeFiscal === 'MICRO'
        ? 'taux micro sur le chiffre d’affaires'
        : 'sur la rémunération visée du paramétrage';
  const changerCategorie = (c: CategorieCharge) => {
    setCategorie(c);
    setTvaChoisie(null); // la TVA proposée suit la nouvelle catégorie
  };
  const supprimerDoublonsUrssaf = () => {
    const liste = saisiesUrssafEnDoublon.map((m) => `• ${m.libelle} (${eur(m.montantHt)}, ${MOIS[m.moisIndex]})`).join('\n');
    if (!window.confirm(`Supprimer ces ${saisiesUrssafEnDoublon.length} saisies URSSAF ?\n\n${liste}\n\nLes cotisations seront alors calculées automatiquement dans le résultat.`)) return;
    for (const m of saisiesUrssafEnDoublon) supprimerPrevisionnel(m.id);
  };

  // ---------- Détail d'une catégorie de charge, aligné sur les colonnes des mois ----------
  const nombre = (v: number) => Math.round(v).toLocaleString('fr-FR').replace('-', '−');
  const somme = (valeurs: number[], jusqua = 11) => valeurs.slice(0, jusqua + 1).reduce((a, b) => a + b, 0);
  /** Modifie le montant d'une saisie pour un seul mois (revenir au montant de base efface la modification). */
  const saisirMoisSaisie = (mv: MouvementPrevisionnel, mois: number, valeur: number) => {
    const deBase = montantSaisieMois({ ...mv, montantsMois: undefined }, mois);
    const mm: (number | null)[] = Array.from({ length: 12 }, (_, k) => mv.montantsMois?.[k] ?? null);
    mm[mois] = Math.abs(valeur - deBase) < 0.005 ? null : Math.round(valeur * 100) / 100;
    majPrevisionnel(mv.id, { montantsMois: mm });
  };
  const ligneDetail = (o: {
    cle: string;
    libelle: React.ReactNode;
    sousTitre?: React.ReactNode;
    valeurs: number[];
    saisir?: (mois: number, valeur: number) => void;
    modifie?: (mois: number) => boolean;
    titre?: string;
    /** Libellé modifiable en place (saisies). */
    renommer?: { valeur: string; onValider: (v: string) => void; badge?: React.ReactNode };
    supprimer?: () => void;
  }) => (
    <tr key={o.cle} className="group bg-navy/[0.025] text-[12px]">
      <td className="max-w-[17rem] py-1 pl-6 pr-4 text-left text-slate-600 max-lg:sticky max-lg:left-0 max-lg:z-10 max-lg:bg-white" title={o.titre}>
        {o.renommer ? (
          <span className="flex items-center gap-1">
            <ChampLibelle valeur={o.renommer.valeur} onValider={o.renommer.onValider} />
            {o.renommer.badge}
            {o.supprimer && (
              <button
                type="button"
                tabIndex={-1} // hors tabulation : Tab va du libellé directement à janvier
                onClick={o.supprimer}
                className="flex-none rounded p-0.5 text-slate-400 opacity-0 transition hover:text-rose-600 focus:opacity-100 group-hover:opacity-100"
                aria-label="Supprimer la ligne"
                title="Supprimer la ligne"
              >
                <Trash2 className="h-3 w-3" />
              </button>
            )}
          </span>
        ) : (
          <span className="block truncate">{o.libelle}</span>
        )}
        {o.sousTitre && <span className="block truncate text-[10px] text-slate-400">{o.sousTitre}</span>}
      </td>
      {o.valeurs.map((v, i) => {
        const aVenir = !finAnnee && i > moisRef;
        const ferme = i <= moisClotureIndex;
        const contenu = v === 0 ? <span className="text-slate-300">–</span> : nombre(v);
        return (
          <td
            key={i}
            className={`px-1.5 py-1 text-right ${aVenir ? 'opacity-50' : ''} ${v < 0 ? 'text-rose-600' : o.modifie?.(i) ? 'font-medium text-brand' : 'text-slate-600'} ${!finAnnee && i === moisRef ? 'bg-brand/[0.12]' : ''}`}
          >
            {o.saisir && !ferme ? (
              <CelluleSaisie valeur={v} onValider={(nv) => o.saisir!(i, nv)} titre={`${MOIS[i]} : cliquez pour modifier ce mois seulement`}>
                {contenu}
              </CelluleSaisie>
            ) : (
              contenu
            )}
          </td>
        );
      })}
      {!finAnnee && <td className="bg-brand/[0.07] px-2.5 py-1 text-right text-brand/80">{nombre(somme(o.valeurs, moisRef))}</td>}
      <td className="py-1 pl-3 pr-1 text-right text-slate-500">{nombre(somme(o.valeurs))}</td>
    </tr>
  );
  const detailCategorie = (cat: CatTableau) => {
    const corrections = correctionsTableau(cat);
    const saisies = saisiesCategorie(cat);
    const postesC = postesCategorie(cat);
    // Investissements : dotations (plan d'amortissement) et intérêts d'emprunt, calculés.
    const invests = previsionnels.filter((mv) => mv.type === 'investissement' && investissementValide(mv));
    const masquerClotures = (valeurs: number[]) => valeurs.map((v, i) => (i <= moisClotureIndex ? 0 : v));
    const lignesInvest =
      cat === 'amortissements'
        ? invests.map((mv) => ({ mv, badge: 'plan d’amortissement', valeurs: masquerClotures(planAmortissement(mv, annee).parMois) }))
        : cat === 'chargesFinancieres'
          ? invests
              .filter((mv) => mv.investissement?.emprunt)
              .map((mv) => ({ mv, badge: 'intérêts d’emprunt', valeurs: masquerClotures(echeancierEmprunt(mv.investissement!.emprunt!, annee).parMois.map((m) => m.interets)) }))
          : [];
    const vide = postesC.length === 0 && saisies.length === 0 && !ligneAuto(cat) && corrections.length === 0 && lignesInvest.length === 0;
    const plus = (
      <tr className="bg-navy/[0.025]">
        <td colSpan={nbColonnes} className="pb-2 pl-5 pt-1">
          <button
            type="button"
            onClick={() => ajouterLigneLibre(cat)}
            className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11.5px] font-medium text-brand hover:bg-brand/10"
          >
            <Plus className="h-3.5 w-3.5" /> {cat === 'caHt' ? 'Ajouter un produit' : cat === 'amortissements' ? 'Ajouter une dotation' : cat === 'prelevements' ? 'Ajouter un prélèvement' : 'Ajouter une charge'}
          </button>
          <span className="ml-2 text-[10.5px] text-slate-400">
            libellé libre, puis montants mois par mois{cat === 'amortissements' ? ' · sans effet sur la trésorerie' : cat === 'prelevements' ? ' · sort de la trésorerie, pas du résultat' : ''}
          </span>
          {(cat === 'amortissements' || cat === 'chargesFinancieres') && (
            <Link href="/investissements" className="ml-3 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11.5px] font-medium text-brand hover:bg-brand/10">
              <Plus className="h-3.5 w-3.5" /> Ajouter un investissement
            </Link>
          )}
        </td>
      </tr>
    );
    if (vide) {
      return (
        <>
          <tr className="bg-navy/[0.025]">
            <td colSpan={nbColonnes} className="pl-6 pt-2 text-xs text-slate-600">
              Rien dans cette catégorie pour l’instant.
            </td>
          </tr>
          {plus}
        </>
      );
    }
    return (
      <>
        {ligneAuto(cat) &&
          ligneDetail({
            cle: 'cotisations-auto',
            libelle: (
              <>
                Cotisations sociales <span className="rounded-full bg-emerald-100 px-1.5 py-px text-[9.5px] font-medium text-emerald-700" title="Reprises automatiquement du paramétrage">auto</span>
                {profilFiscal?.regimeFiscal === 'REEL_IR' && (
                  <Link href="/urssaf" className="ml-1 rounded-full bg-brand/10 px-1.5 py-px text-[9.5px] font-medium text-brand hover:bg-brand/20" title="Échéancier, dates de prélèvement et régularisation estimée">
                    échéancier
                  </Link>
                )}
              </>
            ),
            sousTitre: sourceCotisations,
            titre: `Reprises automatiquement : ${sourceCotisations}. Pour les changer : échéancier dans Paramétrage ou page Échéancier URSSAF.`,
            valeurs: pnlMensuel.map((m) => m.dontChargesSocialesAuto ?? 0),
          })}
        {lignesInvest.map(({ mv, badge, valeurs }) =>
          ligneDetail({
            cle: `invest-${mv.id}-${cat}`,
            libelle: (
              <>
                {mv.libelle} <span className="rounded-full bg-violet-100 px-1.5 py-px text-[9.5px] font-medium text-violet-700">{badge}</span>
              </>
            ),
            sousTitre: 'calculé depuis la page Investissements',
            titre: `${mv.libelle} : modifiable dans la page Investissements`,
            valeurs,
          }),
        )}
        {corrections.length > 0 &&
          ligneDetail({
            cle: 'corrections',
            libelle: cat === 'caHt' ? 'Réalisé (import ou corrections du tableau)' : 'Corrections saisies dans le tableau',
            sousTitre: 'modifiables sur la ligne du dessus',
            valeurs: entreesReel.pnl.map((m) => (cat === 'prelevements' ? 0 : (m[cat] ?? 0))),
          })}
        {saisies.map((mv) => {
          // Une charge fixe démarrée avant la clôture garde ses mois à venir ; seuls les mois clôturés restent à 0.
          const ignoree = saisieIgnoreeParCloture(mv, moisClotureIndex);
          const nature =
            libre(mv) ? 'mois par mois'
            : mv.type === 'facture_a_venir' ? (mv.statut === 'prevue' ? 'prévu' : 'signé')
            : mv.categorie === 'remunerationDirigeant' ? 'rémunération'
            : mv.estFixe ? 'fixe' : 'ponctuelle';
          const delaiEnc = mv.type === 'facture_a_venir' ? (mv.moisEncaissement ?? mv.moisIndex) - mv.moisIndex : 0;
          return ligneDetail({
            cle: mv.id,
            libelle: mv.libelle,
            renommer: {
              valeur: mv.libelle,
              // Nouvelle ligne : la TVA est devinée dès que le libellé est saisi.
              onValider: (v) =>
                majPrevisionnel(mv.id, {
                  libelle: v,
                  ...(mv.libelle === ''
                    ? { tauxTva: devinerTva({ libelle: v, nature: mv.type === 'facture_a_venir' ? 'produit' : 'charge', categorie: mv.categorie, profil: profilFiscal }).taux }
                    : {}),
                }),
              badge: <span className="flex-none rounded-full bg-brand/10 px-1.5 py-px text-[9.5px] font-medium text-brand">{nature}</span>,
            },
            supprimer: () => supprimerPrevisionnel(mv.id),
            sousTitre: ignoree
              ? 'mois clôturé : remplacée par le réalisé'
              : mv.delaiPaiementJours
                ? `paiement à ${mv.delaiPaiementJours} jours`
                : delaiEnc > 0
                  ? `encaissé ${delaiEnc} mois plus tard`
                  : undefined,
            titre: mv.libelle,
            valeurs: Array.from({ length: 12 }, (_, i) => (ignoree || i <= moisClotureIndex ? 0 : montantSaisieMois(mv, i))),
            saisir: ignoree ? undefined : (mois, valeur) => saisirMoisSaisie(mv, mois, valeur),
            modifie: (i) => mv.montantsMois?.[i] != null,
          });
        })}
        {postesC.length > 0 && (
          <tr className="bg-navy/[0.025]">
            <td colSpan={nbColonnes} className="px-1 pb-2 pt-1">
              <div className="space-y-1.5">
                {postesC.map((p) => {
                  const po = posteOuvert === p.compte;
                  const nbEcr = p.ecritures?.length ?? 0;
                  return (
                    <div key={p.compte} className="rounded-lg border border-navy/[0.06] bg-white/70">
                      <button onClick={() => setPosteOuvert(po ? null : p.compte)} className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left">
                        <span className="flex items-center gap-1.5 text-sm text-slate-800">
                          <ChevronRight className={`h-3 w-3 text-slate-600 transition-transform ${po ? 'rotate-90' : ''}`} />
                          {p.libelle} <span className="text-[10px] text-slate-600">{p.compte}{nbEcr > 0 ? ` · ${nbEcr}` : ''}</span>
                        </span>
                        <span className="tabular-nums text-sm font-medium text-slate-800">{eur(p.montant)}</span>
                      </button>
                      {po && nbEcr > 0 && (
                        <div className="max-h-56 overflow-y-auto border-t border-slate-100 px-3 py-2">
                          <table className="w-full text-xs">
                            <tbody>
                              {p.ecritures!.map((ec, k) => (
                                <tr key={k} className="border-t border-slate-100 first:border-0">
                                  <td className="whitespace-nowrap py-1 pr-3 text-slate-600">{formatDateFec(ec.date)}</td>
                                  <td className="py-1 pr-3 text-slate-800">{ec.libelle}</td>
                                  <td className="whitespace-nowrap py-1 text-right tabular-nums text-slate-800">{eur(ec.montant)}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </td>
          </tr>
        )}
        {plus}
      </>
    );
  };

  // ---------- Saisies manuelles : produits et charges dans deux tableaux ----------
  const produitsSaisis = previsionnelsResultat.filter((mv) => mv.type === 'facture_a_venir');
  const chargesSaisies = previsionnelsResultat.filter((mv) => mv.type === 'charge_prevue');
  const totalSaisie = (mv: MouvementPrevisionnel) => Array.from({ length: 12 }, (_, i) => montantSaisieMois(mv, i)).reduce((a, b) => a + b, 0);
  const petitSelect =
    'rounded-lg border border-transparent bg-transparent px-1 py-1 text-[12px] text-slate-700 hover:border-navy/10 focus:border-brand/50 focus:bg-white focus:outline-none';
  const celluleLibelle = (mv: MouvementPrevisionnel) => (
    <span className="flex min-w-0 flex-1 items-center gap-1.5">
      <input
        key={mv.libelle}
        defaultValue={mv.libelle}
        onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== mv.libelle) majPrevisionnel(mv.id, { libelle: v }); }}
        className="min-w-0 flex-1 rounded-lg border border-transparent bg-transparent px-1.5 py-1 text-sm font-medium text-slate-800 hover:border-navy/10 focus:border-brand/50 focus:bg-white focus:outline-none"
      />
      {!libre(mv) && mv.montantsMois?.some((v) => v != null) && (
        <span className="flex-none rounded-full bg-brand/10 px-1.5 py-px text-[9.5px] font-medium text-brand" title="Montant modifié sur certains mois dans le résultat détaillé">
          ajusté certains mois
        </span>
      )}
    </span>
  );
  const celluleMontant = (mv: MouvementPrevisionnel) => (
    <input
      key={mv.montantHt}
      type="number"
      defaultValue={mv.montantHt}
      onBlur={(e) => { const v = Number(e.target.value) || 0; if (v > 0 && v !== mv.montantHt) majPrevisionnel(mv.id, { montantHt: v }); }}
      className="w-24 rounded-lg border border-transparent bg-transparent px-1.5 py-1 text-right text-sm tabular-nums text-slate-700 hover:border-navy/10 focus:border-brand/50 focus:bg-white focus:outline-none"
    />
  );
  const selectMois = (valeur: number, onChange: (m: number) => void, prefixe = '') => (
    <select value={valeur} onChange={(e) => onChange(Number(e.target.value))} className={petitSelect}>
      {MOIS.map((m, i) => (<option key={m} value={i}>{prefixe}{m}</option>))}
    </select>
  );
  const ligneProduit = (mv: MouvementPrevisionnel) => (
    <li key={mv.id} className="rounded-xl border border-navy/[0.06] bg-white/60 px-2.5 py-2">
      <div className="flex items-center gap-2">
        {celluleLibelle(mv)}
        {libre(mv) ? <span className="text-sm tabular-nums text-slate-700">{eur(totalSaisie(mv))}</span> : celluleMontant(mv)}
        {boutonSupprimer(mv)}
      </div>
      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 pl-1.5 text-[11px] text-slate-500">
        {libre(mv) ? (
          <span>mois par mois</span>
        ) : (
          <>
            <span>Facturé</span>
            {selectMois(mv.moisIndex, (m) => majPrevisionnel(mv.id, { moisIndex: m }))}
            <span>· Encaissé</span>
            {selectMois(mv.moisEncaissement ?? mv.moisIndex, (m) => majPrevisionnel(mv.id, { moisEncaissement: m }))}
          </>
        )}
        <span>·</span>
        <select
          value={mv.statut ?? 'signee'}
          onChange={(e) => majPrevisionnel(mv.id, { statut: e.target.value as 'signee' | 'prevue' })}
          className={petitSelect}
          title="Commande signée (sûre) ou seulement prévue"
        >
          <option value="signee">Signé</option>
          <option value="prevue">Prévu</option>
        </select>
        {selectTva(mv)}
      </div>
    </li>
  );
  const ligneCharge = (mv: MouvementPrevisionnel) => (
    <li key={mv.id} className="rounded-xl border border-navy/[0.06] bg-white/60 px-2.5 py-2">
      <div className="flex items-center gap-2">
        {celluleLibelle(mv)}
        {libre(mv) ? <span className="text-sm tabular-nums text-slate-700">{eur(totalSaisie(mv))}</span> : celluleMontant(mv)}
        {boutonSupprimer(mv)}
      </div>
      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 pl-1.5 text-[11px] text-slate-500">
        {!libre(mv) && selectMois(mv.moisIndex, (m) => majPrevisionnel(mv.id, { moisIndex: m }), mv.estFixe ? 'dès ' : '')}
        <select
          value={mv.categorie ?? 'autresAchatsChargesExternes'}
          onChange={(e) => {
            // Nouvelle catégorie : on repropose la TVA devinée (une ligne passée de Salaires à
            // Charges externes ne doit pas rester à 0 %).
            const categorie = e.target.value as CategorieCharge;
            const tauxTva = devinerTva({ libelle: mv.libelle, nature: 'charge', categorie, profil: profilFiscal }).taux;
            majPrevisionnel(mv.id, { categorie, tauxTva });
          }}
          className={`${petitSelect} max-w-[11rem]`}
          title="Catégorie du compte de résultat"
        >
          {CATEGORIES_SAISIE.map((c) => (<option key={c.valeur} value={c.valeur}>{c.label}</option>))}
        </select>
        {!libre(mv) && (
          <select
            value={mv.estFixe ? 'fixe' : 'ponctuelle'}
            onChange={(e) => majPrevisionnel(mv.id, { estFixe: e.target.value === 'fixe' })}
            className={petitSelect}
            title="Fixe (répétée chaque mois) ou ponctuelle"
          >
            <option value="ponctuelle">Ponctuelle</option>
            <option value="fixe">Fixe</option>
          </select>
        )}
        <ChampDelai valeur={mv.delaiPaiementJours ?? 0} onChange={(j) => majPrevisionnel(mv.id, { delaiPaiementJours: j })} className={petitSelect} />
        {selectTva(mv)}
      </div>
    </li>
  );
  // TVA de la ligne : taux modifiable ; « sans TVA » pour salaires, cotisations, impôts, dotations ;
  // mention quand le dossier n'est pas assujetti (TVA non récupérable ou non facturée).
  const nonAssujetti = profilFiscal?.tva.assujetti === false;
  const selectTva = (mv: MouvementPrevisionnel) =>
    mv.type === 'charge_prevue' && CATEGORIES_SANS_TVA.has(mv.categorie ?? 'autresAchatsChargesExternes') ? (
      <span className="text-[11px] text-slate-400">sans TVA</span>
    ) : (
      <span className="inline-flex items-center gap-1">
        <select
          value={mv.tauxTva}
          onChange={(e) => majPrevisionnel(mv.id, { tauxTva: Number(e.target.value) })}
          className={petitSelect}
          title="Taux de TVA de la ligne"
        >
          {[...new Set<number>([...TAUX_TVA, mv.tauxTva])]
            .sort((a, b) => a - b)
            .map((t) => (
              <option key={t} value={t}>
                TVA {String(t).replace('.', ',')} %
              </option>
            ))}
        </select>
        {nonAssujetti && mv.tauxTva > 0 && (
          <span
            className="text-[10px] font-medium text-amber-700"
            title={mv.type === 'facture_a_venir' ? 'Dossier non assujetti : pas de TVA facturée, le taux est ignoré.' : 'Dossier non assujetti : la TVA payée n’est pas récupérable, elle est comptée dans le coût.'}
          >
            {mv.type === 'facture_a_venir' ? 'ignorée' : 'non récupérable'}
          </span>
        )}
      </span>
    );
  const boutonSupprimer = (mv: MouvementPrevisionnel) => (
    <button onClick={() => supprimerPrevisionnel(mv.id)} className="text-slate-600 hover:text-rose-600" aria-label="Supprimer" title="Supprimer">
      <Trash2 className="h-4 w-4" />
    </button>
  );

  return (
    <div className="space-y-6">
      <PageHeader title="Rentabilité" subtitle="L’activité gagne-t-elle vraiment de l’argent ? Compte de résultat détaillé, mois par mois." />

      <SelecteurPeriode />

      {saisiesUrssafEnDoublon.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          <p className="min-w-0 flex-1">
            <strong>URSSAF comptée deux fois.</strong> {saisiesUrssafEnDoublon.length} charge(s) saisie(s) à la main (
            {saisiesUrssafEnDoublon.slice(0, 4).map((m) => m.libelle).join(', ')}
            {saisiesUrssafEnDoublon.length > 4 ? '…' : ''}) font double emploi avec les cotisations calculées automatiquement
            (à l’IR, sur le bénéfice cumulé ; l’échéancier URSSAF du paramétrage est prélevé dans le plan de trésorerie). Une fois ces saisies supprimées, les cotisations n’apparaissent plus qu’une fois, dans « Salaires et charges ».
          </p>
          <button
            onClick={supprimerDoublonsUrssaf}
            className="flex-none rounded-full border border-amber-300 bg-white px-3.5 py-1.5 text-xs font-medium text-amber-800 hover:bg-amber-100"
          >
            Supprimer ces saisies
          </button>
        </div>
      )}

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <KpiCard label={libelleKpi('CA HT')} value={eur(k.caHt)} hint={rappelAnnee(a.caHt)} />
        <KpiCard label={libelleKpi('Marge brute')} value={eur(k.margeBrute)} hint={`${pct(k.tauxMarqueBrute)} du CA · ${rappelAnnee(a.margeBrute)}`} />
        <KpiCard label={libelleKpi('EBE')} value={eur(k.ebe)} tone={k.ebe < 0 ? 'negative' : 'positive'} hint={rappelAnnee(a.ebe)} />
        <KpiCard label={libelleKpi('Résultat net')} value={eur(k.resultatNet)} tone={k.resultatNet < 0 ? 'negative' : 'positive'} hint={rappelAnnee(a.resultatNet)} />
      </div>

      <Section title="Résultat mensuel et cumulé">
        <ResultatChart data={chartData} moisRepere={finAnnee ? undefined : MOIS_COURT[moisRef]} />
      </Section>

      {/* Compte de résultat détaillé — mois en colonnes, postes en lignes */}
      <Section
        title="Résultat détaillé"
        action={<span className="text-[11px] text-slate-500">En euros HT · cliquez sur un montant pour le modifier, sur une charge pour son détail</span>}
      >
        <div className="overflow-x-auto">
          <table className="w-full border-separate border-spacing-0 text-[13px] tabular-nums">
            <thead>
              <tr className="text-[10.5px] uppercase tracking-[0.07em] text-slate-500">
                <th className="pb-2.5 pl-1 pr-4 pt-2 text-left font-semibold max-lg:sticky max-lg:left-0 max-lg:z-10 max-lg:bg-white">Poste</th>
                {MOIS_COURT.map((m, i) => (
                  <th
                    key={m}
                    className={`px-1.5 pb-2.5 pt-2 text-right font-semibold ${
                      !finAnnee && i === moisRef ? 'rounded-t-xl bg-brand/[0.12]' : !finAnnee && i > moisRef ? 'text-slate-400' : ''
                    }`}
                  >
                    {!finAnnee && i === moisRef ? (
                      <span className="rounded-full bg-brand px-1.5 py-0.5 text-white shadow-[0_2px_8px_-2px_rgba(0,98,184,0.5)]">{m}</span>
                    ) : (
                      m
                    )}
                  </th>
                ))}
                {!finAnnee && (
                  <th className="whitespace-nowrap rounded-t-xl bg-brand/[0.07] px-2.5 pb-2.5 pt-2 text-right font-semibold text-brand">À fin {MOIS_COURT[moisRef]}</th>
                )}
                <th className="pb-2.5 pl-3 pr-1 pt-2 text-right font-semibold text-navy">Année</th>
              </tr>
            </thead>
            <tbody>
              {lignes.map((l, idx) => {
                const cliquable = (l.kind === 'charge' || l.kind === 'produit') && !!l.cat;
                const ouvert = cliquable && catOuverte === l.cat;
                // Ligne cumulée : petite ligne rattachée au sous-total juste au-dessus.
                const estCumul = l.kind === 'cumul' || l.kind === 'dont';
                // Détail des salaires ouvert : la sous-ligne « dont cotisations » ferait doublon avec le détail.
                const masquee = (x?: LigneSIG) => x?.kind === 'dont' && catOuverte === 'salairesEtCharges';
                if (masquee(l)) return null;
                // Le détail d'une catégorie ouverte s'affiche après ses sous-lignes (« cumulé »), pour
                // ne pas les détacher de leur ligne : on le rattache à la dernière ligne du groupe.
                let porteur = idx;
                while (porteur > 0 && (lignes[porteur].kind === 'cumul' || lignes[porteur].kind === 'dont')) porteur--;
                const lp = lignes[porteur];
                const sousLigneVisible = (x?: LigneSIG) => (x?.kind === 'cumul' || x?.kind === 'dont') && !masquee(x);
                const finDeGroupe = !sousLigneVisible(lignes[idx + 1]);
                const detailIci =
                  finDeGroupe && (lp.kind === 'charge' || lp.kind === 'produit') && !!lp.cat && catOuverte === lp.cat;
                const suivante = lignes[idx + 1];
                const suiviDUnCumul = suivante?.kind === 'cumul' || (suivante?.kind === 'dont' && !masquee(suivante));
                const derniere = idx === lignes.length - 1;
                // Un seul trait, au-dessus des sous-totaux (marge, EBE, résultat) : lecture « relevé », pas grille.
                const trait = l.fort ? (l.key === 'resultat' ? 'border-t-2 border-navy/15' : 'border-t border-navy/10') : l.key === 'prelevements' ? 'border-t border-dashed border-navy/15' : '';
                const vertical = estCumul ? 'pb-2.5 pt-0' : l.fort ? `pt-2.5 ${suiviDUnCumul ? 'pb-0.5' : 'pb-2.5'}` : suiviDUnCumul ? 'pb-0 pt-1.5' : 'py-1.5'; // lignes saisissables : la cellule a déjà sa marge
                const couleur = (v: number) =>
                  v < 0 ? 'text-rose-600' : estCumul ? 'text-slate-400' : l.fort ? 'text-navy' : l.kind === 'charge' ? 'text-slate-600' : 'text-slate-800';
                // Montant sans « € » (rappelé en en-tête) ; un poste vide s'efface.
                const montant = (v: number) =>
                  v === 0 && (l.kind === 'charge' || l.kind === 'produit' || l.kind === 'dont') ? (
                    <span className="text-slate-300">–</span>
                  ) : (
                    Math.round(v).toLocaleString('fr-FR').replace('-', '−')
                  );
                const tailleCumul = estCumul ? 'text-[11px]' : '';
                // CA et charges se saisissent directement ; les soldes et cumuls se calculent.
                const editable = !!l.cat && l.cat !== 'prelevements' && (l.kind === 'produit' || l.kind === 'charge');
                return (
                  <Fragment key={l.key}>
                    <tr className="group">
                      <td
                        onClick={cliquable ? () => setCatOuverte(ouvert ? null : (l.cat as CatTableau)) : undefined}
                        className={`${trait} ${vertical} ${cliquable ? 'cursor-pointer' : ''} whitespace-nowrap pr-4 text-left max-lg:sticky max-lg:left-0 max-lg:z-10 max-lg:bg-white ${
                          estCumul ? 'pl-5 text-[11px] text-slate-400' : l.fort ? 'pl-1 font-semibold text-navy' : l.kind === 'charge' ? 'pl-1 text-slate-600 group-hover:text-navy' : 'pl-1 font-medium text-slate-800'
                        }`}
                      >
                        <span className="inline-flex items-center gap-1">
                          {cliquable && <ChevronRight className={`h-3 w-3 text-slate-400 transition-transform group-hover:text-brand ${ouvert ? 'rotate-90 text-brand' : ''}`} />}
                          {l.kind === 'cumul' ? 'cumulé' : l.label}
                        </span>
                      </td>
                      {Array.from({ length: 12 }, (_, i) => {
                        const v = l.val(i);
                        // Mois après le mois de référence : encore à venir, en plus clair.
                        const aVenir = !finAnnee && i > moisRef;
                        return (
                          <td
                            key={i}
                            className={`${trait} ${vertical} ${tailleCumul} px-1.5 text-right ${aVenir ? 'opacity-50' : ''} ${l.fort ? 'font-semibold' : ''} ${couleur(v)} ${
                              !finAnnee && i === moisRef ? `bg-brand/[0.12] font-semibold ${derniere ? 'rounded-b-xl' : ''}` : ''
                            }`}
                          >
                            {editable ? (
                              <CelluleSaisie valeur={v} onValider={(nv) => saisirMontant(l, i, nv)} titre={`${l.label} · ${MOIS[i]} : cliquez pour saisir le montant`}>
                                {montant(v)}
                              </CelluleSaisie>
                            ) : (
                              montant(v)
                            )}
                          </td>
                        );
                      })}
                      {!finAnnee && (
                        <td
                          className={`${trait} ${vertical} ${tailleCumul} bg-brand/[0.07] px-2.5 text-right ${derniere ? 'rounded-b-xl' : ''} ${
                            estCumul ? '' : 'font-semibold'
                          } ${cumulLigne(l, moisRef) < 0 ? 'text-rose-600' : estCumul ? 'text-brand/60' : 'text-brand'}`}
                        >
                          {montant(cumulLigne(l, moisRef))}
                        </td>
                      )}
                      <td className={`${trait} ${vertical} ${tailleCumul} pl-3 pr-1 text-right ${estCumul ? '' : 'font-semibold'} ${totalLigne(l) < 0 ? 'text-rose-600' : estCumul ? 'text-slate-400' : 'text-navy'}`}>
                        {montant(totalLigne(l))}
                      </td>
                    </tr>
                    {detailIci && detailCategorie(lp.cat as CatTableau)}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </Section>

      {/* Saisie manuelle : produits et charges */}
      <Section
        title="Ajouter un produit ou une charge"
        action={
          typeSaisie === 'produit' ? (
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-navy/15 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100">
              <Upload className="h-3.5 w-3.5" /> Importer un CSV
              <input type="file" accept=".csv,.txt" className="hidden" onChange={(e) => importerCsv(e.target.files?.[0])} />
            </label>
          ) : null
        }
      >
        <div className="mb-3 inline-flex rounded-full border border-navy/10 bg-slate-50 p-1">
          {(['produit', 'charge'] as const).map((t) => (
            <button
              key={t}
              onClick={() => setTypeSaisie(t)}
              className={`rounded-full px-4 py-1.5 text-sm font-medium transition ${typeSaisie === t ? 'bg-brand text-white' : 'text-slate-700 hover:text-navy'}`}
            >
              {t === 'produit' ? 'Produit (facture)' : 'Charge'}
            </button>
          ))}
        </div>
        <form onSubmit={soumettre} className="grid grid-cols-1 gap-3 md:grid-cols-12">
          <input className={`${champ} md:col-span-3`} placeholder={typeSaisie === 'produit' ? 'Client / produit' : 'Libellé de la charge'} value={libelle} onChange={(e) => setLibelle(e.target.value)} />
          <input type="number" className={`${champ} md:col-span-2`} placeholder={saisiTtc ? 'Montant TTC' : 'Montant HT'} value={montant || ''} onChange={(e) => setMontant(Number(e.target.value))} />
          <select className={`${champ} md:col-span-1`} value={saisiTtc ? 'ttc' : 'ht'} onChange={(e) => setSaisiTtc(e.target.value === 'ttc')} title="Le montant saisi est-il HT ou TTC ? (le compte de résultat est tenu en HT)">
            <option value="ht" className="bg-white">HT</option>
            <option value="ttc" className="bg-white">TTC</option>
          </select>
          <select className={`${champ} md:col-span-1`} value={tva} onChange={(e) => setTvaChoisie(Number(e.target.value))} title={`TVA : ${tvaChoisie === null ? `proposée (${tvaProposee.raison})` : 'choisie'}`}>
            {TAUX_TVA.map((t) => (<option key={t} value={t} className="bg-white">{String(t).replace('.', ',')} %</option>))}
          </select>
          <select className={`${champ} md:col-span-2`} value={moisFact} onChange={(e) => setMoisFact(Number(e.target.value))}>
            {MOIS.map((m, i) => (<option key={m} value={i} className="bg-white">{typeSaisie === 'produit' ? `Facture : ${m}` : `Mois : ${m}`}</option>))}
          </select>
          {typeSaisie === 'produit' ? (
            <>
              <select className={`${champ} md:col-span-2`} value={moisEnc} onChange={(e) => setMoisEnc(Number(e.target.value))}>
                {MOIS.map((m, i) => (<option key={m} value={i} className="bg-white">Encaissé : {m}</option>))}
              </select>
              <select className={`${champ} md:col-span-1`} value={statut} onChange={(e) => setStatut(e.target.value as 'signee' | 'prevue')}>
                <option value="signee" className="bg-white">Signé</option>
                <option value="prevue" className="bg-white">Prévu</option>
              </select>
              <button type="submit" className="rounded-full bg-brand px-5 py-2 text-sm font-medium text-white hover:bg-brand-soft md:col-span-1">Ajouter</button>
            </>
          ) : (
            <>
              <select className={`${champ} md:col-span-2`} value={categorie} onChange={(e) => changerCategorie(e.target.value as CategorieCharge)}>
                {CATEGORIES_SAISIE.map((c) => (<option key={c.valeur} value={c.valeur} className="bg-white">{c.label}</option>))}
              </select>
              <select className={`${champ} md:col-span-1`} value={estFixe ? 'fixe' : 'ponctuelle'} onChange={(e) => setEstFixe(e.target.value === 'fixe')} title="Charge fixe (répétée chaque mois) ou ponctuelle">
                <option value="ponctuelle" className="bg-white">Ponctuelle</option>
                <option value="fixe" className="bg-white">Fixe (12 mois)</option>
              </select>
              <span className="md:col-span-1">
                <ChampDelai valeur={delaiPaiement} onChange={setDelaiPaiement} className={`${champ} w-full`} />
              </span>
              <button type="submit" className="rounded-full bg-brand px-5 py-2 text-sm font-medium text-white hover:bg-brand-soft md:col-span-1">Ajouter</button>
            </>
          )}
        </form>
        {saisiTtc && montant > 0 && (
          <p className="mt-2 text-xs text-slate-600">
            Saisi en TTC : {eur(montant)} → <span className="font-medium text-navy">{eur(Math.round((montant / (1 + tva / 100)) * 100) / 100)} HT</span> retenu au compte de résultat (TVA {tva} %).
          </p>
        )}
        <p className="mt-2 text-xs text-slate-600">
          TVA {tvaChoisie === null ? 'proposée' : 'choisie'} : <span className="font-medium text-navy">{String(tva).replace('.', ',')} %</span>
          {tvaChoisie === null ? <> · {tvaProposee.raison}</> : <button type="button" onClick={() => setTvaChoisie(null)} className="ml-2 text-brand hover:underline">revenir à la proposition ({String(tvaProposee.taux).replace('.', ',')} %)</button>}
        </p>
        {importMsg && <p className="mt-2 text-xs text-emerald-600">{importMsg}</p>}
        <p className="mt-2 text-[11px] text-slate-500">
          Le montant peut être saisi HT ou TTC : le compte de résultat est tenu en HT, la trésorerie en TTC. Une charge fixe est reportée sur tous les mois (résultat et trésorerie). Le délai de paiement décale le décaissement dans le plan de trésorerie.
        </p>
      </Section>

      {/* Saisies manuelles : deux colonnes repliables, produits et charges (charges fixes / ponctuelles). */}
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
        <section className="card p-5">
          <button type="button" onClick={() => setProduitsOuverts((o) => !o)} className="flex w-full items-center justify-between text-left">
            <h2 className="text-[13px] font-semibold uppercase tracking-[0.06em] text-slate-700">Mes produits saisis ({produitsSaisis.length})</h2>
            <ChevronRight className={`h-4 w-4 text-slate-500 transition-transform ${produitsOuverts ? 'rotate-90 text-brand' : ''}`} />
          </button>
          {produitsOuverts && (
            <div className="mt-3">
              {produitsSaisis.length === 0 ? (
                <p className="text-sm text-slate-700">Aucun produit saisi. Ajoutez vos factures à venir avec le formulaire ci-dessus ou le « + » du chiffre d’affaires.</p>
              ) : (
                <ul className="space-y-2">{produitsSaisis.map((mv) => ligneProduit(mv))}</ul>
              )}
            </div>
          )}
        </section>

        <section className="card p-5">
          <button type="button" onClick={() => setChargesOuvertes((o) => !o)} className="flex w-full items-center justify-between text-left">
            <h2 className="text-[13px] font-semibold uppercase tracking-[0.06em] text-slate-700">Mes charges saisies ({chargesSaisies.length})</h2>
            <ChevronRight className={`h-4 w-4 text-slate-500 transition-transform ${chargesOuvertes ? 'rotate-90 text-brand' : ''}`} />
          </button>
          {chargesOuvertes && (
            <div className="mt-3 space-y-4">
              {chargesSaisies.length === 0 && (
                <p className="text-sm text-slate-700">Aucune charge saisie. Ajoutez vos charges avec le formulaire ci-dessus ou le « + » de chaque catégorie.</p>
              )}
              {(
                [
                  ['Charges fixes', chargesSaisies.filter((mv) => !libre(mv) && mv.estFixe)],
                  ['Charges ponctuelles', chargesSaisies.filter((mv) => !libre(mv) && !mv.estFixe)],
                  ['Saisies mois par mois', chargesSaisies.filter((mv) => libre(mv))],
                ] as [string, MouvementPrevisionnel[]][]
              )
                .filter(([, liste]) => liste.length > 0)
                .map(([titre, liste]) => (
                  <div key={titre}>
                    <p className="mb-1.5 text-[10.5px] font-semibold uppercase tracking-[0.07em] text-slate-500">
                      {titre} ({liste.length}) · {eur(liste.reduce((a, mv) => a + totalSaisie(mv), 0))} sur l’année
                    </p>
                    <ul className="space-y-2">{liste.map((mv) => ligneCharge(mv))}</ul>
                  </div>
                ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
