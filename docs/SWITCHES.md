# Interrupteurs — couper une fonction sans redéployer

Migration **236** (`supabase/migrations/236_switches.sql`, retour arrière `supabase/rollback/236_switches_down.sql`).
Cinq interrupteurs, tous allumés par défaut. Une coupure prend effet en **une minute au plus** (chaque lecteur garde
la valeur 60 s) ; rien n'est effacé, ce qui attend reprend à la remise en marche.

| Nom | Ce qui s'arrête | Ce qui continue | Où c'est lu |
|---|---|---|---|
| `scan` | passes `daily` et `season` (aucun site lu ; la passe reste verte, pas d'alerte) | résumé du jour (`digest`), workers, app | `scraper/cron.py` (`scan_switch_on`) |
| `ai_scoring` | le worker ne prend plus aucun job de notation ni de lecture par le modèle (`KINDS` : score, rescore, deadlines, requirements, apply_plan, research_read, apply_policy_read) ; la notation du jour n'est pas enfilée ; la relance nocturne du Mac (`rescore.py`, `rescore_all.sh`, `requirements.py`) s'arrête aussitôt | les jobs restent en file ; Capture, Mon CV, Courrier transféré, classement sans IA | `scraper/llm_worker.py` (`paused_kinds`), `rescore.py`, `requirements.py` |
| `gmail_sync` | lecture des boîtes Gmail connectées (job `mail_gmail`, enfilement périodique), sync du Mac (`mail_sync.py run`), « Connecter Gmail » (message « en pause ») | les jetons restent ; reprise au point où elle s'était arrêtée | `llm_worker.py`, `mail_sync.py`, `app/src/app/api/mail/google/start/route.ts` |
| `mcp_write` | tout outil MCP d'écriture (refus lisible, rien n'est lu ni écrit), y compris la confirmation d'une tâche créée avant la coupure (la question reste posée) | tous les outils de lecture | `mcp/src/core/engine.ts` (`writesEnabled`, `ctx.writesOn`), `mcp/src/extensions/tasks.ts`, `mcp/src/kairo/switches.ts` |
| `signups` | = `kairo_config.signup_open` (même colonne, pas de second drapeau) : une adresse nouvelle se voit répondre « inscriptions fermées », le trigger d'inscription refuse tout nouveau compte | les comptes existants se connectent (lien, code, Google) | `app/src/app/login/actions.ts`, trigger `kairo_signup_allowlist` |

## Couper, rallumer, lire

```bash
cd scraper
bwsr all -- uv run python switches.py list
bwsr all -- uv run python switches.py off ai_scoring "dépense anormale"
bwsr all -- uv run python switches.py on ai_scoring
```

En SQL (éditeur Supabase, ou connecté en propriétaire depuis l'app) :
`select public.kairo_switch_set('mcp_write', false, 'raison');` · `select public.kairo_switches();` ·
`select public.kairo_switch_details();` (raison et date, propriétaire ou service seulement).

Droits : lecture `kairo_switches()` ouverte à tous (anon compris : l'écran de connexion la lit, rien de secret) ;
écriture `kairo_switch_set()` réservée au propriétaire (`kairo_is_owner()`) ou à la clé service ; la table n'est
lisible ni modifiable directement par personne (RLS sans politique). Un back-office peut appeler les deux fonctions
telles quelles.

## Règles des lecteurs

- **Panne ≠ coupure** : base injoignable, migration absente, réponse illisible → allumé, nouvel essai au bout de
  10 s. Seule une valeur `false` explicite coupe. (Le contraire arrêterait Kairo à chaque incident Supabase.)
- **Une lecture par minute et par processus** au plus (`app/src/lib/switches-core.ts`, `scraper/switches.py`,
  `mcp/src/kairo/switches.ts`) : pas de sondage, pas d'egress mesurable.
- Le message montré à la personne est calme et sans jargon (`SWITCH_OFF_MESSAGE`, `MCP_WRITE_OFF`), testé.

## Tests

`scraper/tests/test_switches_db.py` (droits, signups ↔ `kairo_config`, rejouable, retour arrière),
`scraper/tests/test_switches.py` (cache, panne, jobs laissés en file), `test_cron.py` (scan coupé),
`app/src/lib/__tests__/switches.test.mts`, `mcp/src/kairo/switches.test.mts` (écriture refusée, lecture ouverte).
