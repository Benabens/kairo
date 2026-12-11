# Historique de Kairo (journal détaillé)

> Ancien contenu de CLAUDE.md, déplacé le 04/10/2026 pour alléger le contexte des agents. Référence : chercher ici (grep) le détail d'un chantier ; CLAUDE.md ne garde que les règles et l'état.
>
> L'état courant est dans `CLAUDE.md`. Le bloc « ⚡ État » ci-dessous date du 03/10 ; les entrées récentes sont en fin de fichier (dernier résumé : « 06 → 09/10/2026 »).

# KAIRO — Career CRM

## ⚡ État : étape 4 TERMINÉE + scoring local gratuit + DÉPLOYÉ sur Vercel (#38) + **sessions corrigées + Google (#40, #43 ; migration 014 APPLIQUÉE)** + **Candidater phase 1 (#44, dry-run Greenhouse, migration 015 APPLIQUÉE)** + **Réseau : contacts + Capture (28/09, migrations 013 → 024)** + **choix du labo épure appliqués, reseau fusionnée, 024 en prod (01/10, `1dc853f`)** + **dossier : re-préparation sans perte + questions sensibles fermées dans la fiche (01/10, `7636fbe`, migration 027 APPLIQUÉE)** + **essai à blanc qui juge la vraie page (03/10)**

Étapes 1-4 validées. L'app est authentifiée (magic link mono-utilisateur, faille anon refermée),
le scraper tourne seul (cron GitHub Actions 06:00 UTC + bouton « Scanner maintenant »),
les alertes Resend sont prêtes (simulation sans clé), et l'espace Programmes est alimenté
(MLH, Devpost, confs.tech, watcher de pages officielles).
**Scoring** : ~15 500 offres en base, backlog écoulé le 15/09 (0 sans score) ; les runs CI tournent
sans clé LLM, donc les nouvelles offres restent NULL jusqu'au rattrapage local **gratuit** par lots :
`cd scraper && uv run python rescore.py --limit 300`
(backend `claude-cli` via `KAIRO_LLM_BACKEND` dans `scraper/.env`, reprise après Ctrl-C, jamais
de score inventé). La cible de déploiement reste `ANTHROPIC_API_KEY` + `--backend sdk` (workflow).
**⌘K** cherche sur tout le catalogue côté serveur (écartées et non scorées comprises, tous espaces).
**Inbox (17/09)** : paliers de score avec compteurs (Excellent 90+ … Faible, + Écartées / Non scorées chargées au clic),
tri Score / Échéance / Fraîcheur, regroupement (palier, horizon, âge, entreprise, lieu), filtre Échéance, bascule
« Nouveaux », groupes repliables à en-tête collant, ligne « mis de côté » sous la liste ; barre de raccourcis flottante
supprimée (aide dans « ? »). Logique pure dans `app/src/lib/inbox.ts`. « Afficher plus » ne renvoie plus en haut.
**Deadlines** : règles (`scraper/deadlines.py` dans run.py + `backfill_deadlines.py`, 101 remplies le 17/09) puis **relecture LLM
gratuite** `cd scraper && uv run python deadlines_llm.py --limit 200` (claude-cli SEULEMENT, jamais en CI ; le LLM doit citer la
phrase, citation vérifiée, jamais de date inventée ; reprise via `deadline_llm_checked_at`, migration 011) — 1er lot 17/09 :
1 000 relues, +44 deadlines, 169 en base, 4 247 à relire. LinkedIn sans description = hors périmètre (option A refusée par Ben :
pas de `linkedin_fetch_description`). **Aujourd'hui (17/09)** : score sur les lignes Échéances ; compteurs explicites
(« 13 414 signaux… sur les 3 espaces, dont 6 919 dans Stages » : la sidebar compte l'espace courant, ce n'est pas un bug).
**Clics (17/09, #24)** : partout (Échéances / Relances / À trier d'Aujourd'hui, lignes Inbox, cartes et archivés du Pipeline) le **titre est un
vrai lien** vers l'annonce (`TitleLink`, ⌘-clic / clic milieu OK, `stopPropagation`) et **le reste de la ligne ouvre la fiche** (`openDrawer`,
plus aucune navigation vers /inbox) ; Entrée/Espace sur la ligne = fiche, sur le lien = lien (`openOnKey`) ; Échap rend le focus à la ligne.
**Scores provisoires (17/09, #24)** : un score de REPLI (raison `[heuristique]`, titre + société, LLM indisponible) est affiché comme
**provisoire** (badge pointillé `72~`, étiquette dans la ligne et la fiche), passe APRÈS une vraie note à score égal (`compareByScore`),
et le repli est **plafonné à 79** (`MOCK_CEILING`, plus jamais 100). Rattrapage du 17/09 (claude-cli gratuit, 22 min) : 3 705 renotées
(3 071 heuristiques + 212 sans version + 422 sans score), 0 échec ; moyenne 67 → 67, ↑ 1 657 / ↓ 1 550 ; des 196 anciens 90+, **20 seulement
confirmés** par le LLM ; plus aucun 100, 0 sans score.
**Tout traiter (17/09, #25)** : les **12** `rule_action=drop` à score > 0 (6 heuristiques 43→83 + 6 anciens LLM 10→65, toutes Senior/Staff/
Principal/Manager, toutes affichées sous « Pertinents ») sont **à 0** (`reset_dropped_scores.py`, règles re-appliquées, raison « [écarté par règles] … ·
ancien score N remis à 0 ») ; `db._merge` ne garde plus un score de REPLI heuristique quand les règles re-DROPpent (un vrai score LLM, si). Les 422
offres sans score du scan du matin renotées (claude-cli, 3 min 25, 0 échec) → **0 sans score**. **Deadlines : tout le backlog** relu par
`scraper/deadlines_all.sh` (boucle `nohup`, passes de 300, 3 workers, claude-cli SEULEMENT, reprise, journal `/tmp/kairo-deadlines-all.log`,
pid `/tmp/kairo-deadlines-all.pid`) : **4 398 relues en 23 min** (15 passes, 0 lot en échec), **+166 deadlines** (95 refus par la
validation, 0 date inventée), **338 en base**, **0 à relire** (#26) ; après un scan, relancer `cd scraper && nohup ./deadlines_all.sh &`.
**Exigences / éligibilité (17/09, #27, module À PART)** : `scraper/me.yaml` (profil réel : BA3, BSc 2027, master ~2029, jamais de temps plein
pendant un semestre, « pas encore » C++/CV/PyTorch/CUDA/embarqué, relevé EPFL manquant — lignes « # à confirmer »), `requirements.py`
(exigences par LLM claude-cli, une annonce par appel, **citation vérifiée sinon jetée**, durée relue dans la citation, reprise via
`requirements_checked_at`, périmètre stages à deadline < 60 j), `fit.py` (déterministe : `fit_verdict` bloquant | ok = administratif et
calendaire SEULEMENT ; `skill_gaps` informatifs, jamais `score`), `requirements_report.py` → **`docs/requirements-report.md`** (l'agrégat :
exigences par fréquence, acquis / partiel / manquant, citations). Migration 012 (additive). **Aucun écran, tri ni score touché** (décision de
Ben). 1er run 17/09 : **148 stages** à deadline < 60 j en 10 min, 0 échec, 242 exigences jetées (citation introuvable). **#28** : me.yaml tranché par
Ben (BA3 en escalier, BSc 2027-28, `earliest_start` 2027-02 : libérer un semestre est possible, seul un début avant février 2027 bloque par
**préavis** ; `academics` acquis / en cours / au programme avec codes de cours, jamais requalifiés en techno) → **38 bloquantes** (59 avant ;
master × 15, BSc final × 7, PhD × 4, préavis × 12) / 110 ok ; technos manquantes en tête SQL 31 · C++ 29 · JavaScript 27 · Go 22 · AWS 14 ;
relevé de notes demandé par 30 annonces ; Sony = bloquant (master, + préavis oct. 2026), score 85 inchangé. Après édition de me.yaml :
`requirements.py --refit` puis `requirements_report.py`.
**Headline « M2 » corrigé (17/09, #30, feu vert de Ben)** : `profile.yaml` ET table `profile` (qui fait foi — `sync_profile_headline.py --apply`)
décrivent ce qu'il CHERCHE et son niveau réel (bachelor EPFL SC, BA3 en escalier, BSc 2027-28, master ~2029 ; stages été ou semestre dès
février 2027 ; new-grad 2027 et PhD hors de portée ; domaines d'intérêt inchangés ; **aucune techno**) ; `global_context` aligné. Toutes les notes
« stale » → **re-scoring complet** de 14 315 offres par `rescore_all.sh` (nohup + caffeinate, claude-cli, journal `/tmp/kairo-rescore-all.log`) ;
bilan par `score_diff.py compare` (photo avant dans `/tmp/kairo-scores-before.json`) — chiffres dans le commit de clôture. Lancé le 17/09 à 18:58 :
**10 010 / 14 315 renotées** en 80 min, puis panne réseau (DNS) à 20:18 — 3 lots en échec, rien d'inventé ; **4 305 stale restantes**, la boucle réessaie
seule (répit 30 min, abandon après 8 échecs d'affilée) ; si le pid `/tmp/kairo-rescore-all.pid` est mort : `cd scraper && nohup ./rescore_all.sh &`.
**Réglages lisibles + icônes (17/09, #31)** : sidebar — Pipeline = glyphe Lucide `workflow` (deux étapes reliées), Réglages = Lucide `settings`
(engrenage), même grille 24 / trait 1.7 que Aujourd'hui et Inbox ; **Intitulé** en zone multi-lignes auto-extensible (`AutoTextarea`, mini 5 lignes,
jamais de scroll : 827 caractères lisibles à 1440 et 390 px) ; chaque champ porte un **badge d'effet** (`Field`) : « Exclut des offres » (Mots-clés
exclus ; Localisations exclues = `exclude_locations` du YAML, vide, en lecture seule), « Note seulement » (Intitulé, Mots-clés recherchés, Localisations —
vérifié dans `rules.py` / `llm.py` : `locations` = +4 sur la note de repli seulement, absent du prompt LLM et de `score_version`, ne pilote pas la
recherche JobSpy), « Alertes seulement » (seuil) ; compteurs d'entrées ; listes > 28 tags repliées (« Afficher les N autres », `TAG_FOLD` = 24).
Sauvegarde inchangée (`patch` → `saveProfile`).
**Audit design / AI slop (25/09, #36-#37)** : `docs/audit-design-2026-09.md` (impeccable critique + audit, styleseed, ui-ux-pro-max, vs Linear/Raycast).
Verdict : pas de slop ; Nielsen 31/40, audit 13→16/20, styleseed 80→90. **Objectif corrigé** (contrastes mesurés sur le rendu, `--ink-3` 64.5 %,
règle ink-4 seulement sur app/side/panel, plancher typo 11 px, focus des champs, topbar/sidebar 390 px, kanban 5 colonnes à 1440, cibles tactiles
`pointer: coarse`, a11y menus/labels/sr-only, tokens `--scrim`/`--hover`/`--z-drag`, toast `.toast*`, CSS mort) ; captures `docs/audit-2026-09/{before,after}`.
**Subjectif = propositions S1-S14 non appliquées** (Ben tranche : Scanner ×3, glossaire signal/offre/annonce, eyebrows capitales, kanban sans barre latérale,
« Rolling » répété, chips colorés des Réglages…) — **tranchées et appliquées le 25/09 (#38, sauf S4)**. `DESIGN.md` régénéré depuis le code (fait foi avec globals.css), `PRODUCT.md` = bachelor EPFL.
**Décisions d'audit appliquées (25/09, #38)** : Ben a tranché les propositions S1-S14 de `docs/audit-design-2026-09.md` — **tout appliqué sauf S4**
(la barre colorée 3 px des cartes kanban RESTE, choix de Ben ; ne pas la retirer). S1 un seul « Scanner » par écran (topbar + ⌘K ; sidebar = ligne
« Dernier scan » sans bouton ; plus de ligne de pied sur Aujourd'hui) · S2 **glossaire obligatoire dans toute l'UI** : *signal* = pas encore trié,
*offre* = l'objet en général, *annonce* = la page d'origine, *candidature* = carte du Pipeline, « opportunité » seulement dans le code ·
S3 titres de section en casse normale 13/600/ink-2, capitales réservées aux badges, plus de « Général » dans la sidebar · S5 pas de « Rolling »
dans les rangées (fiche seulement) · S6 chips neutres dans Réglages · S7 jauge de score retirée · S8 ombres courtes (`--sh-2` 4/12, `--sh-3` 12/32) ·
S9 pied de sidebar = intitulé court du profil + email de session (`lib/user.ts`, claims JWT dans `data-server.ts`), avatar plat, plus rien en dur ·
S10 actions à gauche de l'échéance ≥ 1100 px · S11 points de paliers gris sauf coché · S12 scrollbars standard (`scrollbar-width`) · S13 stagger au
premier montage seulement (`useEntrance`, `atoms.tsx`) · S14 aide « ? » globale dans la topbar (`shell/help-menu.tsx`, raccourcis par écran, masquée
≤ 640 px). Re-mesures (rendu réel, `docs/audit-2026-09/after-decisions/`) : 0 contraste < 4.5, 0 texte < 11 px, 0 débordement, 0 eyebrow,
détecteur impeccable 0 ; scores Nielsen 31 → 35/40, audit 16 → 17/20, StyleSeed 90 → 95. Rapport § 8 ; `DESIGN.md` (glossaire, titres, ombres) à jour.
Déployé depuis un **worktree git propre** (`deploy.sh` envoie l'arbre local : la landing WIP commitée n'est référencée par aucune route et ne part
pas dans les pages).
**Défense en profondeur 014 vérifiée en conditions réelles** : JWT de Ben → 18 965 offres + 2 contacts visibles ;
JWT `authenticated` d'un inconnu → **0 offre, 0 contact, 0 organisation**. Un compte Google inconnu ne verrait rien.
**JWT issued at future après login Google (26/09 soir, #45)** : le budget de #40 (~3 s) ne suffisait pas juste après une connexion (écran « Quelque chose a lâché »). Mesure : iat du jeton = horloge Auth = en-tête Date de la passerelle (même seconde), rejet PGRST303 par PostgREST à Date + 1 s → l'horloge de PostgREST est EN RETARD de plusieurs secondes sur Auth ; Vercel et le Mac sont à 0 s de Supabase (curl Date). Correctif : `auth-retry.ts` = 2 budgets (skew 1+2+3+4+5 s ≈ 15 s, autre erreur d'auth 3 s) ; `getServerBootstrap()` rend `{pending:"clock_skew"}` si ça persiste → `shell/clock-skew-wait.tsx` (état de chargement qui recharge seul toutes les 4 s, jamais d'erreur, jamais de purge, jamais /login).
**Sessions + Google (26/09, #40)** : cause RÉELLE des « Session expirée » prouvée par les logs Supabase (25/09 22:25) : rafraîchissement
RÉUSSI par le middleware, puis 1 requête PostgREST sur 12 du rendu serveur refusée **401 PGRST303 « JWT issued at future »** (décalage
d'horloge Auth ↔ PostgREST, connu chez Supabase) → `data-server.ts` prenait tout 401 pour une session morte et **purgeait les cookies**
via /auth/signout. Réglages projet hors de cause (session de 2 mois, rotation OK, `not_after` NULL). Correctif : `auth-retry.ts`
(réessai borné ~3 s), vérification LOCALE du jeton avant toute purge, middleware qui ne purge que sur erreur DÉFINITIVE
(`?error=network` sans purge sur panne réseau), /auth/signout neutre sans `?error`. Preuve : `cd app && npm test` (node:test via tsx,
8 tests : refresh d'un token expiré réécrit les cookies sans /login, panne réseau conserve les cookies, RT révoqué purge, PGRST303
réessayé). **Google** : bouton « Continuer avec Google » (action serveur PKCE, `redirectTo = origine/auth/callback`, prod et
localhost:3005), route `/auth/callback` (exchange + `ALLOWED_EMAIL` sinon signOut global + purge + `?error=forbidden`), bouton
DÉSACTIVÉ avec message tant que le provider n'est pas activé (`auth-providers.ts` lit `/auth/v1/settings`). **Migration 014**
(`kairo_is_owner()` : RLS = authenticated ET email du JWT = Ben) **APPLIQUÉE en prod** (feu vert de Ben, `supabase db push --linked`) ; vérifiée
en SQL : JWT Ben lit 18 965 offres / 3 candidatures / 1 profil, JWT inconnu lit 0 partout, service_role écrit toujours.
**Google ACTIVÉ en prod (26/09, #43)** : client OAuth dédié **« Kairo »** (`…-he7g0…`, note `Brain/projet/Kairo/Kairo - Google OAuth (secrets).md`),
provider posé sur Kairo par l'API (`external_google_enabled: true` + client_id + secret), `site_url` = prod, `uri_allow_list` = prod +
`/auth/callback` + `/auth/confirm` + `localhost:3005` + `localhost:3000`. Vérifié : `/auth/v1/settings` annonce `google: true` ; le bouton
de login passe actif (~1 min de cache `revalidate: 60` dans `auth-providers.ts`, pas un bug) ; `/auth/v1/authorize?provider=google` affiche
la page de connexion Google, **aucun `redirect_uri_mismatch`**.
**Secrets** : `SECRETS.local.md` à la racine (**gitignoré**, vérifié par `git check-ignore`) + note Obsidian
`Cortex/projet/Kairo — secrets Google OAuth.md`. Google n'affiche un secret qu'une fois ; pour en refaire un :
Google Cloud → Identifiants → client « Kairo » → **+ Add secret**.
**Jobs / Stages par défaut / rattrapage de nuit / pays du diplôme (26/09, #41-#42)** : (1) **version de scoring PAR ESPACE**
(`scoring/version.py` : `PROMPT_VERSION_BY_SPACE = {"job": "global-v3"}`) — le barème « type de contrat » (poste salarié full-time /
new-grad / graduate / entry-level / PhD = au plus 49, même firme d'exception ; techno manquante ne baisse jamais) ne rend stale que
`space=job` ; rescore des seuls postes salariés (`RESCORE_ARGS="--space job --exclude-intern-titles"`, famille « Stage / intern »
intacte) + **plafond déterministe `JOB_CEILING = 49`** (`llm.apply_contract_ceiling`, kind corrigé = job, tracé « plafonné à 49 : poste salarié »). Bilan 26/09 : 7 405 postes salariés renotés en 46 min (claude-cli), moyenne 48.9 → 30.2, jobs ≥ 85 : 93 → 0, ≥ 70 : → 7 (les 71 titres « co-op/intern » en space=job exclus, inchangés), stages ≥ 85 : 791 → 791, famille « Stage / intern » identique. (2) **Aujourd'hui suit
l'espace du sélecteur** (Stages par défaut, mémorisé) : Échéances, À trier, compteurs ; Réglages seuls restent « Tous les espaces ».
(3) **LaunchAgent `com.ben.kairo-nightly`** (`scraper/nightly_update.sh`, 08:30 heure locale + rejoué au réveil, pid-lock,
caffeinate, journal `~/Library/Logs/kairo/nightly.log`) = rescore sans score → requirements --days 60 → rapport ; remplace
`/tmp/kairo-update.sh`. **#43** : le 1er run (26/09 08:30) bouclait sur 71 lignes v2 de l'espace job (exclues du rescore v3 par une regex `\mintern` qui attrapait aussi « Internal / International ») + timeouts CLI 240 s (limite d'usage) → regex corrigée (`\mintern(ship|s)?\M`, rescore.py et score_diff.py), les 71 renotées en v3 (70 vrais stages/co-op basculés dans l'espace internship par le kind corrigé, 8 298 → 8 368 ; le reste ≤ 49 en job) ; le nightly borne le rescore (2 échecs d'affilée, 10 passes max) et enchaîne exigences + rapport même en échec. État : 0 stale, 0 sans score, 0 job ≥ 50. (4) `fit.py` : **pays du diplôme exigé** (`degree_country`, citation vérifiée, `enrollment_country: CH`) et
**droit au travail** (`work_authorization` : sans sponsoring = bloquant sauf `work_rights`, vide à confirmer par Ben ; sponsoring
proposé = ok) ; garde-fous de citation (« located in Canada » n'est ni un pays de diplôme ni un droit au travail) ; règle TEXTUELLE déterministe « attending a degree program in the US/Canada » (Google, en « Preferred qualifications » — le LLM ne la relevait qu'une fois sur deux) ; `requirements.py --recheck`. Bilan : 162 stages à deadline < 60 j, **78 bloquants** (23 pays du diplôme, 34 visa sans sponsoring, niveau…) ; Google New York et Toronto = bloquants. ⚠ `work_rights: []` à confirmer par Ben (Google Zürich bloqué « visa » tant que CH n'y est pas).
**« Candidater » phase 1 (26/09, #44, feu vert de Ben via Cowork)** : Greenhouse seulement, **dry-run par défaut, aucun envoi réel**.
Profil candidat LOCAL `apply/profile.yaml` (gitignoré ; « À REMPLIR » : ville, pays, droit au travail par pays, relocalisation, email EPFL,
année de bac — jamais deviné) + `apply/profile.example.yaml` ; banque `apply/answers.md` (brouillons issus de la fiche CV §9, règles §8 ;
jamais « Infos candidatures.md »). `scraper/apply/` (greenhouse.py = API publique `?questions=true`, planner.py = dossier valeur + source +
confiance + drapeau + rôle, hash), `apply_plan.py` (éligibilité bloquante refusée sauf --force, doublon refusé, `apply_status` drafted/ready),
`apply_runner.py` (Playwright, profil `~/.kairo/browser-profile`, dossiers `approved`, capture avant, hash vérifié, needs_human + notif macOS,
`--send --max 5` seulement explicite). **Migration 015 APPLIQUÉE** (colonnes apply_* + dossier jsonb — « sans donnée sensible » jusqu'au 01/10 : règle remplacée, voir « Dossier sans perte »). App : bouton
« Préparer la candidature » sur les offres Greenhouse, section « Dossier de candidature » dans la fiche (relecture, textes libres éditables,
attestations cochées par Ben, Valider = hash figé / Rejeter ; `lib/dossier.ts` reproduit `dossier_hash`). Test dry-run Jane Street SWE Londres :
12 champs remplis, 0 écart, capture `apply/captures/` ; à la main : « How did you hear », « interviewed before », visa, université/major
(listes maison), reCAPTCHA présent. Phase 2 (non faite) : comptes / Workday / vérification email, listes « maison », envoi réel supervisé.
**Timeline par candidature (28/09, #61, Cowork)** : migration **022** (`application_event` : step, occurred_at, due_at, note, link,
source manual | runner | email ; `application.current_step`, `next_due_at` ; backfill d'une étape par carte existante) ; `lib/timeline.ts`
(pur, testé) = étapes (wishlist, prep_* = apply_status, sent, followed_up, replied, oa, phone_screen, tech_interview n, final_round,
offer, rejected, ghosted, ignored), **mapping explicite étape → colonne du kanban**, étape courante, prochaine action + échéance +
urgence (relance J+10, OA avant le…, entretien le…, « N champs à remplir », « À toi de finir »). Aujourd'hui : « Relances » → **« Ce qui
t'attend »** (toutes les prochaines actions, en retard / aujourd'hui / cette semaine, bouton Reprendre). Pipeline : étape + prochaine
action + Reprendre sur la carte. Fiche : section « Parcours » (timeline, ajout d'étape en deux clics avec date / échéance / lien / note,
Reprendre), « J'ai postulé ailleurs » sur une offre non suivie (étape Envoyée datée). `store.addEvent / syncDerived / appliedElsewhere /
resume` ; `resumeFocus` met les champs vides du dossier en tête. Runner : étapes `sent` / `prep_needs_human` (source runner). Phase 2 :
Gmail (source email prévu). ⚠ Migrations 020-021 (autre session) étaient non appliquées : 022 appliquée seule via SQL et
enregistrée dans schema_migrations.
**Éligibilité 3 niveaux + profil Candidater (27/09, #49, Cowork)** : `fit_verdict` = `ok` / `a_risque` (négociable, cité : master « or
equivalent », preferred, début ≤ 3 mois trop tôt, durée discutable, **visa jamais bloquant**) / `hors_cible` (doctorat exigé, pays du
diplôme ≠ CH, dates impossibles) — `fit.BLOQUANT` alias de hors_cible, `Gap.niveau` fait foi ; rapport et `apply_plan` (refuse hors_cible
sauf --force) relabellisés ; `requirements.py` (périmètre kairollm) non touché, ses libellés « bloquant » = hors cible. Vault Obsidian
renommé **Cortex → Brain** (chemins du profil local, docs). `apply/profile.yaml` complété depuis le vault (email EPFL, début bachelor 2024,
bac 2024, Lausanne / CH, relocalisation oui) ; **droit au travail US / GB / CH / UE = « À CONFIRMER PAR BEN »** (attestation légale, jamais
remplie automatiquement ; nationalité non sourcée) ; `me.yaml work_rights` laissé vide volontairement. Runner : refuse la bannière
cookies, sélectionne vraiment les `<select>` « chosen » et les listes « maison » (preview-box) de Jane Street, relit selects et listes.
**Billing go-live test (28/09, #59)** : clés Stripe (rk_test restreinte, publiable, secret webhook) posées par Ben dans Vercel, redéployé ;
`/api/billing/diag` (propriétaire, mode test) : 6 capacités OK, 0 permission manquante ; webhook prod = 400 sans signature (plus 503) ;
Réglages → Abonnement pour Ben = « Owner — abonnement Claude » (jamais de bouton de paiement). Non fait : paiement de bout en bout
(aucun compte non propriétaire tant que les inscriptions sont fermées ; CLI Stripe locale non connectée → `stripe trigger` à jouer par Ben).
**Pages légales + branchement Vercel (27/09, #48)** : `/legal/mentions`, `/legal/cgv`, `/legal/confidentialite` (publiques,
préfixe `/legal` dans `PUBLIC_PREFIXES`, layout hors shell, `LegalFooter` en pied de /login et de Réglages → Abonnement,
réutilisable par la future landing), contenu depuis `lib/legal.ts` (éditeur, hébergeurs Vercel + Supabase eu-west-1, date),
`[À COMPLÉTER PAR BEN]` surlignés hors prod (`components/legal/todo.tsx`) et listés dans `docs/LEGAL-TODO.md` (statut, adresse,
SIREN/IDE, droit applicable France/Suisse, TVA, responsable du traitement). Checkout : `consent_collection.terms_of_service =
required` + texte avec lien CGV. deploy.sh : + NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY, ANTHROPIC_API_KEY (sensible) ;
`scripts/setup-vercel-billing.sh` (écrit par Cowork, relu, commité) : Ben colle ses clés lui-même. Sans STRIPE_SECRET_KEY en prod,
« Pro — bientôt » grisé et /api/billing/checkout → 503 (vérifié).
**Paiement Stripe + quotas (27/09, #47, mode TEST, décisions dans `docs/PRICING-DECISIONS.md`)** : migration **017 APPLIQUÉE**
(`subscription`, `billing_event`, `billing_secret`, `llm_usage.items`, RPC `billing_apply` / `billing_user_id` à jeton — jamais la
service-role sur Vercel) ; quotas par plan AVANT chaque job sdk (`scoring/plans.py` + `routing.check_quota` : plafond 4 $/mois puis
Free 10/5/3 · Pro 100/50/30, metadata du produit Stripe prioritaires ; propriétaire jamais concerné) ; routes `/api/billing/checkout`
(lookup_key, essai 7 j, client réutilisé), `/portal`, `/webhook` (signature, 6 événements, idempotent) ; Réglages → « Abonnement »
(plan, quotas, bandeau ; « Owner — abonnement Claude » pour Ben ; boutons grisés « bientôt » sans clés). `BILLING_RPC_SECRET`
généré dans `app/.env.local` et posé dans `billing_secret` ; **Ben colle** `STRIPE_SECRET_KEY` (test) et `STRIPE_WEBHOOK_SECRET`
(liste blanche de deploy.sh, sensibles). Doc : `docs/BILLING.md`. Aucun mode live, inscriptions fermées.
**Routage LLM par utilisateur (26/09, #46, décision de Ben)** : `scraper/scoring/routing.py` — `backend_for(email)` : propriétaire
(ALLOWED_EMAIL) → `claude-cli` (abonnement, 0 €), tout autre → `sdk` (crédits API). Garde-fous testés : le propriétaire ne bascule
JAMAIS vers un backend facturé (CLI indisponible → `BackendUnavailable`, le job ATTEND), un tiers ne passe JAMAIS par la CLI
(`RoutingError`). Tous les scripts (score, rescore, deadlines_llm, requirements, apply_plan) passent par `resolve_for_user()` ;
`--backend` n'accepte plus que `mock` (tests) / `none` (règles seules). **Migration 016 APPLIQUÉE** : `llm_job` (file), `llm_usage`
(jobs sdk seulement), `llm_quota` (plafond mensuel, défaut `KAIRO_DEFAULT_MONTHLY_QUOTA_USD` = 5 $, vérifié AVANT l'appel), vue
`kairo_users` (service_role). Workers : `llm_worker.py --backend claude-cli --once` (LaunchAgent **`com.ben.kairo-llm-worker`**, toutes
les 30 min, chargé) et `--backend sdk` (étape CI, inactive sans `ANTHROPIC_API_KEY` — la clé n'est PAS configurée). Le CI ne score plus
pour Ben (`score.py --backend none`, règles seules) : son LLM tourne sur le Mac. App : `lib/llm-routing.ts` + action `enqueueLlmJob`
(Vercel n'appelle jamais un LLM, il enfile ; « Préparer la candidature » enfile un job `apply_plan`). Docs : `docs/LLM-ROUTING.md`,
`docs/MULTI-USER-PLAN.md` (user_id + RLS par utilisateur à la place de la 014 — NON appliqué, inscriptions fermées). **À décider par
Ben** : prix, quotas par plan, fournisseur de paiement.
**Chantier backend LLM (27/09, #49→#57, branche llm-backend mergée dans main, option A de Ben : main fait foi pour routage / file / worker)** :
(1) **CLI isolée** (`scoring/backends.py`) — mesuré 41 939 tokens + 7 hooks par `claude -p` → 1 220 tokens (1 894 avec `--json-schema`,
`structured_output`), 0 processus, cwd vide `~/.kairo/llm-cwd`, `--bare` exclu (ignore l'OAuth) ; (2) **limiteur global** (`scoring/limiter.py`,
flock `~/.kairo/locks`, `KAIRO_LLM_MAX_CONCURRENCY`=2, 1 sur batterie, nice 10, `--workers` plafonnés) ; (3) `requirements.py` lots de 5 (ids stricts,
relance seule) ; (5) Message Batches avec reprise (`scoring/batches.py`, registre = `llm_job.batch`) ; (6) sorties structurées + cache seulement
au-dessus du minimum du modèle (Haiku 4.5 = 4 096) ; (7) **migrations 018 + 019 APPLIQUÉES** (additives : `llm_job.progress/usage/batch/worker/updated_at`,
index unique partiel un seul job ouvert par (user_id, kind), `llm_usage.calls/cache_*`, RPC `llm_job_enqueue` idempotent — backend
par `kairo_is_owner()` depuis la 019 —, `llm_backend_for`), réclamation atomique dans `llm_worker.py` (LaunchAgent et nightly ne
lancent jamais deux fois le même job), reprise Message Batches par clé de CONTENU (`llm.content_key`),
`llm_worker.py` étendu (passes bornées, `--usage-json` → progress/usage, `KAIRO_LLM_BATCH_MODE` pour sdk), `llm_enqueue.py` (CI : `rescore
--if-unscored` après ingestion), `nightly_update.sh` consomme la file (0/3), app : `saveProfile` enfile un `rescore` quand intitulé / mots-clés
changent (`lib/llm-jobs.ts`), Réglages → « Notation par l'IA ». Tests : `tests/pg/embedded.sh` (Postgres local + stub auth) pour les tests SQL.
`llm.py` reste l'interface des scripts (`_complete` = seam des clients simulés). Doc : `docs/LLM-ROUTING.md` (§ Chantier backend LLM).
**Passe UX n°2 (28/09, #62, commit `622bd42`)** : `docs/audit-ux-2026-09-v2.md` (inventaire app ⇄ landing, corrections objectives, scores) +
`docs/DESIGN-SYSTEM.md` (socle commun) + **`app/src/styles/tokens.css` = source unique des tokens** (globals.css l'importe ; copie landing par
`scripts/design/sync-tokens.sh`) + **GlassMenu** (`shell/glass-menu.tsx`, sélecteur d'espace « 1 · Stages 2 · Jobs 3 · Programmes », raccourcis 1/2/3,
dock bas-centré ≤ 640 px — SEULE exception au « pas de glass », décision de Ben) + corrections (pluriels, ellipses `.ag-meta`, note des cartes kanban,
états Abonnement / ⌘K / description, a11y, glossaire *notation / entreprise / l'IA / source*, plus de jargon CLI à l'écran). Landing v3 retouchée
(tokens partagés, rayons, flash GSAP, glossaire, dock de sections) — maquette, jamais commitée. **Labo de goût `mockups/labo-ux-v2/index.html`
(10 décisions) : Ben choisit, on applique ensuite.** Déployé le 29/09 avec l'épure (ci-dessous).
**Épure UX + édition en place du dossier (28-29/09, brief Cowork, session « kairoux », branche `epure` fusionnée, DÉPLOYÉ `a02433c`)** :
audit `docs/audit-ux-app.md`, captures masquées `docs/captures-epure/{avant,apres}`, prelaunch `docs/audits/prelaunch/PRELAUNCH-AUDIT-2026-09-28-epure.md` (0 🔴 ; O2 corrigé ;
next 15.5.26, en-têtes de sécurité et restauration Supabase proposés à Ben). Fiche : plus d'id ni de pied de raccourcis ; **UNE action principale par étape**
(`lib/actions.ts`) + menu « Plus » ; ligne « Étape » unique ; journal hérité replié ; « Lier au Réseau » sur demande. Dossier : **statut RÉEL**
(`lib/dossier.ts` `dossierSummary` : validé + essai en échec = « À corriger » ; la timeline dérive `prep_needs_human` pareil), une ligne « N champs à régler »,
statut par champ en clair (`ISSUE_LABELS`), facultatifs vides repliés ; **édition en place** (`modal/inline-field.tsx` : double-clic, Entrée/F2, crayon 44 px au
doigt, listes = options du formulaire avec recherche, ≤ 4 options = boutons) ; valeur de Ben `edited: true`, jamais écrasée ; toute modif → « à valider » ;
**sensibles jamais affichés ni éditables** (le dossier ne porte que `answered` + `profile_key`) — **règle remplacée par la décision de Ben du 01/10** pour les questions sensibles FERMÉES (bloc « Dossier sans perte » plus bas) ; elle ne vaut plus que pour les questions ouvertes. `lib/data.ts` garde les clés inconnues du dossier (role, wanted,
runner, profile_fingerprint). Exécuteur : **rapport par champ** dans `dossier.runner` (statut seul pour un sensible), options de la page remontées quand rien ne
correspond ; listes « maison » : `profile.best_option` (normalisation + `education.school_aliases`, jamais de sous-chaîne), option EXACTE cliquée par le DOM,
fermeture par `document.body.click()` (Échap/Tab NE referment PAS les listes Jane Street), cible déjà remplie non ressaisie, cookies « Reject All ».
Planificateur : `profile_fingerprint` (présence des sensibles seulement jusqu'au 01/10 ; depuis, tout le profil, valeurs sensibles comprises) ; **`apply_plan.py --refresh`** (étape 4/4 du nightly) re-prépare les dossiers dont le
profil local a changé en gardant les valeurs de Ben ; l'exécuteur refuse un dossier périmé. **Labo des arbitrages** : `~/Projects/_labo/kairo-app/lab/epure.html`
(8 décisions, servi par `python3 -m http.server 8821` depuis `_labo/kairo-app`) — **export de Ben appliqué le 01/10** (bloc « Livraison du 01/10 »). À Ben : `work_authorization.visitor_visa_required`
dans `apply/profile.yaml`, choisir la majeure (« Communication Systems » absente de la liste Jane Street).
**Livraison du 01/10 (brief Cowork, session « kairoship », DÉPLOYÉ `1dc853f`)** : (1) **choix du labo épure appliqués** (`d8440fa`, `docs/audit-ux-app.md` § 10,
captures `docs/captures-epure/labo/`) — 1 B **allure de champ** (`.df-value.editable` = boîte de `.field-in`, même boîte que l'éditeur, crayon dans le cadre ;
une réponse modifiable s'ouvre **au clic** et à Espace en plus d'Entrée / F2, le double-clic marche toujours ; cadre à 1,2:1 = écart d'accessibilité assumé,
choix « cadre discret » de Ben), 2 C **dossier groupé par section** (Identité, Études, Documents, Questions : `lib/dossier.ts` `fieldSection` / `groupBySection`,
la source de la réponse dans le profil d'abord, le libellé sinon ; bloc « à régler » en tête et facultatifs repliés inchangés), 5 C **rien à gauche de l'en-tête
de fiche** (« entreprise · ville » sous le titre, `.m-org`) ; 3, 4, 6, 7, 8 = garder l'actuel. (2) **branche `reseau` fusionnée dans main** (`c5d14b8` : épure
gardée pour la structure — rien sans contact, « Lier au Réseau » dans le menu Plus — avec les noms et le tri-état de reseau). (3) **Panne Réseau de 16 min**
(02:29 → 02:45) : Cowork a appliqué la 024 en croyant le code renommé déjà dans main, alors qu'il était sur la branche non fusionnée et que la prod tournait
`a02433c` (`trame_*`). **Règle : avant une migration non additive, vérifier quel COMMIT tourne en prod, pas ce que contient main.** (4) Historique des migrations
aligné (`supabase migration list --linked` : local = remote 001 → 024 ; la 023 était enregistrée sous un horodatage, la 020 avait un doublon). (5) Prelaunch
`docs/audits/prelaunch/PRELAUNCH-AUDIT-2026-10-01.md` : 0 bloquant nouveau ; son seul 🔴 (Next 15.5.20) a été fermé dans la foulée par la session « kairoperf » (Next 15.5.26, `4f5418e`, redéployé à part). (6) Poussé : main = origin/main ;
maquettes et briefs terminés commités (`7227a6b`, `5595e9b`) ; `.gitignore` : polices Fontshare, `mockups/labo-ux-v2/` (copies de la vraie app : e-mail et
contacts réels), sorties du moodboard. **Jamais commité** : `mockups/landing/hero-v2` et ses briefs (session herotypo). Labo UX passe 2 (10 décisions) :
toujours en attente de l'export de Ben. Pas de session de Ben disponible en headless : la fiche Jane Street a été vérifiée en local sur la base de prod
(0 erreur console, 0 écriture), la prod par ses routes, son bundle et les RPC jouées en SQL avec les claims de Ben.
**Action principale de la fiche, jamais un clic mort (01/10, bug remonté par Ben)** : « Compléter le dossier » ne faisait rien quand le seul champ à régler
était une réponse sensible (Visitor Visa) : l'ancien code cherchait un élément focalisable DANS LA PAGE. Le champ visé est maintenant **calculé**
(`lib/dossier.ts` `dossierTarget` / `isLocalIssue` / `localHelp`, `lib/actions.ts`) : champ corrigeable ici → « Compléter le dossier » (éditeur ouvert + focus,
premier champ MODIFIABLE même après un sensible) ; seulement des réponses qui vivent sur le Mac → **« Voir ce qui manque »** (ligne teintée, focus, explication
`role="status"`) ; plus rien → « Valider le dossier » ; validé → **« Copier la commande de l'essai »** (`dryRunCommand`, jamais `--send`). Un essai à blanc
plus ancien que la (re)préparation ne fait plus foi pour un champ sensible dont la réponse est désormais présente (sinon « 1 champ à régler » resterait
après `apply_plan.py --refresh`). Tests : `lib/__tests__/actions.test.mts` (8). Après ajout de la réponse dans `apply/profile.yaml` :
`cd scraper && uv run python apply_plan.py --refresh --no-llm`.
**Dossier sans perte + questions sensibles fermées (01/10, brief Cowork, session « kairodossier », DÉPLOYÉ `7636fbe`)** :
(1) **Incident** — `apply_plan.py --refresh` a vidé 3 réponses de Ben sur le dossier Jane Street et l'a dé-validé. **Cause** : le catalogue fusionne
deux annonces Greenhouse « Software Engineer — London » (stage `8589868002` et poste `4274814002` « Full-Time: Experienced » : même titre + même lieu =
même `dedupe_hash`, `ingest.py`), l'URL de l'offre alterne d'un scan à l'autre, le planificateur re-déduisait le formulaire de l'URL du jour et ne
rapprochait les réponses que par clé (les identifiants de questions diffèrent d'une annonce à l'autre). Le formulaire n'a pas changé ; la « liste des
52 majeures » venait du rapport d'essai fait sur l'autre annonce. Seul dossier touché (la nuit n'en a réécrit aucun : 29/09 et 01/10 `exit 1` DNS,
30/09 « à jour »). **Le catalogue n'est PAS corrigé** (changer la clé de dédoublonnage des sources `ats:*` = décision de Ben, `docs/audits/prelaunch/PRELAUNCH-AUDIT-2026-10-01-dossier.md` § 1).
(2) **Re-préparer ne détruit plus rien** (`scraper/apply_plan.py`, `apply/planner.py`, tests `tests/test_apply_replan.py` sur les deux schémas réels) :
un dossier existant reste sur SON formulaire (`dossier.job`, `pinned_job` ; l'écart avec le catalogue est journalisé ; pour changer d'annonce : abandonner
le dossier dans l'app) ; les réponses de Ben (`edited`, attestations cochées) retrouvent leur question par clé, sinon par **libellé** (unique des deux
côtés, jamais deviné) ; sans question, elles restent dans **`dossier.unplaced`** et reprennent leur place si elle revient ; dès qu'une re-préparation
change quoi que ce soit, le dossier d'avant est copié avec son statut dans **`application.dossier_previous`** (migration **027**, additive ; sans la
colonne : `apply/backups/`, gitignoré) — **`apply_plan.py --restore <application>`** le remet ; formulaire injoignable = rien n'est écrit ; un rapport
d'essai fait sur un autre formulaire n'est pas reporté ; l'essai à blanc relit le dossier avant d'y écrire ; un dossier validé renvoyé à la validation
l'inscrit au parcours (étape `prep_*`, source runner). **Règle : une valeur de Ben n'est jamais remplacée par du vide.**
(3) **Décision de Ben du 01/10 — remplace « sensibles jamais en base »** : une question sensible **FERMÉE** (Oui / Non, liste : visa / entry permit,
autorisation de travail, sponsoring, EEO — `is_closed_sensitive` / `isClosedSensitive` = `kind: sensitive` + type liste + options) porte sa réponse dans
le dossier ; Ben la lit et la corrige **dans la fiche**, comme les autres champs. **Priorité : réponse donnée dans l'app > `apply/profile.yaml` (défaut
pré-rempli à la préparation) > vide** ; l'exécuteur saisit ce que la fiche montre (`apply_runner.sensitive_value`), seulement si c'est une option du
formulaire. Une question sensible **OUVERTE** (texte libre) reste hors de la base (profil local lu à l'envoi, « Voir ce qui manque »). **Jamais** dans un
journal (`--dump` masqué, erreur d'un champ sensible neutralisée), un rapport d'essai (statut seul), l'empreinte `dossier_hash`, un prompt, ni ailleurs
que la fiche (l'app lit des colonnes NOMMÉES, jamais `dossier_previous` ; copie effacée à l'abandon du dossier ; `sanitizeDossier` côté serveur). Une
réponse sensible qui change renvoie le dossier à la validation ; l'empreinte du profil couvre ses valeurs. **Attestations légales : toujours jamais
cochées automatiquement.** RLS propriétaire prouvée (prod en SQL : propriétaire 4 candidatures, autre compte 0, anonyme 0 ; `tests/test_dossier_rls_db.py`).
Fiche : Oui / Non = groupe radio (un arrêt de tabulation, flèches sans choisir, Entrée / Espace enregistre), coche sur l'option retenue, statut rattaché
(`aria-describedby`), « À répondre toi-même », « Pré-rempli depuis ton profil local », « Annonce visée : Summer Internship · June-September » sous le
résumé. Tests : `tests/test_apply_sensitive.py`, `lib/__tests__/dossier.test.mts`, `actions.test.mts`. **À Ben** : ressaisir « How did you hear about
us? », « Have you interviewed with Jane Street before? », puis la majeure après le prochain essai à blanc (liste relevée sur la page).
**L'essai à blanc juge la VRAIE page (03/10, brief Cowork, session « kairodossier », audit `docs/audits/prelaunch/PRELAUNCH-AUDIT-2026-10-03-releve.md`)** :
l'essai Jane Street du 01/10 disait « écarts : 0 » sur une page fausse (indicatif « +1 » avec « +33 7… » tapé à côté ; « recruiting timelines »,
majeure et mois de début requis et vides ; le dossier, bâti sur l'API Greenhouse, les disait facultatifs / texte ou ne les avait pas).
(1) **Téléphone** : formulaire à indicatif séparé → pays de l'indicatif choisi dans la liste, numéro NATIONAL tapé (`FormFiller._fill_phone`) ;
un indicatif partagé (+1, +44…) n'est jamais deviné. (2) **Relevé après remplissage** (`FormFiller.survey`, `check_form`) : requis réel
(attribut, liste marquée, astérisque du libellé ou de son GROUPE — Month / Year), visible, nature, options, valeur affichée ; **écart = requis
vide sur la page OU valeur affichée ≠ dossier** (téléphone chiffre à chiffre, indicatif compris), y compris un requis qu'aucune question ne vise
(`runner.gaps`, statut `required_empty`). (3) **Le relevé corrige le dossier** (`planner.apply_survey`, `page_survey` → `dossier.page`, structure
seulement, jamais une valeur) : requis jamais rétrogradé, type et options réels, valeur du profil hors options retirée (`wanted`), valeur de Ben
JAMAIS touchée, question de la page ajoutée en `page:<nom>`, question FACULTATIVE absente de la page retirée (réponse de Ben → `unplaced`) ;
écriture par la règle des re-préparations (`dossier_previous`, validation à refaire, étape au parcours) ; rejoué à chaque `apply_plan` (même
formulaire). `replan_payload` : un requis vide NOUVEAU défait la validation. Rôles corrigés (`secondary_major`, `recruiting_timelines_details` ;
« student » seulement par le libellé), recalculés à l'essai (`field_role`). (4) `apply_runner.py --application <id> --unvalidated --headless` =
essai à blanc d'un dossier non validé (statut jamais modifié, jamais `--send`). (5) **Nuit** : verrou par nom de processus (pid du 02/10 laissé
par un redémarrage, recyclable) — `tests/test_nightly_lock.py`. Tests : `tests/test_apply_page_check.py` (fixture = formulaire réel relevé le
03/10, `tests/fixtures/janestreet_apply_8589868002.html`). Prod : dossier Jane Street corrigé (copie validée du 01/10 dans `dossier_previous`,
sauvegarde `apply/backups/e6515539-avant-releve-*.json`), réponses de Ben du 03/10 (via Cowork) saisies comme dans la fiche, essai du 03/10 02:45 :
21 remplis, 0 écart (`apply/captures/e6515539-20261003-024532-before.png`). **À Ben : relire et valider le dossier** (« prêt », pas validé).
**Pinterest : 12 candidatures stage 2027 préparées (05/10, brief Cowork, session « kairodossier », PR #5 et #6, audit `docs/audits/prelaunch/PRELAUNCH-AUDIT-2026-10-05-pinterest.md`)** :
(1) **Catalogue** — `add_postings.py --board pinterest <ids>` : une ligne `ats:greenhouse:pinterest` PAR identifiant d'annonce (`dedupe.posting_hash`, la clé
contient l'identifiant : ni fusion par titre + lieu, ni remplacement par la même offre vue sur LinkedIn — 9 doublons LinkedIn restent au catalogue). Le scraper
quotidien n'est pas touché (Pinterest n'est pas dans `config.yaml`, la clé `ats:*` reste à décider). (2) **Planificateur** (`tests/test_apply_pinterest.py`, 12 schémas
réels) : droit au travail / sponsoring par PAYS DU POSTE (`planner.job_country`, lieu de l'annonce ; État membre sans entrée propre → entrée `EU` ; « US » en
capitales seulement), « type de soutien » = question sensible OUVERTE (profil local `work_authorization.sponsorship_support`, saisie à l'envoi si un sponsoring est
requis dans ce pays, sinon drapeau `optionnel` = sans objet), diplôme « currently pursuing / by June 20XX » déduit de `education.degree` + `graduation_year`
(`Planner._degree` : un diplôme au-dessus n'est jamais supposé — « No » s'il est impossible à cette date, sinon à Ben), pays de résidence, État US pour qui vit
ailleurs, présence au bureau (`availability.onsite`), description du cursus (bloc `degree_program` de `apply/answers.md`, jamais reformulé), EEO « ne pas répondre » →
l'option de refus du formulaire ; `eligibility.reasons` dit « offre réservée master / doctorat » quand le formulaire l'exige. (3) **Exécuteur** : formulaire React
standard de Greenhouse (`tests/test_apply_greenhouse_react.py`, fixture = vraie page Pinterest 7838577) — react-select par option EXACTE cliquée (taper + Entrée
prenait « Arkansas » pour « Kansas »), liste multiple, pays du téléphone (« France +33 ») + numéro national, ville tapée puis suggestion (jamais devinée), valeur
AFFICHÉE relue (jamais `input.value`), fichier déposé lu par son nom, champs sans `name` identifiés par leur id, case requise de la page (consentement démographique) →
attestation `page:<nom>` jamais cochée pour Ben, reCAPTCHA invisible détecté. (4) **Correctif du 03/10** : un 2e relevé oubliait les questions absentes de la page,
la re-préparation les remettait (vu sur Jane Street) → `planner.merge_surveys`. (5) **Fiche** : avertissement d'éligibilité (`eligibilityNotice` : hors cible, à
risque, « à savoir »). Prod : 12 offres + 12 candidatures (« saved ») + dossiers ; essais à blanc headless du 05/10 (`~/Library/Logs/kairo/essai-pinterest-1.log`,
captures `apply/captures/*-20261005-*`) : 0 introuvable, écarts = seulement ce que Ben choisit + le consentement ; reCAPTCHA sur les 12 ; éligibilité 4 ok / 5 à
risque / 3 hors cible (forcés). Profil local : `CA`, `sponsorship_support`, `availability.onsite` ajoutés (copie `apply/backups/profile-avant-pinterest-20261005.yaml`).
**Suite du 06/10** : (6) le 05/10 à 22:39 UTC, hors de la session et hors de la fiche, des réponses ont été écrites dans 9 dossiers (terme, disponibilité, type
« Backend », bureau, « Master's d'ici juin 2030 : Yes ») et ces 9 dossiers validés, sans la marque `edited` → `planner.hand_written` : une valeur posée sur un
champ que le planificateur classait « unknown » est toujours reportée (et marquée), gardée dans `unplaced` si sa question disparaît, jamais retirée par le relevé.
(7) Déployé `fc6c95e` le 06/10 ; 12 essais refaits (`essai-pinterest-2.log`) : 1 seul écart par dossier, le consentement non coché. Jane Street : marqué
« envoyé » le 05/10 à 23:02 UTC par ailleurs (pas par l'exécuteur : aucune capture d'envoi).
**Vitesse (01/10, session « kairoperf », référence `docs/perf-2026-10.md`)** : le shell ne charge PLUS le catalogue (17 174 offres, 31 requêtes,
10 Mo par rendu avant) — seulement les candidatures avec leur offre, la timeline, le profil et les effectifs de la boîte (7 requêtes, 30 Ko).
Chaque écran demande ses lignes : l'**Inbox** lit la VUE de ses réglages (tri, regroupement, paliers, filtres, groupes repliés, fenêtre de 120 + 40
d'avance) calculée en base par la RPC **`inbox_view`** (migration **025**, avec `inbox_counts` pour les compteurs) ; **Aujourd'hui** lit les signaux à
échéance de l'espace et les 12 meilleurs ; `store.opportunities` = les offres CONNUES de la session (cartes du kanban + lignes affichées,
`absorb`), jamais le catalogue. **Référence pure : `lib/inbox-view.ts`** (`buildInboxView` = la logique d'origine, `adjustInboxView` = tris locaux,
`layoutInboxView` = fenêtre) ; la RPC SQL doit rendre EXACTEMENT la même chose — toute règle touchée dans `inbox.ts` / `constants.ts` (paliers, score
provisoire, échéance, âge, ville, famille de source) se reporte dans une nouvelle migration et se prouve par
`lib/__tests__/inbox-view-sql.test.mts` (`KAIRO_TEST_DB_URL`, Postgres local). Sans la RPC (`PGRST202`) le serveur calcule la même vue à partir de
requêtes ordinaires. Espace mémorisé dans un **cookie** `kairo-space` (en plus de localStorage) : le serveur rend le bon espace d'emblée. Fonctions
Vercel en **dub1** (`app/vercel.json`). Mesuré en prod avec la session de Ben : poids ~2,1 Mo → 23-54 Ko
transférés ; TTFB **~0,26-0,35 s** (`/` 354 ms, `/inbox` 316, `/pipeline` 263, `/reseau` 259). Le déploiement seul laissait ~1,7 s : les politiques
RLS `using (kairo_is_owner())` étaient rappelées pour chaque ligne lue (`inbox_counts` 2 s, `reseau_network_opportunities` 2,8 s) — **migration 026**
(appliquée par Cowork le 01/10) : `using ((select kairo_is_owner()))`, une évaluation par requête. **Règle : toute nouvelle politique RLS s'écrit avec
`(select …)`, et une mesure de vitesse se fait sous le rôle `authenticated` avec un vrai jeton (~1 Ko) — le banc local en service-role ne voit pas la
RLS.** Outils : `scripts/perf/` (mesures, bout en bout Inbox / Aujourd'hui). Reste (second ordre) : `inbox_view` 100-210 ms en base (délai d'un
changement de tri), démarrage à froid de la fonction. Next **15.5.26** depuis le 01/10 (`4f5418e`).
**Réseau (28/09, référence `docs/RESEAU.md`)** : espace **Réseau** de Kairo (ex-projet séparé, abandonné le 28/09 ; historique dans
`docs/archive/`). `/reseau` = contacts (recherche, groupes éditables, filtres organisation / tag, tri récence / à réchauffer, j/k/↵, `/`) ; fiche
contact en modal (organisations actuelles ET passées avec **type de lien** current / intern / past / knows_someone + citation, offres ouvertes
chez elles, faits, interactions, rappels, cadence SANS défaut, groupes, tags). **Capture** = entrée de sidebar, page `/capture` + historique ;
`n` partout et ⌘K y mènent ; au téléphone `/capture` sert `/capture/rapide` hors shell (réécriture selon l'user-agent, `next.config.ts`) ;
Gemini EN DIRECT (`/api/reseau/extract`, **exception documentée** dans `docs/LLM-ROUTING.md`, `LLM_*` dont `LLM_API_KEY` sensible,
repli `gemini-flash-lite-latest` sur 503) ; type de lien gardé seulement si sa citation est dans la note ; notification LinkedIn courte lue
sans IA (`lib/reseau/job-change.ts`, entrée de la phase 2 Gmail, non branchée) → changement de poste **proposé**, jamais appliqué sans Ben ;
écriture tout-ou-rien (journal d'annulation). Aujourd'hui : bloc Réseau + « N signaux 70+ où tu as un contact » → `/inbox?reseau=1`.
Base : schéma **`reseau`** (migrations 013 → 024 ; la **024** a fixé le nom du schéma et des RPC `public.reseau_*`), RLS propriétaire.
Tests : `lib/__tests__/reseau.test.mts` (30), `scraper/tests/test_reseau_db.py`, `test_reseau_bridge_db.py`, `test_migration_024_db.py`.
Limite : en bypass dev (service-role), les RPC filtrent sur `auth.uid()` → vides ; vérifier en SQL avec les claims du propriétaire.
**Prod** : https://kairo-career.vercel.app (adresse principale depuis le 01/10, premier alias du projet) et https://app-liart-one-13.vercel.app (toujours valide) — projet Vercel `app`, CLI uniquement, pas d'intégration Git ;
`./deploy.sh` pousse une **liste blanche** d'env vars (`DEV_SKIP_AUTH`, `VERCEL_OIDC_TOKEN`, service-role exclues
et retirées de prod) puis déploie et vérifie que tout redirige vers /login. Doc : `DEPLOY.md`.
Briefs : `docs/prompts/` (terminés : `docs/archive/prompts/`).
Voir README.md pour l'installation, les secrets et la section « Scoring : local gratuit vs CI/prod ».

**Infra en place (ne pas recréer)** : Supabase `ealoldcwufvzytyhonpi` (migrations **001→027 appliquées** — 024, 025 et 026 par Cowork le 01/10, `027` = `application.dossier_previous` par la session kairodossier le 01/10 ; `025` = RPC de lecture `inbox_view` / `inbox_counts` ; `026` = politiques « propriétaire » en `(select kairo_is_owner())` ; `013`→`024` = Réseau, schéma `reseau` + RPC `public.reseau_*` ; `010` = dates d'événement starts_at/ends_at ; `011` = deadline_llm_checked_at ; `012` = requirements / fit_verdict / fit_gaps / skill_gaps ;
`003` = RLS authenticated only + verrou signup sur ALLOWED_EMAIL) · repo GitHub `Benabens/kairo`
privé · secrets Actions `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY` posés (pas encore `ANTHROPIC_API_KEY`) · workflow `.github/workflows/scrape.yml`
· Vercel : projet `app` (équipe abensurbenjamin-6315s-projects), lié par `app/.vercel/project.json` (non versionné).
**LLM** : proxy local `claude-max-proxy` port 8787 ou CLI Claude Code (gratuits, LOCAL UNIQUEMENT) ;
en CI, `ANTHROPIC_API_KEY` en secret, sinon run « règles seules » (score NULL, jamais inventé,
jamais dégradé un score existant).
**Auth** : `ALLOWED_EMAIL` (app/.env.local) doit rester aligné avec le trigger de la migration 003.


## Décisions actées (ne pas remettre en question sans demander)

- Monorepo : `app/` (Next.js 15, App Router, TypeScript, Tailwind) + `scraper/` (Python 3.12, JobSpy)
- DB/Auth : Supabase (free tier). Schéma dans SPEC.md §4.
- Scheduling : GitHub Actions (cron quotidien + workflow_dispatch pour déclenchement manuel)
- Scoring : filtres règles d'abord, puis LLM (Claude Haiku, batch de 20) → score 0-100 + reason
- Emails : Resend. Déploiement front : Vercel.
- Deux espaces séparés dans l'UI : "Stages & Programmes" et "Jobs" (champ `space`)

## Conventions

- Python : uv pour les deps, ruff pour le lint, type hints partout
- Chaque source de scraping = un module dans `scraper/sources/` avec l'interface `fetch() -> list[RawOpportunity]`
- Secrets uniquement en variables d'env / GitHub Secrets, jamais en dur
- UI : dense, dark mode par défaut, style Linear

## Ordre de build V1 — UX first (SPEC.md §8, réordonné)

1. Front Next.js complet avec données mock (`lib/mock-data.ts`) : feed/inbox, kanban 2 espaces, vue détail, réglages. Pas de backend.
2. Itérer sur l'UX jusqu'à validation (style Linear : dense, dark, raccourcis clavier j/k/e)
3. Scraper JobSpy → Supabase avec dédoublonnage, puis brancher le front sur Supabase (remplacer les mocks derrière une couche `lib/data.ts` — prévoir cette abstraction dès l'étape 1)
4. Scoring règles + LLM, table profile
5. Alertes Resend + bouton "Scanner maintenant" + workflow GH Actions

## 06/10/2026 — Plusieurs comptes (chantier 1 du lancement public, session kpub-tenancy)

Contrat : `docs/TENANCY.md` ; application des migrations : `docs/TENANCY-RUNBOOK.md`.
- **Base** (030 → 036) : `user_id` sur candidatures, journal, étapes, profil ; catalogue `opportunity` partagé,
  offres ajoutées à la main privées (`added_by`), offres réservées au propriétaire (`owner_only`, posé par le
  chantier 5) ; lecture personnelle (note, raison, verdict des règles, éligibilité, alerte) dans `opportunity_user` ;
  vue `my_opportunity` ; RPC de l'Inbox, `application_save`, `llm_job_enqueue`, pont Réseau recalés sur le compte
  de la requête ; RLS par compte ; propriétaire reconnu par l'identifiant de son compte (plus par l'adresse du
  jeton) ; inscription à drapeau (`kairo_config.signup_open`). 030-034 additives (le code d'avant continue de
  marcher : miroir de transition), 035-036 non additives.
- **Scraper** : `personal.py` seul point d'écriture d'`opportunity_user` ; `db.get_client()` agit pour un compte
  (en-tête `x-kairo-user`) ; scripts de candidature bornés aux candidatures du compte.
- **App** : lecture par `my_opportunity` ; ajout manuel = offre privée ; `isOwner()` (base) garde le scan ; la
  Capture rend l'extraction minimale (sans IA) à un compte non propriétaire ; `/bienvenue` (profil de recherche
  d'un nouveau compte) ; bypass de dev = vraie session du propriétaire, sous RLS.
- **Preuves** : SQL à deux comptes sous de vrais claims (`test_tenancy_db.py`), transition et retours arrière
  rejoués avec données (`test_tenancy_transition_db.py`), `inbox_view` comparée à la référence pour deux comptes,
  bout en bout à travers un vrai PostgREST local (`tests/pg/rest.sh` : `test_tenancy_rest.py`,
  `tenancy-rest.test.mts`).
- **Écart avec le plan commun** : les exigences (`requirements`) restent dans le catalogue — lues dans l'annonce
  sans le profil, extraites une fois ; seule l'éligibilité est par compte.
- **Pièges** : `embedded.sh` — `LC_ALL=C` sinon Postgres refuse de démarrer ; un port déjà servi par la base d'une
  autre session ; le stub rejoué après les migrations rend les droits retirés (d'où le registre
  `kairo_test.applied`). PostgREST : dans un lot, une colonne absente d'une ligne est écrite à NULL ; une colonne
  filtrée doit être dans la vue ; `||` lie plus fort que `like`.

## 09/10/2026 — Audit d'ouverture des inscriptions (session kpub-tenancy, branche `opening`)

Rien n'a été ouvert : `signup_open` faux, `KAIRO_SIGNUP_OPEN` absent. Livrables :
`docs/OPENING-CHECKLIST.md` (bloquants, qui, clics de Ben, jour J), `docs/audits/prelaunch/PRELAUNCH-AUDIT-2026-10-09-ouverture.md`,
`docs/ACCOUNT-DELETION.md`, migration **072** (écrite, testée en local, à appliquer par Cowork),
`scripts/opening/` (simulation d'inscription de bout en bout, 77 constats).

Trois défauts graves trouvés et corrigés : (1) le webhook Stripe appliquait les événements de
tout le compte — partagé avec Cortex — et rattachait par e-mail : un paiement fait ailleurs
donnait Kairo Pro ; (2) une réponse d'IA tronquée, refusée ou illisible était payée sans entrer
dans l'usage, donc dans aucun plafond ; (3) un lot Message Batches déjà soumis pouvait être
abandonné et re-soumis quand une offre sélectionnée disparaissait.

Pièges rencontrés :
- le client d'authentification (auth-js 2.110) traite un 500 comme une erreur réseau : le refus
  de la base (trigger d'inscription) remonte avec le message « {} », jamais le texte de Supabase ;
- depuis la 036, `select *` sur `opportunity` est permis à un compte (toutes les colonnes
  restantes sont accordées) : c'est la RLS qui filtre les lignes, plus les droits de colonne ;
- un cookie de session `sb-…-auth-token` est découpé en morceaux `.0`, `.1` et encodé en URL ;
- `KAIRO_SIGNUP_OPEN` se lit à l'exécution : une même compilation sert « fermé » et « ouvert » ;
- `ruff format` reformate des fichiers entiers du scraper (43 ne sont pas au format) : ne
  formater que ses propres lignes ;
- `subprocess.run(timeout=…)` tue en SIGKILL : aucun `finally` ne tourne, l'usage payé est perdu
  — d'où l'alarme interne de la passe (`KAIRO_PASS_SOFT_TIMEOUT_S`) ;
- refermer : `signup_open = false` n'arrête que les nouveaux comptes ; retirer
  `KAIRO_SIGNUP_OPEN` ferme la porte à tous les comptes tiers, inscrits compris.

Suite du même jour — **décision de Ben : ouverture directement avec l'offre Pro**. Checklist réécrite
(bloquants de vente, facturation et TVA, ordre du jour J). Code : paiement fermé tant que la vente n'est
pas en règle (`billingClosedReason` : clé de test avec les inscriptions ouvertes, clé live sans SIRET ni
médiateur), médiateur en une constante (`MEDIATOR`), script live qui refuse sans ces mentions, offre des
CGV ramenée à ce qui est livré (le quota d'« échéances » n'existait pour aucun compte). Simulation : 78 sur 78.

Puis, toujours le 09/10 — **décisions de Ben : pas d'essai gratuit (« on passe direct en abonnement »), et
un audit des coûts pour décider du prix**. L'essai de 7 jours est retiré du paiement Stripe, des CGV, de
Réglages, de l'e-mail de confirmation et du diagnostic. `docs/PRICING-COSTS.md` : coût par compte (Gratuit
≈ 0,02 $ par mois, Pro ≤ 0,23 $ le premier mois puis ≈ 0,07 $), frais fixes (≈ 21 € par mois au minimum),
seuil de rentabilité (2 à 10 abonnés), trois grilles, ce que le Pro devrait contenir, mécanique de
rétractation sans essai. Aucun prix changé dans le code. À savoir : les tables d'usage de prod sont vides
(seul le propriétaire existe, et sa notation n'écrit pas d'usage) — les coûts unitaires viennent des mesures
du 06/10 et des tarifs officiels du jour, à recaler sur `llm_usage` après la première semaine réelle.

## 06 → 09/10/2026 — Lancement public : fusions, bascule d'adresse, Railway, copilote (résumé du 09/10 au soir)

État vérifié le 09/10 au soir (CLI Supabase / Railway / Vercel, `gh`, `curl`, `scripts/domain/check.sh`).
Le détail de chaque chantier est dans sa PR et dans les sections datées de ce fichier.

**Fusionné dans main (07/10)** : #9 plusieurs comptes (`69917fb`), #10 spec du copilote, #11 UI (Réglages dans le
pied de sidebar), #13 Candidater dans le cloud (`59b716f`), #14 IA pour tous (`2efaf87`), #15 copilote : cases de
consentement cochées par règle (docs), #12 juridique + Stripe réel (`084c031`), #7 exploitation (`59d8f9b` :
catalogue public 070, limites d'abus 071, sauvegardes, Sentry, domaine), #18 modèles (`4f327cd`).
**09/10** : #16 adresses (`9c60300`).

**Base de prod** (appliqué par Cowork, entre le 07 et le 09/10) : 030-036, 040, 041, 050, 051, 070, 071, puis
072 (garde-fous d'ouverture, le 09/10), 080, 081, 083, 084, 087 (copilote) et la fonction Supabase `copilot-pair`.
Liste complète en prod : 001-028, 030-036, 040, 041, 050, 051, 070, 071, 072, 080, 081, 083, 084, 087.
La prod est en avance sur main : les fichiers 072 (branche `opening`) et 080-087 (branche `copilot-s1`) ne sont
pas encore fusionnés. `signup_open` = false, un seul compte.

**Adresses (09/10)** : l'app est en prod sur https://app.kairocareer.app ; https://kairocareer.app est la landing
(v3, en ligne depuis le 08/10) ; `kairo-career.vercel.app` et `app-liart-one-13.vercel.app` → 308, sauf `/api` et
`/auth`. Déployé sans `./deploy.sh` (pas de `.env.local` dans la session) : `vercel deploy --prod` depuis un
worktree propre + deux variables non secrètes posées à la main. `KAIRO_APP_URL` (GitHub) suit. Restent : les 4
enregistrements DNS de Resend, l'origine Google OAuth et l'écran de consentement à publier, la reconnexion de Ben.

**Railway** : un seul projet `kairo` (`048a0378-e586-4674-bb07-f25b156f9c88`, créé le 07/10, EU West).
`kairo-llm-worker` : `claude-haiku-5-5`, plafond 50 $ / mois. `kairo-apply` : envoi réel fermé. Les deux en succès
depuis le 07/10 sur `4f327cd` ; la fusion du 09/10 ne les a pas redéployés (*Watch Paths* `scraper/**`).
Le 09/10 à 10:39 UTC un second projet « kairo » (`5dc4a317…`) a été créé, très probablement par une conversation
Cowork (connecteur Railway) qui ignorait le premier ; il faisait tourner un worker en double. Ben l'a supprimé.
**Règle ajoutée à `CLAUDE.md`** : avant de créer une ressource d'infra, lister l'existant et lire « Stack et infra ».

**Modèle (08/10)** : `claude-haiku-5-5` pour les nouvelles notes, table unique `scraper/scoring/models.py`,
veille hebdomadaire (`models-watch.yml`, lundi). Décision de Ben : un changement de modèle ne périme aucune note,
on ne renote pas l'existant. Le secret GitHub `ANTHROPIC_API_KEY` manque encore à la veille.

**Copilote de candidature, jalon S1** (PR #17, brouillon, rien en prod côté code) : extension Chrome + panneau,
appairage par code (087), cases de consentement cochées par la règle écrite du compte (083, dix types),
« que ça remplisse tout » (HRT : 12 → 27 champs sur 36), chaque « à vérifier » dit pourquoi et propose ses
solutions d'un clic, rien de codé pour une personne, une école ou un employeur. Décision de Ben du 09/10
après-midi : l'IA peut répondre à tout, toujours en « à vérifier », puisque l'humain relit et clique Submit ;
l'envoi automatique ne part pas si un choix de l'IA reste à vérifier (lot 2, en cours sur la branche).
Banc de 30 vrais formulaires Greenhouse (PR #19, `docs/COPILOT-BENCH.md`) : 40 % → 69 % des champs remplis,
150 requis encore vides (accusés de lecture, droit au travail, déclarations), 3 valeurs fausses en « sûr ».

**Ouverture des inscriptions** (PR #20, brouillon, `docs/OPENING-CHECKLIST.md`) : rien d'ouvert. Décision de Ben
du 09/10 : ouverture directement AVEC le Pro, donc SIRET, médiateur de la consommation et Stripe live bloquent
l'ouverture elle-même. Fusion sur signal de Cowork.

**Landing v4 « on suit la bille »** (09/10) : branche `landing-v4`, en local, rien en ligne ; 3 choix de labo
attendent Ben.

**Sauvegardes** : `backup.yml` échoue chaque nuit depuis le 08/10 (secret `SUPABASE_DB_URL` et variable
`BACKUP_AGE_RECIPIENT` absents). Il n'y a pas de sauvegarde tant que le premier run n'est pas vert.

**Leçons** : (1) une conversation sans mémoire du dépôt recrée ce qui existe — d'où la règle d'infra ;
(2) quand la prod est en avance sur main, la référence est `supabase migration list --linked`, pas le dossier
`supabase/migrations/` de main ; (3) GitHub a fusionné #16 pendant que le dernier job tournait encore : attendre
la fin de la CI du dernier commit avant de fusionner.

## 12/10/2026 — Classement : la faisabilité entre dans la note (PR #22, branche `ranking-1210`)

**Constat** (compte propriétaire, 17 307 offres ouvertes vues depuis 45 jours) : 1 897 offres à 80 ou plus,
4 402 à 70 ou plus ; tête du classement à New York, Vancouver, Hong Kong, Taipei, Shanghai, Séoul. Causes :
la note de l'IA mesure l'intérêt du rôle (tout stage tech vaut 80+, pays neutralisé par consigne) ; l'IA ne voit
que 240 caractères de description et LinkedIn n'en donne aucune (10 360 offres) ; l'éligibilité ne couvrait que
63 annonces et n'entrait pas dans la note ; les doublons entre sources n'étaient pas rapprochés.

**Fait** : la note de l'IA devient la note d'intérêt (`base_score`), `score` = cette note corrigée sans IA par
le lieu / visa, le niveau et la langue, d'après le profil du compte (`docs/RANKING.md`). Faits de l'annonce lus
une fois dans `opportunity.signals` ; doublons par société canonique + titre + ville + espace, jamais supprimés
(`duplicate_of`). Job `rerank.py`, idempotent, lancé après chaque ingestion et chaque nuit. Migrations 090-092.
`requirements.py --top 50` : l'éligibilité se calcule d'abord sur la tête du classement.

**Mesure hors ligne** (`docs/ranking-1210.md`, profil simulé du brief) : 80 et plus 1 897 → 370 (2,1 %),
461 doublons, les 25 premières offres toutes dans l'UE ou en Suisse. Aucun profil en prod ne porte encore les
champs de mobilité : tant qu'ils ne sont pas renseignés, seuls les doublons changent.

**Choix** : `score_version` n'est pas incrémenté (il ferait renoter 23 000 offres par l'IA) ; le recalibrage a
sa propre version, `rank_version`. `dedupe_hash` ne change pas. Le premier recalcul se lance à la main ; les
lancements planifiés (`--scheduled`) l'attendent.

**Relecture avant la PR** (deux sous-agents, standards et conformité au brief) : elle a trouvé ce que les
tests ne couvraient pas — le scan du jour ré-affichait les copies cachées (la mémoire de scoring reprenait
leur note), « Walldorf, DE » lu comme le Delaware, un refus de sponsoring lu dans une phrase qui en propose,
un doctorat « exigé » par une phrase sur les collègues, une langue déduite d'un « (m/w/d) ». Corrigé test
d'abord ; règle retenue : une pénalité forte demande une preuve lue dans l'annonce, un indice est signalé.

**Leçons** : (1) deux des exemples « réalistes » attendus ne l'étaient pas d'après le texte de l'annonce
(Pinterest ML Zurich demande un master) — la règle lit ce que l'œil saute ; (2) une annonce sans texte ne peut
pas être jugée sur son niveau : la source compte autant que la règle ; (3) deux copies de la même annonce
reçoivent de l'IA des notes à dix points d'écart.

**12/10 au soir** : migrations 090-092 appliquées en prod par Cowork, profil du propriétaire renseigné.
Décisions de Ben : `rank_version` plutôt que `score_version` ; éligibilité des 50 premières offres chaque nuit
(`NIGHTLY_FIT_TOP=50`). Le premier `rerank.py --all` reste à lancer après la fusion. Suite demandée, branche
`ranking-2` : écran de saisie du profil (Réglages et accueil), recalcul à chaque changement de profil, recalcul
planifié hors du Mac, éligibilité de la tête du classement pour les comptes publics.

## 12/10/2026 — Sources directes : registre, connecteurs, audit de couverture (session sources-1210)

**Le déclencheur** : Millennium publie 45 postes étudiants 2027 sur `campusjobs.mlp.com` (Eightfold) ; Kairo n'en
avait aucun, seulement 55 reprises LinkedIn de postes confirmés. La liste des pages carrières vivait en dur dans
`scraper/config.yaml` (37 boards, quatre plateformes). Détail : `docs/SOURCES.md`.

**Audit AVANT** (`docs/audits/coverage-2026-10-12-avant.md`) : 138 offres étudiantes retrouvées au catalogue sur 823
ouvertes à la source, pour les 20 entreprises mesurables des 37 de référence. NVIDIA (215), JPMorgan (175), Microsoft
(75), Millennium (45) et neuf boards Greenhouse de la liste quant étaient à zéro.

**Livré** (branche `sources-1210`, rien en prod) : registre `scraper/registry.yaml` + table `source_registry` ;
connecteurs Eightfold (v2 et PCSX), Workday, Oracle Recruiting Cloud, Jane Street derrière un client poli (1 requête/s
par hôte, robots.txt, identité KairoBot) ; audit de couverture relançable ; migrations 095 (registre, entreprises
suivies, demandes), 096 (clé d'annonce `url_key`), 097 (réconciliation des offres ajoutées à la main) ; Réglages →
« Entreprises suivies » ; l'ajout à la main retrouve l'offre du catalogue par sa clé d'annonce.

**Répétition** (première collecte complète à blanc, sans base) : 628 requêtes, ≈ 12 minutes, aucun incident ;
Millennium 45 sur 45 ; catalogue projeté : 803 offres étudiantes retrouvées sur 821 (98 %) pour les entreprises
mesurables (`docs/audits/coverage-2026-10-12-apres-repetition.md`).

**Leçons** : (1) la liste paginée d'Eightfold saute des annonces (44 distinctes sur 45, celle de Paris manquait) :
croiser avec le sitemap ; (2) le « 403 » d'Eightfold n'est pas une question d'identité de navigateur mais d'API
(sites PCSX) ; (3) `urllib.robotparser` applique la première règle qui correspond, pas la plus précise (RFC 9309) :
il interdisait `/careers` chez Millennium à tort ; (4) le filtre de titres par mots laissait tomber « Analyst
Program », « Summer Analyst », « Off-Cycle » ; (5) le tri étudiant le plus sûr est celui de la source elle-même
(facettes Workday, disponibilité chez Jane Street).

## 13/10/2026 — Sources directes, étape B : neuf connecteurs, annonces homonymes (session sources, branche `sources-2`)

**Mise en service de l'étape A** (Cowork, 12/10 au soir) : 095-097 appliquées, registre synchronisé (51 boards),
première collecte (776 requêtes, 833 s, 1 066 nouvelles offres), les 4 ajouts Millennium reliés. **Audit APRÈS réel**
(`docs/audits/coverage-2026-10-13-apres.md`) : 794 offres étudiantes retrouvées sur 824 (138 sur 823 avant),
Millennium 45 sur 45.

**Les 30 annonces manquantes** (22 NVIDIA, 8 Microsoft) avaient deux causes, mesurées sur les vraies listes :
17 étaient des homonymes (même titre, même ville, autre numéro) que l'empreinte d'upsert ou le dédoublonnage du
scan confondaient ; 13 n'étaient pas dans la liste que le site a rendue pendant la collecte (206 annonces lues
pour 215 annoncées chez NVIDIA, 176 pour 180 chez Microsoft : pages décalées par une publication en cours de lecture).

**Livré** (rien en prod) : connecteurs Jibe / iCIMS (Susquehanna), Avature (Two Sigma), tal.net (campus de Morgan
Stanley), Amazon, D. E. Shaw, G-Research, Société Générale, Google Careers, Apple ; `dedupe.offer_hash`
(l'identifiant d'annonce entre dans l'empreinte des pages carrières) ; relecture d'une liste Workday / Eightfold
incomplète ; un défi anti-robot servi en HTTP 200 est reconnu ; migration 105 (clés d'annonce, Workday par numéro
de réquisition, `kairo_catalogue_by_url`) ; l'ajout à la main de l'app retrouve une offre directe par ses trois
champs ; l'audit dit une couverture partielle. Mise en service : `docs/SOURCES.md` § 9 (la 105 avant le code).

**Huit sources livrées éteintes.** Les conditions d'utilisation des sites ont été lues APRÈS la répétition : Apple
et Two Sigma interdisent tout accès automatisé, Société Générale, G-Research et D. E. Shaw la reprise de leur
contenu. La procédure du catalogue public demande cette lecture avant d'ouvrir une source : les lignes du registre
sont à `enabled: false`, la décision revient à Ben (`docs/CATALOGUE-PUBLIC.md`). Le site campus de Morgan Stanley
(tal.net, 111 annonces lues le 12/10) s'est mis à servir un défi anti-robot le 13/10 : sorti du registre.

**Non couvert, sondé et documenté** (`docs/SOURCES.md` § 10) : Citadel ×2, Jefferies, BNP Paribas (défi ou pare-feu
anti-robot), Goldman Sachs et Natixis (robots.txt), UBS et Balyasny (pas d'adresse publique), Meta (sitemap sans
titres : demande une mémoire des annonces déjà lues).

**Leçons** : (1) lire les conditions d'utilisation d'un site AVANT d'écrire son connecteur et de le répéter, pas
après ; (2) une liste paginée se décale pendant qu'on la lit : comparer au total annoncé et relire ; (3) un bloc
`JobPosting` n'est pas toujours du JSON valide (G-Research l'écrit à la main) ni sa date une date de publication ;
(4) un défi anti-robot peut arriver en 200 à la place de la page : sans contrôle, un board paraît vide, sans
erreur ; (5) changer l'empreinte d'upsert touche tout ce qui cherchait une offre par elle — l'app aussi (ajout à
la main) : la relecture indépendante l'a vu, pas les tests du scraper ; (6) une recherche derrière un jeton de
session (Société Générale, UBS) n'est pas une adresse publique, le sitemap du site l'est ; (7) répéter une collecte
board par board en écrivant au fil de l'eau.

## 13/10/2026 — Sources directes, étape C : décisions sur les conditions d'utilisation (session sources, branche `sources-3`)

**Décisions de Ben** après la lecture des conditions (étape B) : Google activé (ses conditions s'en remettent au
robots.txt, respecté) ; Apple et Two Sigma éteints pour de bon ; lire Amazon, Susquehanna, Meta et le PDF de
D. E. Shaw ; préparer une option « réservée au propriétaire » pour les sites qui n'interdisent que la reprise.

**Lu** (`docs/CATALOGUE-PUBLIC.md`) : Amazon interdit robots et outils d'extraction → reste éteinte ; Meta interdit
la collecte automatisée sans autorisation → aucun connecteur, donc pas de mémoire des annonces lues ; Susquehanna
ne pose aucune interdiction → activée ; D. E. Shaw interdit l'usage commercial et la remise à des tiers.

**Livré** (rien en prod) : migration 106 — `source_registry.owner_only`, `kairo_source_is_public` devient la liste
blanche MOINS les sources réservées, réserver une source ferme aussitôt ses offres, la ligne est cachée aux autres
comptes, ne se renomme ni ne se supprime ; côté scraper, le drapeau du fichier monte dans la table (jamais
l'inverse), l'écriture du catalogue retient les offres d'une source réservée que la base ne tient pas pour fermée,
une demande de suivi est refusée, son texte n'entre pas dans l'offre d'un autre compte. Société Générale,
G-Research et D. E. Shaw restent éteintes, marquées `owner_only: true` : Ben tranchera. 53 boards collectés.

**Relecture** : la première version de l'option tenait la promesse en base mais pas autour — une relecture
indépendante orientée « trouve le chemin qui ouvre » a sorti neuf chemins (ligne éteinte jamais réservée, second
point d'écriture sans garde-fou, enrichissement des ajouts à la main, clés voisines, renommage, retour arrière qui
rouvrait tout). Tous fermés avant la PR.

**Leçons** : (1) une garantie « jamais visible » se prouve en cherchant ce qui écrit ou lit À CÔTÉ du chemin
principal (un autre script, une offre privée, un retour arrière), pas seulement le chemin lui-même ; fermer par
défaut veut dire qu'un oubli retient, pas qu'il expose. (2) Une condition d'utilisation se lit en deux questions — peut-on LIRE le site par un robot, peut-on
REMONTRER ce qu'on y a lu — et chacune a sa réponse technique (pas de collecte ; collecte réservée au propriétaire).

## 13/10/2026 — Copilote : les 11 blocages du test réel Millennium (branche `copilot-mlp`)

Test de Ben : candidater à Millennium (Eightfold sur `campusjobs.mlp.com`) avec Kairo seul. Onze
blocages, traités ensemble ; détail, causes prouvées et limites dans `docs/copilot-mlp/RAPPORT.md`.

- **Notes perdues** : la réconciliation (097) ne déplaçait pas la lecture notée de l'offre privée
  quand l'ingestion avait déjà posé une lecture « règles seules » sur l'offre du catalogue ; la
  suppression de l'offre privée emportait la note. Migration 110 ; le journal garde la lecture.
- **Extension muette** : service worker périmé après reconstruction du dossier (relancer Chrome ne
  suffit pas) + message inconnu laissé sans réponse ; et échange de jeton en échec non attrapé.
  Toute demande reçoit une réponse ; le site dit « Recharge-la ».
- **Lot orphelin, 4 s de silence** : `kairo:ping` avant tout lot, « préparation… » immédiat, guide
  `/aide/extension`, remplissages jamais ouverts abandonnés après 30 min.
- **File « À envoyer »** : note puis échéance, plateforme lue dans la source, « connexion
  requise », niveau trop haut derrière, plafond de candidatures d'un employeur (migration 111,
  `scraper/apply_limits.py`, citation de l'annonce — 59 annonces du catalogue le 13/10).
- **Mur de connexion, « crée ton profil »** : reconnus sur la page ; le copilote attend, le dit,
  reprend seul, préremplit le nom et laisse le bouton à la personne. Extension 0.3.0.

## 13/10/2026 — Classement, étape B : saisie du profil, recalcul à la demande, éligibilité des comptes publics (PR #28, branche `ranking-2`)

**Demande** (Ben, relayée par Cowork le 12/10 au soir) : « valable pour absolument tous les utilisateurs ».
Écran de saisie, recalcul du compte à chaque changement de profil, recalcul planifié hors du Mac, éligibilité
de la tête du classement pour les comptes publics, et les deux défauts notés (postes salariés classés en
stage, notes instables entre copies).

**Fait** :
- Réglages (section « Faisabilité », tous les comptes, propriétaire compris) et accueil : pays sans visa, pays
  avec visa (groupe UE + EEE, 250 pays), langues de travail, niveau d'études. Listes fermées générées depuis
  CLDR ; l'app n'écrit que des codes du barème. Vide = règle éteinte.
- Migration 100 : job `rerank` (backend `none`). L'app l'enfile quand ces champs changent ; le worker Railway
  le prend pour tous les comptes avant les jobs d'IA ; Réglages suit le recalcul jusqu'à sa fin. Cadence bornée
  en base (20 par heure et par compte), payload d'un compte jeté.
- Éligibilité des comptes publics : chaîne notation → exigences de la tête du classement → recalcul, enfilée
  par le worker seul ; quota du jour et plafonds vérifiés avant l'appel ; profil du compte lu en base
  (`fit.me_from_profile`), jamais `me.yaml`.
- Règles (lecture v2, barème rank-v2) : annonce rangée en stage sans mention de stage (× 0,5), poste confirmé
  (× 0,3), stage de six mois en France (« à vérifier »), tournures françaises du niveau (« Bac+5/4 »,
  « dernière année de cycle d'ingénieur », « Master 2 »), note médiane entre copies d'une même annonce.

**Mesure hors ligne** (`docs/RANKING.md` § 10) : 80 et plus 473 → 330 ; 108 des 470 stages à 80 et plus
étaient des postes salariés ; 330 annonces portent une médiane.

**Diagnostics** : (1) les postes salariés rangés en stage ne viennent pas d'une erreur de l'IA mais de la
recherche « internship » de LinkedIn et d'Indeed (3 750 lignes sans mention de stage, 16 seulement sur les
pages carrières) : l'IA croit le type annoncé. (2) Le fichier `me.yaml` du propriétaire est dans le dépôt,
donc sur Railway : avant ce chantier, lancer les exigences pour un autre compte l'aurait jugé avec le profil
de Ben. (3) L'app n'affiche `fit_verdict` nulle part.

**Ce qui n'est pas réglé** : les stages français sans texte en tête du classement (Stellantis, MBDA, Airbus…).
Rien dans le titre ne dit leur niveau ; 31 des 50 premiers stages n'ont pas de texte. La suite : aller chercher
le texte des offres de tête.

**Relectures avant la PR** (deux sous-agents : conformité au brief, standards et défauts) : elles ont trouvé ce
que 1 200 tests verts ne disaient pas — un drapeau « à refaire » qui faisait tourner le worker sans fin pour un
seul appel compté ; un code de pays posé en base (« UE ») retiré en silence par un enregistrement ; pour un
compte public, une inscription à l'université et un temps partiel supposés, et seulement onze langues reconnues
sur quarante et une ; une offre ajoutée à la main dont le texte serait parti vers le modèle ; une liste native
qui ajoutait chaque option parcourue au clavier ou sur iPhone ; « in the last year, we grew » lu comme un niveau
d'études. Corrigé test d'abord.

**Leçons** : (1) un drapeau que le client peut poser est une action comme une autre : il se compte dans la même
cadence ; (2) « inconnu, jamais supposé » se vérifie valeur par défaut par valeur par défaut, pas à la lecture ;
(3) fusionner une PR dont le worker suit main met en route ce qu'elle contient : un interrupteur
(`KAIRO_ELIGIBILITY_TOP`) rend la décision à celui qui fusionne ; (4) deux suites de tests sur la même base
locale se marchent dessus : une à la fois.

## 13/10/2026 — Logo v9 « maison », partout

Décision de Ben (13/10) : le lockup « maison v9 » remplace le lockup n°16. La stèle ne change pas ; le mot « kairo »
est dessiné sans police ni licence (k à chevron séparé, a en un seul tuyau, i-comète = la gravure de la stèle, r en
tuyau, o anneau), une seule épaisseur de trait. Masters, générateur (`build_wordmark.py`, copie versionnée du
`design-refs` gitignoré) et images de partage dans `docs/brand/` ; règles d'usage dans `docs/brand/LOGO.md`.

**App** : `brand.tsx` reconstruit sur les masters, ids SVG uniques par instance (`useId` — deux logos sur une page
se parasitaient sinon) ; sidebar aux proportions exactes du lockup (stèle 32 → écart 9 → mot 31), connexion 28,
légal et aide 22 ; `og.png` et l'aperçu social GitHub régénérés par `scripts/brand/share-images.mjs` (Chrome
headless, Overused Grotesk en ligne). `kairo-lockup-light.svg` perd le dernier dégradé violet. README en `<picture>`
clair / sombre. Vérifié : tsc, eslint, 563 tests, build, captures 1440 / 390.

**Landing v3** (branche `landing-v3`, pas republiée) : elle lisait le mot par une regex sur le `brand.tsx` de sa
branche ; elle a maintenant ses propres masters (`mockups/landing/v3/brand/`) et les inline avec des ids par écran.

**Retouche de Ben (13/10, après la mise en ligne)** : mot réduit à 74 % et centré verticalement sur la stèle, écart
0,26 × ascendante (lockup 2 834,5 × 795, ratio 3,565) ; repris partout (composant, fichiers, OG, sidebar 32 / 8 / 23,
landing nav 20 / 5 / 14,3), le mot seul ne change pas.

**Leçon** : un asset partagé ne se lit pas dans le code d'un autre projet (la regex cassait au premier refactor) ;
chaque surface porte sa copie des masters, et un seul générateur les reproduit.

## 13/10/2026 — Worker du copilote : la boucle survit à une panne de réseau (branche `copilot-net`)

Vu dans le journal du worker du Mac pendant la coupure réseau de la nuit du 13/10 : il sortait à
chaque erreur de connexion (prise de tâche), launchd le relançait toutes les 15 s — 1 743 fois,
9 Mo de traces. La boucle (`serve`, la même pour le Mac et le cloud) attend désormais de plus en
plus longtemps (2 s → 1 min), reprend seule, dit la panne une fois et son retour, entend un arrêt
dans la seconde ; le client de la file se crée dans la boucle (Mac allumé hors ligne). Éprouvé
aussi pour de vrai face à une adresse injoignable. `docs/COPILOT.md`, « Panne de réseau ou de base ».

## 13/10/2026 — Classement, suite : alertes récentes, éligibilité dans la fiche, texte des offres de tête (branche `ranking-3`)

Trois demandes de Ben après la fusion de l'étape B. Une migration : 101 (adhésion à l'e-mail du jour).

- **Alertes e-mail** (`scraper/alerts.py`, `docs/EMAIL.md`). Avant : toute offre jamais alertée
  au-dessus du seuil partait, jusqu'à 500 d'un coup (1 392 en attente le jour où la clé Resend
  a été posée ; Cowork avait marqué tout l'existant). Maintenant : offres vues depuis moins de
  48 h, note corrigée par la faisabilité, jamais une copie (ligne cachée, annonce déjà partie
  sous une autre source, deux lignes de la même annonce), ni offre écartée, ni ajout à la
  main ; 20 lignes et le décompte. L'envoi quitte `ingest.py` pour une étape du scan placée
  après le classement. Ouvertes à tout compte qui les demande (`profile.alert_email`,
  migration 101, éteinte par défaut ; case « E-mail du jour » de Réglages), chacun à son
  adresse et à son seuil, 50 e-mails par scan au plus ; l'adresse codée en dur a disparu.
- **Défaut trouvé en passant** : `scrape.yml` ne transmettait pas `KAIRO_ALERT_FROM` ; les
  alertes seraient parties de `onboarding@resend.dev`.
- **Éligibilité dans la fiche** (`app/src/lib/eligibility.ts`, `eligibility-section.tsx`) : le
  verdict du compte, ce qui se discute avec la phrase de l'annonce, ce qui est rempli (replié).
  Lue à l'ouverture de la fiche dans la lecture du compte ; rien quand l'annonce n'a jamais été
  analysée.
- **Texte des offres de tête** : pas de collecte. Mesure en lecture seule (`docs/RANKING.md`
  § 11) : les offres sans texte sont des reprises LinkedIn (58 des 100 premiers stages), 48
  viennent d'employeurs dont Kairo ne lit aucune page carrière, et LinkedIn n'est jamais lu.
  À la place, `scraper/head_text.py` liste les employeurs qui retiennent la tête : ce sont les
  pages carrières à ajouter au registre.

**Relecture avant la PR** (conformité à la demande). Deux défauts corrigés : la récence se
mesurait par ligne et non par annonce (une annonce connue depuis des semaines sous une reprise
et rejointe par une page carrière serait partie comme nouvelle : chaque source ajoutée aurait
rejoué l'arriéré), et la fenêtre de 48 h tombait pile sur le second scan (marge de trois
heures). Une réserve levée : les tests de bout en bout des alertes ne tournaient pas en CI.
Et un écart assumé à tort : « pour tous les comptes » tenait dans les contraintes, avec une
adhésion éteinte par défaut — fait.

**Seconde relecture** (standards et défauts). Corrigés : en simulation, l'étape écrivait
dans le journal du scan le sujet et les lignes d'offres de chaque compte abonné (désormais des
nombres seulement ; l'aperçu complet reste à `alerts.py --test`) ; une offre déjà triée la
veille était annoncée comme nouvelle ; sous le plafond, les mêmes comptes auraient attendu
chaque jour (ordre tournant) ; l'alerte partait même quand le classement avait échoué ; la
fiche rangeait sous « exigences remplies » un point rempli « en partie » ; l'app n'avait
aucun repli sans la colonne de la 101 (`writeProfileFields`).

**Leçons.** (1) Avant de proposer « aller chercher X », mesurer où X existe : la proposition
du rapport de l'étape B (« chercher le texte des offres de tête ») supposait une source qui
n'existe pas. (2) Une étape qui dépend d'une élection (doublons) se place après elle dans le
scan, pas dans le script qui écrit le catalogue. (3) Une variable de dépôt posée n'est pas une
variable transmise : la relire dans le `env:` du workflow.

## 13/10/2026 — Sources directes, étape D : sources réservées activées, employeurs de la tête du classement (session sources, branche `sources-4`)

**Brief** (Cowork, décisions prises pour Ben) : activer Société Générale, G-Research et D. E. Shaw pour le propriétaire
seul ; lire les pages carrières des employeurs qui tiennent la tête du classement sans texte (MBDA, Dassault Systèmes,
CEA, Airbus, Stellantis, EDF, Sopra Steria, Framatome, Thales, Safran…), plateforme vérifiée et conditions lues pour
chacun ; mesurer avant / après sur les 100 premiers stages.

**Livré** (rien en prod) : les trois sources réservées activées ; connecteur **Talentsoft** (CEA, Stellantis,
Framatome), réservés au propriétaire ; Airbus (Workday) écrite, réservée et ÉTEINTE en attendant une décision de Ben
sur la portée de ses conditions. Dassault Systèmes, EDF, Safran, MBDA : pas de collecte (conditions ou défi
anti-robot). Thales (Phenom) et Sopra Steria (Attrax) : identifiés, connecteur non écrit. Six boards de fournisseur
ajoutés, ouverts à tous (Pinterest, MongoDB, Artefact, Snowflake, Pinely, RAI Institute) — conditions de chaque
employeur non lues, comme pour les 43 précédents. Migration 107 (clé d'une offre Talentsoft = son numéro, sur ses
trois formes d'adresse seulement). L'audit ne lit plus la page carrière d'un site fermé aux robots (`probe: false`).
65 boards collectés, dont 6 réservés.

**Mesure** (`docs/SOURCES.md` § 12) : 58 des 100 premiers stages sans texte avant ; 51 projetés après (50 si Airbus
est activée). Sur les dix offres de tête des quatre employeurs français lus à blanc, six ne sont plus publiées chez
l'employeur.

**Relecture** (deux relecteurs avant la PR) : la règle de clé de la 107 prenait toute adresse en `_<n>.aspx` (deux
annonces d'un autre site se confondaient) ; Airbus était livrée activée alors que la session disait elle-même sa
lecture incertaine ; le connecteur lisait « Fonctionnaire stagiaire » comme un contrat étudiant, rendait une liste
vide sans erreur quand les cartes changeaient de forme, rangeait en poste un stage au titre muet et ne lisait pas la
date de parution de Framatome ; des alias de sociétés ajoutés n'auraient rien changé aux lignes existantes. Corrigé.

**Leçons** : (1) une offre de tête sans texte est souvent une annonce FERMÉE que LinkedIn garde : lire la page carrière
ne la rend pas, la mesure le dit avant d'écrire le connecteur suivant. (2) Avant un connecteur maison, demander aux
API de Greenhouse, Lever et Ashby si l'employeur y a un board : six requêtes ont rapporté quatre offres de tête, le
connecteur Talentsoft trois. (3) Sur une plateforme où chaque client nomme ses champs (Talentsoft), enregistrer une
fiche par client avant de croire le lieu ou la date : « Europe » pour pays chez l'un, pas de ville chez l'autre, une
date écrite dans la langue de l'offre chez le troisième. (4) Une lecture de conditions que la session juge elle-même
incertaine ne s'active pas « en attendant confirmation » : la ligne s'écrit éteinte. (5) Le test d'accord entre la
clé SQL et les identifiants des connecteurs a arrêté une fausse lecture (Workday lisait `_42102.aspx` comme un numéro
de réquisition) avant toute donnée ; il ne remplace pas un cas NÉGATIF écrit à la main (une adresse qui doit garder
sa clé).

## 13/10/2026 — Classement, suite 2 : annonce sans texte, annonces à plusieurs lieux, e-mail du jour à l'accueil (branche `ranking-4`)

Cinq décisions de Ben après la PR #30. Aucune migration.

- **Annonce sans texte** (`signals.no_text`, lecture v3 ; `feasibility._NO_TEXT_FACTOR`,
  rank-v3) : × 0,90 (d'abord 0,85 ; décision de Ben sur la mesure) et `niveau:à-vérifier`,
  jamais écartée, seulement pour un compte qui a
  déclaré son niveau, et jamais quand le titre dit un niveau.
- **Annonces à plusieurs lieux** (`scoring/geo.py`, `dedupe.gather`) : « London, Paris, Hong
  Kong, Tokyo » était lue comme UN lieu, donc un seul pays — parfois le mauvais (Hong Kong,
  hors zone, alors que Paris est dans la liste). Lue ville par ville, elle prend le meilleur
  de ses pays et réunit les lignes par ville des agrégateurs. « Switzerland, Zurich » (Workday)
  donne Zurich.
- **Défaut ancien trouvé en passant** : « ł », « ø », « ß » disparaissaient du nom plié d'une
  ville (« Wrocław » → « wrocaw », « København » → « kbenhavn », son alias jamais atteint).
- **Accueil** : case « E-mail du jour », décochée. **Politique de confidentialité** : l'adresse
  sert aussi à l'envoyer, sur consentement. **Resend** : le journal du scan prévient à partir
  de 80 e-mails estimés sur 24 h.

Mesure (hors ligne, vrai code, export en lecture seule ; `docs/RANKING.md` § 12) : parmi les
50 premiers stages, 27 étaient sans texte, il en reste 2 ; stages à 80 et plus : 340 → 106 ;
106 lignes par ville passent derrière l'annonce de la page carrière ; 32 annonces à plusieurs
lieux remontent (Squarepoint « Intern Quant Researcher » 18 → 88).

**Relecture avant la PR** (deux axes). Deux défauts sérieux, corrigés test d'abord :
« Seattle, Washington, United States » était prise pour une liste de deux villes (Washington
est aussi une ville) — une liste demande maintenant deux villes de pays différents ; et un
titre qui dit « Bachelor » recevait quand même la pénalité « niveau non vérifié »
(`level_open`). Aussi : dans un groupe, une ligne pouvait passer derrière une annonce qui ne
nommait pas sa ville (l'élection garde l'annonce à plusieurs lieux et vérifie ville et
pays) ; le doute « sans texte » se payait deux fois avec la langue devinée sur le titre ;
le contrôle du quota était sauté sans abonné et son estimation se disait un majorant.
**Trouvé à l'exécution** : l'accueil effaçait toute la saisie après une erreur de formulaire
(React vide les champs non contrôlés après une action, même refusée) — défaut déjà en ligne,
corrigé pour tout le formulaire.

**Leçon.** Une règle qui dépend d'un format (« ville, région, pays ») doit être essayée sur
les libellés des pages carrières, pas seulement sur ceux des agrégateurs : celles qui séparent
leurs villes par des virgules étaient lues comme un seul lieu.

## 13/10/2026 — Barre de filtres de l'Inbox : audit + corrections objectives + labo (branche `ux-filtres`)

Demande de Ben : « trop le bordel » (3 étages, 14 contrôles avant le premier signal). Constat qui manquait au brief : avec le tri
Score, la liste est DÉJÀ groupée par palier (en-têtes collants avec compteur et repli) — la rangée de pastilles double ces en-têtes.
Corrigé tout de suite (`inbox-feed.tsx`, `globals.css`) : chapeau sans « 10 467 signaux pertinents » (chiffre de volume, faux à
l'œil), plages `90+` / `80-89` hors des pastilles (« Écartées 0 1 284 » se lisait comme deux compteurs), pastilles estompées par la
couleur et plus par l'opacité (3,2 → 6,3:1), « Effacer les filtres » dans la barre (un seul mot, celui du Réseau ; « Tous les
pertinents » et « Tout remettre » partent), « N mis de côté » en lien vers la ligne sous la liste, noms accessibles « Tri : Score ».
Le goût va au labo `_labo/kairo-filtres/lab/filtres.html` (copie de la vraie page, compteurs réels, 1440 + 390) : A couloirs
Superhuman (7 contrôles), B une ligne Linear + recherche (6), C « les en-têtes sont les couloirs » (4, zéro SQL, reco) ;
+ chapeau, + badge Inbox de la sidebar. Rapport `docs/audit-ux-filtres-2026-10.md` ; captures `docs/audit-ux-filtres/`.
**Pièges** : copie de la page en fixtures → React re-rend après un clic de mesure et efface les compteurs patchés (patcher juste
avant chaque capture) ; next/font déclare ses polices en `url("../media/…")` relatif au chunk CSS (copier dans `<labo>/media/`) ;
un iframe du labo détruit avant ses 300 ms (changement de décision) jetait une erreur — `f.isConnected` avant d'appliquer.
**Choix de Ben (13/10, 23 h 50) appliqués dans la foulée** : B « une ligne » (Filtrer à sections · Affichage · chips retirables + « Effacer
les filtres » ; le score = un filtre, seuil 70+ par défaut ou corbeille, `lib/inbox.ts` + 5 tests ; recherche dans la barre remise à plus
tard : migration de `inbox_view`), chapeau gardé, **plus de compteur Inbox dans la sidebar**. Trouvé au clavier et corrigé : Entrée sur un
bouton ouvrait la fiche (raccourci global), le focus d'un menu allait au premier item et non à l'option courante (Inbox et Réseau).
Mesures : 14 → 5 arrêts avant la liste, premier signal 271 → 227 px (1440), 634 → 280 px (390 tactile). Déployé depuis `kairo-deploy`.

## 13/10/2026 — Pipeline : les 5 décisions kanban (session kanban, branche `kanban`)

Brief de Ben (vault, réf. @designmotionhq) : ① la carte saisie se soulève, ② l'emplacement de
dépose a la taille exacte de la carte et la colonne s'ouvre une fois, ③ limite d'en-cours dans
l'en-tête, ④ colonnes repliables, jamais de défilement horizontal, ⑤ couloirs plutôt qu'un
second tableau. Pour tous les comptes.

- **Défaut de main trouvé en passant** : la carte saisie était déplacée DANS sa colonne, qui la
  rognait (`overflow`) — hors de sa colonne, on ne voyait plus ce qu'on tenait. Et déposer une
  carte « Relancé » dans sa propre colonne la repassait en « Candidaté ».
- **Glisser-déposer** : la carte ne bouge plus ; une copie est tenue dans une couche de `body`
  (`DragOverlay`), inclinée de 3° autour du point de saisie, ressort court en CSS (`linear()`
  échantillonné du ressort, pas de bibliothèque ajoutée). L'emplacement = la carte rendue avec
  son futur statut (`withStatus`), vidée : sa taille est celle de la carte arrivée par
  construction (la ligne d'état change avec le statut, donc la hauteur aussi). Son rang vient de
  l'ordre du tableau (`landingIndex`) : il ne suit pas le pointeur. À la dépose, les cartes que
  le départ a déplacées glissent (FLIP, `transform` seul). Souris dès 5 px, doigt à l'appui long.
- **Limite d'en-cours** : `n/limite` dans le compteur, ambre à la limite, dit en texte (lecteur
  d'écran, message de dépose). Jamais un blocage. D'office : Réponse 5, Entretien 4.
- **Repli** : étiquette verticale de 44 px + compteur, toujours cible de dépose. La page se range
  par requête de conteneur : colonnes dès 952 px, bandes empilées en dessous.
- **Couloirs** : par espace (tous les espaces sur un tableau) ou par priorité (paliers de note) ;
  cellules alignées par `subgrid`, en-tête des colonnes collant (sa zone de grille couvre toute
  la colonne : un élément collant ne sort pas de sa zone).
- **Réglages par compte** : `pipeline_pref` (migration 120), un objet JSON lu par
  `parsePipelinePrefs` ; lus avec le chargement du shell, écrits par une action (file d'écriture
  du store). Tests : SQL à deux comptes, et à travers PostgREST (`tenancy-rest`).

Mesuré dans Chrome (56 faits, `docs/kanban/RAPPORT.md`) : emplacement et carte arrivée au même
rectangle au dixième de pixel, aucune carte ne bouge à la saisie ni pendant le survol, aucun
défilement horizontal de 320 à 1440 px, traits du glisser-déposer à 5,4:1 et plus.

**Relecture avant la PR** (deux axes). Défauts corrigés : « Réessayer » d'un réglage en échec
réécrivait un réglage plus récent ; « Retirer » la limite perdait le focus (le bouton se
désactivait sous lui) ; un emplacement pouvait s'ouvrir hors de vue dans une colonne qui
défile ; Échap au-dessus d'une autre colonne faisait sauter les cartes ; un couloir se repliait
tout seul quand une carte le quittait ; z-index en dur.

**Leçons.** Un élément collant dans une grille ne sort pas de sa zone : pour un en-tête collant,
lui donner toute la colonne et réserver sa rangée à hauteur fixe. Un élément qui couvre toutes
les rangées chasse ses voisins dans une seconde colonne si on laisse le placement automatique.
Entrée dans un champ qui rend le focus à un bouton rouvre ce bouton (`keypress`) :
`preventDefault`. Turbopack a servi deux fois une ancienne feuille après une réécriture du
fichier par script : vérifier la feuille servie avant de conclure d'une capture. Une durée lue
dans le CSS par script n'a pas l'unité du fichier source : le build réécrit « 220ms » en
« .22s » — le trajet de dépose durait 0,22 ms, vu seulement en rejouant la vérification sur le
build de production.

## 13/10/2026 — Sources directes : la passe « saison » (session sources, branche `sources-5`)

**Brief** (Cowork) : à la place d'un service de surveillance de pages, savoir le jour même quand un stage 2027 quant
s'ouvre — une collecte légère des pages carrières marquées au registre, toutes les 3 h, puis ingestion, classement
et alerte des seules nouvelles par le système d'alertes existant.

**Livré** (rien en service avant la fusion) : attribut `season: true` (huit pages : Jane Street, HRT, Optiver, IMC,
Jump, DRW, Millennium campus, Susquehanna) ; `run.py --only season` (listes, détail des seules nouvelles, rien
d'écrit quand rien n'est nouveau) ; workflow `season.yml` ; `alerts.py --scan-account-only`. Mesure : 19 requêtes
et 33 s par passe, catalogue à jour.

**Deux choses vues en route.** (1) L'app promet « l'e-mail du jour » : relancer l'alerte de tous les comptes
toutes les 3 h leur aurait envoyé jusqu'à six e-mails par jour. La passe n'écrit qu'au compte du scan. (2) Le scan
« 06:00 UTC » part en réalité entre 12:00 et 14:30 UTC (retard du cron GitHub) : l'heure des passes n'est pas
garantie, à mesurer les premiers jours.

**Leçon.** Un groupe de concurrence GitHub ne garde qu'UN run en attente : y mettre un workflow fréquent à côté d'un
workflow quotidien, c'est accepter que le second soit annulé un jour. L'exclusion se fait par une garde explicite.

