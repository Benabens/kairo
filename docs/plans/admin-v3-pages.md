# Admin v3, étape 3b : pages Support et Journal

Brief : `admin-v3-pages` (13/12/2026). Suite de `docs/plans/admin-v3-recherche.md` (§ 5 et 7). Branche
`loop/admin-v3-pages`. **Additif, sans migration, sans RPC nouvelle, sans toucher à la navigation ni à
`app/src/app/admin/layout.tsx`.**

## Objectif

Deux pages du propriétaire, prêtes avant la sidebar :

- `/admin/journal` : les gestes d'admin en page entière (un appel, `admin_audit_recent(100)`), un bloc par jour,
  vues par famille dans l'adresse (`?vue=`), la limite de 100 dite par la page.
- `/admin/support` : phrase-relevé, lien Gmail des messages, trouver un compte, suppressions, comptes suspendus
  (« Rendre l'accès » en trois temps), gestes récents (deux appels en parallèle : `admin_health`, `admin_audit_recent`).

## Étapes

1. Règles pures et leurs tests (`lib/admin/journal.ts`, `lib/admin/support-page.ts`). Fait.
2. Chargeurs à part (`lib/admin/server-pages.ts`), pages, `loading.tsx`, états vide et erreur. Fait.
3. Quatre accès sans nouvel onglet (palette, « Ce matin », pli Journal de Comptes, Santé). Fait.
4. Banc local (`docs/plans/admin-v3-pages/bench/`, greffé sur celui du lot 5) : captures 1440 et 390, 404 d'un
   non-propriétaire, appels comptés, états. Fait.
5. Relectures (`mp-code-review` deux axes, `design-critique`) et corrections. Fait.
6. `prelaunch` sur le diff, docs (`docs/ADMIN.md`, `docs/CHANTIERS.md`), PR. Fait.

## Critère de fin

`tsc`, `eslint`, `npm test`, `npm run build` verts en local (CI · App éteinte) ; banc vert ; PR ouverte vers main,
checks GitHub verts ; **pas de fusion, pas de déploiement** (décision de Cowork / Ben).

## Rejouer le banc

```sh
KAIRO_PG_DIR=/tmp/kairo-pg-v3pages KAIRO_PG_SOCK=/tmp/kpg-v3p KAIRO_PG_PORT=54391 KAIRO_REST_PORT=54392 \
KAIRO_POSTGREST_PORT=54393 KAIRO_SIM_PORT=54394 KAIRO_BENCH_APP_PORT=3155 KAIRO_SIM_TRACE=1 \
POSTGREST_BIN=/opt/homebrew/bin/postgrest KAIRO_BENCH_OUT=/tmp/kairo-v3pages-out \
KAIRO_BENCH_EXTRA="$PWD/docs/plans/admin-v3-pages/bench/check_pages.py" docs/plans/admin-lot-5/bench/run.sh
```

`KAIRO_SIM_TRACE=1` : la passerelle du banc note chaque requête vers PostgREST, c'est ce qui compte les appels par
page. Données inventées (`example.org`), rien ne sort de la machine.

## Décisions prises en route

- **Recherche de Support** : `findAccountsAction` (même RPC que la palette) rend `null` sur un échec ; l'action de la
  palette avalait l'erreur, la page aurait affiché « aucun compte » à tort.
- **Palette posée sur un compte** (`openAdminPalette(compte)`) plutôt qu'un second jeu de gestes sur la page : aperçu,
  confirmation et journal restent ceux de la palette.
- **Limite du formulaire** : `SUPPORT_RATE` recopie la règle `('support', 5, 3600)` de la 240 (aucune lecture gardée ne
  l'expose, et la page ne fait pas un appel de plus pour une phrase) ; un test relit la dernière migration qui la pose.
- **Cibles tactiles** : 44 px sur tout ce que ces pages ajoutent. Les cinq onglets de l'en-tête font 37 px au
  téléphone : navigation d'avant ce chantier, laissée telle quelle (interdit du brief), à reprendre avec la sidebar.

## Ce que la refonte sidebar devra déplacer

Les deux entrées dans la navigation (et retirer les quatre liens d'appoint) ; les blocs suppressions / suspendus de
Santé et le pli Journal de Comptes, doublons assumés d'ici là.
