# Chantier mcp-findings — remarques du scan OpenAI (08/12) sur les outils MCP

Objectif : lever les 6 remarques du scan du portail OpenAI (non bloquantes, « peut mener à un refus »).

| Remarque | Décision |
|---|---|
| `ajouter_veille`, `modifier_veille` : `openWorldHint: false` mais touchent un système tiers | Vrai : `image_url` fait télécharger l'image par le serveur sur un site tiers (`fetchImage`). → `openWorldHint: true` + justification (lecture seule d'une image publique, rien publié). |
| `appliquer_crible`, `annuler_crible` : nom peu clair | → `appliquer_corrections_cv`, `annuler_corrections_cv` |
| `leviers` : nom peu clair | → `activites_hors_candidatures` |
| `recandidater` : nom promotionnel / incohérent (c'est une lecture) | → `offres_apres_refus` |

Compatibilité : `aliases` sur la définition d'outil ; le registre les résout en `tools/call`, jamais dans `tools/list`.
Titres anglais clairs + première phrase de description exacte pour les outils renommés.

Étapes : socle alias (registre + test) → renommages + références (docs, évals, tests, guide de l'app, instantané) →
justifications → `npm run verify` dans mcp/ → `npm run openai:package` → `sync:mcp-tools` + tests de l'app → PR (pas de fusion).

Critère de fin : tests mcp verts (typecheck, biome, test, build), paquet régénéré, PR ouverte avec le récap.

## État (11/12)
Fait : alias dans le registre, 4 renommages, veille en monde ouvert, justifications, docs, évals, guide de l'app, instantané.
Vérifié : mcp typecheck 0, biome (2 remarques déjà sur main), 745/745 tests, build, `openai:package` ;
app tsc 0, eslint `src/lib/mcp` 0, tests mcp-* + legal 33/33. PR ouverte, non fusionnée.
