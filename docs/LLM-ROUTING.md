# Routage LLM par utilisateur

Décision de Ben (26/09/2026) : **son** usage passe toujours par son abonnement Claude
(backend `claude-cli`, non facturé) ; les utilisateurs externes payants passent par les
crédits API (backend `sdk`, `ANTHROPIC_API_KEY`). Deux règles dures, codées et testées :

1. **Jamais de bascule silencieuse de Ben vers `sdk`.** CLI indisponible (Mac éteint, limite
   d'usage) → `BackendUnavailable` : le job passe en `waiting` et est repris 30 min plus tard.
   Zéro euro dépensé pour Ben.
2. **Jamais un job d'utilisateur externe sur `claude-cli`.** L'abonnement est personnel.

## Schéma

```
                 ┌──────────────── app (Vercel) ────────────────┐
 clic            │ enqueueLlmJob(kind, payload)                 │   aucun appel LLM
 « Préparer… » ─►│ backend = backendFor(email session, owner)   │─► insert llm_job
                 └──────────────────────────────────────────────┘
                                          │
              ┌───────────────────────────┴───────────────────────────┐
              ▼                                                       ▼
   llm_job.backend = claude-cli                              llm_job.backend = sdk
   worker Mac de Ben (LaunchAgent                            worker serveur (GitHub Actions
   com.ben.kairo-llm-worker, /30 min)                        « llm-worker-sdk », inactif sans clé)
   llm_worker.py --backend claude-cli --once                 llm_worker.py --backend sdk --once
              │                                                       │ check_quota AVANT
              ▼                                                       ▼
   script du kind (score / rescore / deadlines / requirements / apply_plan) en sous-processus,
   KAIRO_USER_EMAIL + KAIRO_LLM_JOB_ID posés → resolve_for_user() → client du bon backend
              │                                                       │
              └── CLI : rien d'écrit (0 $)                   llm_usage (tokens, coût, modèle) ◄─┘
```

- `scraper/scoring/routing.py` : `backend_for(email)`, `resolve_for_user()` (garde-fous :
  un client facturé pour le propriétaire = `RoutingError` ; la CLI pour un tiers =
  `RoutingError` ; backend absent = `BackendUnavailable`), `check_quota()`, `record_usage()`.
  `--backend mock` est le seul override accepté (tests).
- `app/src/lib/llm-routing.ts` : `backendFor()` (même règle) ; `enqueueLlmJob()` dans
  `data-actions.ts` (l'app enfile, n'appelle jamais).
- Tables (migration 016, additive, RLS propriétaire) : `llm_job`, `llm_usage`, `llm_quota`,
  vue `kairo_users` (email → id, service_role seulement).
- Workers : `scraper/llm_worker.py` (un backend par worker, liste blanche des kinds et des
  options du payload, `attempts`, reprise 30 min, abandon après 6 tentatives).

## Usage et plafonds

`llm_usage` ne reçoit que les jobs **facturés** (`sdk`). Plafond mensuel par utilisateur :
`llm_quota.monthly_usd`, sinon `KAIRO_DEFAULT_MONTHLY_QUOTA_USD` (5 $ par défaut). Vérifié
AVANT l'appel (`check_quota`) : dépense du mois + estimation > plafond → `QuotaExceeded`, job
`waiting` jusqu'au 1er du mois suivant.

## Activer `sdk` le jour du lancement

1. `gh secret set ANTHROPIC_API_KEY` (le worker sdk reste inactif tant qu'elle manque).
2. Créer les lignes `llm_quota` des utilisateurs payants (prix et quotas : à décider par Ben).
3. Ouvrir le multi-utilisateur : `docs/MULTI-USER-PLAN.md` (user_id + RLS par utilisateur à la
   place de la 014). Tant que ce n'est pas fait, seul le propriétaire existe et rien n'est facturé.
4. Rien à changer côté Ben : ses jobs restent sur le Mac (`com.ben.kairo-llm-worker`).

## Reste à décider (Ben)

Prix et plan payant, quotas par plan, fournisseur de paiement (Stripe ?), modèle par défaut
des externes (Haiku 4.5 aujourd'hui), et le jour où le worker sdk tourne ailleurs que dans
GitHub Actions.
