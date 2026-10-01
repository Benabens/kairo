# Audit UX de l'app : épure (28/09/2026)

Brief : Ben via Cowork, 28/09. Il a dit : « on enlève tous les petits trucs, on la clean, on l'épure […] je veux pouvoir remplir moi aussi / recorriger en double-cliquant ».
Principe appliqué : **l'écran montre ce que Ben doit savoir ou faire maintenant ; le reste est à un clic ou disparaît.**
Grille : jargon interne, ids, métadonnées de debug, textes en double, badges redondants, densité, hiérarchie, action principale
(ui-ux-pro-max §1-§8 : *primary-action*, *progressive-disclosure*, *error-placement*, *error-summary*, *truncation-strategy*, *color-not-only* ;
impeccable *distill* ; ux-copy : « ce qui s'est passé + comment corriger »).

Captures AVANT (1440 et 390, headless, vraies données) : `docs/captures-epure/avant/`. APRÈS : `docs/captures-epure/apres/`.

Gravité : **P0** = faux ou trompeur · **P1** = bruit qui gêne la tâche · **P2** = finition.
Colonne « Suite » : **corrigé** (passe de correction) · **→ labo** (vrai arbitrage, tranché par Ben dans le labo) · **signalé** (hors périmètre).

## 1. Fiche : en-tête, colonne méta, actions

| # | Problème | Grav. | Suite |
|---|---|---|---|
| F1 | « e33012f0 / Jane Street / Stages » : l'id interne en tête de fiche | P1 | corrigé : « Jane Street · Stages » |
| F2 | Pied « [ ] déplacer · Échap fermer » affiché en permanence | P1 | corrigé : retiré ; les raccourcis restent actifs et sont listés dans l'aide « ? » (section Fiche) ; le bouton Fermer porte « Fermer (Échap) » en infobulle |
| F3 | Actions en doublon : « Passer en Candidaté → », « Archiver », « J'ai postulé » (Parcours), « Reprendre », « Lier « X » à une organisation » | P0 | corrigé : **une** action principale déduite de l'étape (timeline #61), une secondaire au plus, le reste dans le menu « Plus » (Archiver, J'ai postulé ailleurs, Lier à une organisation, Abandonner le dossier) ; « Passer en X » disparaît (le Pipeline se déduit de l'étape, le glisser-déposer et `[` `]` restent) |
| F4 | Placement de l'action principale (colonne méta, barre collante, en-tête) | — | → labo |
| F5 | « Statut : Wishlist » dans la méta **et** « Wishlist » / « Dossier validé » dans Parcours : deux vocabulaires pour la même chose | P1 | corrigé : une seule ligne « Étape », au libellé de la timeline |
| F6 | « Rémunération — », « Espace Stages » (déjà dans l'en-tête), « Source » : lignes vides ou répétées | P2 | corrigé : une ligne vide ne s'affiche pas ; « Espace » retiré (en-tête) |
| F7 | Section « Activité » d'un signal non suivi = événements inventés (« Fiche consultée maintenant », « Score 94 — raison générée », « Signal détecté ») | P1 | corrigé : retirée (la source est dans la méta, la raison dans « Pourquoi ce score ») |
| F8 | « Activité » d'une candidature suivie doublonne « Parcours » (« Ajouté à la Wishlist — Suivi depuis le pipeline. Les prochains events s'afficheront ici. », « Dossier validé (hash 319e57…) ») | P1 | corrigé : repliée en « Journal (N) » sous Parcours, fermée par défaut ; le hash n'est plus écrit dans le journal |
| F9 | « Lier « Jane Street » à une organisation » collé contre le titre du dossier (classe `m-sec` au lieu de `m-sect` : pas de marge) | P2 | corrigé : l'action passe dans le menu « Plus » ; bloc « Ton réseau ici » seulement quand il y a des contacts |
| F10 | Signal Greenhouse non suivi : paragraphe « Annonce Greenhouse : Kairo peut préparer le dossier (profil local + banque de réponses)… » + bouton | P1 | corrigé : « Préparer la candidature » devient l'action secondaire, sans paragraphe |

## 2. Fiche : dossier de candidature

| # | Problème | Grav. | Suite |
|---|---|---|---|
| D1 | Sous **chaque** champ : « profile:identity.first_name · confiance high » | P0 | corrigé : plus aucune clé ; une confiance basse **avec** valeur devient « À vérifier » sur le champ (texte, pas couleur seule) |
| D2 | « Captures : e6515539-20260926-092230-before.png, … » (6 noms de fichiers) | P1 | corrigé : une ligne « Dernier essai à blanc : 27 sept. » ; les captures restent dans `apply/captures/` (fichiers locaux, qu'une page web ne peut pas ouvrir) |
| D3 | Bloc rouge brut du dry-run (exceptions Playwright, texte tronqué à 500 caractères) | P0 | corrigé : **statut par champ** posé sur le champ (« Pas dans la liste du formulaire, choisis », « Introuvable sur la page », « Réponse absente de ton profil local ») + **une ligne** en tête (« 3 champs à régler avant l'envoi ») ; l'exécuteur écrit un rapport structuré (`dossier.runner`), les exceptions restent dans les journaux |
| D4 | « Profil local à compléter : links.website, education.gpa, documents.cv_tech, work_authorization.CH… » : clés techniques ET périmé (work_authorization rempli depuis af784b7) | P0 | corrigé : ligne retirée ; seul ce qui bloque CE formulaire apparaît, sur le champ concerné ; bug de fond → § 7 |
| D5 | « Software Engineer · London… · 34 champs, 12 vide(s) dont 2 requis à remplir par toi. » | P1 | corrigé : le résumé d'une ligne ci-dessus ; les 10 champs facultatifs vides sont repliés (« 10 champs facultatifs laissés vides ») |
| D6 | Badge « Validé — prêt pour l'exécuteur local » alors que l'essai a échoué sur plusieurs champs | P0 | corrigé : statut calculé sur la réalité : validé + essai en échec = **« À corriger »** ; le Parcours et la carte Pipeline disent la même chose |
| D7 | Statuts techniques (« En file — à préparer (apply_plan.py) », « Brouillon — des champs requis manquent ») | P1 | corrigé : En préparation · À compléter · À valider · Validé · À corriger · Envoi en cours · Envoyée |
| D8 | Aucune édition des champs préremplis (seuls textes libres et attestations) | P0 | corrigé : **édition en place** (double-clic, Entrée ou F2 au clavier, crayon au survol / focus, toujours visible au tactile) ; listes = vrai sélecteur avec recherche, options du formulaire ; valeur de Ben marquée « modifié par toi » et jamais écrasée par une replanification ; toute modification repasse le dossier en « À valider » |
| D9 | Style d'édition inline (crayon au survol / champ toujours éditable / double-clic seul) | — | → labo |
| D10 | Disposition du dossier (à régler d'abord / ordre du formulaire / groupé par section) | — | → labo |
| D11 | Signalement « à vérifier » (texte / point / rien) | — | → labo |
| D12 | Champs sensibles : « rempli depuis le profil local (droit au travail) » + « sensible — depuis le profil local à l'envoi » + « profile:(local) · confiance high » | P1 | corrigé : une ligne « Rempli à l'envoi depuis ton profil local », non éditable ; si ton profil n'a pas de réponse : « Pas de réponse dans ton profil local : à ajouter dans apply/profile.yaml ». Aucune valeur sensible affichée ni stockée (règle verrouillée) |
| D13 | Chaque champ dans sa propre boîte bordée (34 boîtes) | P1 | corrigé : rangées plates séparées par un filet, la boîte n'existe qu'en édition |
| D14 | `lib/data.ts` réécrivait le dossier sans les clés inconnues (`role`, `wanted`) : après une validation depuis l'app, l'exécuteur perdait le rôle des champs des formulaires personnalisés | P0 | corrigé : les clés inconnues sont conservées (test d'aller-retour) |

## 3. Fiche : Parcours et notes

| # | Problème | Grav. | Suite |
|---|---|---|---|
| P1 | « Prochaine action : Lancer l'exécuteur (dry-run puis envoi) · 28 sept. [Reprendre] » : jargon, et « Reprendre » ne fait rien dans la fiche déjà ouverte | P1 | corrigé : « Prochaine action : Lancer l'essai à blanc sur ton Mac » ; plus de Reprendre dans la fiche |
| P2 | Rangée de 9 boutons d'étape après l'envoi / « J'ai postulé » en double avec l'action principale | P1 | corrigé : un seul « Ajouter une étape », qui déplie les choix |
| P3 | Libellé « Intervention nécessaire » + extrait brut d'`apply_error` dans la prochaine action | P0 | corrigé : « À corriger », prochaine action « 3 champs à régler » |

## 4. Pipeline

| # | Problème | Grav. | Suite |
|---|---|---|---|
| K1 | Prochaine action en rouge sur 3-4 lignes (« Lancer l'exécuteur (dry-run puis envoi) ») + « Reprendre » | P1 | corrigé : **une** ligne (ellipse + infobulle), la couleur ne tient que sur le point ; la carte entière reprend là où il faut |
| K2 | Étape « Wishlist » répétée sous le titre dans la colonne Wishlist | P2 | corrigé : l'étape ne s'affiche que si elle dit autre chose que la colonne |
| K3 | Lieu rogné « Lond… » | P1 | corrigé : la société ne se rogne plus jamais la première, le lieu prend la place restante (« London » tient à 1440 px ; infobulle = lieu complet) ; `Chicago; …` → « Chicago » |
| K4 | Pastilles « 19 j » et « 87 » sans libellé | P1 | corrigé : « 19 j sans action » en texte (plus de badge bordé ; « depuis 3 j » sous 7 j), score avec infobulle « Score de pertinence : 87 sur 100 » ; même règle d'urgence qu'Aujourd'hui (en retard = rouge, aujourd'hui = ambre) |
| K5 | Densité de la carte (2, 3 ou 4 lignes) | — | → labo |
| K6 | En-tête « glisse les cartes — ou [ ] sur la carte active » en permanence | P2 | corrigé : dans l'aide « ? » |
| K7 | « passés sous l'horizon — repliés pour garder la vue nette » (bandeau des archivés) | P2 | corrigé : retiré, le titre « Refusés & ghostés » suffit |

## 5. Aujourd'hui

| # | Problème | Grav. | Suite |
|---|---|---|---|
| A1 | « 1 actions » | P2 | corrigé : accords |
| A2 | « Échéances 64 · 64 dates limites de candidature · 0 événement » (compteur en double) | P1 | corrigé : la note ne s'affiche que s'il y a des événements |
| A3 | « date limite de candidature » et « Stage » répétés sur chaque rangée, « À trier » sur les signaux non suivis | P1 | corrigé : la rangée ne dit que ce qui la distingue (événement, étape d'une candidature suivie, type hors de l'espace) |
| A4 | « 0 j » en gros | P2 | corrigé : « auj. », « demain », « 3 j » |
| A5 | « Ce qui t'attend · prochaine action par candidature » + bouton « Reprendre » qui doublonne le clic sur la rangée + « Dossier valic » rogné | P1 | corrigé : note retirée, la rangée entière reprend ; seul un lien externe (OA, entretien) garde son bouton « Ouvrir » |
| A6 | Bloc Réseau vide (« 0 rappels » + « Aucun rappel cette semaine — ton réseau est à jour. ») | P1 | corrigé : le bloc ne s'affiche que s'il a quelque chose à dire (fichier de la session Réseau : changement minimal, signalé) |
| A7 | « À trier · Stages · les mêmes que l'Inbox » | P2 | corrigé : note retirée, « Ouvrir l'Inbox » reste |

## 6. Inbox, Réglages, shell

| # | Problème | Grav. | Suite |
|---|---|---|---|
| I1 | « triés par score » répète le contrôle « Tri Score » | P2 | corrigé : retiré |
| I2 | « 8 552 affichés » répète le total du chapeau quand aucun filtre n'est actif | P2 | corrigé : le compteur n'apparaît qu'avec un filtre |
| R1 | Paragraphe d'introduction des Réglages qui réexplique les badges d'effet que chaque champ porte déjà | P1 | corrigé : retiré (badge + infobulle, décision #31 conservée) |
| R2 | Aides de champ de 3-4 lignes | P2 | corrigé : une phrase chacune |
| R3 | « Localisations exclues : Aucune — liste vide » (lecture seule, pilotée par le YAML) | — | → labo (le garder ou le retirer : c'était une demande de #31) |
| S1 | Aide « ? » : les raccourcis de la fiche n'y étaient pas | P2 | corrigé |

## 7. Bugs de fond (mp-diagnosing-bugs)

| # | Bug | Cause prouvée | Correctif |
|---|---|---|---|
| B1 | Dossier Jane Street non replanifié : « Profil local à compléter : work_authorization.* » alors que le profil est rempli depuis af784b7 | Le dossier est un instantané du 26/09 ; rien ne le recalcule quand `apply/profile.yaml` change | Empreinte du profil dans le dossier (`profile_fingerprint`, clés publiques + **présence** des réponses sensibles, jamais leur valeur) ; `apply_plan.py --refresh` replanifie les dossiers périmés en gardant les valeurs de Ben et ses attestations, et repasse en « À valider » si le contenu change ; lancé par le rattrapage de nuit ; l'exécuteur refuse un dossier périmé |
| B2 | Listes « maison » : « aucune option ne correspond à 'EPFL — Swiss Federal Institute of Technology in Lausanne' » | La liste (2 958 écoles, préchargées) contient « Ecole Polytechnique Fédérale de Lausanne » ; l'exécuteur cherchait des sous-chaînes (« EPFL ») dans la recherche du widget | Correspondance sur la liste complète : normalisation (accents, casse, ponctuation, mots vides), alias du profil (`education.school_aliases`), égalité exacte puis ensemble de mots, **jamais de sous-chaîne** (« Ecole Polytechnique » ≠ EPFL). Pas de correspondance → rien n'est choisi, les options du formulaire sont remontées au champ pour que Ben choisisse dans l'app |
| B3 | « Candidate: college/university : Locator.click: Timeout 30000ms exceeded » | Deux champs du dossier visent la même liste `#college` ; après l'échec du premier, Échap ne referme PAS la liste (classe `open searching`), la `preview-box` reste masquée et le 2e clic attend 30 s. La bannière cookies (refusée) et le bloc école masqué tant que « étudiant = Oui » ne sont pas en cause dans ce run | Une liste déjà remplie n'est pas re-saisie ; fermeture par clic hors de la liste (vérifiée) ; bannière cookies refusée avant toute saisie (« Reject All », la plus restrictive), vérifiée |
| B4 | Offre Jane Street « Software Engineer » (London) rangée en Stages alors que Greenhouse la dit « Full-Time: Experienced » | Classement de l'offre au scan | signalé (hors périmètre de l'épure) |

Vérification : essai à blanc Jane Street en **headless** (`apply_runner.py --headless`, jamais `--send`), capture après.

## 8. Décisions verrouillées respectées

Réponses sensibles jamais en base ni affichées (seulement « Rempli à l'envoi depuis ton profil local », ou l'absence de réponse) — **règle remplacée le 01/10 par une décision de Ben pour les questions fermées, voir § 11** · attestations jamais cochées automatiquement ·
rien n'est envoyé sans validation explicite de CETTE candidature · dry-run par défaut · CAPTCHA = stop · score jamais baissé pour une compétence manquante ·
visa jamais hors cible · barre colorée des cartes kanban conservée (S4, choix de Ben, en conflit avec l'interdit « side-stripe » d'impeccable : la décision de Ben gagne).

## 9. Vérifications et critique finale (design-critique sur les captures APRÈS)

- Tests : app 73/73 (dont `dossier.test.mts`, 10 nouveaux), scraper 289 (dont `test_apply_epure.py`, 13 nouveaux, avec une réplique HTML des listes « maison » de Jane Street) ; `tsc`, `eslint`, `ruff` propres.
- E2E headless (écritures bloquées, rien en base) : la carte reprend sur le premier champ à régler ; « À corriger » + « 4 champs à régler avant l'envoi » ; aucune clé technique à l'écran ;
  double-clic → édition, Échap annule sans fermer la fiche ; Entrée au clavier ouvre puis enregistre, « modifié par toi », le dossier repasse « À compléter » ;
  Oui/Non en un clic (4 → 3) ; recherche dans les 52 options relevées sur la page, ↓ + Entrée (3 → 2) ; sensible non éditable ; menu Plus ; 390 px tactile :
  crayon 44 × 44 visible, un tap ouvre l'édition, aucun débordement.
- Essai à blanc Jane Street en headless (`apply_runner.py --headless`, jamais `--send`) : EPFL sélectionnée (« Ecole Polytechnique Fédérale de Lausanne »),
  le 2e champ école n'est plus ressaisi, 0 écart, « Communication Systems » absente de la liste → 52 options remontées à la fiche, visa sans réponse → signalé ; capture `apply/captures/` (locale, jamais commitée).

Critique (première impression → hiérarchie → cohérence → accessibilité), et suites données :

| Constat | Gravité | Suite |
|---|---|---|
| L'œil va d'abord au titre, puis au statut « À corriger » et au bloc « à régler » : c'est le bon ordre | — | gardé |
| Couleur d'urgence de la carte (rouge) ≠ Aujourd'hui (ambre) pour une action du jour | modérée | corrigé (même règle partout) |
| « Pas de réponse dans ton profil local » : l'endroit où l'ajouter n'était qu'en infobulle (invisible au doigt) | modérée | corrigé : « (apply/profile.yaml) » visible, le chemin exact reste en infobulle |
| Carte : société et lieu rognés ensemble | modérée | corrigé (société prioritaire) |
| Texte libre affiché avec les retours à la ligne du brouillon | mineure | corrigé (paragraphes seulement) |
| Guillemets français orphelins en fin de ligne | mineure | corrigé (espaces insécables) |
| Contraste : libellés `ink-3` sur panneau, statut ambre sur le bloc teinté ≥ 4.5:1 ; cibles tactiles 44 px (crayon, puces, options) | — | conforme |

## 10. Arbitrages du labo (export de Ben, 01/10/2026)

Labo : `~/Projects/_labo/kairo-app/lab/epure.html` (8 décisions). Trois options retenues, cinq « garder l'actuel ».
Captures avant / après (fiche Jane Street, headless, e-mails et téléphone masqués) : `docs/captures-epure/labo/`.

| # | Décision | Choix de Ben | Suite |
|---|---|---|---|
| 1 | Repère de l'édition en place | **B · Allure de champ** | appliqué |
| 2 | Disposition du dossier | **C · Groupé par section** | appliqué |
| 3 | Les petites notes sous les réponses | garder l'actuel | inchangé |
| 4 | Densité de la carte Pipeline | garder l'actuel | inchangé |
| 5 | En-tête de la fiche | **C · Rien à gauche** | appliqué |
| 6 | Où vit l'action principale | garder l'actuel | inchangé |
| 7 | Réglages : « Localisations exclues » | garder l'actuel | inchangé |
| 8 | Réglages : badges d'effet en capitales | garder l'actuel | inchangé |

Ce qui a été codé (pas le CSS d'injection du labo : tokens et composants existants) :

- **1 · Allure de champ** (`modal/inline-field.tsx`, `.df-value.editable`) : une réponse modifiable a le cadre d'un champ (`--line`, `--bg-card`, `--r-2`,
  le vocabulaire de `.field-in`) ; une réponse non modifiable (fichier, sensible) reste du texte nu. Même boîte que l'éditeur : l'ouvrir ne déplace
  ni le cadre ni le texte (mesuré : 0 px). Le crayon vit dans le cadre, à droite (survol et focus ; toujours visible au doigt, 44 × 44).
  Conséquence d'accessibilité : ce qui ressemble à un champ s'ouvre **au clic** (plus seulement au double-clic) et à **Espace** en plus d'Entrée / F2
  (`role="button"`) ; le double-clic demandé par Ben le 28/09 marche toujours (vérifié) ; un glisser pour copier la réponse n'ouvre pas l'éditeur ; un clic dehors sans changement n'écrit rien (vérifié : 0 requête).
- **2 · Groupé par section** (`lib/dossier.ts` `fieldSection` / `groupBySection`, `modal/apply-dossier.tsx`) : Identité, Études, Documents, Questions
  (l'ordre affiché dans le labo). La section vient d'abord de **la source de la réponse dans le profil** (`profile:identity.*`, `links.*`,
  `education.*`, `spoken_languages`, `documents.*`), sinon du libellé du formulaire ; le reste est une question de l'employeur. Le bloc « à régler »
  reste en tête, les facultatifs vides restent repliés ; une seule section = pas d'intertitre. Chaque section est un `<section>` titré (`h4`), sa liste
  nommée par l'intertitre. Jane Street : 6 + 10 + 1 + 2 réponses.
- **5 · Rien à gauche** (`modal/detail-modal.tsx`) : l'en-tête ne garde qu'« Annonce » et Fermer ; « Jane Street · London » (entreprise · ville,
  `cityOf`) passe sous le titre (`.m-org`). L'espace (« Stages ») ne s'affiche plus dans la fiche : il est dans la barre du haut.

Accessibilité (skill accessibility-review, mesures sur le rendu) : texte du champ 14,6:1 ; libellés et ligne entreprise 5,5:1 ; intertitres 9,1:1 ;
anneau de focus 2 px au clavier ; Entrée / Espace / F2 ouvrent, Échap annule et rend le focus sans fermer la fiche ; cibles 44 px au doigt ; aucun
débordement à 390 px. **Un écart assumé** : le cadre du champ est à **1,2:1** sur le fond de la fiche (WCAG 1.4.11 demande 3:1 pour un contour seul
porteur de sens). C'est le « cadre discret » choisi par Ben et celui de tous les champs de l'app (`.field-in`) ; le champ reste identifiable sans lui
(nom et rôle exposés, anneau de focus, crayon, curseur). La décision de Ben gagne.

Critique finale (skill design-critique, captures après) : aucun défaut bloquant. Deux remarques laissées à Ben, non appliquées : les filets entre
les lignes font double emploi avec les cadres (le labo les gardait) ; l'en-tête de la fiche est désormais une bande presque vide à 1440 px.

## 11. Questions sensibles fermées dans la fiche (décision de Ben, 01/10)

Ben répond lui-même, dans la fiche, aux questions sensibles **fermées** (Oui / Non et listes : visa, autorisation de travail, sponsoring, EEO).
La ligne a l'allure d'un champ comme les autres : pré-remplie depuis le profil local (« Pré-rempli depuis ton profil local »), un clic ouvre les
options, la réponse choisie devient « modifié par toi » et le dossier repasse « à valider ». Sans réponse : « À répondre toi-même », dans le bloc
« à régler », et l'action principale redevient « Compléter le dossier » (plus « Voir ce qui manque », réservé aux questions ouvertes et aux documents).
Sous le résumé, « Annonce visée : Summer Internship · June-September » dit quelle annonce Greenhouse le dossier vise (deux annonces Jane Street
de même titre coexistent). Détail technique et règles : `CLAUDE.md`, bloc « Dossier sans perte ».

Accessibilité (skill accessibility-review, mesures sur le rendu, 1440 et 390 px) :

| Élément | Avant | Après |
|---|---|---|
| Oui / Non (`role="radio"`) | chaque bouton dans l'ordre de tabulation, flèches sans effet (le rôle promettait le contraire) | groupe radio : un arrêt de tabulation (l'option cochée, sinon la première), flèches / Début / Fin déplacent le focus **sans choisir**, Entrée ou Espace enregistre, Échap annule et rend le focus sans fermer la fiche |
| Option retenue | couleur seule (contour 2,3:1) | coche (6,2:1) + contour en accent plein (5,6:1) + texte 12,7:1 |
| Statut du champ (« À compléter », « À répondre toi-même »…) | paragraphe non relié | relié au champ et à son éditeur (`aria-describedby`) ; `aria-required` sur les requis |
| Cibles au doigt | 44 px | 44 px (inchangé) |
| Nom accessible d'une réponse | « Visitor Visa : No. Entrée pour modifier. » | inchangé (même gabarit que les autres champs) |

Écart assumé, inchangé : le contour d'une option **non** cochée est à 1,6:1 (« cadre discret » choisi par Ben, comme les champs) ; son libellé
(8,6:1) et son rôle l'identifient.

Critique finale (skill design-critique, captures après) : deux points appliqués — « Annonce visée » remontée sous le résumé (elle était sous les
champs repliés) ; un dossier validé que la re-préparation renvoie à la validation l'inscrit au parcours (la fiche passait de « validé » à « à valider »
sans le dire). Laissés à Ben, non touchés : à l'ouverture de la fiche, la liste de 133 options se déplie seule quand le premier champ à régler est une
liste (préexistant) ; libellés du formulaire en anglais, statuts en français (convention existante). Aucune capture commitée : la ligne « Visitor Visa »
y montrerait une réponse.
