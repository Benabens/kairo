# Entretien complet dans la fiche (exercices, transcription, réponses, compte rendu)

Chantier ouvert le 11/12/2026 (brief Cowork `cl-20261211-183021-6149`), choix de Ben le 14/12. Branche et worktree `entretien-transcription`. Vocabulaire : `CONTEXT.md` › « Entretien : ce qui s'y est dit ».

## Objectif

Qu'un entretien entier vive dans sa fiche (`/entretiens/<id>`) et s'y lise bien, au lieu d'être collé en texte brut dans Notes (Infosys du 09/12 : 28 264 caractères d'export pour un champ qui en accepte 20 000).

## Choix de Ben (14/12, sur le labo à 8 décisions)

1. **Lecture** = un mélange de D et E, en deux blocs qui s'ouvrent par leur en-tête. **Exercices**, ouvert : une question de l'intervieweur = un exercice ; liste des questions à gauche, un clic fait remonter l'exercice dans le volet de droite, la liste reste, la page ne bouge jamais. **Transcription**, fermée : les moments à gauche, le texte à droite, même geste.
2. **Bruit** : l'essentiel seulement. Le texte d'origine n'est pas une fonction de l'écran ; il est rangé pour les LLM (outil MCP `entretien`, argument `transcription`) et dans l'export du compte.
3. **Compte rendu** : option C, petit panneau discret à droite.
4. **Réponses** : celles que Copilote souffle pendant l'appel sont abandonnées (ni importées, ni montrées). Par exercice, « Ce que j'ai répondu » et « Réponse », masquées, révélées séparément. « Réponse » est écrite par l'IA de Kairo (modèle suivi automatiquement, 5.5 au plus), comptes payants seulement ; le compte de Ben passe par son abonnement Claude.
5. **Trou de 20 min** : ignoré, aucun marqueur. 6. **Voix** : « Moi » / « Eux ». 7. **Recherche** : oui. 8. Aucune mention « transcription automatique » ni des conditions d'écoute.

Écarté du plan du 11/12 : tables `interview_session` / `interview_utterance` / `interview_suggestion`, lignes « À dire — suggérée par Copilote », fil du « reste de l'entretien », marqueur de trou, répliques brutes à l'écran, bouton d'import dans l'app (l'import demande un découpage en questions : c'est Claude qui le fait, par le MCP).

## Ce qui est construit

| Morceau | Où |
|---|---|
| Base (migration **249**, additive) : `interview_transcript` (répliques nettoyées, compte rendu, export d'origine dans `raw`), `interview_moment` (plages de répliques, rattachées à leur exercice), `interview_reference` (une réponse par exercice) ; RPC `interview_reference_request` / `_work` ; RLS + `paywall` ; export du compte | `supabase/migrations/249_interview_transcript.sql`, retour `supabase/rollback/249_…`, tests `scraper/tests/test_interview_transcript_db.py` |
| Import : `importer_transcription` (aperçu, confirmation, annulation 7 jours) ; mêmes écritures qu'`ajouter_exercices` / `ajouter_reponse` ; rien n'est écrit dans Notes ; `entretien` rend moments, compte rendu et, sur demande, la transcription ou l'export d'origine | `mcp/src/kairo/transcription.ts`, `mcp/docs/entretiens-ecriture.md` |
| Réponses de référence : le worker les écrit (`llm_job` type `interview_reference`), quota et plafonds vérifiés avant l'appel ; il lit la question, jamais la réponse de la personne | `scraper/interview_reference.py`, `docs/LLM-ROUTING.md` |
| Fiche | `app/src/components/interviews/{exercises-block,transcript-block,summary-card,fold-card,use-panes,reference-answer}.tsx`, `app/src/lib/interviews/transcript.ts` (pur, testé), `app/src/styles/entretien.css` |

Ouvert aux comptes abonnés par défaut (`KAIRO_REFERENCE_PUBLIC=0` sur `kairo-llm-worker` coupe, `docs/LLM-ROUTING.md`) ; **40 réponses par mois et par compte abonné** (`interview_references_per_month`), chiffre à confirmer par Ben.

## État au 15/12/2026 : en prod

- Migration **249** appliquée le 15/12 (transaction, contrôle relu : RLS + `paywall` sur les trois tables, `anon` sans droit, catalogue d'export à 86 tables sans aucun « copilote »). Elle reprend les phrases de l'export écrites par la 234, passée après la 241 en prod.
- PR #274 (tout le chantier) et #275 (`corriger` : rétablir un mot déformé par la reconnaissance, l'export d'origine gardant ce qui a été entendu) fusionnées ; app, `kairo-llm-worker` et `kairo-mcp` (Railway) déployés.
- Entretien Infosys du 09/12 importé : 3 questions en exercices, 35 répliques, 8 moments, 112 mots rétablis, 55 paroles écartées ; ses 3 réponses de référence écrites (Haiku 5.5, abonnement) ; Notes ramenées à leur partie courte (ancienne version : `~/Documents/Infosys-interview-2026-12-09/Notes-Kairo-avant-le-2026-12-15.md`).

Reste :
- **Ben** : confirmer le quota de 40 réponses de référence par mois et par compte abonné.
- **Mac** : `com.ben.kairo-llm-worker` tourne avec le code d'avant (lancé le 12/12) ; tant qu'il n'est pas redémarré, il prend une demande de réponse de référence du propriétaire avant le worker des captures et la ferme (« kind inconnu »). `launchctl kickstart -k gui/$(id -u)/com.ben.kairo-llm-worker`. L'autodéploiement ne relance que le worker des captures.
