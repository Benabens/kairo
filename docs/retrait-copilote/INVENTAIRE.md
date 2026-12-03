# Retrait du copilote — inventaire (02-03/12/2026)

Décision de Ben (02/12/2026) : le copilote (extension Chrome + worker qui remplissait les
formulaires) ne sert pas ; Claude ou ChatGPT remplissent les candidatures par le connecteur MCP.
Règle du tri : **utilisé par le MCP ou par l'app hors copilote → gardé, avec la raison ; sinon
retiré.** Ancienne doc du copilote : `docs/archive/copilote/`. Plan : `docs/plans/retrait-copilote.md`.

## Retiré (code, PR `retrait-copilote`)

| Élément | Ce que c'était |
|---|---|
| `extension/` (528 fichiers) + `.github/workflows/extension-publish.yml` | L'extension Chrome et sa publication sur le Web Store |
| Routes `app/src/app/api/copilot/*` (answers, attestations, auth ×8, batches, config, documents, runs ×9) | L'API de l'extension |
| `supabase/functions/copilot-pair/` | Fonction edge d'appairage (code d'appairage) |
| `lib/copilot*.ts`, `send-queue.ts`, `employer-limit.ts`, `fiche-intent.ts`, `components/copilot/` | Client, serveur, file « À envoyer », bouton « Postuler », plafond par employeur côté copilote |
| Réglages › Copilote (appairage, consentement, « je clique / envoi auto », étapes) | Onglet renommé **Profil candidat** : profil et Documents gardés, le reste retiré ; `#copilote` y mène encore |
| `/aide/extension` | Page d'aide de l'extension (l'entrée Aide mène au guide MCP de la landing) |
| `scraper/copilot_worker.py`, `Dockerfile.copilot`, LaunchAgent `com.ben.kairo-copilot-worker` | Le worker (Railway `kairo-copilot` + Mac) |
| `scraper/apply/copilot.py`, `fill.py`, `retained.py`, `skills.py`, `ats.py` | Remplissage par l'extension (champ par champ, réponses retenues, détection d'ATS du navigateur) |
| `copilot_bench.py`, `copilot_forms_bench.py`, `bench/forms*`, `bench/ada`, `bench/education`, 28 `test_copilot_*` | Bancs et tests du copilote seul |
| `deploy.sh` : `NEXT_PUBLIC_KAIRO_EXTENSION_*` | Identifiant / lien Store de l'extension |
| Textes : app (fiche, Inbox, paywall, offres mortes), MCP (`pdf_cv_adapte`), docs vivantes | Reformulés sans le copilote |

## Gardé, et pourquoi

| Élément | Raison |
|---|---|
| `scraper/apply/planner.py` + `profile.py`, `expects.py`, `figures.py`, `research.py` | **Le MCP s'en sert** : `preparer_candidature` → job `apply_job` `plan` / `llm_job` `apply_plan`. La qualité de remplissage passe par lui. Les règles du copilote qu'il couvrait (langues, rôles, droit au travail, questions à poser) ont leurs tests sous `test_planner_*` |
| `scraper/apply/grades.py`, `attestation.py` | Règles de remplissage réutilisables (notes, cases d'attestation) ; branchées nulle part aujourd'hui, gardées pour le MCP |
| `kairo-apply` (Railway) + `apply_worker.py`, `apply/cloud.py` | **Le MCP en a besoin** : plan du dossier et essai à blanc |
| Profil candidat, réponses sensibles (`apply_profile`, `apply_profile_secret`), Documents (CV, relevé) | L'app et le MCP (`preparer_candidature`, réponses sensibles du profil). **Repris du copilote** : seul son worker faisait connaître au planificateur les documents déposés dans Réglages (relevé de notes) ; c'est maintenant le job `plan` d'`apply_worker.py` (test `test_the_plan_sees_the_documents_left_in_the_settings`) |
| `application_official_form` (112), politique de stockage du relevé (113) | Adresse où candidater ; documents du compte |
| Mon CV, jury, `pdf_cv_adapte` | MCP et app ; seul le texte « pour le copilote » change |
| `/legal/extension` | La fiche du Chrome Web Store pointe dessus : à garder tant qu'elle est en ligne |
| `application_event.source = 'copilot'`, libellé de la timeline, canal « copilot » des statistiques (propriétaire) | Historique déjà écrit ; la section des stats dit « retiré le 02/12/2026 » |
| `copilot_run` dans `mcp/src/kairo/annulation.ts` | Le MCP saute une table absente : rien à changer avant ni après la 234 |
| Règles de recandidature / « en process » (`company-process.ts`, `reapply`) | Logique de l'app (fiche, Entreprises) et du MCP (`recandidature.ts`) |

## Services et infra

| Élément | État |
|---|---|
| Railway `kairo-copilot` (`ccfac85b-…`, ~0,6 $/mois) | **Arrêté le 03/12** : déploiement retiré (`railway down`), redéploiement automatique coupé (watch pattern `docs/archive/copilote/RETIRE-NE-PAS-REDEPLOYER`, était `scraper/**`), service et variables gardés. Suppression définitive : sur confirmation de Ben |
| LaunchAgent `com.ben.kairo-copilot-worker` (Mac) | **Déchargé**, plist mise de côté dans `~/Library/LaunchAgents/disabled/` |
| Railway `copilote-relay` | **Pas Kairo** : c'est l'app macOS/iOS « Copilote » (`~/Projects/copilote-ios`). Non touché |
| Fonction edge `copilot-pair` (Supabase) | Retirée du dépôt ; **encore ACTIVE en prod** (suppression refusée à la session par le garde-fou : à faire par Ben, `supabase functions delete copilot-pair --project-ref ealoldcwufvzytyhonpi`). Tant qu'elle vit, une extension peut encore s'appairer (session de son propre compte) sans écran pour la révoquer ; la 234 fermera ces sessions. Source : `git show 251f5662:supabase/functions/copilot-pair/index.ts` |
| Extension sur le Chrome Web Store | Rien fait (consigne). À dépublier par Ben ; ensuite seulement, retirer `/legal/extension` |
| Variables Vercel `NEXT_PUBLIC_KAIRO_EXTENSION_*`, variables de `kairo-copilot` | Plus lues ; à supprimer avec le service |
| `~/.cowork-bridge/autodeploy.sh` (`kickstart … kairo-copilot-worker`) | Sans effet une fois l'agent déchargé ; ligne à retirer par Cowork |

## Base (migration 234, ÉCRITE, NON APPLIQUÉE)

`supabase/migrations/234_retrait_copilote.sql` — **destructive** : à appliquer seulement après le
13/12/2026 (base en 402 jusque-là) **et** avec la confirmation de Ben qu'il accepte de perdre les
données du copilote. Le code déployé ne dépend pas d'elle (fonctionne avant comme après).

- Supprime : tables `copilot_batch`, `copilot_run`, `copilot_task`, `copilot_field_outcome`
  (+ vue `copilot_first_try`), `copilot_pairing`, `copilot_dossier`, `copilot_answer`,
  `attestation_choice`, `attestation_wording` ; 15 fonctions `copilot_*` / `attestation_owner_defaults` ;
  le déclencheur `copilot_run_close_with_application` sur `application` ; la règle d'abus `copilot_batch`.
- **Ferme les sessions Supabase des extensions encore appairées** (`auth.sessions` de `copilot_pairing.session_id`, ce que faisait la déconnexion de Réglages) : sans la table ni l'écran, plus personne ne pourrait les révoquer. Testé : la session de l'extension part, celle du navigateur et celle d'un autre compte restent. Le retour arrière ne les rend pas (l'extension se ré-appaire).
- Réécrit sans elles : `apply_platform_stats`, `launch_stats`, `mail_found_undo`,
  `kairo_account_export_catalog`.
- Garde : `application_official_form`, stockage du relevé, `apply_job`, `application_event.source`.
- Testée sur la base de répétition : 234 appliquée → aucun objet du copilote ; tests `*_db` verts
  avant (233) et après (234) ; 234 puis retour arrière → schéma identique à la 233 (`pg_dump`
  comparé, seul un CHECK équivalent change de parenthèses).

Effets connus, acceptés :
- après la 234, une carte que le copilote avait remplie sans l'envoyer (aucune étape) compte comme
  « intacte » pour « Annuler » du Courrier (`mail_found_undo`) et `retirer_du_pipeline` (MCP) ;
- les retours arrière d'anciennes migrations (093, 176, 191, 210, 223, 224, 227) recréent des
  fonctions qui lisent `copilot_run` : rejouer d'abord le retour arrière de la 234.

**Avant de l'appliquer** (Cowork), sauvegarder les données :

```sh
pg_dump "$DB_URL" --data-only \
  --table=public.copilot_batch --table=public.copilot_run --table=public.copilot_task \
  --table=public.copilot_field_outcome --table=public.copilot_pairing --table=public.copilot_dossier \
  --table=public.copilot_answer --table=public.attestation_choice --table=public.attestation_wording \
  -f copilote-donnees-$(date +%F).sql
```

Retour arrière : `supabase/rollback/234_retrait_copilote_down.sql` (structure de la 233 extraite par
`pg_restore -L`, fonctions d'avant, règle d'abus), puis recharger ce fichier de données.

## Gain

- Railway : ~0,6 $/mois (`kairo-copilot`), un service et un build de moins à chaque push du scraper.
- Supabase : le copilote sondait `copilot_run` (~17 000 GET/jour, ~678/h) jusqu'au 01/12 ;
  depuis LISTEN/NOTIFY (230), plus qu'une connexion d'écoute par worker (Railway + Mac) : le
  retrait en enlève deux et coupe ce qui restait de lectures du copilote. Le gros du gain
  d'egress était déjà pris le 01/12.
