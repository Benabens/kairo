# Audit app — correctifs du 15/11/2026

## Résultat

Les 14 constats ont été reproduits ou vérifiés sur le code et, lorsque nécessaire, par des
`SELECT` sur le compte de test. Aucune écriture n'a été faite en production par l'audit. La
migration 216 (ex-215, renumérotée : 215 = perf_rpc de #158) a été appliquée par Cowork le 15/11 ;
le tour 2 prépare la migration 217, laissée locale jusqu'à son application par Cowork.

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

## Tour 2 — 15/11/2026

### Inbox profonde

L'index 216 n'a pas stabilisé `inbox_view`. Sous la session authentifiée du propriétaire, Cowork a
mesuré avant correction : offset 600 = 6,3 / 2,7 / 3,8 s selon les passes et offset 840 = 7,7 s ;
offset 520 a atteint le `statement_timeout` à 9,9 s. Une seconde série de cinq appels réels sous la
même RLS dans ce worktree a encore donné, à l'offset 600, **1,17 / 2,11 / 2,72 / 4,53 s et un 500
par timeout**. Aucun appel n'a utilisé la service-role pour lire la vue.

La cause est le plan générique de la fonction SQL : il part du catalogue et peut sonder la lecture
du compte offre par offre. Avec près de 40 000 lectures très corrélées pour le propriétaire, ce plan
à boucles imbriquées et accès d'index aléatoires varie fortement selon l'état du cache ; l'offset ne
coûte pas seul 7 secondes, car les compteurs et rangs de toute la boîte sont recalculés à chaque
page. La migration **217** matérialise séparément le catalogue vivant et les lectures du compte,
puis les joint ensemblistement, comme la correction éprouvée d'`inbox_queue` en 215. Le contrat,
les lignes et leur ordre restent identiques ; un passage à un curseur keyset n'est donc pas requis.

Validation locale : migrations 001–217 répétées, rollback 217 puis réapplication réussis, et test
différentiel SQL/TypeScript de l'Inbox passé. La mesure production « après » (5 essais aux offsets
600 et 840, cible < 3 s sans timeout) ne peut honnêtement être inscrite qu'après application de 217
par Cowork ; aucune migration n'a été appliquée en production pendant ce tour.

### Meta Bellevue et exigences stockées

La validation corrigée au tour 1 ne s'appliquait qu'aux nouvelles extractions. `normalize`, rejoué
par `requirements.py --refit`, retire maintenant aussi un `required_no_sponsorship` historique si
sa citation ne contient pas un refus explicite. `scoring/signals.py` applique le même garde-fou en
défense, et la version des faits passe à 6 pour forcer leur relecture. Une vraie phrase « unable to
sponsor » reste refusée.

Dry-run ciblé en lecture seule : **241** exigences stockées disent `required_no_sponsorship` ;
**145 offres** ont une citation qui ne prouve pas ce refus et seront nettoyées, tandis que **96**
refus explicites restent intacts. Pour Meta Bellevue (`d359c0dd-80bf-4803-8e5b-c2d268a0ec61`), le
calcul passe de **18 à 92**, sans `visa:refusé` (le fait géographique `geo:visa` reste normalement
présent : un visa est nécessaire, mais l'annonce ne dit pas que Meta le refuse).

Après fusion et déploiement automatique du scraper, Cowork exécute dans cet ordre :

```sh
supabase migration list --linked
supabase db push --linked                         # applique 217, seulement par Cowork
cd scraper
uv run python requirements.py --refit             # nettoie les 145 exigences partagées
uv run python rerank.py --all --dry-run --report 10
uv run python rerank.py --all                     # plusieurs comptes lisent ce catalogue partagé
```

Puis cinq mesures authentifiées par offset :

```sh
cd app
cp ../scripts/perf/measure-shell.mts .measure-shell.mts
npx tsx --conditions=react-server .measure-shell.mts 5 r2-apres-217
rm .measure-shell.mts
```

Le script mesure les offsets 600 et 840. Ne pas lancer le `rerank` en écriture avant le refit, et
ne pas utiliser la service-role pour les mesures de performance.

## Tour 3 — 15/11/2026

### Cause et correction de l'Inbox profonde

La 217 a stabilisé la jointure mais pas réduit le travail : chaque page profonde repassait encore
par les 18 130 offres vivantes pour produire `score_rn`, deux rangements, toutes les facettes,
les compteurs et les groupes, puis écrivait en moyenne 221 blocs temporaires. La différence
« premier appel d'une transaction 3,5–4,6 s, suivants 0,42–0,64 s » prouve que ce coût fixe
(planification, tris et matérialisations) domine l'offset ; PostgREST le repaie sur ses transactions
isolées. La mesure ciblée authentifiée de ce tour le confirme : offset 600 = **3,2–8,3 s,
1 timeout/10** ; offset 840 = **4,2–15,3 s, 6 timeouts/10**.

La migration additive **218** ajoute `inbox_page`. La première page reste servie par `inbox_view`
et établit le contrat complet (compteurs, facettes, groupes) ; une page suivante ne calcule plus
que l'ordre, le groupement, ses 120 lignes et leur `inbox_standing`. Le client conserve les
métadonnées de la première réponse et fusionne les lignes : le `InboxView` rendu à l'écran reste
identique. Si 218 n'est pas encore appliquée, l'app retombe sur `inbox_view`.

Validation : migrations 001–218 répétées sur Postgres local, rollback/réapplication 218 passés ;
test différentiel SQL/TypeScript passé pour deux comptes, les trois tris et les six regroupements
(1 363 tests app, 0 échec), TypeScript, ESLint et build passés. La mesure « après » ne peut être
faite honnêtement avant l'application de 218 par Cowork ; aucune migration de production n'a été
appliquée pendant ce tour.

Après fusion, Cowork applique puis mesure 10 appels par curseur (cible : 20/20 sous 3 s, zéro
timeout) :

```sh
supabase migration list --linked
supabase db push --linked                    # applique 218, seulement par Cowork
cd app
cp ../scripts/perf/measure-inbox.mts .measure-inbox.mts
npx tsx .measure-inbox.mts 10 r3-apres-218
rm .measure-inbox.mts
```

## Tour 4 — 15/11/2026

### Cause prouvée et correction structurelle

La série authentifiée refaite avant correction confirme la queue froide : offset 600 =
**5 529, 1 028, 618, 648, 562, 679, 566, 660, 557, 603 ms** ; offset 840 =
**670, 573, 514, 532, 529, 518, 551, 518, 500, 530 ms**. Il reste donc un appel sur
20 au-dessus de 3 s malgré une médiane chaude basse. L'appel passe bien par PostgREST avec le
jeton d'une vraie session propriétaire ; la service-role ne sert qu'à émettre son magic link.

Le corps 218 calculait deux `row_number()` sur toutes les lignes filtrées et ne retirait les
groupes repliés qu'après ces fenêtres. Or, pour `p_group = 'tier'`, l'ordre des groupes est fixe.
La migration additive **219** retire donc les paliers repliés avant le tri, borne aussi les notes
du compte quand `tier:unscored` est replié, puis ordonne directement par rang de palier et ordre
interne. `ranked` et `grouped` restent le chemin strictement identique des cinq autres modes de
regroupement. L'index couvrant `(user_id, score desc nulls last, opportunity_id) include
(score_reason)` évite une lecture heap quand le plan choisit l'accès indexé.

Sur une répétition locale de 20 000 offres et 20 000 notes, sous `role authenticated` et les claims
du propriétaire, `auto_explain (analyze, buffers)` prouve que 219 réduit le jeu à **7 306 lignes
avant la fenêtre** ; `ranked` et `grouped` sont `never executed`, il ne reste qu'une `WindowAgg`
(tri quicksort **649 kB**, **0 bloc temporaire**). L'appel enveloppe passe de **113,140 ms / 5 968
buffers partagés** avec 218 à **83,064 ms / 5 981 buffers** avec 219 : le gain vient du travail de
fenêtrage supprimé, pas d'un cache artificiellement plus chaud. La création de l'index a pris
**0,04 s** localement. `pg_stat_statements` n'est pas exposé par PostgREST ; aucune connexion SQL
de production ni mutation de production n'a été utilisée par ce tour.

### Validation et commande après fusion

La migration 219, son rollback vers la définition exacte de 218 puis sa réapplication passent sur
Postgres local. Le test différentiel SQL/TypeScript passe pour deux comptes, trois tris, six
regroupements, replis et fenêtres profondes. App : TypeScript, ESLint, **1 363 tests** (1 356
passés, 7 ignorés, 0 échec) et build Next.js 15.5.28 passés. Le script de mesure résume désormais,
par curseur, le maximum, le nombre d'appels > 3 s et les erreurs.

Cowork applique 219 puis exécute deux séries successives ; le critère est, sur chacune, `max_ms <
3000`, `over_3000 = 0`, `errors = 0` pour les deux curseurs :

```sh
supabase migration list --linked
supabase db push --linked                    # applique 219, seulement par Cowork
cd app
cp ../scripts/perf/measure-inbox.mts .measure-inbox.mts
npx tsx .measure-inbox.mts 10 r4-apres-219-a
npx tsx .measure-inbox.mts 10 r4-apres-219-b
rm .measure-inbox.mts
```
