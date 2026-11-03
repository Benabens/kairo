# « Mon CV », refonte du 02/11/2026 (chantier cv-v3) — rapport

Brief de Ben relayé par Cowork (`briefs-1102/cv-v3.md`) et son complément prioritaire (`cv-v3-addendum.md`).
Branche `cv-v3`, migration **198** (non appliquée). Glossaire : `CONTEXT.md` (Discussion, Matériau, Fiche, Cibles,
Crible, Révision). Décision d'architecture : `docs/adr/0005`. Textes : `COPY.md`. Outils MCP : `mcp/docs/mon-cv.md`.

## Ce qui a changé

| Avant | Après |
|---|---|
| ![avant](captures/avant-1440-sombre-ligne.png) | ![après](captures/apres-1440-sombre-ligne.png) |

1. **Le jury en tête de /cv.** Une carte au-dessus du CV : ce qu'est le jury (trois lecteurs qui cherchent une
   raison de te rejeter, chaque objection cite ta ligne avec sa gravité et une correction, tu tranches), les trois
   juges, **« Passer mon CV au crible du jury »** et **« Adapter à une offre »**. Dessous : l'état du dernier
   Crible (en file, à décider, appliqué + « Annuler l'application ») avec le verdict de chaque juge, puis **« Tes
   CV adaptés »** (offre, date, « Ouvrir le PDF »).
2. **Le jury sans offre (le Crible)**, page `/cv/jury` : le même composant que `/cv/offre/<offre>` (une cible en
   paramètre, rien de dupliqué), contre les Cibles copiées par la base (intitulé recherché et mots-clés du profil,
   entreprises rêve puis cible). Mêmes cartes, conflits, bacs, avant / après, ⌘Z. À la place du PDF :
   **« Appliquer à mon CV de base »** (confirmation en ligne), qui garde une **Révision** (lignes avant / après) ;
   **« Annuler l'application »** remet chaque ligne comme avant, sauf celles que tu as changées depuis. Une ligne
   retirée passe « hors du CV actuel » avec sa fiche, jamais supprimée.
3. **Le rendu du jury fait à la main le 20/10, pour tout le monde (complément), sur les DEUX pages** : le verdict
   de chaque juge en une phrase dans ses mots ; les objections rangées **par juge** (ligne citée mot pour mot,
   🔴 bloquant / 🟠 important / 🟡 mineur, le pourquoi en une ou deux phrases concrètes et propres au secteur,
   UNE correction) ; puis l'**ordre de bataille** (3 à 6 corrections, de la plus rentable à la moins rentable,
   « toutes tes candidatures » / « cette offre » ou « tes cibles »), rangé par un « chef du jury » après les trois
   juges ; puis « Ce que je veux en plus » ; seulement ensuite la version et le PDF (ou l'application).
4. **Cliquer une ligne = la Discussion de la ligne**, à la place de Raconter / Questions / Pièges. Kairo pose la
   question suivante d'un recruteur (chiffre et comment il a été mesuré, toi ou l'équipe, outils, résultat) et
   range tout ce que tu dis dans la **Fiche** — contexte, ce que j'ai fait, résultats, stack, liens, questions
   probables et réponses, pièges —, visible au-dessus du fil, mise à jour à chaque tour. Une ligne déjà
   travaillée s'ouvre sur sa fiche. Rien à « garder » : tu modifies un élément (il devient le tien, Kairo ne le
   réécrit plus) ou tu le retires (il ne revient plus). **Dictée** : la reconnaissance vocale du navigateur ;
   sur l'appareil quand Chrome sait le faire, sinon un avertissement AVANT la première dictée (« ta voix part
   chez le service vocal de ton navigateur ; Kairo ne reçoit que le texte, que tu relis »), retenu sur l'appareil ;
   pas d'API (Firefox) : pas de micro, le champ reste.
5. **Rien ne se perd** : l'ancienne fiche (notes, histoire, chiffres, liens, questions, pièges, « à ne pas
   affirmer ») est relue dans les rubriques de la nouvelle ; tes notes restent une source de la Discussion. Aucune
   donnée déplacée en base (ADR 0005). Les tables de cvprep restent ; la Préparation d'entretien n'a pas changé.
6. **Depuis Claude (MCP), tout le parcours** — dix outils : `mon_cv`, `fiche_ligne`, `ajouter_a_la_ligne`,
   `lancer_jury`, `resultat_jury`, `decider_jury`, `demande_jury`, `pdf_cv_adapte`, `appliquer_crible`,
   `annuler_crible` (paramètres : `mcp/docs/mon-cv.md`). Ce qui arrive par le MCP entre dans la Discussion comme
   une source « ajouté depuis Claude », et la fiche se met à jour.

Sans la 198, la page garde l'ancienne fiche (onglets), le bloc dit que le jury sur ton CV arrive bientôt, la
page d'une offre marche comme avant (sans verdict rédigé ni ordre de bataille), les outils MCP disent « pas
encore ouvert ».

## Migration 198 (à appliquer par Cowork AVANT la fusion)

`supabase/migrations/198_cv_discussion.sql` — retour arrière `supabase/rollback/198_cv_discussion_down.sql`.
Numérotée après 196 (main) ; **197 est prise par la session Sentinelle** (non fusionnée). ADDITIVE : deux tables par
compte (`cv_line_message` : la Discussion et les Matériaux ; `cv_line_chat` : l'état et la Fiche rangée par
Kairo), une table de trace (`cv_base_revision`), des colonnes ajoutées à `cv_adaptation` (`scope`, `targets`,
`verdicts`, `battle`, `applied_at` ; `opportunity_id` accepte NULL pour le seul Crible, contrainte
`cv_adaptation_scope_offer`), le type `cv_chat` ajouté à `llm_job` (lu dans la contrainte en place), les
cadences `cv_chat` (120 / h) et `cv_material` (60 / h), les RPC `cv_chat_send`, `cv_material_add`, `cv_chat_retry`,
`cv_review_request`, `cv_base_apply`, `cv_base_revert`. RLS `(select auth.uid())`, politique RESTRICTIVE
`paywall` et déclencheur `paywall_guard` sur les trois tables ; chaque RPC refuse sans abonnement ; droits par
colonne (la personne n'écrit jamais au nom de Kairo ou de Claude, ni la Fiche rangée ; le worker n'écrit que la
Fiche, l'état et ses questions ; il lit les Cibles, jamais l'en-tête du PDF). Aucune fonction n'a d'UPDATE /
DELETE sans WHERE. `cv_base_apply` refuse un CV changé depuis le Crible (texte OU ordre) et un Crible déjà appliqué
(`applied_at` ; défaire l'application le rend de nouveau applicable, un jury relancé aussi). Testée sur une base
locale montée de 001 à 198 (`test_cv_discussion_db.py`, 27 tests à deux comptes, rejouée puis retirée ; les tests
SQL de la 165 et de la 179 retirent la 198 d'abord, dans l'ordre inverse).

## Ordre de déploiement

1. Cowork applique la **198** (puis `supabase migration repair` si besoin).
2. Fusion → Railway suit main : `kairo-llm-worker` sait `cv_chat`, le chef du jury et le Crible ; **mettre à jour le
   checkout du Mac** qui sert les LaunchAgents (`com.ben.kairo-llm-worker`, `com.ben.kairo-capture-worker` : voie
   rapide de la Discussion du propriétaire).
3. `./deploy.sh` (app).
4. Le serveur MCP (stdio de Ben : `npm ci && npm run build` dans `mcp/` ; HTTP : redéployer `kairo-mcp` s'il tourne)
   — nouvelle dépendance `pdf-lib`.

## Décisions prises par défaut — à confirmer par Ben

- **Quota de la Discussion** : 100 tours / mois pour un compte Pro (≈ 0,003 $ le tour au majorant, 14 000 / 2 000
  tokens ; un Pro au maximum de tous ses quotas reste sous 4 $ — à 150 tours il passait à 4,10 $, test à jour). Le chef du jury entre dans la même passe (1 du quota des fiches).
- **Cibles** = intitulé recherché + mots-clés du profil + entreprises rêve / cible ; sans cibles, le jury lit le CV
  pour les postes qu'il décrit (le bloc le dit et mène à Réglages).
- **« Proposer les fiches » a disparu de /cv** quand la 198 est là (la Discussion le remplace) ; le job `cv_sheet` et
  ses données restent, l'ancienne proposition n'est plus affichée.
- **Supprimer une ligne** : seulement une ligne hors du CV actuel (comme avant) ; une ligne du CV se retire par
  « Remplacer le CV » ou par le Crible.
- **La première question** de chaque ligne vient du code (selon son type), pas de l'IA : instantanée et gratuite.
- **PDF par le connecteur web** : renvoie vers la page de l'app (le jeton `kairo_mcp` n'a aucun droit sur le
  stockage, décision S3) ; par le stdio de Ben, PDF composé, rangé et lien signé de 5 minutes.
- **Ce qui sort du MCP est masqué** : une note scolaire ou une coordonnée écrite dans une ligne ou un message sort
  « [note retirée] » / « [coordonnée retirée] » (mêmes motifs que le jury, témoin partagé) — c'est un modèle qui
  lit. `decider_jury` refuse un texte qui recopie une marque (la ligne se modifie alors dans l'app).
- **Les « secteurs » des Cibles** : il n'y a pas de champ « secteur » dans le profil ; les juges le lisent dans
  l'intitulé recherché, les mots-clés et les entreprises rêve / cible (60 au plus). Un champ dédié serait une
  migration de plus — à décider.
- **Le PDF d'une offre se compose avant que tout soit décidé** (ta décision du 26/10, inchangée) : la version
  montre ce qui est gardé à ce moment-là ; l'ordre de bataille vient avant, dans la page.
- **Décider depuis Claude** se fait sans question de confirmation (ce sont les choix de la personne, réversibles) ;
  lancer un jury, une demande, un ajout, un PDF demandent confirmation ; appliquer / annuler le Crible exigent
  `confirmer: true` DANS l'appel (brief).

## Essai réel (03/11, local — la prod n'a pas la 198)

Base de répétition et PostgREST locaux, **vrai worker, vraie CLI `claude` (ton abonnement), ton CV réel** (le PDF
du vault, découpé par les règles de l'app : 39 lignes, en-tête écarté), **l'offre Barclays « Client Data and
Engineering Group Summer Internship Programme 2027 London » du catalogue** (intitulé et texte lus en prod : une
annonce publique), Cibles reprises de ton fichier de contexte (Stage SWE / ML / quant ; Jane Street et Optiver en
rêve, Mistral AI et DeepL en cible — à remplacer par les tiennes dans Réglages). Rendus complets :
`essai/resultat_jury-crible.md`, `essai/resultat_jury-barclays.md`, `essai/fiche_ligne-apres.md`,
`essai/discussion.md` (notes scolaires masquées).

- **Jury** : 113 à 123 s pour le Crible et Barclays (trois juges en parallèle puis le chef). Le Crible : 🔴 « 20 %
  sur quelles données ? » sur la simulation SPRT, 🟠 « C/C++ sans projet C++ » pour Optiver, 🟠 « Leading AI
  adoption » sans contenu vérifiable, 🟡 BABOO hors sujet ; ordre de bataille : le 20 %, puis C/C++, puis
  « machine learning » en toutes lettres… Barclays : 🔴 « aucun signal finance, la première question sera : pourquoi
  les marchés ? », 🟠 rien sur les dashboards, 🟠 Gaming Addiction à remonter avant ReCHor, 🔴 « Leading AI adoption »
  pour le manager.
- **Discussion sur NanoSynex** (réponses = phrases de ta note `NanoSynex — dossier.md`, partie « Faits validés ») :
  12, 18, 28 puis 88 s par tour. Kairo relance sur le rôle exact (« c'est toi qui as choisi cette architecture ? »),
  le résultat, le nombre de mails, le taux d'accord. Après l'ajout par `ajouter_a_la_ligne` (notes du vault), la
  fiche compte 37 éléments, chacun avec sa source (« Toi, dans la discussion », « Ton CV », « Ajouté depuis
  Claude ») ; les pièges vus : « conforme RGPD », « nommer le labo », « mes mails ».
- **Ce que l'essai a corrigé** : un verdict coupé en plein mot (coupé au mot, 25 mots demandés) ; un message qui ne
  répondait pas à la question n'était pas rangé, et « trient **ses** mails » (ceux de la CEO) devenait « **mes**
  mails » (consigne durcie, puis vérifiée au tour suivant : « les mails Gmail et Outlook de la CEO », et « mes
  mails » proposé en piège).

**À refaire par toi une fois en prod** (≈ 10 min) : Mon CV › « Passer mon CV au crible du jury » ; lire les
verdicts et l'ordre de bataille ; garder deux corrections, « Appliquer à mon CV de base », puis « Annuler
l'application » ; cliquer la ligne NanoSynex, répondre deux fois dont une à la voix ; depuis Claude :
« ajoute à ma ligne NanoSynex le résumé de ce dépôt » puis `fiche_ligne`.

## Relectures (mp-code-review, deux axes) et ce qui a changé ensuite

- **Spec** : la Fiche perdait ce que le modèle oubliait de redire d'un tour à l'autre → un élément précédent est
  repris tant que ses sources tiennent, le modèle retire explicitement (`retire`), et ce que la personne a retiré
  est gardé (texte compris) pour ne jamais revenir, même reformulé ; la Discussion entière reste Source (le prompt
  montre les 60 derniers messages dans une borne totale de 30 000 caractères, « (tronqué) » dit). Le résultat du
  jury MCP montrait une objection commune sous un seul juge → sous chacun, avec SA gravité et SA raison (« aussi :
  … ») ; à l'écran, une carte sous le premier juge et un rappel sous les autres. Notes et coordonnées masquées dans
  tout ce que rend le MCP.
- **Standards** : ordre de bataille limité aux objections qui ont une correction ; gravité gardée par juge quand
  deux objections se fondent ; « déplacer une entrée avant une puce » = avant l'entrée de cette puce (essai
  réel) ; la demande en plus dit « pour toutes tes candidatures » sur le Crible ; le plan du Crible garde les
  places d'origine (deux lignes n'ont plus la même) et compte les déplacements (`changedLines`, partagé avec le
  MCP comme le message d'annulation) ; budget / usage du worker en une seule fonction ; la question de Kairo qui
  ne s'écrit pas ne fait plus échouer le tour ; un envoi qui revient après un changement de ligne ne touche pas
  le nouveau fil ; une panne de lecture des Discussions se dit (plus de retour silencieux à l'ancienne fiche) ; le
  diagramme de l'ancienne fiche reste affiché.
- **Coût** : le majorant d'un tour (14 000 / 2 000 tokens, prompt borné) faisait passer un Pro au maximum de tout à
  4,10 $ avec 150 tours → **100 tours / mois** (3,95 $).

## Latence de la Discussion : piste mesurée (03/11)

Vraie CLI (abonnement), ligne NanoSynex de l'essai, notes du vault en Matériau, fiche de départ de 25 à 28
éléments, puis un message de plus (« Pas de contrat, pas de stage, non rémunéré, à distance, pour la CEO
uniquement. 2024, environ 3 mois. ») rangé de deux façons, deux passes :

| Mode | Temps | Réponse | Éléments tirés du nouveau message |
|---|---|---|---|
| Fiche entière (en place) | 46,4 s · 51,7 s | ≈ 5 500 caractères | 2 (2ᵉ passe) |
| Fiche « en delta » (seulement le nouveau ou le changé, le reste reporté) | 9,9 s · 22,1 s | 260 · 764 caractères | 1 (2ᵉ passe) |

Le delta est 2 à 5 fois plus rapide, parce que la sortie fond ; il range un peu moins (un élément de moins sur ce
message). Le report sans perte et la règle « même rubrique, même passage = le même fait » (ajoutés après la relecture)
le rendent possible sans risque pour ce qui est déjà rangé. **Pas basculé** : à trancher par Ben (vitesse contre
exhaustivité) ; une ligne de consigne à changer (`cv_chat.system_prompt`, point B). Rien de la règle « Vercel
n'appelle jamais un modèle » n'est touché dans un cas comme dans l'autre.

## Vérifications

<!-- complété après le rejeu de la CI -->

## Limites

- Le contrôle des citations est littéral : une reformulation qui change le sens avec des mots cités passe (même
  limite que le jury) — d'où la source montrée sous chaque élément et la correction d'un clic.
- La dictée dépend du navigateur : Chrome passe par Google sauf reconnaissance sur l'appareil, Safari par Apple,
  Firefox n'a pas de dictée.
- La Fiche entière est réécrite à chaque tour : sur une ligne très travaillée, un tour par la CLI peut dépasser une
  minute (mesuré : 88 s à 37 éléments). Piste mesurée ci-dessus (fiche « en delta », 2 à 5 fois plus rapide).
