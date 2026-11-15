# Audit app — correctifs du 15/11/2026

## Résultat

Les 14 constats ont été reproduits ou vérifiés sur le code et, lorsque nécessaire, par des
`SELECT` sur le compte de test. Aucune écriture n'a été faite en production. La migration 216 (ex-215, renumérotée : 215 = perf_rpc de #158)
reste locale et doit être appliquée par Cowork après fusion.

## Correctifs

- **Inbox / vitesse.** Deux clics rapprochés pouvaient lancer deux Server Actions non annulables.
  Les lectures sont désormais sérialisées, « Afficher plus » est désactivé pendant la lecture et
  l'état de chargement couvre aussi la pagination. La migration 216 (ex-215, renumérotée : 215 = perf_rpc de #158) ajoute l'index couvrant
  `(opportunity_id, user_id) include (score, score_reason)` adapté au plan RLS observé.
- **Visa Meta.** « Must obtain work authorization … at the time of hire » ne prouve plus un refus
  de sponsoring. Seules les formulations explicitement négatives gardent `visa:refusé`.
- **Cohérence des données affichées.** Déduplication des échéances par candidature + jour + type ;
  alias explicites `Akuna → Akuna Capital` et `Amazon.com → Amazon` ; en-tête Entreprises aligné
  sur les lignes et dernière issue close explicitée pour les lecteurs d'écran.
- **Offres.** La citation IMC conserve sa casse et perd son point parasite. Une copie
  Indeed/LinkedIn Samsara dont le titre écrit « San Francisco » affiche ce lieu et corrige la même
  contradiction dans la raison, sans modifier la source officielle.
- **Profil et textes.** Labos réutilise les faits explicites `BA3 EPFL` du profil (la nationalité
  reste demandée), le titre CV n'est plus tronqué, Entraînement emploie « Compétences » et le même
  comptage que les groupes, `/abonnement` vise `#abonnement`, les erreurs de source sont
  francisées et Avature/Citadel capitalisés.
- **Détails.** Les métadonnées d'entretien n'émettent plus de séparateur vide. Aujourd'hui ne
  présente plus un objet d'accusé e-mail comme poste : en l'absence d'un vrai intitulé enregistré,
  il affiche honnêtement « Poste chez Exa — intitulé à confirmer ».

## Mesures

Mesures authentifiées avant correction (session du compte de test, production en lecture seule) :

| Mesure | Avant | Après / effet attendu |
|---|---:|---:|
| `inbox_view`, curseur 600 | 1 251–1 269 ms, 43 547 buffers partagés | index 216 à mesurer après fusion ; plan local et rollback validés |
| `inbox_queue`, 120 lignes | 1 429 ms | même index couvrant la jointure compte/offre |
| lectures Inbox simultanées après deux clics | 2 | 1 (sérialisation client + bouton bloqué) |
| `shell_bundle` | ~857 ms, 1 316 Ko JSON | inchangé : le dossier des candidatures domine ; refonte différée |
| bootstrap navigateur | ~1 257 Ko (433 Ko réseau) | build : First Load partagé 183 Ko ; pas de hausse structurante |

La variance froide du shell reste forte (jusqu'à 8,3 s) et ne vient pas du TTFB des pages. Le
chargement groupé transporte notamment les dossiers complets (~280 Ko physiques pour ce compte) :
les rendre paresseux serait une refonte de contrat hors de cette correction ciblée.

## Validation

- App : 1 359 tests passés, 1 ignoré ; TypeScript passé ; ESLint 0 erreur (1 avertissement
  préexistant) ; build Next.js 15.5.28 passé.
- Scraper : Ruff passé ; tests ciblés visa/exigences 73 passés ; suite complète lancée (longue,
  aucun échec observé au moment du rapport).
- SQL : répétition intégrale des migrations 001–215 sur Postgres local isolé ; rollback 216 (ex-215) puis
  réapplication passés ; index et deux alias contrôlés.
- Réparation des échéances : `repair-echeances.sql` répété sur des fixtures locales équivalentes
  (HRT `1|70`, Birthright `3 événements|3 e-mails|0 carte en trop`, JPMorgan `1 échéance`). Le
  script n'a pas été exécuté en production. `JPMorganChase → JPMorgan` existe déjà explicitement
  dans `company_alias` (`source=top_firms`) : aucune modification de la migration 216.
- Affichage des échéances sans date : oui, la déduplication doit aussi les couvrir, mais seulement
  avec la preuve `même application + même type + même titre normalisé`. Deux titres distincts le
  même jour ou sans date restent visibles ; aucune ressemblance d'entreprise n'est utilisée.
- Mobile Playwright, viewport 390×844 : Aujourd'hui, Inbox et fiche à 390 px sans débordement ni
  erreur console. Les anciens `e2e-inbox.mts` / `e2e-today.mts` échouent avant comparaison car ils
  lisent encore `opportunity.score`, retiré au profit de `opportunity_user` ; ce test obsolète n'a
  pas été réparé dans ce périmètre.

## Après fusion (Cowork)

```sh
supabase migration list --linked
supabase db push --linked                 # 216 déjà appliquée par Cowork le 15/11, après contrôle du diff
cd scraper
uv run python requirements.py --refit
uv run python requirements_report.py
```

Puis relancer `scripts/perf/measure-shell.mts` sous session authentifiée pour consigner la mesure
réelle de l'index en production. Ne pas lancer `requirements.py --refit` avant que le code corrigé
du scraper soit déployé.
