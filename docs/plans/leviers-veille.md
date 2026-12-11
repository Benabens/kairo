# Plan — Leviers alimentés par le MCP (fiches « cibles de compétences ») + sidebar rétractable (17/11/2026)

Brief Cowork `~/.cowork-bridge/briefs/kairo-leviers-veille.md`, worktree `worktrees/leviers-veille`.
Orchestrateur : cette session.

## Objectif

1. Une fiche de veille peut être une **cible** : « ce que je viserais pour devenir <rôle> en 2026 »
   (post LinkedIn, roadmap) — rôle visé, capture du post, compétences avec priorité, projets à faire
   (cochables), sources [{titre, url, auteur}], notes. Créée / lue / modifiée / retirée par le MCP,
   pour tous les comptes (RLS), descriptions utilisables par ChatGPT.
2. Leviers › Veille : fiches aérées (vignette cliquable → agrandie, puces, projets cochables,
   sources), « compétences les plus demandées » à travers les fiches.
3. Ce qui apparaît en bas des pages d'Entraînement avec des sources (la liste « Vues en vrai »,
   vérifié en prod le 17/11 : c'est le seul bloc sourcé en bas d'Entraînement) **quitte
   Entraînement** et se lit dans Leviers › Veille. Les questions restent servies en séance (le
   moteur ne change pas) ; seule leur liste déménage.
4. Sidebar principale rétractable (rail d'icônes, ⌘\ / Ctrl+\, état mémorisé), sous-navigation
   d'Entraînement intégrée proprement.

## Décisions

- **Une seule table** : `skill_post` étendue (migration 222, additive) plutôt qu'une table de plus —
  une cible EST une fiche de veille (mêmes compétences, même agrégat « les plus citées »).
  Colonnes : `role`, `skill_priority` (jsonb {clé: 'core'|'useful'|'bonus'}), `projects` (jsonb
  [{title, detail?, done}] ≤ 30), `sources` (jsonb [{title?, url https, author?}] ≤ 10), `notes`,
  `image_path` + `image_mime` + `image_bytes`. Formes vérifiées par des fonctions SQL (CHECK).
- **Image** : bucket PRIVÉ `skill-post-images`, chemin imposé `<compte>/<fiche>.<ext>` (CHECK sur la
  ligne), dépôt admis seulement au chemin d'une fiche du compte (comme `interview-files`), 5 Mo,
  jpeg/png/webp, lecture par URL signée courte. Ajouté à la suppression de compte (209 reprise) et
  à `ACCOUNT_BUCKETS`.
- **MCP** : `ajouter_veille` étendu (rôle, image URL ou base64, priorités, projets, sources, notes) ;
  nouveaux `modifier_veille` (champs + cocher un projet) et `retirer_veille`. Les trois en **solo**
  (sans confirmation, annulables 7 jours) : privés au compte, ne touchent que la veille.
  Image par URL : https seulement, hôte public vérifié à la connexion (pas d'IP privée / localhost,
  pas de rebinding), 4 Mo, type vérifié par les octets, redirections suivies à la main (3, revérifiées).
- **Captures sans Storage côté MCP** (le rôle `kairo_mcp` n'a aucun droit Storage, choix S3 gardé) :
  le MCP inscrit sur la fiche le chemin et `image_sha256`, dépose les octets dans
  `skill_post_image_inbox` ; l'app les range dans le bucket à la lecture de Veille, seulement si
  l'empreinte correspond (une capture annulée ou remplacée n'est jamais rangée).
- « Vues en vrai » : nouvel onglet `/leviers/vues-en-vrai` (lecture) ; elles restent servies en
  séance d'Entraînement.
- « Les plus demandées » : une compétence compte une fois par fiche (règle 221) ; la priorité
  « indispensable » est montrée à côté du compte, jamais un poids inventé.

## Étapes et exécutants

| # | Étape | Exécutant | Vérif |
|---|---|---|---|
| 1 | Migration 222 + rollback + tests SQL | moi | `tests/pg/embedded.sh` |
| 2 | Lib pure `lib/leviers/veille.ts` (forme d'une cible, nettoyage, agrégat) + tests | moi | `npm test` |
| 3 | App : db / actions / page Veille (fiches, lightbox, projets cochables, Vues en vrai) | moi (skills UI) | tsc, eslint, test, build, Chrome 1440/390 |
| 4 | Retirer « Vues en vrai » des pages d'Entraînement | moi | navigateur |
| 5 | Sidebar rétractable + sous-nav Entraînement | sous-agent Opus (fichiers shell seulement) | relu par moi + Chrome |
| 6 | MCP : 3 outils, copies générées, tests | moi | `npm run verify` |
| 7 | prelaunch | moi | rapport |
| 8 | PR, CI, 222 en prod, déploiement app + MCP, fiche « Forward Deployed Engineer 2026 » par le MCP, vérif prod | moi | prod |

## Critère de fin

PR fusionnée CI verte, 222 appliquée en prod, app et MCP déployés, la fiche FDE 2026 ajoutée par le
MCP sur le compte de Ben s'affiche dans Leviers › Veille, plus rien de sourcé en bas d'Entraînement.

## État

- 17/11 : plan écrit, exploration faite.
- 17/11 : étapes 1 à 7 faites — 222 + tests SQL (45 verts), app (tsc, eslint, 1 417 tests, build,
  Chrome 1440 / Playwright 390), sidebar (sous-agent, relue), MCP (`npm run verify` : 688 tests),
  prelaunch 0 🔴 (`docs/audits/prelaunch/PRELAUNCH-AUDIT-2026-11-17-leviers-veille.md`). Reste l'étape 8 (PR → prod).
- 17/11 22:35 : PR #181 ouverte, CI · MCP verte (102752dd). **Attente : 222 à appliquer par Cowork** (demande envoyée au pont). Ensuite : fusion #181, `./deploy.sh` depuis `worktrees/deploy`, redéploiement `kairo-mcp`, fiche « Forward Deployed Engineer 2026 » par le MCP, vérification de /leviers/veille et /leviers/vues-en-vrai en prod, worktree supprimé.
