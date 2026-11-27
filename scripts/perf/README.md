# Mesures et vérifications de bout en bout (chantier vitesse, 01/10/2026)

Outils de la passe « l'app met 1 200 ans à charger ». Ils servent à re-mesurer après un changement de la couche de
données et à prouver que l'Inbox et Aujourd'hui affichent toujours la même chose. Ils tournent contre un serveur de
DEV local et lisent la vraie base avec la clé service-role de `app/.env.local` (une clé qui ne quitte jamais la
machine) ; seul le scénario `triage` écrit (un Ignorer et une Wishlist, aussitôt annulés).

| Script | Ce qu'il fait |
|---|---|
| `measure-pages.mjs <base> [n]` | TTFB, poids du document (brut / gzip) et charge RSC de `/`, `/inbox`, `/pipeline`, `/reseau` |
| `measure-data.mts` | requêtes, octets et durée de la couche de données (shell, vue de l'Inbox, tranche d'Aujourd'hui) |
| `measure-shell.mts [passes] [étiquette] [froid <s>]` | (26/10) le layout du shell, le Réseau, l'Inbox et Aujourd'hui SOUS LA RLS, avec une vraie session du propriétaire (jamais la clé service-role pour mesurer) : durée, requêtes, vagues, Ko, requêtes les plus lentes ; `froid 90` = après 90 s de pause (connexions PostgREST froides) |
| `e2e-inbox.mts <base> [largeur] [triage]` | pilote l'Inbox (tris, groupes, paliers, filtres, « Afficher plus », espaces, clavier, rechargement) et compare CHAQUE écran à la référence `buildInboxView` + `layoutInboxView` calculée sur les lignes lues en base |
| `e2e-today.mts <base> [largeur]` | Aujourd'hui dans les 3 espaces = la logique d'origine de l'écran appliquée à tout le catalogue |

```bash
# serveur de dev en bypass local (DEV_SKIP_AUTH=true dans app/.env.local), port libre :
cd app && NODE_ENV=development npx next dev --turbopack -H 127.0.0.1 -p 3111

cd scripts/perf && npm i --no-save playwright       # une fois (node_modules ignoré)
node measure-pages.mjs http://127.0.0.1:3111 3
../../app/node_modules/.bin/tsx e2e-inbox.mts http://127.0.0.1:3111 1440
../../app/node_modules/.bin/tsx e2e-inbox.mts http://127.0.0.1:3111 390
../../app/node_modules/.bin/tsx e2e-today.mts http://127.0.0.1:3111 1440
```

Le pendant côté base : `app/src/lib/__tests__/inbox-view-sql.test.mts` (RPC SQL = référence TypeScript, sur un Postgres
local — voir son en-tête).

Chiffres du 01/10/2026 : `docs/perf-2026-10.md` ; du 26/10 : `docs/perf-2610/RAPPORT.md`.

Chargement (27/11/2026, `docs/perf-chargement/RAPPORT.md`), sur le banc `fluidite-bench.sh` (build de production) :
`chargement-lighthouse.mjs <base> <sortie> [passes] [mobile|desktop|both] [écrans…]` (Lighthouse 12, 4G simulée, cache
vidé, session gardée ; `npm i --no-save lighthouse@12 puppeteer-core`) et `chargement-verif.mjs [base]` (palette ⌘K,
fiche d'offre et fiche contact s'ouvrent, au repos et tout de suite, sans erreur de la page).
