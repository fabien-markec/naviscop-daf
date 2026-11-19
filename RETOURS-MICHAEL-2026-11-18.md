# Retours Michaël : DAF de poche (18/11/2026)

Source : vidéo de Michaël « Point naviscope 18/11/26 » (12 min 34 s), tournée sur le dossier **Zoé ORTHOLARY EI** (exercice 2026, réel à l'IR) en production (`srv1842768.hstgr.cloud`).
- Vidéo : `~/Downloads/Point naviscope 18-11-26.mp4` (https://vimeo.com/1247992217/a72975edf8)
- Transcription horodatée : `feuille-route/RETOURS-MICHAEL-2026-11-18-transcription.txt`
- Michaël parle d'un **document** où il avait écrit ses remarques et la formule de capacité de rémunération. Ce document n'est pas sur le disque : à récupérer.

Même circuit que la dernière fois : on traite en local (port 3100), puis on déploie en stable sur le VPS de Michaël.

Les chiffres cités viennent des captures de la vidéo (dossier Zoé, mois en cours = novembre).

## État au 18/11/2026
**Lot 1 fait** sur la branche `fix/retours-michael-nov-lot1` (pas encore déployé). Moteur : 58 tests au vert, dont 10 sur un dossier type Zoé. Vérifié dans le navigateur sur une copie de travail du dossier.
Pour que le dossier de Zoé tombe juste une fois déployé, deux gestes sont à faire dans l'app (par Michaël ou par nous, avec son accord) :
1. **Rentabilité → bouton « Supprimer ces saisies »** dans le bandeau orange : il retire les 7 saisies URSSAF manuelles. L'échéancier du paramétrage est alors repris automatiquement dans « Salaires et charges ».
2. **Saisies manuelles → catégorie « Rémunération du dirigeant »** sur les 9 lignes « Salaire Zoé ». L'alerte de rémunération disparaît alors (capacité ≈ 3 852 €/mois charges comprises, contre 3 625 € visés).

**Retours de Fabien du 18/11, faits sur la même branche :**
- **Choix du mois** commun au tableau de bord et à Rentabilité : « Je me situe à fin [mois] », toujours visible. Le tableau de bord se recalcule à la fin du mois choisi (trésorerie à 3 / 6 mois et cash disponible partent de ce mois).
- **Rentabilité cumulée** : CA, marge brute, EBE et résultat net de janvier à la fin du mois choisi, l'année en rappel. Colonne « À fin [mois] » dans le résultat détaillé.
- **Lignes « cumulé »** sous le CA, la marge brute, l'EBE et le résultat net.
- **Nouveau look du résultat détaillé** (relevé financier, plus de grille type Excel, tient en largeur).
- **Montants modifiables directement dans le tableau** (point 15 ci-dessous).
- **Module Investissements** (19/11, nouvelle page du menu) : libellé, nature (durée proposée), montant HT/TTC, TVA récupérable ou non, date d'achat, date de mise en service, durée ; emprunt intégré (montant, taux, durée, 1re échéance). L'app calcule le plan d'amortissement linéaire (prorata du 1er mois, convention 30/360), les dotations dans le résultat, l'achat TTC + le déblocage + les mensualités en trésorerie, les intérêts en charges financières, la TVA récupérable déduite de la TVA projetée. Les investissements apparaissent en lignes calculées dans le détail « Dotations aux amortissements » et « Charges financières » de Rentabilité. **Migration `0014_investissements.sql` à appliquer avant déploiement** (avec la 0013). Pas encore fait : dégressif, valeur résiduelle, cession, assurance emprunteur, différé.
- **Bloc « Objectifs atteints »** (19/11) sous les alertes du tableau de bord : pendant positif de chaque alerte (trésorerie au-dessus du matelas, échéances fiscales couvertes, marge, charges fixes, clientèle diversifiée, rémunération financée, CA et résultat de fin d'année), avec le chiffre et l'objectif ; liseré ambré « de justesse » quand c'est serré (ex. charges fixes de Zoé à 29,8 % pour un seuil de 30 %).
- **Cash réellement disponible enrichi** (19/11) : partie « Analyse » avec matelas de sécurité, mobilisable au-delà, autonomie sans rentrée, et des points datés : encaissements prévus d'ici décembre (ou alerte s'il n'y en a aucun), créances à relancer, impôt non saisi, régularisation URSSAF de l'an prochain (acomptes de l'échéancier comparés aux cotisations calculées sur le bénéfice).
- **Tableau de bord** (19/11) : tous les voyants affichés en haut, sans bloc « Voyants détaillés » à déplier ; graphique « Trésorerie et rentabilité » arrêté au mois choisi, mois sans aucune recette saisie en zone orange avec avertissement au survol (« il manque peut-être une saisie de données »).
- **Tranché par Fabien (19/11, comme demandé par Michaël)** : à l'IR, le compte de résultat reprend l'**échéancier des appels URSSAF** dans « Salaires et charges ». Le calcul sur le bénéfice cumulé ne sert plus qu'à **estimer la régularisation** (page Échéancier URSSAF, analyse du cash disponible), au taux réglable dans Paramétrage.
- **TVA par ligne** (19/11) : chaque produit et chaque charge saisis ont leur taux de TVA (0 ; 2,1 ; 5,5 ; 10 ; 20 %), proposé à la saisie d'après la catégorie, le libellé et l'assujettissement du dossier, avec la raison affichée (ex. assurance 0 %, loyer de locaux 0 % sauf option du bailleur, carburant 20 %, transport 10 %). Dossier non assujetti : charges au coût TTC (TVA non récupérable), pas de TVA sur les produits, investissements amortis TTC. **Règles à faire valider par Michaël.**
- **Délai de paiement libre** (19/11) : comptant, 30, 45, 60, 90 jours ou nombre de jours saisi à la main.
- **Exercices** (19/11) : un nouvel exercice ne crée plus de client ; le menu liste les clients, l'année se choisit dans le bloc « Exercice » ; le portefeuille montre une carte par client avec ses années.
- **Cash disponible : « Charges à venir »** (19/11, tableau de bord) : remplace « Charges fixes à venir ». Toutes les sorties prévues au plan de trésorerie des mois suivants (charges ponctuelles comprises, investissements, mensualités d'emprunt, opérations bancaires), hors rémunération du dirigeant qui garde sa ligne.
- **TVA à venir au taux de chaque ligne** (19/11, correctif) : une recette ou une charge saisie sans TVA ne génère plus de TVA à payer (avant, le taux du dossier s'appliquait à tout le CA et à tous les achats). Le taux du dossier ne sert plus qu'au réalisé importé.
- **Plan de trésorerie détaillé** (19/11) : remplace le tableau « Détail mensuel » de Plan de trésorerie, même présentation que le résultat détaillé de Rentabilité. Mois en colonnes, mois de référence en surbrillance, colonne « À fin {mois} ». Encaissements (réalisé, clients, emprunts débloqués, opérations bancaires) et décaissements (réalisé, chaque catégorie de charges, investissements et mensualités, opérations bancaires) : chaque ligne se déplie jusqu'à la saisie. Puis variation, solde de fin de mois (mois critique en rouge), prélèvements fiscaux projetés (URSSAF, impôt, TVA) et solde après fiscalité. Montants TTC.
- **Page « Échéancier URSSAF »** (19/11, menu sous Plan de trésorerie) : appels de l'année mois par mois avec date de prélèvement (le 5 ou le 20, réglable), statut prélevé / à venir, montants modifiables à l'IR ; cotisations estimées de l'exercice en regard, écart cumulé ; régularisation calculée (chez Zoé : +3 688 € à prévoir en 2027 au taux de 38 %).
- **Logo** : monogramme MB de Michaël à la place du carré « D ». **Mois de référence en surbrillance** (Rentabilité, trésorerie, graphiques).
- **Cotisations à l'IR calculées sur le bénéfice cumulé** (remplace l'échéancier dans le résultat, voir point 5) : cotisations d'un mois = cotisations sur le bénéfice cumulé à fin du mois − celles déjà comptées. Bénéfice = CA − charges, salaire de l'exploitant réintégré (non déductible à l'IR). Taux : le taux TNS du paramétrage (45 % de la rémunération nette, soit 31 % du bénéfice), maintenant modifiable à l'IR même avec un échéancier. L'échéancier URSSAF ne sert plus qu'à la trésorerie. Un mois en perte fait baisser les cotisations de l'année (reprise). Sous-ligne « dont cotisations sociales » sous « Salaires et charges ». Chez Zoé : 14 344 € de cotisations sur l'année (au lieu des 17 662 € de l'échéancier), résultat 11 876 €. **Taux modifiable (19/11)** directement en « % du bénéfice » : pastille bleue sur la ligne « Cotisations sociales » du détail des salaires, ou champ « Taux de cotisations sur le bénéfice » dans Paramétrage (le taux sur la rémunération en est déduit pour la capacité de rémunération). À faire valider par Michaël : ≈ 38 % pour Zoé d'après son échéancier réel, contre 31 % par défaut.

⚠️ **Après le geste 1, le chiffre principal de trésorerie monte fortement** (≈ 40 k€ fin novembre sur la copie de test). L'URSSAF n'est plus retirée que dans le « solde après fiscalité » du plan de trésorerie, comme pour tous les dossiers. Il faut donc trancher le **point 8** (afficher le solde après fiscalité en chiffre principal) avant de déployer, ou en même temps.

---

## Revue complète de l'outil (19/11/2026)

Relecture du moteur, de l'app et de l'import, puis passage des 14 pages sur 5 dossiers de test (IS, IR, micro, réalisé partiel, Zoé). Tout est corrigé sur la branche `fix/retours-michael-nov-lot1`, rien n'est déployé. Le point 8 ci-dessous est tranché comme proposé par Michaël (trésorerie après fiscalité en chiffre principal, solde avant échéances en dessous).

**Corrigé**
- **Sécurité (en ligne aujourd'hui) :** le lien d'invitation client permettait de prendre n'importe quel compte, DAF compris (il changeait le mot de passe d'un compte existant). Désormais : email imposé si l'invitation est nominative, mot de passe d'un compte existant jamais modifié, rôle DAF jamais rétrogradé. Le texte « Mot de passe oublié » ne promet plus la réinitialisation par lien. L'assistant refuse l'accès sans authentification serveur.
- **Paramétrage :** après un rechargement de la page, le formulaire affichait les valeurs par défaut et « Enregistrer » écrasait le profil fiscal (échéancier URSSAF, taux, régime). La date de clôture est enfin enregistrée ; les champs s'enregistrent à la sortie du champ.
- **Clôture :** une charge fixe ou une ligne saisie mois par mois démarrée avant le mois clôturé disparaissait entièrement à chaque avancée de clôture.
- **Trésorerie :** le cash disponible et les tuiles du tableau de bord gardaient l'URSSAF, l'impôt et la TVA déjà prélevés (Zoé fin novembre : 51 367 € et non 67 163 €). Même solde partout désormais.
- **IS :** le salaire du dirigeant ne sortait pas de la trésorerie et était compté deux fois s'il était aussi saisi ; la capacité de rémunération montait avec l'objectif saisi.
- **Fiscalité :** échéancier saisi décalé par la périodicité trimestrielle ; crédit de TVA non imputé dans la même déclaration trimestrielle ; fiscalité projetée avant le démarrage du dossier ; alertes calculées sur le mois du calendrier.
- **Exercice N+1 :** il repartait du solde initial de N au lieu de son solde de fin d'année, recopiait la date du solde, oubliait créances et investissements ; « Créer aussi l'exercice suivant » se trompait de dossier.
- **Mode connecté :** les dossiers de démo s'affichaient pendant le chargement (et restaient en cas d'erreur) ; au-delà de 1 000 lignes en base, des mois revenaient à 0 puis étaient écrasés ; les écritures refusées par la base passaient sans message.
- **Import FEC et balance :** balance avec solde bancaire posé au 1er janvier (flux comptés deux fois), TVA appliquée aux salaires, sous-totaux additionnés ; montants « 1.234,56 », dates illisibles, journaux d'à-nouveaux, virements internes, avoirs clients ; année du FEC enregistrée comme exercice ; FEC en ANSI.
- **Divers :** import CSV de Rentabilité coupé sur la virgule décimale, TVA reproposée au changement de catégorie, scénarios qui modifiaient le réalisé et les emprunts, investissements futurs affichés, assistant qui gardait la conversation d'un autre dossier.

**À trancher avec Michaël**
- [ ] TVA payée le mois suivant (M+1) et URSSAF micro aussi : aujourd'hui projetées le mois même.
- [ ] Import FEC : comptes 74 à 79 (subventions, produits financiers et exceptionnels, reprises) aujourd'hui comptés en CA, et 69 (IS) ignoré.
- [ ] Exercice décalé (juillet → juin) : réindexer les mois depuis le début d'exercice ? (aujourd'hui signalé seulement).
- [x] À l'IR, la rémunération de l'exploitant réduit le résultat affiché alors qu'elle n'est pas déductible : présentation voulue ? **Tranché (Fabien, 19/11) :** elle ne sort que du plan de trésorerie (IR et micro). Dans Rentabilité, ligne « Prélèvements de l'exploitant (hors résultat) » sous le résultat.
- [x] Seuil de rentabilité : il prend toutes les charges hors achats, l'alerte « charges fixes » seulement les charges fixes. Une seule définition ? **Tranché (Fabien, 19/11) :** une seule formule, la classique : charges fixes (toutes les charges hors achats) ÷ taux de marge. L'alerte « charges fixes » garde les charges marquées fixes (retour de Michaël, point 3).
- [ ] Cash disponible : compter le déblocage d'un emprunt à venir face à l'achat qu'il finance ?
- [ ] Charges fixes déclarées à part (ancienne saisie) : les intégrer au plan de trésorerie ?
- [x] Prestations de services : TVA exigible à l'encaissement plutôt qu'à la facturation ? **Tranché (Fabien, 19/11) :** à renseigner dans le profil du dossier (Paramétrage) : TVA sur les débits, sur les encaissements, ou exonéré.
- [ ] Sous-traitance (604) en coûts directs pour le taux de marque ?
- [ ] Zoé : avec une base appelée de 40 000 €, le taux de 38 % du bénéfice équivaut à 61 % de la base, ce qui paraît haut.
- [ ] Client invité : peut-il modifier les données (saisies, paramétrage) ? La base le permet aujourd'hui.
- [ ] Mot de passe oublié : envoi d'email (serveur SMTP à configurer) ou réinitialisation par le DAF ?

## Lot 1 : bugs de calcul (à corriger en premier, aucune décision à prendre)

### 1. Tableau de bord, vue « À aujourd'hui » : tout est faux [06:31 → 07:48, 09:15 → 09:35]
**Ce qu'on voit :** « Situation à fin **Décembre** (dernier mois réalisé) », trésorerie à fin décembre **12 561 €** (c'est le solde initial de janvier), résultat prévisionnel **−3 €**, courbe plate, alertes fausses (« vous gardez 0 % sur chaque euro facturé », échéance fiscale en octobre).
**Ce que Michaël attend :** la situation à fin **novembre** : trésorerie ≈ 26 748 € (ou 10 952 € après fiscalité), résultat ≈ 13 942 € (résultat cumulé à fin novembre).
**Cause :** `app/app/page.tsx:32` : la vue « À aujourd'hui » ne lit que `entreesReel` (import FEC/balance et grille de correction). Chez Zoé, tout est en saisies manuelles, donc le réalisé est vide. Aucun mois actif n'est trouvé et la page retombe sur décembre (`page.tsx:36`) avec le solde initial.
**Correction :** « À aujourd'hui » = plan complet (réalisé + saisies) arrêté à la **fin du mois en cours**. Les KPI, le graphique, les voyants de gestion et les alertes sont calculés sur ce même horizon.
**Fait.** La trésorerie et le résultat sont pris à fin novembre, avec « projection fin d'année : X € » en dessous. CA, marge et EBE sont cumulés à fin novembre. Le graphique repère le mois en cours. La vue « Personnalisé » s'ouvre sur le mois en cours.

### 2. « Trésorerie à 3 mois / 6 mois » comptées depuis janvier (trouvé en vérifiant le point 1)
Les 22 108 € « à 3 mois » sont le solde de fin **mars**, et les 32 545 € « à 6 mois » celui de fin **juin**. `finance-engine/src/kpi.ts:37` part toujours de janvier.
**Correction :** compter 3 et 6 mois à partir du mois en cours (fin février 2027 n'existe pas dans l'exercice : on borne à décembre et on l'indique).
**Fait.** Même chose pour le « cash à date » et les mois de trésorerie d'avance.

### 3. Alerte « charges fixes 82 % du CA » [07:49 → 08:20]
**Cause :** `finance-engine/src/pnl.ts:99` : « charges fixes » = **toutes** les charges hors achats, donc aussi la rémunération de Zoé (20 000 €), l'URSSAF (13 930 €) et les charges ponctuelles. 54 907 / 67 200 = 82 %.
**Correction (demande de Michaël) :** ne compter que les charges marquées **« fixe »** dans Rentabilité (et les postes fixes d'un FEC). Chez Zoé : environ 1 648 €/mois, soit ≈ 29 % du CA.
**Fait.** Si aucune charge n'est déclarée fixe, on garde l'ancienne estimation.
Le **seuil de rentabilité** (54 910 €) garde pour l'instant l'ancienne base. Si on n'y met que les charges fixes, il faut traiter les autres charges (rémunération, URSSAF, ponctuelles) comme variables : question pour Michaël (lot 2).

### 4. Alerte « ne dégage pas assez pour financer votre rémunération de 2 500 € » [08:21 → 08:45]
**Cause :** `finance-engine/src/alerts.ts:131` compare la CAF annuelle (12 290 €, calculée **après** les 20 000 € de salaires déjà versés à Zoé) à 2 500 × 12. La rémunération est donc comptée deux fois.
**Fait.** Nouvelle catégorie de saisie **« Rémunération du dirigeant »**. Ce qui est déjà versé au dirigeant (rémunération et cotisations reprises automatiquement) est réintégré avant de comparer avec le coût de la rémunération visée, charges comprises. Même calcul pour la carte « Capacité de rémunération » et pour la page du même nom. La formule fondée sur la trésorerie, voulue par Michaël, reste au point 9.

### 5. Charges sociales absentes de la rentabilité [01:40 → 03:00]
**Ce qu'on voit :** l'échéancier URSSAF est saisi dans Paramétrage (févr. 3 233, mai 3 233, juin 167, juil. 1 699, août → déc. 1 866). Il descend bien dans le plan de trésorerie, mais pas dans le compte de résultat. Du coup, l'URSSAF a été **ressaisie à la main** dans Rentabilité (lignes « URSSAF 02 » à « URSSAF 10 », en impôts et taxes).
**Cause :** `finance-engine/src/previsionnel.ts:115` (`appliquerCoutDirigeantIS`) n'injecte rémunération et charges sociales dans le résultat que pour un dossier **à l'IS**. À l'IR, rien n'est injecté.
**Fait.** À l'IR et en micro, l'URSSAF projetée par le paramétrage entre dans « Salaires et charges » (ligne « Charges sociales (URSSAF) · automatique » dans le détail). À l'IS, c'était déjà le cas. Garde-fou : tant qu'il reste des saisies manuelles qui ressemblent à de l'URSSAF, l'échéancier n'est **pas** repris (on n'ajoute pas un deuxième double compte). Un bandeau orange s'affiche (tableau de bord et Rentabilité), avec un bouton pour supprimer ces saisies. Plus de TVA sur les salaires, rémunérations, cotisations et impôts, même si 20 % a été saisi.

> ⚠️ **Effet de bord trouvé sur le dossier de Zoé (à signaler à Michaël) :**
> - L'URSSAF est aujourd'hui comptée **deux fois** dans la trésorerie : une fois via les saisies manuelles (dans les décaissements), une seconde fois via l'échéancier (colonne « prélèvements fiscaux »). Le « solde après fiscalité » de fin d'année (**7 328 €**) est donc trop bas.
> - Les saisies URSSAF manuelles ont été faites avec **TVA 20 %** (valeur par défaut du formulaire). Octobre : 5 099 € d'URSSAF sortent à 6 118 € dans le plan. L'URSSAF n'a pas de TVA.
> - Une fois le point 5 corrigé, il faudra **supprimer les saisies URSSAF manuelles** du dossier. C'est une action sur les données du client : à faire par Michaël, ou par nous avec son accord.

---

## Lot 2 : calculs à revoir avec Michaël (décision à prendre)

### 6. EI à l'IR : faire apparaître le bénéfice qui sera déclaré [02:43 → 02:58]
Michaël : « quand on est à l'IR, peut-être ici avant le résultat, le [bénéfice] de fin d'année qui sera déclaré ».
À l'IR, ce que Zoé se verse (« Salaire Zoé », 2 500 €/mois) est un **prélèvement de l'exploitant**, pas une charge déductible. Ses cotisations sociales obligatoires, elles, le sont.
**Proposition :** pour un dossier à l'IR, une ligne « Bénéfice imposable (avant rémunération de l'exploitant) » au-dessus du résultat net, égale au résultat + la rémunération de l'exploitant.
**Décision :** valider le libellé et le calcul avec Michaël (c'est lui l'expert du chiffre).

### 7. Rentabilité : cartes en cumul à fin du mois en cours [00:23 → 01:38]
**Ce qu'on voit :** l'EBE affiché (13 000 €) est le **total annuel projeté**. Or Zoé saisit son CA au réel, mois après mois : il n'y a pas de CA prévu en octobre, novembre et décembre, alors que les charges prévues y sont. L'EBE de fin d'année est donc tiré vers le bas.
**Demande :** afficher EBE, résultat net et marge brute **cumulés à fin du mois en cours** (fin novembre). Chez Zoé : EBE 14 612 €, résultat 13 942 €.
**Proposition :** la carte montre le cumul à fin novembre, avec en petit « projection fin d'année : X € ». Code : `app/app/rentabilite/page.tsx:173-176`.
**Fait (18/11).** CA, marge brute, EBE et résultat net cumulés à fin du mois choisi (sélecteur « Je me situe à fin [mois] »), l'année en rappel ; lignes « cumulé » dans le résultat détaillé.

### 8. Tableau de bord : trésorerie avant ou après fiscalité ? [07:05 → 07:26]
Michaël propose d'afficher plutôt le **solde après fiscalité**, « qui permettrait de voir l'argent réellement sur le compte ».
**Proposition :** chiffre principal = solde après fiscalité, avec en dessous « 26 748 € en banque avant échéances ». À trancher, et le chiffre ne sera juste qu'une fois le point 5 corrigé.

### 9. Capacité de rémunération : nouvelle formule [09:38 → 11:31]
**Aujourd'hui :** CAF annuelle ÷ 12 = 1 024 €/mois (`finance-engine/src/kpi.ts:66` et `remuneration.ts:65`).
**Formule de Michaël :**
`capacité annuelle = solde de trésorerie prévisionnel à fin d'année + rémunération de l'entrepreneur déjà saisie − solde minimal de trésorerie (mois de sécurité du paramétrage × décaissement mensuel moyen du plan)`
Il faut aussi que la hausse des **charges sociales** soit calculée automatiquement quand on augmente la rémunération : on divise le supplément par (1 + taux de charges sociales).
**Exemple chiffré sur Zoé (2 mois de sécurité, décaissement moyen 4 937 €) :**
- avec le solde **avant** fiscalité : 24 990 + 20 000 − 9 874 = 35 116 €/an, soit ≈ 2 926 €/mois ;
- avec le solde **après** fiscalité : 7 328 + 20 000 − 9 874 = 17 454 €/an, soit ≈ 1 455 €/mois (et plus une fois le double compte URSSAF retiré).

**Décisions :**
- solde avant ou après fiscalité ;
- diviser par 12 ou par le nombre de mois restants ;
- récupérer le document de Michaël pour caler la formule exacte.

**Fait (19/11), d'après son document « Point naviscope ».** Capacité = (trésorerie prévue fin décembre + rémunération déjà saisie − seuil minimal) ÷ 12. Choix faits faute de précision dans le document, **à faire valider par Michaël** : trésorerie prise **après** URSSAF, impôt et TVA ; seuil minimal = mois de sécurité du paramétrage × décaissement mensuel moyen ; division par 12 ; charges sociales du supplément : celles du dirigeant à l'IS, **aucune à l'IR et en micro** (les cotisations y portent sur le bénéfice ou le CA, pas sur les prélèvements). Détail du calcul affiché au tableau de bord (au clic) et sur la page Capacité de rémunération ; l'alerte et l'objectif atteint suivent ce calcul.

**À ajouter dans l'outil :** une catégorie **« Rémunération du dirigeant »** dans la saisie. Aujourd'hui « Salaire Zoé » est un salaire comme un autre, donc l'outil ne peut pas savoir ce qui revient à l'entrepreneur.

---

## Lot 3 : affichage (rapide, sans risque)

### 10. Surligner le mois en cours [04:51 → 05:10 et 06:15 → 06:30]
Colonne de novembre en vert pâle dans **Résultat détaillé** (Rentabilité) et dans le **Détail mensuel** du plan de trésorerie.
**Fait (19/11), en bleu** (couleur de l'app) : colonne du mois dans le résultat détaillé, ligne du mois dans le plan de trésorerie (pastille « en cours »), bande sur les graphiques.

### 11. Mois de tréso d'avance : rappeler l'objectif [11:35 → 11:45]
Sous « 5.1 », afficher « objectif : 2 mois (paramétrage) » et colorer selon l'atteinte. Code : `app/app/page.tsx:312-318`.
**Fait (19/11), corrigé selon le document de Michaël** : « objectif : 6 mois » ; rouge sous 2 mois, orange de 2 à 4, vert de 4 à 6, bleu au-delà de 6.

### 12. Seuil de rentabilité : finir la phrase [11:46 → 11:55]
« CA à atteindre » devient « CA à atteindre pour être rentable ». Code : `app/app/page.tsx:249`.
**Fait (19/11).**

### 13. Nouvelle alerte : CA de fin d'année par rapport à l'objectif [08:59 → 09:12]
Le CA projeté atteint 79,1 % de l'objectif (voyant de gestion), mais aucune alerte ne le dit. On ajoute une alerte orange quand le CA projeté est sous l'objectif.
**Fait (19/11).** Alerte orange « Le chiffre d'affaires prévu à fin d'année (X €) n'atteint que N % de votre objectif de Y € : il manque Z €. » (chez Zoé : 79 %, il manque 17 800 €).

---

## Lot 4 : refonte de la saisie (Rentabilité)

### 14. Charges fixes : 12 cases modifiables mois par mois [03:04 → 04:46]
**Ce qu'on voit :** « Assurance prévoyance · fixe · dès Jan · 70 €/mois » tient sur une seule ligne. Si le contrat augmente en novembre, il faut aujourd'hui modifier la saisie en bas et recréer une ligne.
**Demande :** dans le détail du résultat, chaque charge fixe a ses **12 cases pré-remplies** (70 €), modifiables directement.
**Technique :** ajouter un montant par mois (optionnel) à chaque saisie, qui remplace le montant de base sur ce mois. Code : `finance-engine/src/previsionnel.ts:84` et `app/app/rentabilite/page.tsx:236-239`.
**Idée de Michaël, pour plus tard :** un petit « + » dans le tableau pour ajouter une charge directement dans le plan, plutôt que par le formulaire du bas.
**Fait (19/11).** En dépliant une catégorie, chaque saisie a sa ligne sur les 12 mois, alignée sur les colonnes du tableau, montant pré-rempli (12 € chaque mois pour une charge fixe, le seul mois concerné pour une ponctuelle). Chaque case se modifie pour ce mois seulement (affichée en bleu) ; revenir au montant de base efface la modification. Résultat et trésorerie suivent (TVA et délai de paiement compris). Les cotisations sociales automatiques et les corrections du tableau sont aussi détaillées mois par mois. **Avant de déployer : appliquer la migration `supabase/migrations/0013_montants_mois.sql`** (nouvelle colonne `montants_mois` sur `previsionnels`).
**Idée du « + » faite aussi (19/11, demande de Fabien).** Chaque catégorie dépliée (CA compris) a un bouton « + Ajouter un produit / une charge » : une ligne vide se crée, le curseur est dans le libellé, puis Tab passe de mois en mois pour saisir les montants. Le libellé se modifie en place, la corbeille (au survol) supprime la ligne. Nouvelle catégorie de saisie « Charges exceptionnelles ». TVA par défaut : 20 % si le dossier est assujetti, 0 sinon (et toujours 0 pour salaires, cotisations, impôts).

### 15. Fusionner « Corriger le compte de résultat mois par mois » dans le tableau [05:10 → 05:52]
Michaël a masqué cette grille. Il demande si on peut l'intégrer au tableau « Résultat détaillé », ligne par ligne, pour éviter de multiplier les blocs (« il faut voir avec l'IA si ça paraît pertinent »).
**Avis :** oui. Avec le point 14, chaque cellule du tableau devient modifiable, et la grille par catégorie fait doublon.
**Décision :** valider avant de la supprimer.
**Fait (validé par Fabien le 18/11).** Chaque montant du CA et des charges se modifie en cliquant dessus (Entrée ou Tab valide, Échap annule). L'écart avec le montant affiché est enregistré comme correction du réalisé du mois, comme le faisait la grille, qui est retirée. Les corrections apparaissent dans le détail de la ligne (« Corrections saisies dans le tableau · Aoû +396 € »). Elles changent le résultat, pas la trésorerie (comme avant). Reste du point 14 : les 12 cases par charge fixe dans le détail.

### 16. Saisies manuelles : séparer charges et produits [05:55 → 06:10]
Deux listes (ou deux onglets) : **Charges** d'un côté, **Produits** de l'autre. Code : `app/app/rentabilite/page.tsx:426`.
**Fait (19/11), puis ajusté au document de Michaël** : deux colonnes côte à côte, « Mes produits saisis » et « Mes charges saisies », repliées par défaut (menu déroulant au clic) ; les charges classées en « Charges fixes », « Charges ponctuelles » et « Saisies mois par mois », avec le total annuel de chaque groupe. Version précédente : deux tableaux dans Rentabilité : « Produits saisis » (libellé, montant, facturé, encaissé, statut signé/prévu) et « Charges saisies » (libellé, montant, mois, catégorie, fixe/ponctuelle, délai de paiement), tout modifiable dans la ligne. Mention « ajusté certains mois » quand une saisie a été modifiée mois par mois.

---

## Lot 5 : import

### 17. Importer une balance en PDF [11:59 → 12:22]
Beaucoup de comptables envoient la balance en PDF. Aujourd'hui l'import n'accepte que `.txt`, `.csv` et `.tsv` (`app/app/import/page.tsx:168`).
**Technique :** lire le texte du PDF dans le navigateur, puis reconnaître les lignes compte / libellé / débit / crédit. La mise en page change d'un logiciel à l'autre (Pennylane, EBP, Sage…).
**Il faut :** 2 ou 3 **balances PDF réelles** de Michaël pour caler la lecture.

---

## Ordre proposé
1. **Lot 1** (bugs 1 à 5) : aucune décision bloquante, c'est là que Michaël voit des chiffres faux.
2. **Lot 3** (affichage) : rapide.
3. **Lot 2** : dès que Michaël a tranché les décisions des points 6 à 9.
4. **Lot 4** : la plus grosse refonte (modèle de données des saisies).
5. **Lot 5** : dès réception des PDF.

## À demander à Michaël
- [ ] Son document (formule de capacité de rémunération).
- [ ] Capacité de rémunération : solde avant ou après fiscalité, ÷ 12 ou mois restants.
- [ ] Ligne « bénéfice imposable » pour les EI à l'IR (libellé, calcul).
- [ ] Tableau de bord : trésorerie après fiscalité en chiffre principal ?
- [ ] Feu vert pour fusionner la grille de correction dans le tableau.
- [ ] 2 ou 3 balances PDF.
- [ ] Dossier Zoé : suppression des saisies URSSAF manuelles (double compte, TVA 20 % à tort).
