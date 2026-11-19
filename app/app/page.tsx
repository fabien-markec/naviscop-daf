'use client';

import { useMemo } from 'react';
import Link from 'next/link';
import { MOIS, calculerPnl, calculerTableauDeBord, chargesFixesAnnuelles, capaciteRemunerationTresorerie, tresorerieApresFiscalite } from '@naviscop/finance-engine';
import { useDossier } from '@/lib/dossier-context';
import { eur, pct } from '@/lib/format';
import { KpiCard, StatBar, PageHeader, Section, ListeAlertes } from '@/components/ui';
import { TresorerieRentabiliteChart } from '@/components/charts';
import { CashDisponibleCard } from '@/components/enveloppes';
import { ListeObjectifs } from '@/components/objectifs';
import { SelecteurPeriode } from '@/components/periode';

const MOIS_COURT = ['Jan', 'Fév', 'Mar', 'Avr', 'Mai', 'Juin', 'Juil', 'Aoû', 'Sep', 'Oct', 'Nov', 'Déc'];

const STATUT_LABEL: Record<string, string> = {
  a_faire: 'À faire',
  en_cours: 'En cours',
  fait: 'Fait',
};
const STATUT_STYLE: Record<string, string> = {
  a_faire: 'border-slate-200 bg-slate-50 text-slate-700',
  en_cours: 'border-amber-200 bg-amber-50 text-amber-700',
  fait: 'border-emerald-200 bg-emerald-50 text-emerald-700',
};

export default function DashboardPage() {
  const { entrees, previsionnels, planActions, moisClotureIndex, saisiesUrssafEnDoublon, vuePeriode: vue, moisRef } = useDossier();

  // Toutes les vues lisent le plan complet (réalisé + saisies) ; seule la date d'arrêt change :
  // fin du mois en cours (« à aujourd'hui »), fin d'année, ou mois choisi. La période est
  // partagée avec Rentabilité (contexte du dossier). Le tableau de bord est recalculé « comme si »
  // on était à la fin du mois choisi : trésorerie à 3 / 6 mois et cash disponible partent de là.
  const tableauDeBord = useMemo(
    () => calculerTableauDeBord(entrees, moisClotureIndex, moisRef),
    [entrees, moisClotureIndex, moisRef],
  );
  const { kpis, tresorerie, pnl, alertes, cashDisponible, objectifsAtteints } = tableauDeBord;
  const nomMoisRef = MOIS[moisRef].toLowerCase();
  // Soldes réels : prélèvements fiscaux projetés déduits (même base que le cash disponible).
  const apresFiscalite = useMemo(() => tresorerieApresFiscalite(entrees, moisClotureIndex), [entrees, moisClotureIndex]);
  const soldeMois = (i: number) => apresFiscalite?.parMois[i].soldeApres ?? tresorerie.parMois[i]?.soldeFin ?? 0;
  const soldeADate = soldeMois(moisRef);
  // Compte de résultat cumulé de janvier à la fin du mois de référence.
  const pnlCumul = useMemo(() => calculerPnl(entrees.pnl.slice(0, moisRef + 1)).annuel, [entrees, moisRef]);
  const gestion = vue === 'annee' ? pnl.annuel : pnlCumul;
  const aFin = vue === 'annee' ? 'sur l’année' : `à fin ${nomMoisRef}`;
  const resultatRef = vue === 'annee' ? kpis.resultatPrevisionnel : pnlCumul.resultatNet;
  const horizonBorne = (idx: number, nb: number) =>
    `fin ${MOIS[idx].toLowerCase()}${moisRef + nb > 11 ? ' (fin d’exercice)' : ''}`;
  // Capacité de rémunération : formule de Michaël (trésorerie de fin d'année + rémunération déjà saisie − seuil minimal).
  const capRemu = capaciteRemunerationTresorerie(entrees, moisClotureIndex);
  const sansPrevision = vue !== 'aujourdhui' && previsionnels.length === 0;
  // Graphique arrêté au mois où l'on se situe (12 mois en « Prévision fin d'année »).
  const finGraphique = vue === 'annee' ? 11 : moisRef;
  const chartData = tresorerie.parMois.slice(0, finGraphique + 1).map((_, i) => ({
    mois: MOIS_COURT[i],
    solde: soldeMois(i),
    resultatCumule: pnl.resultatCumule[i],
  }));
  // Mois sans aucune recette saisie (ni CA ni encaissement) alors que le dossier en a ailleurs :
  // probable oubli de saisie, signalé en orange sur le graphique.
  const aDesRecettes = entrees.pnl.some((m) => m.caHt > 0);
  const moisSansSaisie = aDesRecettes
    ? chartData.map((_, i) => i).filter((i) => entrees.pnl[i].caHt === 0 && entrees.cash[i].encaissements === 0)
    : [];

  // 3 actions prioritaires : celles qui restent à mener (à faire ou en cours).
  const actionsPrioritaires = (planActions ?? [])
    .filter((a) => a.statut !== 'fait')
    .slice(0, 3);

  // Détail par poste et par client (présent après import FEC ou en démo).
  const detail = entrees.detail;
  const caHt = pnl.annuel.caHt || 1;
  const topChargesFixes = (detail?.charges ?? []).filter((c) => c.fixe).slice(0, 5);
  const maxCharge = topChargesFixes[0]?.montant ?? 1;
  const topClients = (detail?.clients ?? []).slice(0, 3);
  const caClients = (detail?.clients ?? []).reduce((acc, c) => acc + c.caHt, 0) || 1;
  const partTopClient = topClients[0] ? topClients[0].caHt / caClients : 0;
  const risqueDependance = partTopClient >= 0.35;
  const poidsChargesFixes = chargesFixesAnnuelles(entrees).montant / caHt;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Tableau de bord"
        subtitle="Comprendre la situation financière en 30 secondes, et savoir quoi décider."
      />

      {/* Sélecteur de période (commun avec Rentabilité) : à date / fin d'année / mois choisi */}
      <SelecteurPeriode />

      {saisiesUrssafEnDoublon.length > 0 && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          L’URSSAF est comptée deux fois : {saisiesUrssafEnDoublon.length} charge(s) saisie(s) à la main (
          {saisiesUrssafEnDoublon.slice(0, 3).map((m) => m.libelle).join(', ')}
          {saisiesUrssafEnDoublon.length > 3 ? '…' : ''}) en plus des cotisations calculées automatiquement. Supprimez-les dans{' '}
          <Link href="/rentabilite" className="font-medium underline">Rentabilité</Link> : les cotisations ne seront plus
          comptées qu’une fois dans le résultat.
        </div>
      )}

      {sansPrevision && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-700">
          Vous n’avez pas encore saisi de prévisions (factures et charges à venir). Cette vue reprend donc simplement le
          réalisé. Ajoutez vos produits et charges à venir dans « Rentabilité » pour une vraie projection.
        </div>
      )}

      {/* Bandeau décision */}
      <StatBar
        stats={[
          {
            label: vue === 'annee' ? 'Trésorerie fin d’année' : `Trésorerie à fin ${nomMoisRef}`,
            value: eur(soldeADate),
            hint: apresFiscalite ? `après URSSAF, impôt, TVA · ${eur(tresorerie.parMois[vue === 'annee' ? 11 : moisRef].soldeFin)} avant` : undefined,
            tone: soldeADate < 0 ? 'negative' : 'neutral',
          },
          {
            label: 'Trésorerie à 3 mois',
            value: eur(kpis.tresorerie3Mois),
            hint: horizonBorne(kpis.horizon3MoisIndex, 3),
            tone: kpis.tresorerie3Mois < 0 ? 'negative' : 'positive',
          },
          {
            label: vue === 'annee' ? 'Résultat prévisionnel' : `Résultat à fin ${nomMoisRef}`,
            value: eur(resultatRef),
            hint: vue === 'annee' ? undefined : `projection fin d’année : ${eur(kpis.resultatPrevisionnel)}`,
            tone: resultatRef < 0 ? 'negative' : 'positive',
          },
          { label: 'Créances clients', value: eur(kpis.creancesClients), hint: 'facturé non encaissé', tone: 'warning' },
        ]}
      />

      {/* Tous les indicateurs, visibles d'emblée (plus de bloc « Voyants détaillés » à déplier). */}
      {/* Voyants de gestion : est-ce que l'activité gagne de l'argent ? */}
      <div>
        <h2 className="mb-3 px-1 text-[13px] font-semibold uppercase tracking-[0.06em] text-slate-700">
          Voyants de gestion
        </h2>
        <p className="mb-3 px-1 text-xs text-slate-700">Est-ce que votre activité gagne réellement de l’argent ?</p>
        <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
          <KpiCard
            label="Chiffre d’affaires"
            value={eur(gestion.caHt)}
            hint={`${aFin} · ${pct(entrees.parametrage.objectifCaAnnuel ? gestion.caHt / entrees.parametrage.objectifCaAnnuel : 0)} de l’objectif annuel`}
            info="Ce que vous facturez, hors TVA, de janvier à la date affichée. C’est ce que l’entreprise vend, pas ce qu’elle gagne."
          />
          <KpiCard
            label="Marge brute"
            value={eur(gestion.margeBrute)}
            hint={`${aFin} · taux de marque ${pct(gestion.tauxMarqueBrute)}`}
            info="Ce qui reste du chiffre d’affaires une fois payés vos achats directs. C’est l’argent réellement disponible pour couvrir vos charges et vous payer."
            calcul={{
              formule: 'Marge brute = CA HT − Achats directs',
              lignes: [
                { label: 'Chiffre d’affaires HT', valeur: eur(gestion.caHt) },
                { label: '− Achats directs', valeur: eur(gestion.achatsMarchandisesMp) },
                { label: '= Marge brute', valeur: eur(gestion.margeBrute) },
              ],
            }}
          />
          <KpiCard
            label="EBE"
            value={eur(gestion.ebe)}
            hint={aFin}
            tone={gestion.ebe < 0 ? 'negative' : 'positive'}
            info="L’argent que votre activité dégage vraiment, avant impôts et financements. S’il est négatif, l’activité ne couvre pas ses charges courantes."
            calcul={{
              formule: 'EBE = Marge brute − charges externes − salaires − impôts',
              lignes: [
                { label: 'Marge brute', valeur: eur(gestion.margeBrute) },
                { label: '− Charges externes', valeur: eur(gestion.autresAchatsChargesExternes) },
                { label: '− Salaires et charges', valeur: eur(gestion.salairesEtCharges) },
                { label: '− Impôts et taxes', valeur: eur(gestion.impotsEtTaxes) },
                { label: '= EBE', valeur: eur(gestion.ebe) },
              ],
            }}
          />
          <KpiCard
            label="Seuil de rentabilité"
            value={eur(kpis.seuilRentabilite)}
            hint="CA à atteindre pour être rentable"
            info="Le chiffre d’affaires minimum à réaliser pour couvrir vos charges fixes (celles marquées « fixe »), compte tenu de votre taux de marge. En dessous, vous perdez de l’argent ; au-dessus, vous en gagnez."
            calcul={{
              formule: 'Seuil = Charges fixes ÷ taux de marge',
              lignes: [
                { label: chargesFixesAnnuelles(entrees).declarees ? 'Charges marquées fixes (annuelles)' : 'Charges fixes estimées (annuelles)', valeur: eur(chargesFixesAnnuelles(entrees).montant) },
                { label: 'Taux de marge', valeur: pct(kpis.tauxMarque) },
                { label: '= Seuil de rentabilité', valeur: eur(kpis.seuilRentabilite) },
              ],
            }}
          />
        </div>
      </div>

      {/* Voyants financiers : est-ce que la trésorerie tient ? */}
      <div>
        <h2 className="mb-3 px-1 text-[13px] font-semibold uppercase tracking-[0.06em] text-slate-700">
          Voyants financiers
        </h2>
        <p className="mb-3 px-1 text-xs text-slate-700">Est-ce que votre trésorerie tient dans le temps ?</p>
        <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-6">
          <KpiCard
            label="Trésorerie à 3 mois"
            value={eur(kpis.tresorerie3Mois)}
            hint={horizonBorne(kpis.horizon3MoisIndex, 3)}
            tone={kpis.tresorerie3Mois < 0 ? 'negative' : 'positive'}
            info="Le solde de trésorerie prévu dans 3 mois à partir du mois en cours, si tout se passe comme prévu. S’il est négatif, un trou de caisse se prépare."
          />
          <KpiCard
            label="Trésorerie à 6 mois"
            value={eur(kpis.tresorerie6Mois)}
            hint={horizonBorne(kpis.horizon6MoisIndex, 6)}
            tone={kpis.tresorerie6Mois < 0 ? 'negative' : 'positive'}
            info="Le solde de trésorerie prévu dans 6 mois à partir du mois en cours. Utile pour anticiper les périodes creuses et les grosses échéances (TVA, URSSAF)."
          />
          <KpiCard
            label="Capacité de rémunération"
            value={eur(kpis.capaciteRemunerationMensuelle)}
            hint="par mois, rémunération nette"
            tone={kpis.capaciteRemunerationMensuelle < 0 ? 'negative' : 'neutral'}
            info="Ce que vous pouvez vous verser chaque mois sans faire descendre votre trésorerie de fin d’année sous votre matelas de sécurité. Ce qui vous est déjà versé est compté, et le supplément tient compte des charges sociales qu’il entraînerait."
            calcul={{
              formule: 'Capacité = (trésorerie fin d’année + rémunération déjà saisie − seuil minimal) ÷ 12',
              lignes: [
                { label: `Trésorerie prévue fin décembre${capRemu.apresFiscalite ? ' (après URSSAF, impôt, TVA)' : ''}`, valeur: eur(capRemu.soldeFinAnnee) },
                { label: '+ Rémunération déjà saisie sur l’année', valeur: eur(capRemu.remuDejaSaisie) },
                { label: `− Seuil minimal (${entrees.parametrage.moisSecuriteTresorerie} mois de charges)`, valeur: eur(capRemu.seuilMinimal) },
                { label: '= Enveloppe annuelle', valeur: eur(capRemu.enveloppe) },
                ...(capRemu.tauxCharges > 0
                  ? [{ label: `Supplément ÷ ${(1 + capRemu.tauxCharges).toLocaleString('fr-FR')} (charges sociales)`, valeur: eur(capRemu.remuConcreteAnnuelle) }]
                  : []),
                { label: '÷ 12 mois = Capacité mensuelle', valeur: eur(capRemu.mensuelle) },
              ],
            }}
          />
          <KpiCard
            label="Créances clients"
            value={eur(kpis.creancesClients)}
            hint="facturé non encaissé"
            tone="warning"
            info="L’argent déjà facturé mais pas encore encaissé. C’est votre argent, mais il est dehors : à relancer pour le rentrer en trésorerie."
          />
          <KpiCard
            label="Cash-flow généré"
            value={eur(kpis.cashflowGenere)}
            hint="capacité d’autofinancement, sur l’année"
            tone={kpis.cashflowGenere < 0 ? 'negative' : 'positive'}
            info="La capacité d’autofinancement de l’exercice : ce que l’activité dégage elle-même pour rembourser les emprunts, investir ou se verser des dividendes. Calcul : résultat net de l’année (réalisé et prévisions) plus les dotations aux amortissements, qui sont des charges sans sortie d’argent."
          />
          <KpiCard
            label="Mois de tréso d’avance"
            value={kpis.moisTresorerieAvance.toFixed(1)}
            hint={`objectif : 6 mois${kpis.moisTresorerieAvance >= 6 ? ' · atteint' : ''}`}
            tone={
              // Règle de Michaël (document du 19/11) : rouge < 2, orange 2 à 4, vert 4 à 6, bleu au-delà de 6.
              kpis.moisTresorerieAvance < 2
                ? 'negative'
                : kpis.moisTresorerieAvance < 4
                  ? 'warning'
                  : kpis.moisTresorerieAvance <= 6
                    ? 'positive'
                    : 'info'
            }
            info="Combien de mois de charges vous pourriez tenir avec la trésorerie actuelle, sans aucune rentrée d’argent. Objectif : 6 mois. Rouge : moins de 2 mois ; orange : de 2 à 4 ; vert : de 4 à 6 ; bleu : plus de 6."
          />
        </div>
      </div>


      {/* Cash réellement disponible (pilier 1) + alertes et objectifs atteints */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <CashDisponibleCard data={cashDisponible} />
        <div className="space-y-6">
          <Section title="Alertes prioritaires">
            <ListeAlertes alertes={alertes} />
          </Section>
          <Section title={`Objectifs atteints (${objectifsAtteints.length})`}>
            <ListeObjectifs objectifs={objectifsAtteints} />
          </Section>
        </div>
      </div>

      <Section title={vue === 'annee' ? 'Trésorerie et rentabilité sur 12 mois' : `Trésorerie et rentabilité de janvier à fin ${nomMoisRef}`}>
        <TresorerieRentabiliteChart
          data={chartData}
          moisRepere={vue === 'annee' ? undefined : MOIS_COURT[moisRef]}
          moisSansSaisie={moisSansSaisie.map((i) => MOIS_COURT[i])}
        />
        {moisSansSaisie.length > 0 && (
          <p className="mt-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs text-amber-800">
            Zone orange : aucune recette saisie en {moisSansSaisie.map((i) => MOIS[i].toLowerCase()).join(', ')}. Il manque peut-être une saisie de données (Rentabilité, « + » du chiffre d’affaires).
          </p>
        )}
      </Section>

      {/* Rappel des actions à mener */}
      <Section
        title="Vos actions prioritaires"
        action={
          <Link href="/plan-action" className="text-xs font-medium text-brand hover:underline">
            Voir le plan d’action
          </Link>
        }
      >
        {actionsPrioritaires.length === 0 ? (
          <p className="text-sm text-slate-700">
            Aucune action en attente. Les préconisations de l’analyse viendront alimenter cette liste.
          </p>
        ) : (
          <ul className="space-y-2">
            {actionsPrioritaires.map((a) => (
              <li
                key={a.id}
                className="flex items-start justify-between gap-3 rounded-xl border border-navy/[0.08] bg-white/60 px-3.5 py-3"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium text-navy">{a.action}</p>
                  <p className="mt-0.5 truncate text-xs text-slate-700">
                    {[a.responsable, a.echeance].filter(Boolean).join(' · ') || 'À planifier'}
                  </p>
                </div>
                <span
                  className={`flex-none rounded-full border px-2.5 py-1 text-[11px] font-semibold ${
                    STATUT_STYLE[a.statut] ?? STATUT_STYLE.a_faire
                  }`}
                >
                  {STATUT_LABEL[a.statut] ?? 'À faire'}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Section>


      {/* Où part l'argent + dépendance client */}
      {(topChargesFixes.length > 0 || topClients.length > 0) && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {topChargesFixes.length > 0 && (
            <Section title="Où part l’argent — top charges fixes">
              <ul className="space-y-3">
                {topChargesFixes.map((c) => (
                  <li key={c.compte}>
                    <div className="mb-1 flex items-baseline justify-between gap-3">
                      <span className="truncate text-sm text-navy">{c.libelle}</span>
                      <span className="tabular flex-none text-sm font-semibold text-navy">
                        {eur(c.montant)}
                        <span className="ml-1.5 text-xs font-normal text-slate-600">{pct(c.montant / caHt)} du CA</span>
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                      <div className="h-full rounded-full bg-brand/60" style={{ width: `${Math.round((c.montant / maxCharge) * 100)}%` }} />
                    </div>
                  </li>
                ))}
              </ul>
              <p className="mt-4 rounded-xl border border-navy/[0.08] bg-slate-50 px-3.5 py-2.5 text-xs leading-snug text-slate-600">
                {poidsChargesFixes > 0.3
                  ? `Vos charges fixes pèsent ${pct(poidsChargesFixes)} de votre chiffre d’affaires. C’est lourd : agir sur les premiers postes (${topChargesFixes[0]?.libelle}) est le levier le plus rapide pour retrouver de la marge.`
                  : `Vos charges fixes représentent ${pct(poidsChargesFixes)} du chiffre d’affaires, un niveau maîtrisé. Le premier poste à surveiller reste ${topChargesFixes[0]?.libelle}.`}
              </p>
            </Section>
          )}

          {topClients.length > 0 && (
            <Section title="Vos plus gros clients">
              <ul className="space-y-3">
                {topClients.map((cl) => {
                  const part = cl.caHt / caClients;
                  return (
                    <li key={cl.id}>
                      <div className="mb-1 flex items-baseline justify-between gap-3">
                        <span className="truncate text-sm text-navy">{cl.nom}</span>
                        <span className="tabular flex-none text-sm font-semibold text-navy">
                          {eur(cl.caHt)}
                          <span className="ml-1.5 text-xs font-normal text-slate-600">{pct(part)}</span>
                        </span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                        <div
                          className={`h-full rounded-full ${part >= 0.35 ? 'bg-amber-400/70' : 'bg-brand/60'}`}
                          style={{ width: `${Math.round(part * 100)}%` }}
                        />
                      </div>
                    </li>
                  );
                })}
              </ul>
              <p
                className={`mt-4 rounded-xl border px-3.5 py-2.5 text-xs leading-snug ${
                  risqueDependance
                    ? 'border-amber-200 bg-amber-50 text-amber-700'
                    : 'border-navy/[0.08] bg-slate-50 text-slate-600'
                }`}
              >
                {risqueDependance
                  ? `Dépendance à surveiller : ${topClients[0]?.nom} représente ${pct(partTopClient)} de votre chiffre d’affaires. Perdre ce client fragiliserait fortement votre trésorerie. Sécurisez la relation et développez d’autres comptes.`
                  : `Votre chiffre d’affaires est bien réparti entre vos clients. Le risque de dépendance à un seul compte est limité.`}
              </p>
            </Section>
          )}
        </div>
      )}
    </div>
  );
}
