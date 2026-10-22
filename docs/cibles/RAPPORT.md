# Entreprises cibles — rapport du chantier (21/10/2026)

Brief de Ben, relayé par Cowork : « Goldman Sachs etc., c'est ultra top, c'est mes meilleurs. Il
faut que ça et tous les trucs similaires soient ultra bien classés, tout en haut. » Pour tous les
comptes, rien de codé pour Ben.

## Ce qui change

1. **Une liste par compte** (migration 175, `company_target`) : entreprises « rêve » (niveau 1) et
   « cible » (niveau 2), dans l'ordre de la personne. Réglages › Entreprises cibles, et un champ
   facultatif à l'accueil. Kairo propose cinq familles à cocher (banques d'investissement,
   trading quantitatif, fonds, big tech, laboratoires d'IA : le catalogue `scraper/top_firms.yaml`) ;
   **rien n'est coché d'office**. Une entreprise se reconnaît par ses noms exacts (le sien, ceux du
   catalogue, ceux de son organisation dans le Réseau), jamais par ressemblance.
2. **Classement rank-v5** (`scraper/scoring/feasibility.py`) : la règle « firme de tête » de rank-v4
   (PR #73) devient celle du niveau 1 et ne joue plus que pour la liste du compte — plus de
   catalogue posé d'office aux autres comptes, plus de liste YAML pour Ben. Niveau 2 : prime plus
   faible. Toute offre que l'IA note 70 ou plus (son barème plafonne un poste salarié à 49) ;
   doctorat (même ambigu), poste confirmé, langue, visa refusé, hors zone : rien ne monte, la
   raison dit « sans bonus ». Aucune note d'IA refaite (`rank_version` seulement).
   Détail et tableau : `docs/RANKING.md` § 14.
3. **Offres mortes** (`scraper/offers_health.py`) : une reprise LinkedIn / Indeed d'une entreprise
   cible dont Kairo ne lit aucune page carrière (ou seulement une partie : Morgan Stanley, campus
   non lu) n'est plus présumée retirée par son âge (verdict « inconnu »). Les offres fermées pour
   ce seul motif reviennent à la passe de tête qui suit le moment où un compte coche l'entreprise
   — dont l'offre Goldman Sachs Paris notée 84. Toute reprise de plus de 60 jours restée ouverte
   porte « À vérifier » dans l'Inbox et la fiche (« Ouvrir l'annonce »).
4. **Couverture** (`docs/cibles/COUVERTURE.md`, revérifié le 21/10) : Goldman Sachs — ses
   conditions interdisent tout robot ; ses annonces passent par une API Oracle publique, lisible
   par le provider `oracle`, mais couverte ou non par ces conditions : à Ben. Morgan Stanley
   campus — `morganstanley.tal.net` répond, robots.txt le permet, les conditions interdisent la
   reprise publique : au mieux `owner_only`, sur décision de Ben. Citadel et Citadel Securities —
   conditions « spider, crawl, or scrape » interdits + défi Cloudflare : jamais. *Dépassé le
   même jour par la PR #77 (fusionnée avant celle-ci) : règle de Ben `tos_restricted` — des CGU
   seules n'empêchent plus une lecture réservée au propriétaire ; Citadel ×2 lues par leur
   sitemap, pages d'annonce jamais demandées (`docs/SOURCES.md` § 15).*

Le prompt de notation ne lit pas la liste : chaque modification renoterait toutes les offres du
compte par l'IA (`score_version`). Les « firmes prioritaires » du prompt de Ben (`profile.yaml`)
restent telles quelles ; c'est la liste qui décide du classement.

## Migration 175 — à appliquer par Cowork AVANT la fusion

Table `company_target` (RLS `user_id = (select auth.uid())`), RPC `company_target_set`,
`company_target_list`, `company_target_names`, et pour le worker seul (`service_role`)
`kairo_company_targets(p_user)`, `kairo_target_names()`. Additive, rejouable ; retour arrière
`supabase/rollback/175_company_target_down.sql`. Testée en local (Postgres + stub auth, deux
comptes) : `scraper/tests/test_company_target_db.py`.

Sans elle, le code tourne (section « pas encore disponible », classement sans cibles, règle des
60 jours entière) — **mais** rank-v5 retire la prime d'office de rank-v4 : fusionner avant que la
175 soit là ferait reculer d'un coup les offres que rank-v4 remonte (Amazon, NVIDIA, Jane
Street…) pour tous les comptes. Ordre : 175 appliquée, puis fusion, déploiement de l'app, et le
worker Railway (qui suit main) prend les jobs `rerank`.

## Mesure (compte de Ben, lecture seule, 21/10)

Extraits SQL de ses lectures en prod, recalculés avec le code de la branche (la reconstruction
retrouve ses 506 notes actuelles, sans écart). Inbox Stages, rang ex aequo compris.

| Offre | Avant (rank-v4) | S2 : rêve / cible choisis |
|---|---|---|
| Goldman Sachs, Londres, Core Quantitative Strats, Summer Analyst | 50, rang > 1 400 | 89, rang 12-18 |
| Goldman Sachs, Paris, Core Quantitative Strats, Off-Cycle (rouverte) | retirée | 90, rang 6-11 |
| JPMorgan, Software Engineer Immersion Program | 48, rang > 1 400 | 88, rang 19-36 |
| Jane Street, Quantitative Researcher | 91, rang 12-21 | 91, rang 3-5 |
| Citadel Securities, QR Analyst Intern (US), copie sans texte | 87, rang 166-190 | 87, rang 37-44 |

S2 = rêve : Goldman Sachs, Morgan Stanley, JPMorgan, Jane Street, Citadel, Citadel Securities, HRT,
Jump, Optiver ; cible : IMC, SIG, Millennium, QRT, Two Sigma, D. E. Shaw, G-Research, XTX ; rien
d'autre. Offres de ces entreprises dans les 50 premières : **6 (13 au mieux) → 32 (39)**.
S1 (tout en rêve, y compris les ~40 firmes que rank-v4 donnait d'office) : Goldman Sachs Londres
finit 57-98 — quand tout est rêve, rien ne se distingue. Morgan Stanley n'a aucun stage éligible
aujourd'hui (Tokyo, hors zone). Détail : `docs/RANKING.md` § 14.

## Ce que Ben doit faire

1. Après la fusion et le déploiement : Réglages › Entreprises cibles — cocher ses entreprises,
   passer en « rêve » celles qu'il veut tout en haut (Goldman Sachs…), en « cible » les autres. Le
   recalcul part seul (quelques secondes, suivi dans la section). Les ~40 firmes que rank-v4 lui
   donnait d'office (sa liste `profile.yaml` + catalogue) ne comptent plus tant qu'il ne les coche
   pas.
2. Ouvrir l'offre Goldman Sachs Paris quand elle revient (après la passe de tête du lendemain) :
   « À vérifier », puis « Ouvrir l'annonce ».
3. Décider : Goldman Sachs par l'API Oracle (non / `owner_only`) ; Morgan Stanley campus
   `tal.net` en `owner_only` (et l'Eightfold ouvert à tous : le fermer ?) ; les valeurs du
   niveau 2 (0,75 / 0,92 / × 0,8).

## Revue (mp-code-review, deux axes)

Corrigé : niveau ambigu au-dessus du compte bloqué (un « doctorat ? » montait de 40 à 79) ; prime
ouverte à tous les espaces (le seuil d'intérêt suffit) ; Morgan Stanley lue en partie ; « À
vérifier » rattaché à l'offre et non à la liste de qui regarde (Inbox + fiche) ;
`company_target_names` ne lit que le Réseau du compte connecté (test à deux comptes) ; contraste
`ink-3` sur `bg-card` ; libellés d'agrégateurs et détection de fonction absente partagés ;
`Target` au lieu d'un tuple ; témoins des constantes copiées dans l'app ; banques ajoutées.
Gardé, et pourquoi : le prompt ne lit pas la liste (sinon renotation par l'IA à chaque
changement) ; `profile.yaml` garde ses firmes prioritaires pour le prompt seulement ; la
réouverture vaut pour tous les comptes (l'expiration est un fait du catalogue, et l'absence de
preuve vaut pour tous) ; normalisation des noms en Python (NFKD) et en TS (NFD) : même résultat
sur tout le catalogue (témoin), écart possible sur ß, œ, ø, ligatures — sans cas réel. Une
requête de test a été faite sur l'API Oracle de Goldman Sachs pendant la vérification (aucune
annonce gardée) ; plus aucune tant que Ben n'a pas décidé.

## Vérifications

Scraper : ruff, pytest (dont SQL sur Postgres local). App : tsc, eslint, tests, build. Rendu de
Réglages à 1440 et 390 px (sombre et clair, tactile 44 px : rien ne déborde), avis de la fiche
vérifié sur une offre de démo vieillie (non commitée). Détail dans la PR.
