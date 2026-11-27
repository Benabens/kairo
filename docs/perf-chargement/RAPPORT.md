# Chargement : landing → /login → app (27/11/2026)

Chantier `perf-chargement` (brief commun `PROMPT-PERF-COMMUN.md`, axe chargement). Il couvre :
- le poids JavaScript par écran et les imports lourds ;
- le code chargé trop tôt ;
- les polices, le cache, les scripts tiers ;
- Lighthouse / Web Vitals en mobile 4G simulée et en ordinateur.

Les autres axes (données, interactions) ont leurs propres sessions. Ce que j'ai vu chez eux est dans la dernière section.

## Comment c'est mesuré

- **Build de production** (`next build --turbopack`, `next start`) sur le banc `scripts/perf/fluidite-bench.sh`, port 3151.
  - Postgres et PostgREST tournent en local, avec 120 ms de latence par requête et une fausse Auth.
  - La session est ouverte par le lien de la boîte aux lettres du banc.
- **Lighthouse 12.** Le mobile est un Moto G Power en 4G lente simulée (150 ms RTT, 1,6 Mbit/s, CPU ×4).
  - Cache HTTP vidé avant chaque passage, cookies gardés.
  - 2 passages par écran et par format ; les chiffres sont des médianes.
  - Script : `scripts/perf/chargement-lighthouse.mjs`.
  - Le LCP est une estimation (Lantern) : seul l'écart avant / après compte, pas la valeur absolue (TTFB local ≈ 7 ms).
- **Ouverture des fenêtres** : `scripts/perf/chargement-verif.mjs` (Chrome headless, 1440 px).
  - Deux cas : au repos (3,5 s après l'affichage) et tout de suite (clic 150 ms après).
  - Comparé à un build de `main` servi sur le même banc.
- **Prod réelle sans compte** : Lighthouse et `curl` sur `kairocareer.app` et `app.kairocareer.app/login`.
- **Composition des morceaux JS** : manifestes du build Turbopack, plus une empreinte de chaînes par morceau.

## Problèmes, par gravité ressentie

| # | Écran | Symptôme | Cause prouvée | Correction | Avant | Après |
|---|---|---|---|---|---|---|
| 1 | Tous les écrans du shell, surtout au téléphone | Écran lent à afficher son contenu : LCP mobile 4,4-5,7 s, l'élément LCP (une ligne de l'Inbox) n'est peint qu'après le JS | Chaque écran charge **~375 Ko de JS compressé** au premier chargement (contre 137-144 Ko pour /login). Le groupe de morceaux du layout du shell en porte ~223 Ko, dont **58 Ko = supabase-js** (GoTrue, Realtime, @supabase/ssr). Or le client Supabase du navigateur ne sert qu'à 4 actions rares (envoi d'une capture, d'un document, du CV à l'accueil, export). Ce qui l'amène, c'est l'import du seul drapeau `supabaseConfigured` depuis `lib/supabase.ts` (par `lib/format.ts`, la barre latérale, `use-inbox-view`…), que Turbopack ne sait pas élaguer. | Le drapeau passe dans `lib/supabase-env.ts`, sans dépendance. Le client est chargé à la demande par `browserSupabase()` (`await import`). Les 4 appelants sont adaptés : un import raté suit le chemin d'un envoi raté. | JS au 1er chargement (sortie de `next build`) : `/` 377 Ko, `/inbox` 376 Ko | `/` 245 Ko, `/inbox` 250 Ko (**−126 Ko, −34 %**, lignes 1 à 3 cumulées) |
| 2 | Idem | Idem | La **palette ⌘K** (cmdk + recherche, ~30 Ko avec des morceaux de la barre latérale et la fiche contact) est dans le premier chargement de chaque écran, alors qu'elle ne sert qu'au ⌘K. | `command-menu.tsx` ne garde que l'ouverture (⌘K, bouton Chercher, raccourci « n »). La palette (`command-palette.tsx`) est téléchargée au repos du navigateur, ou dès qu'on presse ⌘ / Ctrl. | dans le premier chargement | hors du premier chargement, préchargée au repos |
| 3 | Idem | Idem | Le **corps de la fiche d'une offre** (`offer-fiche.tsx`, ~20 Ko) et la **fiche d'un contact** (`contact-modal.tsx`) sont montés fermés sur chaque écran : leur code fait partie du premier chargement. | Les deux sont chargés au repos. L'en-tête de la fiche (`fiche-tools.tsx`) reste léger. Si l'on clique avant la fin du chargement, la fenêtre s'ouvre tout de suite avec son en-tête et un squelette nommé (`role=status`), à la hauteur d'une fiche, sans saut à l'arrivée (vérifié par capture à 390 et 1440 px). | idem | idem |
| — | Effet des lignes 1 à 3 en Lighthouse **mobile** | | | | JS transféré 429-477 Ko ; LCP 3,6-5,7 s ; score 78-90 | JS 270-376 Ko (**−110 à −160 Ko**) ; LCP 3,1-4,5 s (**−0,3 à −1,4 s** selon l'écran) ; score 84-94 (+0 à +8) |
| — | Idem en **ordinateur** | | | | LCP 851-1 024 ms, score 99-100 | LCP 655-925 ms (−67 à −235 ms ; /courrier +34 ms, dans le bruit), score 99-100 |
| 4 | Tous les écrans, /login compris | Une police de plus au démarrage, en concurrence avec la CSS et le JS | `JetBrains_Mono` est **préchargée** sur chaque page (`<link rel=preload>` dans l'en-tête `Link:`), alors qu'elle ne sert qu'aux blocs de code (Entretiens, Courrier, page MCP). Prod : 2 polices préchargées sur /login. | `preload: false` (elle se charge quand un bloc de code l'utilise). | polices 73 Ko par écran | **32 Ko** (Courrier : 73, il affiche du code) ; 1 police préchargée |
| 5 | Palette, fiche d'offre, fiche contact (régression évitée) | Première ouverture à **330-360 ms**, les suivantes à 5 ms | Avec `next/dynamic` (c'est-à-dire `React.lazy`), le premier rendu se **suspend même si le fichier est déjà téléchargé**, et React 19 retient l'affichage d'une Suspense ~300 ms. Mesuré sur la première version de ce chantier. | `useIdleModule` (`lib/idle-preload.ts`) : le module arrivé est gardé et rendu directement, sans Suspense. Garde : aucune fenêtre ne passe par `next/dynamic`. | `main` : palette 2-22 ms, fiche 8-32 ms, contact 2-4 ms | palette 2-33 ms, fiche 4-39 ms, contact 2-5 ms (mêmes ordres que `main`, 3 passes × 2 cas) |
| 6 | Landing → « Créer mon compte » → /login (prod) | Le premier écran de l'app arrive tard après le clic | `app.kairocareer.app` n'est pas l'origine de la landing : DNS, TCP et TLS se paient au clic (mesuré le 25/11, `docs/fluidite/RAPPORT.md` : connexion 112 ms, clic → titre 892 ms). | `<link rel="preconnect" href="https://app.kairocareer.app">` dans la tête des 4 pages : **Benabens/kairo-landing#1** (sortie publiée) et **#198** sur `landing-polish` (source `build-publication.mjs`), pour que la prochaine publication le garde. | connexion 112 ms, clic → titre 892 ms | mesuré le 25/11 avec preconnect : 0 ms et 592 ms (le gain réel sera mesuré après la fusion) |

Les tests qui empêchent chaque classe de problème de revenir sont dans `app/src/lib/__tests__/client-heavy-imports.test.mts` (`npm test`) :
- **Graphe des imports statiques** depuis `app/layout.tsx` et `app/(shell)/layout.tsx`. Le test échoue si le JS commun à tous les écrans atteint supabase-js, `@supabase/ssr`, cmdk, mermaid, three, pdf-lib, unpdf, `lib/supabase.ts`, la palette, le corps de la fiche ou la fiche contact. Il sait ignorer :
  - les fichiers `"use server"` ;
  - les imports de types ;
  - une directive précédée d'un commentaire.

  Contrôle fait : il échoue bien quand on remet les anciens imports.
- **Fenêtres** : aucune ne passe par `next/dynamic` ni `lazy`.
- **Polices** : JetBrains Mono reste `preload: false`.

## Chemin landing → /login → app (prod, sans compte)

| Page | Format | Score | FCP | LCP | TBT | JS | CSS | Polices | Total |
|---|---|---|---|---|---|---|---|---|---|
| kairocareer.app | mobile | 49 / 84 / 81 | 2,7-2,9 s | 3,7-4,1 s | 105-2 883 ms | 352 Ko | 102 Ko (23 feuilles bloquantes) | 159 Ko | 727 Ko |
| kairocareer.app | ordinateur | 99 / 81 | 0,59 s | 0,73 s | 13-415 ms | idem | | | |
| app.kairocareer.app/login | mobile | 96 / 98 / 98 | 1,2-1,7 s | 2,3-2,6 s | 0-29 ms | 155 Ko | 68 Ko (61 Ko inutilisés) | 71 Ko | 357 Ko |
| app.kairocareer.app/login | ordinateur | 100 | 0,32-0,40 s | 0,51 s | 0 | | | | |

- **Middleware et auth** : rien à corriger.
  - La session est lue en local (`getClaims`, sans aller-retour vers Auth).
  - Le paywall a un cache de 60 s par instance.
  - Aucune chaîne de redirections.
  - TTFB de /login ≈ 240 ms (curl).
- **Cache** : les fichiers `/_next/static` de l'app sont servis `public, max-age=31536000, immutable`, c'est correct.
- **Scripts tiers** :
  - Sentry ne tourne que côté serveur.
  - Vercel Analytics passe par le composant `@vercel/analytics`, qui injecte son script après coup.
  - Turnstile sur /login se charge après l'interactivité.

## Ce qui reste, et pourquoi

1. **Landing, script 3D chargé tout de suite.** `section-app.js` (751 Ko bruts : three.js et un bloom) est un module chargé dès la tête de la page.
   - En mobile, il pèse **~4,4 s de script** (Lighthouse, rendu logiciel). TBT médian 202 ms, et un passage à **2,9 s** (score 49).
   - Recommandation (`gsap-performance`) :
     - initialiser la scène 3D après le premier affichage, au repos, et seulement quand sa section approche (IntersectionObserver) ;
     - plafonner `setPixelRatio` au téléphone ;
     - couper la boucle `requestAnimationFrame` hors écran.
   - Pas fait ici : c'est le code de la landing (branche `landing-polish`, et `landing-motion` est tenue par une autre session) et un changement de son rendu. À trancher par Ben.
2. **Landing, 23 feuilles CSS bloquantes** (102 Ko). Lighthouse estime 550-700 ms de gain si on les regroupe en une seule feuille au build de la publication. Même raison : c'est le code de la landing.
3. **Landing, cache.** Tout est servi en `max-age=0, must-revalidate`, même les fichiers versionnés `?v=…` (scripts) et les polices : chaque visite revalide 57 requêtes.
   - Correctif proposé : une règle `headers` dans `vercel.json` de kairo-landing, `Cache-Control: public, max-age=31536000, immutable`, appliquée aux requêtes porteuses de `v` (`has: [{ "type": "query", "key": "v" }]`) et à `/assets/*.woff2`.
   - Non fait : c'est un changement de déploiement de la landing, hors de la PR du preconnect demandée.
   - `gemini.png` (60 Ko, hors écran) peut passer en `loading="lazy"`.
4. **CSS de l'app** : `globals.css` (258 Ko) et 4 feuilles (aiapply, questions, training, onboarding) partent sur **chaque** page, soit 61-62 Ko compressés bloquants. /login en utilise 7 Ko.
   - Les découper par écran est le gain suivant.
   - C'est risqué sans relecture visuelle complète : l'ordre de la cascade compte, et aiapply est chargée *après* globals à dessein. Non fait.
5. **LCP mobile encore à 3-4,5 s** sur les écrans du shell. La première ligne de l'Inbox n'est peinte qu'après l'hydratation du shell (~250 Ko de JS) et la lecture des données.
   - Restent dans le groupe du shell : le store (25 Ko), le store du Réseau, la barre du haut, l'attention Courrier (39 Ko).
   - Les leviers suivants sont une réduction du store et des premières lignes rendues par le serveur. C'est plus profond, et ça touche l'axe données.
6. **Préchargement de /login depuis la landing** au survol de « Créer mon compte » (Speculation Rules, même site). C'est le complément du preconnect, à faire dans le dépôt de la landing après #1.
7. **Turnstile sur /login** pourrait ne se charger qu'au focus du champ e-mail. Pas fait : la protection de la connexion n'est pas un endroit où changer le comportement sans le décider.
8. Dépendances sans import dans `app/src` (`@dnd-kit/*`, `date-fns`, `@base-ui/*`, `lucide-react`, `next-themes`) : elles ne pèsent rien dans ce qui est servi. Le ménage de `package.json` est hors axe.

Détail du choix fait sur le pied légal de /login : un temps, j'ai coupé le préchargement de ses 6 liens. Je l'ai **rétabli** : c'était un changement visible (un clic sur « CGU » attendait le réseau) pour un gain faible, puisque ces préchargements partent après l'affichage.

## Pour les autres axes

- **Interactions** : un ⌘K pressé avant la fin de l'hydratation est perdu (aucun écouteur encore posé). C'est vu une fois sur 4 passes, sur `main` comme sur cette branche, dans `chargement-verif.mjs`, cas « tout de suite ».
- **Données** : sur /inbox au téléphone, le délai de rendu de l'élément LCP (4,8 s avant ce chantier, environ 1 s de moins après) dépend aussi de la lecture de l'Inbox côté navigateur après l'hydratation. Une première page de lignes rendue par le serveur dans le HTML éliminerait l'attente du JS pour le LCP.
- **Données** : les préchargements des liens de la barre latérale sont bon marché (157 octets, 0 requête en base chacun). Rien à faire.

## Fichiers

- `app/src/lib/supabase-env.ts` : le drapeau, et `browserSupabase()`.
- `app/src/lib/idle-preload.ts` : `useIdleModule`, `preloadNow`.
- `app/src/components/shell/command-menu.tsx` et `command-palette.tsx`.
- `app/src/components/modal/detail-modal.tsx` et `fiche-tools.tsx`.
- `app/src/components/reseau/contact-modal-slot.tsx`.
- `app/src/app/layout.tsx` : police de code.
- Bancs : `scripts/perf/chargement-lighthouse.mjs`, `scripts/perf/chargement-verif.mjs`.

Aucune migration, aucune donnée touchée.
