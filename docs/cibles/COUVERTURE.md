# Couverture : Goldman Sachs, Morgan Stanley campus, Citadel (vérifié le 21/10/2026)

> Citadel (§ 3-4) : relevé exact au 21/10, mais la conclusion « pas de connecteur » est dépassée
> par la règle `tos_restricted` de la PR #77 (sitemap lu pour le propriétaire seul, pages d'annonce
> jamais demandées, `docs/SOURCES.md` § 15).

Question : ces firmes offrent-elles une source publique autorisée pour lire leurs stages, et que
disent leurs conditions d'utilisation sur l'accès automatisé ?

Méthode. Requêtes faites avec `curl -A "KairoBot/1.0 (+https://kairocareer.app)"`, au plus
1 par seconde et par hôte, 1 à 3 par hôte. Aucune annonce collectée : une seule requête de test
sur une API publique quand son robots.txt le permet, sans paginer. Un défi anti-robot arrête la
lecture de l'hôte. Les conditions d'utilisation fermées à notre robot (pare-feu, défi) sont lues
par un outil de lecture web (Exa), comme le 20/10 pour Citadel. Citations mot pour mot.

Contexte du dépôt relu : `docs/SOURCES.md` § 10 et § 14, `docs/CATALOGUE-PUBLIC.md`,
`docs/couverture/RAPPORT.md`, `scraper/top_firms.yaml`, `scraper/registry.yaml`.

---

## 1. Goldman Sachs

**Qui sert les annonces.** Le site carrières `higher.gs.com` (Next.js) affiche les postes, y
compris les programmes campus (« 2027 | EMEA | Warsaw | Compliance | Summer Analyst »…). Le
bouton « Apply » d'une page de poste renvoie vers **Oracle Recruiting Cloud** :
`https://hdpc.fa.us2.oraclecloud.com/hcmUI/CandidateExperience/en/sites/LateralHiring/job/171564/apply/email`
(lu dans la page `https://higher.gs.com/roles/171564`, un « Engineering | Summer Analyst »).
C'est un fait nouveau pour le dépôt, qui ne connaissait que `higher.gs.com`.

**Points d'accès trouvés.**

| Point d'accès | Réponse à KairoBot (21/10) |
|---|---|
| `https://higher.gs.com/roles/<id>` (page d'un poste) | 200, page servie |
| `https://api-higher.gs.com/robots.txt` | 404 (JSON « no Route matched ») : API interne du site, non documentée, pas sondée plus loin |
| `https://hdpc.fa.us2.oraclecloud.com/hcmRestApi/resources/latest/recruitingCEJobRequisitions?…finder=findReqs;siteNumber=LateralHiring,…keyword=summer analyst` | 200, JSON ; `TotalJobsCount` = 77 ; les premières lignes sont des « Summer Analyst » 2027 (New York, Varsovie, Dallas). C'est l'API publique du site carrière Oracle, celle que lit déjà le provider `oracle` pour JPMorgan |
| `https://www.goldmansachs.com/terms-and-conditions` | 403 « Access Denied » (pare-feu Akamai) : pas relu par notre robot |

**robots.txt.**

- `https://higher.gs.com/robots.txt` (200) :
  ```
  # Allow crawlers on roles
  User-agent: *
  Allow: /roles/

  # Disallow crawlers on other pages
  User-agent: *
  Disallow: /
  ```
  Lu selon la RFC 9309 (groupes `*` réunis, règle la plus longue gagnante, ce que fait
  `PoliteHttp`) : les pages de poste `/roles/<id>` sont permises, tout le reste est interdit, dont
  la recherche et toute liste. Il n'y a pas de ligne `Sitemap`. **Correction** : `docs/SOURCES.md`
  § 10 dit « son robots.txt interdit `/roles` » ; c'est exact pour `/roles` sans barre finale,
  faux pour `/roles/<id>`. La liste, elle, reste interdite.
- `https://hdpc.fa.us2.oraclecloud.com/robots.txt` : **404**. Sans robots.txt, la RFC 9309 laisse
  tout permis, et `PoliteHttp` aussi (un 4xx vaut « aucune règle »).
- `https://www.goldmansachs.com/robots.txt` (200) : pour `*`, seulement
  `Disallow: /materials/` et `Disallow: /disclaimer/ipo`. Sans effet : aucune annonce n'y est servie.

**Conditions d'utilisation.** `https://www.goldmansachs.com/terms-and-conditions`
(« Goldman Sachs Web site - Terms and Conditions of Use », pas de date visible) :

- Portée : « The “Goldman Web site” shall mean the Web site of Goldman Sachs & Co. LLC available to
  the general public and located at gs.com, goldmansachs.com and select other domains. »
  `higher.gs.com` est un sous-domaine de gs.com.
- Accès automatisé, clause ii d'une liste d'usages interdits : « ii. Uses or launches any manual
  or automated device or system, including “robots,” “spiders,” or “offline readers,” to (a)
  retrieve, index, “scrape,” “data mine,” access or otherwise gather any Web site information or
  our systems; (b) reproduce or circumvent the navigational structure or presentation of the Web
  site; or (c) otherwise harvest or collect information about users of the Web site; ». La lecture
  de la page ne rend pas la phrase qui introduit la liste i à xii (elle suit la section « User
  Content ») ; dans les conditions de Marcus by Goldman Sachs, la même liste est introduite par
  « You may not use the Service in a manner that: ». Le sens d'interdiction ne fait pas de doute
  (clause « xii. Otherwise violates these Terms and Conditions of Use »).
- Reprise : « You are not permitted to publish, transmit, or otherwise reproduce this information,
  in whole or in part, in any format to any third party without the express written consent of GS. »

**Verdict : interdite par les CGU.** Un robot ne doit ni « retrieve, index, scrape […] any Web site
information or our systems ». Le chemin technique existe (Oracle, API publique, pas de
robots.txt, provider `oracle` du dépôt avec `host: hdpc.fa.us2.oraclecloud.com`,
`site: LateralHiring`), mais les annonces sont celles du site de GS et le tenant Oracle est un
« system » de GS. Même question que pour Airbus et son Workday (`docs/SOURCES.md` § 10) : **à Ben de
trancher**. Si Ben juge que ces conditions ne couvrent pas le tenant Oracle, la clause de reprise
ci-dessus impose au mieux `owner_only: true`. Recommandation : ne pas brancher.

---

## 2. Morgan Stanley (programmes campus)

**Qui sert les annonces.** Deux hôtes, deux publics :

- **Eightfold** `morganstanley.eightfold.ai` (déjà au registre, provider `eightfold`, variante
  PCSX) : postes confirmés. Audit du 20/10 : 347 annonces listées, 6 étudiantes. Test du 21/10 :
  une recherche « summer analyst » rend `count` = 84, et les 10 premières sont des postes
  d'« Analyst » confirmés (Tokyo, Seattle, New York…), aucun programme campus. Les programmes
  campus ne passent donc pas par Eightfold.
- **Oleeo (tal.net)** `morganstanley.tal.net` : le site campus (« Global Programs - Morgan Stanley
  Campus »). C'est bien un ATS différent d'Eightfold. Connecteur `talnet` déjà écrit ; sa ligne
  est en commentaire dans `scraper/registry.yaml` depuis le défi du 13/10.

**Points d'accès trouvés.**

| Point d'accès | Réponse à KairoBot (21/10) |
|---|---|
| `https://morganstanley.tal.net/vx/lang-en-GB/mobile-0/brand-2/candidate/jobboard/vacancy/1/adv/` | **200, la vraie liste** (titre « Global Programs - Morgan Stanley Campus », 50 lignes sur la première page, dont « 2027 Investment Management Off-cycle Internship… ») ; **pas de défi** sur cette requête unique |
| `https://morganstanley.eightfold.ai/api/pcsx/search?domain=morganstanley.com&query=summer analyst&location=&start=0` | 200, JSON, aucun programme campus dans les 10 premiers |
| `https://www.morganstanley.com/robots.txt` | illisible deux fois (`curl: (92) HTTP/2 stream 1 was not closed cleanly: INTERNAL_ERROR`) ; sans effet, aucune annonce n'y est servie |

**robots.txt.**

- `https://morganstanley.tal.net/robots.txt` (200) :
  ```
  User-agent: *
  Disallow: /*/agent/
  Disallow: /*/ats/
  Disallow: /*/channel/
  Crawl-delay: 10

  User-agent: Bytespider
  User-agent: ClaudeBot
  User-agent: GPTBot
  User-agent: ImageSiftBot
  User-agent: SemrushBot
  Disallow: /
  ```
  KairoBot relève du groupe `*`. Le chemin de la liste (`…/candidate/jobboard/…`) et des annonces
  (`…/candidate/so/pm/…/opp/…`) n'est pas interdit. `Crawl-delay: 10` : 10 s entre deux requêtes.
- `https://morganstanley.eightfold.ai/robots.txt` (200) : `Disallow: /` puis, entre autres,
  `Allow: /careers` et `Allow: /api/pcsx`. Le chemin lu par le provider est permis.

**Conditions d'utilisation.** Le pied de page du site campus tal.net renvoie, sous « Terms of
Use », à `http://morganstanley.com/terms.html`, soit `https://www.morganstanley.com/terms` (lue par
Exa, pas de date visible) :

- Portée : « This web site is comprised of various web sites operated by Morgan Stanley
  (collectively, the "web site"). »
- Accès : aucune clause sur les robots, le crawl ou le scraping. Il y a seulement : « You may not
  use this web site in any manner that could damage, disable, overburden, or impair any Morgan
  Stanley site or service ».
- Reprise : « Unless otherwise specified, this web site is for your personal and non-commercial
  use only and you may print, copy and download any information or portion of this web site for
  your personal use only. You may not modify, copy, distribute, transmit, display, perform,
  reproduce, publish, license, frame, create derivative works from, transfer, or otherwise use in
  any other way for commercial or public purposes in whole or in part any information, software,
  products or services obtained from this web site, except for the purposes expressly provided
  herein, without Morgan Stanley's prior written approval. »

**Verdict : source autorisée trouvée, pour le propriétaire seul.** L'accès automatisé n'est pas
interdit, la reprise publique ou commerciale l'est. C'est le cas de Société Générale, G-Research
et D. E. Shaw : règle du dépôt, « reprise du contenu interdite → au mieux `owner_only: true` ».
Comment la brancher :

1. Ben vérifie à la main que la liste répond (consigne de `registry.yaml`) et décide.
2. Remettre la ligne en commentaire de `scraper/registry.yaml` (provider `talnet`, existant), avec
   `owner_only: true`. `season: true` si Ben veut une relecture toutes les 3 h.
3. Le `Crawl-delay: 10` est respecté par `PoliteHttp` : 111 annonces ≈ 20 min à la première passe.
4. Risque : le défi du 13/10 a pu venir du volume. Une requête isolée passe ; une passe complète
   peut le redéclencher. `PoliteHttp` reconnaît la page « Quick Check Needed » servie en 200
   (`scraper/tests/test_boards_http.py`) : la source retomberait d'elle-même en « non couvert ».

**Point à trancher par Ben.** Ces mêmes conditions valent pour `morganstanley.eightfold.ai`,
aujourd'hui ouverte à tous (collecte Eightfold acceptée le 12/10 sans lecture des conditions,
`docs/CATALOGUE-PUBLIC.md`). Pour rester cohérent, elle devrait passer en `owner_only: true` elle
aussi. Rouvrir ou fermer une source est un acte explicite en base (`docs/SOURCES.md` § 9).

---

## 3. Citadel

**Qui sert les annonces.** Le site maison `www.citadel.com` (WordPress) : pages
`/careers/details/<poste>/` avec le formulaire de candidature intégré (« Email Address », « Attach
A Resume », « Start Application »). Aucune plateforme tierce publique trouvée :
`https://boards-api.greenhouse.io/v1/boards/citadel` répond 404 « Job board not found ». Un site
tiers (withresumeai.com) affirme que Citadel utilise Greenhouse : **non vérifiable**, aucun board
public ne répond à ce nom et la page de Citadel ne s'ouvre pas à notre robot.

**Points d'accès trouvés.**

| Point d'accès | Réponse à KairoBot (21/10) |
|---|---|
| `https://www.citadel.com/robots.txt` | 200 |
| `https://www.citadel.com/terms-of-use/` | **403, « Just a moment... » (défi Cloudflare)** : arrêt |
| sitemaps cités par le robots.txt | non relus (le 20/10, `career-sitemap.xml` répondait ; le lire chaque jour serait collecter) |

**robots.txt** (`https://www.citadel.com/robots.txt`, 200) :
```
Crawl-delay: 10
# START YOAST BLOCK
User-agent: *
Disallow: /cdn-cgi/

Sitemap: https://www.citadel.com/sitemap_index.xml
Sitemap: https://www.citadelsecurities.com/sitemap_index.xml
```
Le robots.txt ne ferme pas les annonces. Ce sont les conditions et le défi qui le font.

**Conditions d'utilisation.** `https://www.citadel.com/terms-of-use/` (« LAST UPDATED: April
2026 », lue par Exa) :

- « Citadel grants you a limited, non-exclusive license to display and otherwise access and/or use
  the Site solely for your own private, non-commercial informational purposes only »
- « You are prohibited from using the Site: » … « to spam, phish, pharm, pretext, spider, crawl, or
  scrape; » … « for any commercial purpose; » … « to train, test or refine any artificial
  intelligence models or systems (e.g., Large Language Models (LLMs)); »

**Verdict : interdite par les CGU** (et défi anti-robot sur les pages). Confirme la décision du
20/10 : pas de collecte, pas même le sitemap. Suivi à la main seulement (Pipeline › ajouter une
offre). Note : la clause sur les modèles d'IA vise aussi la notation par LLM d'une page Citadel.

---

## 4. Citadel Securities

**Qui sert les annonces.** Le site maison `www.citadelsecurities.com` (même WordPress, même
formulaire intégré). `https://boards-api.greenhouse.io/v1/boards/citadelsecurities` répond 404 « Job
board not found ». Aucune plateforme tierce publique trouvée.

**Points d'accès trouvés.**

| Point d'accès | Réponse à KairoBot (21/10) |
|---|---|
| `https://www.citadelsecurities.com/robots.txt` | **403, « Just a moment... » (défi Cloudflare)** : arrêt, rien d'autre demandé à cet hôte |

**robots.txt.** **Non vérifiable** : le fichier lui-même est derrière le défi.

**Conditions d'utilisation.** `https://www.citadelsecurities.com/terms-of-use/` (« LAST UPDATED:
April 2026 », lue par Exa), mot pour mot les mêmes que citadel.com :

- « Citadel grants you a limited, non-exclusive license to display and otherwise access and/or use
  the Site solely for your own private, non-commercial informational purposes only »
- « You are prohibited from using the Site: » … « to spam, phish, pharm, pretext, spider, crawl, or
  scrape; »

**Verdict : interdite par les CGU** (et défi anti-robot dès le robots.txt). Pas de collecte.

---

## Récapitulatif

| Firme | ATS / hôte des annonces | robots.txt (21/10) | CGU (phrase qui décide) | Verdict |
|---|---|---|---|---|
| Goldman Sachs | `higher.gs.com` (site maison) + **Oracle Recruiting** `hdpc.fa.us2.oraclecloud.com`, site `LateralHiring` (API publique, 77 résultats « summer analyst ») | higher.gs.com : `Allow: /roles/` + `Disallow: /` (pages de poste permises, listes interdites) ; Oracle : pas de robots.txt (404) | « Uses or launches any manual or automated device or system, including “robots,” “spiders,” […] to (a) retrieve, index, “scrape,” “data mine,” access or otherwise gather any Web site information or our systems » | **Interdite par les CGU.** Branchable techniquement par le provider `oracle` : à Ben de dire si les CGU couvrent le tenant Oracle ; sinon au mieux `owner_only` |
| Morgan Stanley campus | **Oleeo** `morganstanley.tal.net` (≠ Eightfold, qui ne porte pas les programmes campus) | `Disallow: /*/agent/`, `/*/ats/`, `/*/channel/` ; `Crawl-delay: 10` : liste et annonces permises ; pas de défi sur la requête du 21/10 | Pas de clause robot. « You may not […] reproduce, publish […] for commercial or public purposes […] without Morgan Stanley's prior written approval. » | **Source autorisée trouvée, propriétaire seul** : provider `talnet` existant, ligne du registre à remettre avec `owner_only: true` après contrôle à la main par Ben |
| Morgan Stanley (Eightfold, déjà lu) | `morganstanley.eightfold.ai` | `Allow: /careers`, `Allow: /api/pcsx` | mêmes CGU que ci-dessus | Déjà branchée et ouverte à tous : **à repasser en `owner_only` ?** (décision de Ben) |
| Citadel | site maison `www.citadel.com`, formulaire intégré ; aucun board tiers public (Greenhouse `citadel` : 404) | `User-agent: *` / `Disallow: /cdn-cgi/` / `Crawl-delay: 10` ; pages : défi Cloudflare | « to spam, phish, pharm, pretext, spider, crawl, or scrape » (avril 2026) | **Interdite par les CGU** (+ défi) |
| Citadel Securities | site maison `www.citadelsecurities.com` ; aucun board tiers public (Greenhouse `citadelsecurities` : 404) | **non vérifiable** : robots.txt derrière le défi Cloudflare (403) | mêmes CGU, mot pour mot (avril 2026) | **Interdite par les CGU** (+ défi) |

## Requêtes envoyées le 21/10

higher.gs.com 2 (robots.txt, une page de poste) · www.goldmansachs.com 2 (robots.txt, CGU : 403) ·
api-higher.gs.com 1 (robots.txt : 404) · hdpc.fa.us2.oraclecloud.com 2 (robots.txt : 404, un test
d'API) · morganstanley.tal.net 2 (robots.txt, la liste) · morganstanley.eightfold.ai 2 (robots.txt,
un test d'API) · www.morganstanley.com 2 (robots.txt, illisible) · www.citadel.com 2 (robots.txt,
CGU : défi) · www.citadelsecurities.com 1 (robots.txt : défi) · boards-api.greenhouse.io 3
(robots.txt, deux boards : 404). Conditions de GS, MS, Citadel et Citadel Securities lues par Exa.
Aucune annonce enregistrée.
