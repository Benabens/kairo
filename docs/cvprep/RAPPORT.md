# « Mon CV » — préparation aux entretiens (20/10/2026)

Demande de Ben : un endroit où vit son CV et tout ce qu'il y a derrière, pour être prêt à parler
de chaque ligne en entretien. Pour tous les comptes. Branche `cvprep`, migration **165**.
Glossaire : `CONTEXT.md` (Ligne, Fiche, Histoire, Proposition, À confirmer, Préparation…).
Textes : `docs/cvprep/COPY.md`. Routage de l'IA : `docs/LLM-ROUTING.md` § « Mon CV ».

## Ce qui est livré

1. **Page « Mon CV »** (`/cv`, sidebar sous Pipeline). Le CV déposé dans Réglages › Copilote est
   **lu dans le navigateur** (pdf.js via `unpdf`, chargé à la demande ; le fichier ne passe jamais
   par le serveur de l'app) ; on peut aussi lire un PDF de l'appareil ou coller le texte. Des
   règles (pas de modèle) proposent le **découpage** : en-tête, rubriques, entrées, puces (écrites
   « • » ou dessinées, reconnues à leur retrait), compétences. La personne le **corrige** (type,
   recoller, supprimer) puis l'enregistre d'un coup (RPC `cv_split_save`). L'en-tête (nom,
   coordonnées) n'est **jamais enregistré**. Relire le CV plus tard garde la fiche d'une ligne
   retrouvée ; une ligne préparée qui disparaît passe « hors du CV actuel », jamais supprimée en
   silence.
2. **Fiche par ligne** : ce que tu sais (notes, source pour le modèle), histoire en quatre temps
   (situation, objectif, ce que j'ai fait, résultat), chiffres à savoir défendre, liens, diagramme
   Mermaid (dessiné dans la page, mode strict), questions probables avec réponse, pièges, à ne pas
   affirmer. Tout est éditable. **Le texte de la personne passe toujours devant** la proposition ;
   une proposition se garde, se modifie ou s'écarte, et ne revient plus une fois traitée.
3. **Propositions de l'IA par la file** (`cv_sheet`) : propriétaire → `claude-cli`, autres →
   `sdk` avec quota. Sources : les lignes du CV, ce que la personne a écrit, et les faits de
   parcours de son profil candidat (études, emplois, compétences, langues — jamais les notes,
   l'identité ni une réponse sensible). Une adresse e-mail ou un téléphone écrit dans une ligne est
   retiré du prompt (et la ligne écartée au découpage, comme la rubrique « Références »). Chaque
   fait cite sa source,
   vérifiée par le code ; un texte qui avance un nombre absent des sources est jeté (règle de
   `apply/figures.py`, même témoin côté app et worker) ; un lien n'est jamais proposé par le
   modèle (seulement ceux écrits dans le CV) ; ce qui n'a pas de source vérifiée est marqué
   **À CONFIRMER**, avec la raison (« 15 : aucune source ne donne ce chiffre ») — dans la fiche,
   la Préparation, l'Entraînement et les exports. Un fait à confirmer ne se « garde » pas d'un
   clic : le bouton dit « Je confirme » (la personne affirme qu'il est exact ; il devient le sien).
4. **Préparer un entretien** (`/cv/entretien/<candidature>`, bouton « Préparer l'entretien » de la
   fiche d'une candidature en Réponse, Entretien ou Offre) : famille de poste lue dans l'offre
   (quant, logiciel, data, autre ; modifiable), lignes les plus proches de l'annonce (mots en
   commun, affichés ; épingler, écarter), questions probables (celles des lignes, une banque
   commune et par famille écrite dans le code, tes questions pour cet entretien), réponses
   préparées gardées d'un entretien à l'autre. **Entraînement** : une question à la fois, tu
   réponds, puis tu vois ta réponse préparée ; ⌘ Entrée pour avancer ; essais gardés.
5. **Export** : « Copier pour un agent IA » (Markdown, consigne en tête : ne rien inventer, une
   question à la fois, creuser chaque chiffre) et « Imprimer ou PDF » (`/cv/imprimer`, thème clair
   le temps de l'impression), pour tout le CV ou pour un entretien.

## Migration 165 (à appliquer par Cowork)

`supabase/migrations/165_cv_prep.sql` — retour arrière `supabase/rollback/165_cv_prep_down.sql`.
ADDITIVE, rejouable. Trois tables par compte (`cv_line`, `cv_interview`, `cv_answer`), RLS
`(select auth.uid())`, deux RPC (`cv_sheet_request` security definer bornée ; `cv_split_save`
sous les droits de l'appelant), type `cv_sheet` **ajouté** à `llm_job_kind_check` (lu dans la
contrainte en place, rien de retiré), règle de cadence `cv_sheet` (60 / h). Droits par colonne :
le compte n'écrit jamais une proposition ; le worker n'écrit que la proposition et l'état de la
file. Une préparation ne se pose que sur une candidature du compte (règle restrictive : la clé
étrangère ne voit pas la RLS). Sans la 165, la page dit « Mon CV arrive bientôt » et le reste de
l'app tourne.

Ordre : appliquer la 165 → fusionner (Railway suit main : worker) → `./deploy.sh` (app).

## Décisions prises par défaut — à confirmer par Ben

- **Quota** : 20 fiches / mois en gratuit, 200 en Pro (`scoring/plans.py`, hors offre affichée,
  pas dans `plans.ts`). Coût majoré : 200 fiches ≈ 0,6 $ (Haiku 5.5). Le test « un Pro au maximum
  de tous ses quotas reste sous 4 $ » passe.
- **Ouverture aux comptes publics** : ouverte ; `KAIRO_CV_PUBLIC=0` sur le service la coupe.
- **Le CV part au modèle** pour les comptes publics (API Anthropic) : seulement les lignes que la
  personne a validées, jamais le PDF ni l'en-tête. La règle du copilote « un document du compte
  n'est jamais dans un prompt » reste vraie pour le fichier ; ici ce sont des lignes relues, et
  c'est l'objet de la demande. **Politique de confidentialité complétée** (§ 2, § 4, sous-traitant
  Anthropic ; date passée au 20/10) : à relire.
- **Découpage par règles, pas par le modèle** : instantané, gratuit, sans quota ; la personne
  corrige. Un CV en deux colonnes se lit mal (lignes mêlées) : coller le texte.
- **Choix des lignes pour un entretien par mots communs** (pas de modèle) : explicable, gratuit.
- **Banque de questions** écrite dans le code (23 questions génériques), jamais de vraies
  questions de test d'une entreprise.
- **« Préparer l'entretien »** apparaît dès « Réponse » (pas seulement « Entretien »).

## Ce que Ben doit tester (avec son vrai CV, une fois en prod)

1. `/cv` → « Lire mon CV » : le découpage proposé, le corriger, l'enregistrer. Noter ce que les
   règles ratent sur son CV (rubriques, puces coupées, colonnes).
2. « Proposer les fiches » : attendre (Mac : une ligne toutes les quelques dizaines de secondes par
   la voie rapide, sinon au passage du LaunchAgent), relire les propositions, vérifier qu'aucun
   chiffre n'est inventé et que « à confirmer » tombe au bon endroit ; garder, modifier, écarter.
3. Une fiche de projet : le diagramme proposé, le modifier en Mermaid.
4. Une candidature en Entretien (Optiver, IMC…) → « Préparer l'entretien » → les lignes choisies,
   la famille, s'entraîner dix questions, « Copier pour un agent IA », « Imprimer ou PDF ».
5. Relire le CV après l'avoir changé : les fiches restent, les lignes disparues passent « hors du CV
   actuel ».

## Vérifications faites

- Tests : 16 SQL à deux comptes (`scraper/tests/test_cv_prep_db.py`), 25 worker
  (`test_cv_sheet.py`), 3 worker à travers un vrai PostgREST (`test_cv_sheet_rest.py`), 6 app à
  travers un vrai PostgREST (`cv-rest.test.mts`), 38 app purs (`cv-*.test.mts`, dont un vrai PDF
  fictif imprimé par Chrome lu par pdf.js). Témoins partagés app ↔ worker : nombres, citations.
  Suite complète du scraper verte (2 148).
- Revue `mp-code-review` (standards + spec, deux agents) : corrigé — profil sans les notes et
  règle écrite partout, vue imprimable par `?theme=light` (plus de thème écrit par un composant),
  filets au lieu d'encadrés, « l'IA » à l'écran, deux pertes de données (relecture de la file qui
  ne touche plus qu'aux colonnes du worker ; Préparation qui n'écrit rien avant d'être lue),
  demande refaite pendant un appel en échec gardée, file `cv_sheet` servie tour à tour,
  coordonnées hors de l'en-tête écartées, « à confirmer » porté jusqu'à l'Entraînement et aux
  exports, mêmes règles de nombres du profil côté worker et écran. Laissé : les cinq formulaires
  de la fiche gardent chacun leur composant (mêmes formes, champs différents), la vue imprimable
  ne réutilise pas le Markdown (React vs texte).
- Build de production : `/cv` 6 ko propres (pdf.js et Mermaid chargés à la demande) ; sous la CSP
  réelle (sans `unsafe-eval`), PDF lu dans le navigateur et diagramme dessiné, aucune erreur
  console.
- Accessibilité (WCAG 2.1 AA, skill `design:accessibility-review`) : axe-core sans violation sur
  fiche, préparation, entraînement, découpage, dans les deux thèmes ; contrastes mesurés ≥ 4,98:1 ;
  clavier (focus rendu au titre de section quand l'élément actionné disparaît, formulaire ouvert
  sur son premier champ, Échap ferme) ; cibles de 44 px au doigt ; 1440 et 390 px sans défilement
  horizontal.

## Limites

- Le découpage ne lit pas les CV en colonnes ni les scans (texte collé en repli).
- La vérification des faits est littérale : une citation présente et des nombres sourcés ne
  prouvent pas qu'une phrase dit vrai — d'où « Proposition » tant que la personne n'a pas gardé.
- Pas de proposition de liens par l'IA (voulu) : seulement ceux écrits dans le CV ; pas de choix
  de lignes par l'IA pour un entretien (règles seulement).
- Une citation du profil est vérifiée par le worker au moment de la proposition ; l'écran ne relit
  pas le profil : un fait retiré du profil depuis reste affiché comme sourcé.
- Un appel payé qui échoue compte dans le quota (comme la Capture : la dépense est réelle).
- Recouvrement avec la session « Entretiens » (PR à venir, migration 132 : entretiens passés,
  exercices, tours par entreprise) : « Mon CV » prépare le récit du CV pour une candidature ; un lien
  entre les deux pages reste à faire après les deux fusions.
