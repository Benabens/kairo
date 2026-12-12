# Admin v2, lot 5 (dernier) : support, parcours des inscrits, finition

Brief : `~/.cowork-bridge/loop/etat/kairo/briefs/admin-lot-5.md`. Références : `docs/plans/admin-v2-recherche.md`
§ (d) 4 « Parcours » et 7 « Support », code des lots 1 à 4.

## Objectif

Fermer l'admin v2 : écrire à un compte et retrouver ses messages sans que l'app lise Gmail ; montrer le parcours
des inscrits (`kairo_funnel()`) ; finir la page (téléphone, Santé quand plus de trois tâches sont en retard,
cohérence entre onglets, vitesse des RPC mesurée).

Critère de fin : tests TS d'abord, `tsc` / `eslint` / `npm test` / `npm run build` verts ; banc Playwright sans
fenêtre 1440 et 390 sur les cinq onglets, la fiche et la palette (0 erreur console, 0 débordement) ; ADMIN.md
« Ce que couvre /admin » ; prelaunch sans point bloquant ; PR ouverte, CI verte, NON fusionnée.

## Décisions

- **Aucune migration.** Tout ce qu'il faut est déjà en base : `admin_overview().funnel` (245 → 237), mesures
  `*_age_min` (248 + sentinelle). Owner-only inchangé : `adminSupabase()` + `admin_guard` ; non-propriétaire → 404.
- **Support sans lecture de Gmail** (décision par défaut de Ben) : `lib/admin/support.ts`.
  - « Écrire » : `mailto:` (chaque côté du dernier `@` encodé ; adresse invalide → pas de lien).
  - « Voir ses messages » : `https://mail.google.com/mail/u/0/#search/"<adresse>"`, nouvel onglet. L'adresse entre
    guillemets retrouve les mails du formulaire (l'adresse est dans le sujet et le corps ; `replyTo` = la personne).
  - Ce matin › Support : `#search/subject:"Un souci, une idée"`, construit depuis `SUPPORT_SUBJECT`, la constante
    qu'envoie `/api/support` (plus de chaîne recopiée). Le `?` final est retiré : la recherche Gmail le traite mal.
  - Palette : « Écrire à … » et « Voir les messages de … » (nouveau plan `link` : la palette se ferme, rien n'est
    écrit, rien au journal).
  - Pas de table `support_message`, pas de jeton Sentry.
- **Parcours dans Argent**, pas dans Ce matin : la recherche (§ d-4) ne le place pas ; Ce matin reste une lecture de
  30 s, et le parcours se lit à côté de « D'où viennent les abonnés ». Six étapes en mots (Inscrits, Profil rempli,
  Abonnés, Ont gardé une offre, Ont candidaté, Ont relié Claude), barre sobre en part des inscrits (une teinte,
  pas de piste, extrémité arrondie, skill dataviz), nombre et part en texte ; « payent aujourd'hui » et
  « résiliés » dans une phrase à part ; tableau semaine par semaine replié (semaines de moins de 14 jours
  marquées « récente » : leur parcours n'est pas fini). Aucun chiffre d'activation en tête.
- **Santé, la mesure d'abord** (3 b) : une tâche mesurée par la sentinelle est jugée sur son âge mesuré, à l'heure du
  contrôle, avec la règle exacte de `railwayProblems` ; puis le nom dans la phrase ; puis l'horaire. La phrase de
  l'étape est coupée à 300 caractères : au-delà de trois retards, elle ne nomme plus tout ; la page le dit.
- **Téléphone** (3 a) : `.adm-stack` (≤ 640 px) transforme une table en lignes empilées (en-tête masqué,
  `data-label` devant chaque valeur) ; appliqué aux travaux et au tableau du parcours.
- **Cohérence** (3 c) : têtes de section identiques (titre puis précision, plus de précision poussée à droite) ;
  pourcentages au même format partout (espace fine insécable, comme Intl dans Santé : « 30 % » ne se coupe plus) ;
  dans le tableau par semaine, une étape à zéro n'a pas de part (« 0 » au lieu de « 0 / 0 % ») et à 390 la part est
  entre parenthèses (« 1 (100 %) », pas « 1 100 % »). Ligne de travail sans erreur : pas de « Erreur — » à 390.

## Étapes et état (11/12/2026)

1. Support : liens fiche, palette, Ce matin — fait (tests `admin-support`, `admin-palette`).
2. Parcours dans Argent — fait (tests `admin-funnel`).
3. Santé mesure d'abord + note « phrase coupée » — fait (tests `admin-health`).
4. Tables empilées, cohérence — fait (test `admin-core › percent`).
5. Banc `docs/plans/admin-lot-5/bench/` — fait : 80/80 (`bench-report.json`), captures dans ce dossier.
6. Revue des captures — fait en deux fois.
   - 11/12, **à l'œil, sans la skill** (noté à tort « design-critique ») : « 0 / 0 % » répété dans le tableau par
     semaine (une étape à zéro n'a plus de part), « 1 100 % » à 390 (part entre parenthèses), « Erreur — » inutile à
     390 (masqué), précision de la section des travaux poussée à droite (alignée sur les autres).
   - 12/12, **skill `design-critique` invoquée** sur matin, argent-parcours, sante, fiche et palette-ecrire, à 1440 et
     390. Aucun défaut critique. Sept défauts du lot 5, corrigés :
     1. Parcours : deux filets à 12 px d'écart sous le titre (un seul reste).
     2. Tableau par semaine à 1440 : un nombre avec part était plus haut que le « 0 » voisin (même ligne de base).
     3. Même tableau à 390 : valeurs collées à droite sous un libellé à gauche (`.stats .num` gagnait ; à gauche).
     4. Ce matin › Support à 1440 : phrase hors de la colonne de texte de la file (alignée, 96 + 16 px).
     5. Palette : « Pour Écrire à, choisis le compte » → « Écrire à : choisis le compte ».
     6. Parcours : « 0 a résilié » → « aucun n'a résilié » (pareil pour l'accès payant).
     7. Support au doigt : le lien « Voir les messages » n'avait que la hauteur du texte (44 px). Règle
        `pointer: coarse`, que le banc ne mesure pas.
   - Rien à corriger sur la fiche ni sur Santé dans le lot 5. Contraste calculé depuis les jetons : `ink-3`, `danger`,
     `warn` et `accent` ≥ 5,0:1 sur les trois fonds (seuil 4,5:1).
   - Vu, laissé (lots 1 à 4) : accord de « Notation des offres bloqué » (Ce matin, figé par un test) ; double filet des
     listes `.adm-rows` (IA, Santé) ; « · » en tête de « demandée par la personne » (Santé › Suppressions) ; ligne
     choisie de la palette plus sombre que son fond, peu marquée ; Santé longue à 390 (travaux empilés).
   - Après correction : tsc, eslint (0 erreur), npm test (1494 réussis, 0 échec, 2 sautés), build et banc 80/80 rejoués,
     captures refaites.
7. Revue du code (mp-code-review, deux axes en parallèle) — fait, corrigé : texte à 10,5 px (plancher 11 px),
   rayon brut (→ `--r-0`), tableau du parcours coupé à 320 px à 390 (spécificité, vérifié par le banc), pourcentages
   à espace simple dans IA et Santé, info-bulle « Inscrits » (période, pas une semaine), barre plafonnée à 100 %,
   clé de `sum` réduite aux nombres, banc sans abonné Stripe, « paient aujourd'hui » qui comptait les mois offerts
   (→ « ont l'accès payant, mois offerts compris »).
8. ADMIN.md « Ce que couvre /admin » — fait.
9. Prelaunch de tout /admin — fait (rapport local, non versionné : `docs/audits/prelaunch/PRELAUNCH-AUDIT-2026-12-11-admin.md`) :
   0 🔴. 🟠 au déploiement, hors de ce lot : migrations 247 / 248 à confirmer en prod (`supabase migration list
   --linked`) ; droits de la clé Stripe live (mois offerts = écriture d'abonnements, détail des paiements = lecture
   des factures et remboursements, alors que `docs/BILLING.md` décrit une clé sans ces droits) ; Next 15.5.28 →
   15.5.29 (alerte sur les cookies en runtime Edge, déjà notée le 06/12, sur une branche à part). 🟡 corrigé : la
   raison d'une suspension est vérifiée comme texte avant `trim()`.
10. PR #264 vers main, non fusionnée (l'orchestrateur fusionne). Aucun contrôle GitHub ne tourne dessus : CI · App,
    Scraper et Bout en bout sont désactivées à la main ; les vérifications ci-dessus sont locales.

## Mesures

Banc : `POSTGREST_BIN=… docs/plans/admin-lot-5/bench/run.sh` (Postgres embarqué + PostgREST + faux Auth, données des
lots 3 et 4 + `seed-funnel.sql`). Vitesse de chaque RPC de lecture sous le rôle `authenticated`, jeton signé pour le
propriétaire (jamais service-role), 2 appels de chauffe puis 15 mesurés (`rpc-timings.json`) — cible < 200 ms :

| RPC | médiane | p95 |
|---|---|---|
| `admin_overview` | 2,4 ms | 3,9 ms |
| `admin_accounts` | 1,2 ms | 2,1 ms |
| `admin_accounts_money` | 1,0 ms | 1,1 ms |
| `admin_audit_recent` | 0,9 ms | 1,0 ms |
| `admin_jobs_health` | 0,9 ms | 1,0 ms |
| `admin_health` | 0,9 ms | 1,2 ms |
| `admin_money_detail` | 1,1 ms | 1,3 ms |
| `admin_ai_detail` | 0,9 ms | 1,1 ms |
| `admin_account` | 1,0 ms | 1,5 ms |
| `admin_account_timeline` | 0,7 ms | 0,8 ms |
| `admin_account_search` | 0,6 ms | 0,7 ms |

Les onze refusent un compte non propriétaire (même jeton `authenticated`). Le banc est petit (une dizaine de
comptes) : ces chiffres disent que les RPC ne font rien d'absurde, pas ce qu'elles coûteront à 1 000 comptes ; en
prod, la mesure se refait sous `authenticated` avec le jeton de session du propriétaire.

Playwright (sans fenêtre, Chromium headless shell) : 80/80 — cinq onglets + fiche (`?compte=`) + page compte + palette
à 1440 et 390, 0 erreur console, 0 débordement (y compris tableau du parcours ouvert et palette ouverte), liens
support exacts, parcours avec ses six étapes (abonnés Stripe compris) et tableau entier à 390, travaux empilés à 390 (en-tête masqué, aucun défilement de côté), non-propriétaire → 404 sur les cinq
onglets.

## Limites connues

- Un retard **mesuré** par la sentinelle reste « En retard » même si elle s'est arrêtée depuis : c'est un créneau
  manqué constaté, pas une déduction de l'horaire (« une sentinelle arrêtée ne prouve aucun retard » vise la
  déduction). L'arrêt lui-même se voit sur la ligne « Contrôle horaire ». Choix discuté en revue, gardé.

- Les travaux montrent encore `last_error` brut quand il n'a pas de traduction : `admin_jobs_health` (241) ne
  renvoie pas `error_kind` ; l'ajouter demande une migration (hors de ce lot).
- Gmail : `/u/0/` ouvre le premier compte Google connecté du navigateur ; si la boîte de `ben@kairocareer.app` n'est
  pas la première, la recherche s'ouvre dans la mauvaise boîte (changer de compte dans Gmail garde la recherche).
- Le parcours compte le compte interne de la sentinelle parmi les inscrits (`kairo_funnel` n'exclut que le
  propriétaire, 237) : en prod, un inscrit de trop au plus.
