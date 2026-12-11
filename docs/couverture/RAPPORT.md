# Couverture des firmes de tête — rapport du 20/10/2026

Brief de Ben (via Cowork, 20/10) : Citadel n'avait que 12 copies LinkedIn dans Kairo, la meilleure
notée 46, et aucun de ses stages Europe ouverts. Branche `couverture`, aucune migration.

## En bref

- **Citadel et Citadel Securities ne peuvent pas être collectées** : leurs conditions
  d'utilisation (avril 2026) interdisent « spider, crawl, or scrape » et tout usage autre que
  privé, et chaque page d'annonce sert un défi Cloudflare. Règle du dépôt : accès automatisé
  interdit → pas de collecte. Leur sitemap carrière répond pourtant à notre robot ; le lire
  chaque jour serait déjà collecter. Alternative : ajout à la main dans le Pipeline (adresse de
  l'annonce), et le garde-fou dit Citadel « non couverte » à chaque scan. Une recherche LinkedIn
  ciblée ne rend aucune annonce Citadel : pas de copie à espérer de ce côté non plus.
- **Cinq firmes de tête de plus sont lues** (boards Greenhouse) : Five Rings, Akuna Capital,
  Radix Trading, Old Mission, Man Group. Rattrapage fait : 72 offres, dont 14 stages.
- **Classement rank-v4** : un stage éligible d'une firme de tête monte en tête. Citadel
  Securities « Quantitative Trading – Intern (Europe) » 92 → 95 ; « Software Engineer – Intern
  (Europe) » (Londres) 51 → 90 ; la copie LinkedIn « Quantitative Research Analyst – Intern
  (US) » 46 → 87. Les stages PhD restent à 1-3.
- **Copies rattachées** : une copie LinkedIn / Indeed rejoint la page carrière de la même
  annonce même quand l'agrégateur l'a rangée « stage » et la page carrière « emploi » (48 copies).
- **Garde-fou de couverture** à chaque ingestion, visible dans Réglages (propriétaire). Premier
  relevé en prod : 10 firmes non couvertes (avec leur raison), 1 source « jamais lue » (Old
  Mission, normal avant la synchronisation du registre).

## 1. Inventaire

Mesuré le 20/10 par `audit_coverage.py --db` (lecture seule, client poli, 658 requêtes ; rapport
complet : `docs/audits/coverage-2026-10-20-firmes-de-tete.md`). « Stages à la source » : ceux
que la page carrière liste aujourd'hui (le cycle 2027, pour l'essentiel). « Dans Kairo » : stages
ouverts au catalogue, toutes sources, dont ceux venus de la page carrière.

| Firme | Source officielle | Lue par Kairo | Stages à la source | Dans Kairo (dont page carrière) |
|---|---|---|---:|---:|
| Citadel | site maison WordPress | **non** (conditions + défi) | 28, dont 19 hors doctorat / MBA, 5 en Europe ¹ | 2 (0) |
| Citadel Securities | site maison WordPress | **non** (conditions + défi) | 23, dont 15 hors doctorat, 5 en Europe ¹ | 6 (0) |
| Jane Street | site maison (`main.json`) | oui | 42 | 43 (43) |
| Hudson River Trading | Greenhouse | oui | 6 | 6 (6) |
| Jump Trading | Greenhouse | oui | 31 | 31 (31) |
| Two Sigma | Avature | **non** (conditions, éteinte le 13/10) | n/d | 0 (0) |
| D. E. Shaw | site maison | oui (propriétaire seul) | 9 | 11 (11) |
| Optiver | Greenhouse | oui | 25 | 25 (25) |
| IMC | Greenhouse | oui | 19 | 27 (21) |
| Susquehanna (SIG) | Jibe (iCIMS) | oui | 61 | 81 (59) |
| Millennium | Eightfold (deux sites) | oui | 42 | 67 (47) |
| Point72 (dont Cubist) | Greenhouse | oui | 18 | 41 (19) |
| Balyasny | portail Salesforce | **non** (technique ²) | n/d | 3 (0) |
| DRW | Greenhouse | oui | 14 | 27 (14) |
| Tower Research | Greenhouse | oui | 16 | 29 (17) |
| XTX Markets | Greenhouse | oui | 0 | 2 (0) |
| G-Research | site maison | oui (propriétaire seul) | 8 | 18 (8) |
| Squarepoint | Greenhouse | oui | 5 | 5 (5) |
| Qube (QRT) | Greenhouse | oui | 12 | 20 (12) |
| **Five Rings** | Greenhouse `fiveringsllc` | **oui depuis le 20/10** | 4 | 0 → 4 (4) |
| **Radix Trading** | Greenhouse `radixuniversity` + `radixexperienced` | **oui depuis le 20/10** | 1 | 0 → 1 (1) |
| Virtu | Greenhouse | oui | 15 | 19 (15) |
| Flow Traders | Greenhouse | oui | 2 | 5 (2) |
| Da Vinci | Greenhouse | oui | 1 | 1 (1) |
| Maven Securities | Greenhouse | oui | 4 | 5 (4) |
| **Akuna Capital** | Greenhouse `akunacapital` | **oui depuis le 20/10** | 7 | 3 → 10 (7) |
| **Old Mission** | Greenhouse `oldmissioncapital` | **oui depuis le 20/10** | 0 | 0 (0) |
| **Man Group** | Greenhouse `mangroup` | **oui depuis le 20/10** | 2 | 6 → 8 (2) |
| Google | Google Careers | en partie (robots.txt : 20 plus récents) | 20 lus | 109 (20) |
| Meta | site maison | **non** (conditions) | n/d | 26 (0) |
| Goldman Sachs | site maison | **non** (robots.txt) | n/d | 13 (0) |
| JPMorgan | Oracle Recruiting | oui | 128 | 187 (127) |
| Morgan Stanley | Eightfold (+ campus tal.net) | en partie (campus : défi) | 6 | 15 (9) |
| Jefferies | tal.net | **non** (défi) | n/d | 0 (0) |

¹ Compté sur les deux sitemaps carrières, relevés une fois pendant le sondage du 20/10, avant la
lecture des conditions ; non relus depuis. Stages Europe hors doctorat — citadel.com : Investment
Trading, Operations Analyst, Quantitative Research Analyst (BS/MS), Sector Data Analyst, Software
Engineer ; citadelsecurities.com : Quantitative Research Analyst (BS/MS, deux annonces),
Quantitative Trading, Rates Trading, Software Engineer.
² Re-sondé le 20/10 : robots.txt permissif, mais aucune annonce dans les sitemaps ; les offres ne
passent que par le protocole interne du framework Salesforce (Aura), lié à des jetons de version.
Un connecteur serait à réécrire à chaque version du portail : non écrit, à décider.

Aussi audités (hors brief) : Apple, Amazon (éteintes, conditions), Microsoft, NVIDIA, les
employeurs français de l'étape D. Total : 33 entreprises mesurées sur 52, 2 334 offres étudiantes
retrouvées au catalogue sur 2 365 à la source.

## 2. Sources

- **Ajoutées** (`scraper/registry.yaml`) : six boards Greenhouse, nom du board vérifié par l'API
  (« Five Rings LLC - Careers », « Radix Trading University Job Board »…). Five Rings, Akuna et
  Radix « University » relus aussi par la passe saison. Ouverts à tous comme les autres boards de
  fournisseur — les conditions des employeurs ne sont pas lues (`docs/CATALOGUE-PUBLIC.md`) : à
  confirmer par Ben, comme les 49 précédents.
- **Refusées** : Citadel, Citadel Securities (conditions citées dans `docs/CATALOGUE-PUBLIC.md`).
- **Défaut corrigé au passage** : `all_titles` (board réservé aux étudiants) n'était respecté que
  par les connecteurs maison ; Greenhouse, Lever et Ashby filtraient quand même par titre (le
  board « University » de Radix rendait 3 annonces sur 8).
- **Nouvel outil** : `run.py --only boards --source ats:<fournisseur>:<slug>` (répétable), la
  première collecte d'un board sans relire tout le registre.

## 3. Fusion copie ↔ annonce officielle

Déjà en place avant ce chantier : la page carrière fait foi (`db._merge`), la copie est cachée
derrière elle (`duplicate_of`, élection de `dedupe.elect`), les annonces à plusieurs villes
réunissent leurs copies par ville.

Mesuré le 20/10 (copies sans texte des firmes de tête couvertes) : la plupart de celles qui ont
une annonce officielle de même titre sont dans **une autre ville** (DRW Singapour contre Londres,
IMC Sydney contre Amsterdam…) — d'autres annonces, qu'on ne rapproche pas. Le cas réel trouvé :
**l'espace**. La recherche « internship » de LinkedIn range en stage des postes que la page
carrière dit « emploi » ; la clé de doublon contenait l'espace, et 48 copies (35 sans texte)
restaient visibles à côté de leur annonce officielle. Corrigé : une copie d'agrégateur rejoint
la page carrière d'un autre espace ; deux pages carrières, ou deux copies, ne se rejoignent
jamais d'un espace à l'autre (`docs/RANKING.md` § 5).

**Non fait** : « récupérer le texte depuis la page officielle » pour une copie sans texte qui
n'est pas la même annonce qu'une offre du catalogue. Sans adresse directe (LinkedIn ne la donne
pas sans relire sa page) ni annonce identique, recopier le texte d'une annonce voisine serait
deviner. Les copies sans texte qui restent sont surtout chez des firmes non collectables (Amazon
162, Apple 39, Meta 26, Goldman Sachs 13) : c'est la règle de classement qui les traite.

## 4. Classement rank-v4

Détail, cas et mesure : `docs/RANKING.md` § 13. Catalogue : `scraper/top_firms.yaml` (42 firmes,
cinq catégories, noms exacts). Firmes de tête d'un compte = sa liste (`priority_companies`) + les
catégories qu'elle touche ; sans liste, tout le catalogue (tous les comptes publics aujourd'hui).
Seul un **stage** que l'IA juge dans les domaines du compte (intérêt ≥ 70) et que rien ne ferme
(niveau trop haut ou non vérifiable, poste salarié ou confirmé, langue, visa refusé, pays hors de
portée) en profite : visa non dit 0,90 au lieu de 0,55, sans texte 0,95 au lieu de 0,90, puis
l'écart à 100 réduit de 40 %.

| Offre (compte de Ben) | rank-v3 | rank-v4 |
|---|---:|---:|
| Citadel Securities — Quantitative Trading – Intern (Europe), Amsterdam / Londres / Paris ³ | 92 | 95 |
| Citadel Securities — Software Engineer – Intern (Europe), Londres ³ | 51 | 90 |
| Citadel Securities — Quantitative Research Analyst – Intern (US), copie LinkedIn | 46 | 87 |
| Citadel — Quantitative Researcher – PhD Intern (Europe) ³ | 9 | 9 |
| Akuna Capital — Quantitative Research Intern, Summer 2027, Chicago | 51 | 90 |

³ Ces trois annonces ne sont pas au catalogue (Citadel n'est pas collectée) : notes calculées par
`tests/test_top_firm_ranking.py` sur leurs faits (lieux, niveau), intérêt 92 supposé.

Mesure sur le compte de Ben (simulation SQL en lecture seule) : 392 stages éligibles ; 90+ passe
de 14 à 83 offres, aucune à 100, toutes les 50 premières sont des firmes de tête dont 7 stages
« visa » (Jane Street New York et Londres, HRT Londres, IMC New York, Meta New York, Cloudflare
Austin).

Garde-fous vérifiés par les tests : doctorat demandé (même pour un compte qui n'a pas dit son
niveau — relevé par la revue), poste confirmé ou salarié, métier hors sujet (intérêt < 70), visa
refusé, autre employeur : inchangés.

## 5. Garde-fou de couverture

`scraper/coverage_guard.py`, à chaque ingestion (scan quotidien, passe saison quand elle a du
nouveau) : une firme de tête est signalée quand Kairo ne tient AUCUN stage ouvert venu de sa page
carrière ET que sa source officielle n'a pas été lue avec succès depuis 3 jours
(`KAIRO_COVERAGE_STALE_DAYS`) — « en panne » — ou n'existe pas — « non couverte », avec la raison
écrite au catalogue. Une source lue récemment sans stage ouvert n'est pas un trou. Le relevé part
dans le journal de l'ingestion et dans `scrape_run.source_metrics.coverage` ; Réglages ›
« Couverture des firmes de tête » (propriétaire seulement : la RLS de `scrape_run` le réserve) le
montre, les pannes d'abord. Toujours actif, pas seulement en saison : une source de firme de tête
qui ne répond plus est un incident en toute saison.

Premier relevé en prod (run `c3cd980f`, 20/10, 23:47) : Old Mission « jamais lue » (sa ligne
n'existe pas encore dans `source_registry` : la synchronisation d'avant-scan l'ajoutera après la
fusion), et 10 non couvertes — Citadel Securities (6 copies), Citadel (2), Balyasny (3), Two
Sigma, Meta (26), Apple (39), Amazon (162), Google DeepMind (3), Goldman Sachs (13), Jefferies.

Au passage, Réglages ne charge plus que `source_metrics->coverage` du journal des scans (avant :
`select *`, ≈ 80 Ko de métriques par board pour 30 runs à chaque ouverture de l'app).

## 6. Rattrapage (fait depuis le Mac, 20/10 au soir)

1. `run.py --only boards --source …` sur les six boards : 72 annonces (14 stages), 7 requêtes
   polies, aucun incident.
2. `score.py` : backend Claude Code CLI (abonnement de Ben, 0 $), 68 notées, 4 écartées par les
   règles, aucun repli heuristique.
3. `ingest.py --trigger manual` : 72 insérées ; lectures de Ben écrites **sous rank-v4** (code de
   cette branche). Si un recalcul tourne depuis `main` avant la fusion, il les remettra en rank-v3
   (sans IA) ; la fusion les ramène.

Stages obtenus, note de Ben (rank-v4) : Akuna — Quantitative Research 90, Quantitative
Development & Strategy 90, Platform Engineer 89, SWE C++ 89, SWE Full Stack 89, SWE C# 88 ; Radix
— Quantitative Technologist (C++ Intern) 88 ; Five Rings — Software Developer 88, Quantitative
Trader 86, Trading Operations Engineer 81 ; Man Group — Technology Summer Internship (Sofia) 84,
Quant Research Analyst Intern (Shanghai, hors zone) 17 ; Akuna — Accounting Intern 8 ; Five Rings
— Quantitative Researcher (PhD) 2.

**Offres Citadel** : aucune nouvelle (pas de collecte). Les 12 copies LinkedIn déjà au catalogue,
notes de Ben aujourd'hui (rank-v3) → après fusion (rank-v4, calculé en lecture seule par le code
de la branche) : « Quantitative Research Analyst – Intern (US) » 46 → 87 ; les 11 autres ne
bougent pas — « Machine Learning Researcher » (Londres, sans mention de stage) 20, « Systematic
Options Trader » (Amsterdam, idem) 16, trois postes « University Graduate » 5 à 11, six stages
PhD 1 à 3.

## 7. Mise en service

Aucune migration, aucune variable obligatoire. Après la fusion : le scan quotidien
(`cron.py daily`) synchronise le registre, collecte les six boards, écrit le relevé de couverture
et rejoue `rerank.py --all` (rank-v4 pour tous les comptes, sans IA). Déployer l'app pour la
section de Réglages.

## 8. À décider par Ben

1. Visa non dit pour une firme de tête : 0,90 (Software Engineer – Intern Europe à Londres = 90)
   ou 1,0 (= 95, la tête que le brief vise ; le visa ne pèserait plus rien chez ces firmes).
2. Seuil d'intérêt 70 et écart × 0,6.
3. Banques : hors de tes firmes de tête (ta liste n'en nomme aucune) ; dans le catalogue des
   comptes sans liste.
4. Les six boards ajoutés ouverts à tous (conditions des employeurs non lues), comme les autres.
5. Balyasny : connecteur Aura (fragile) ou suivi à la main.
6. Citadel : suivre à la main ses dix stages Europe hors doctorat (Pipeline › ajouter une offre).

## 9. Vérifications

- CI rejouée en local comme `ci-scraper.yml`, `ci-app.yml`, `ci-rest.yml` (la CI GitHub est
  bloquée) : scraper 2 295 tests avec base (dont transition 50), ruff propre ; app 883 tests, tsc,
  eslint (un avertissement préexistant hors chantier), build ; bout en bout PostgREST 16.4 :
  Python 46, app 25.
- Réglages vérifié en vrai (mode démo) à 1440 et 390 px : pas de débordement, aucune erreur console.
- Revue `mp-code-review` (standards + spec) : relevés traités — garde-fou doctorat sans niveau
  déclaré, copies jamais réunies d'un espace à l'autre, index des alias, définition unique d'une
  copie d'agrégateur, `aria-label` sans rôle, rapport.
- Audit `prelaunch` : `docs/audits/prelaunch/PRELAUNCH-AUDIT-2026-10-20-couverture.md`.

## 10. Lot 2 — décisions de Ben du 21/10 (branche `couverture-2`)

**Décisions appliquées**

1. **Visa non mentionné sans effet chez une firme de tête** (rank-v5). Un refus écrit ferme
   toujours. Citadel Securities « Software Engineer – Intern (Europe) » (Londres) : 95.
2. **Banques** dans les firmes de tête de Ben : clé `top_firms` de son profil
   (`scraper/profile.yaml`) — Goldman Sachs, JPMorgan, Morgan Stanley, Jefferies, toutes au
   catalogue (catégorie banques). Pas dans `priority_companies` : cette liste entre dans la
   version des notes de l'IA ; l'éditer aurait périmé ses ≈ 27 000 notes et relancé une
   notation complète sur son abonnement. `top_firms` n'est lue que par le classement, et
   n'apparaît jamais dans le profil d'un autre compte.
3. **Suivies à la main** (`manual` au catalogue, « Suivie à la main » dans le garde-fou et dans
   Réglages) : Balyasny (portail Aura), Goldman Sachs (robots.txt), Jefferies (défi anti-robot).
4. **Stages Europe de Citadel dans le Pipeline de Ben** (Repéré) : posés par le chemin de l'ajout à
   la main (`app/scripts/add-offers.mts`, session de son compte, `persistManualOpportunity`),
   APRÈS la collecte, pour réutiliser les lignes du catalogue (la réconciliation quotidienne
   aurait de toute façon rattaché une offre privée à la ligne de même adresse).

| Firme | Titre officiel | Lieux (page officielle) | Note aujourd'hui | Après fusion |
|---|---|---|---:|---:|
| Citadel Securities | Quantitative Research Analyst Intern – BS/MS (Europe) | London, Paris, Zurich | 88 | 93 |
| Citadel Securities | Quantitative Research Analyst Intern – BS/MS (Europe) (`…-europe-2`) | London, Zurich | 88 | 93 |
| Citadel | Quantitative Research Analyst Intern – BS/MS (Europe) | London, Paris, Zurich | 88 | 93 |
| Citadel Securities | Software Engineer – Intern (Europe) | London | 86 | 91 |
| Citadel | Software Engineer – Intern (Europe) | London | 85 | 90 |
| Citadel Securities | Quantitative Trading – Intern (Europe) | Amsterdam, London, Paris | 84 | 88 |
| Citadel | Investment & Trading – Intern (Europe) | Amsterdam, London, Paris | 81 | 86 |
| Citadel Securities | Rates Trading – Intern (Europe) | Amsterdam, London, Paris | 78 | 83 |
| Citadel | Sector Data Analyst – Intern (Europe) | London | 76 | 80 |
| Citadel | Operations Analyst – Intern (Europe) | London | 36 | 36 |

Notes de Ben (claude-cli, abonnement). « Aujourd'hui » = écrite par l'ingestion du 21/10 ;
« après fusion » = calculée en lecture seule par le code de la branche (région « Europe » lue,
§ ci-dessous) ; le premier `rerank.py --all` du scan l'écrira. Dans Kairo, les cartes portent le
titre reconstruit depuis l'adresse (« Investment Trading », sans « & ») et la région « Europe »
jusqu'à la capture du navigateur (#75). Operations Analyst : intérêt 45, rôle hors domaines
(pas de prime).

**Règle de collecte du 21/10** (`docs/SOURCES.md` § 15, `CLAUDE.md`) : une source que seules
ses CGU interdisent se lit (pages publiques, sans connexion, une passe par jour, `KairoBot`),
drapeau `tos_restricted`, réservée au propriétaire tant que `KAIRO_TOS_RESTRICTED_PUBLIC` ne
l'ouvre pas, jamais en passe saison. Défi, connexion, robots.txt qui interdit : toujours non.

| Source | État au 21/10 |
|---|---|
| Citadel, Citadel Securities | **ajoutées** : sitemap carrière seul (2 requêtes par site), 116 annonces dont 55 stages collectées et notées ; page d'annonce jamais demandée |
| Two Sigma | **rallumée** : 63 annonces, 34 gardées, collectée et notée le 21/10 |
| Apple, Amazon | **rallumées** (98 et 607 annonces, sans défi) ; première collecte au prochain scan |
| Meta | **ajoutée** : sitemap + JSON-LD de chaque page ; tourne dès la migration 171 appliquée (300 pages par passe, ≈ 4 jours pour tout lire une fois) |
| Goldman Sachs, Jefferies, Balyasny | suivies à la main |
| Airbus | autorisée, gardée éteinte (première lecture ≈ 750 requêtes, hors du budget du scan du lundi) |

**Mémoire des annonces écartées** (migration **171**, `source_seen`, à appliquer par Cowork ;
retour arrière `supabase/rollback/171_source_seen_down.sql`) : sans elle, Meta n'est pas lu (le
scan le dit) ; tout le reste tourne.

**Régions** (`signals` v4) : relevé au rattrapage — « Europe » (région seule, « lieu non
précisé ») passait derrière « United States » (gratuit pour une firme de tête), et les stages
« Asia » de Citadel restaient à 84-88. Une région se lit maintenant par les pays qu'elle couvre,
sans jamais en nommer un ; « Asie » est hors de portée pour Ben.

**Capture du texte par le navigateur** : n'existe pas dans l'extension (elle lit les champs de
formulaire, et 300 caractères à l'envoi) → ticket #75.

**Incident évité, à signaler** : pendant le lot 2, mon test SQL de la 171 et une application à la
main de la migration sont tombés sur la base de répétition locale d'une AUTRE session (même port).
Rien de sa base n'a été modifié hormis la table `source_seen` (vide), retirée aussitôt par le
script de retour arrière ; la CI a ensuite été rejouée sur ma propre base (port à part).

**Rattrapage en prod (21/10, 00:44-00:52)** : `registry_jobs.py sync` (12 lignes ajoutées à
`source_registry`, drapeaux réservés posés), collecte Citadel ×2 + Two Sigma (47 requêtes), 144
offres notées par claude-cli, 150 ingérées (run `5afcc1a0`), 10 cartes posées au Pipeline de Ben.
