# Audit de couverture des sources — 2026-10-20 (firmes-de-tete)

Produit par `scraper/audit_coverage.py` (lecture seule ; méthode : docs/SOURCES.md).
« Offres étudiantes » = stages, alternances, programmes et premiers postes, d'après la source elle-même quand elle le dit, sinon d'après le titre.

33 entreprise(s) mesurée(s) sur 52 · 2334 offre(s) étudiante(s) retrouvée(s) au catalogue sur 2365 à la source · 658 requête(s) envoyée(s).

| Entreprise | Plateforme | Offres étudiantes à la source | En base (hors LinkedIn / Indeed) | dont étudiantes retrouvées | Couverture | LinkedIn / Indeed | Stages à la source | Stages ouverts dans Kairo (dont page carrière) | Note |
|---|---|---:|---:|---:|---:|---:|---:|---:|---|
| Millennium | eightfold (API vérifiée, empreinte sur la page) | 42 | 144 | 42 | 100 % | 55 | 42 | 67 (47) | ats:eightfold:campusjobs.mlp.com : 42 annonce(s) listée(s) ; ats:eightfold:mlp.eightfold.ai : 224 annonce(s) listée(s) |
| Jane Street | janestreet (API vérifiée, empreinte sur la page) | 67 | 137 | 67 | 100 % | 0 | 42 | 43 (43) | ats:janestreet:open-roles : 222 annonce(s) listée(s) |
| Optiver | greenhouse (API vérifiée) | 36 | 133 | 36 | 100 % | 5 | 25 | 25 (25) | ats:greenhouse:optiverus : 166 annonce(s) listée(s) |
| Citadel | non établie (page non lue) | n/d | 0 | 0 | — | 5 | n/d | 2 (0) | NON COUVERT — ses conditions d'utilisation (avril 2026) interdisent « spider, crawl, or scrape » et tout usage autre que privé ; ses pages d'annonce servent un défi anti-robot (son sitemap carrière répond, mais le lire serait déjà collecter) — à suivre à la main ; page carrière non lue (site fermé aux robots) |
| Citadel Securities | non établie (page non lue) | n/d | 0 | 0 | — | 7 | n/d | 6 (0) | NON COUVERT — mêmes conditions que citadel.com (avril 2026) : robot interdit ; robots.txt et pages d'annonce derrière un défi anti-robot — à suivre à la main ; page carrière non lue (site fermé aux robots) |
| IMC | greenhouse (API vérifiée) | 35 | 138 | 35 | 100 % | 14 | 19 | 27 (21) | ats:greenhouse:imc : 169 annonce(s) listée(s) |
| Susquehanna (SIG) | jibe (API vérifiée, empreinte sur la page) | 113 | 120 | 113 | 100 % | 53 | 61 | 81 (59) | ats:jibe:careers.sig.com : 113 annonce(s) listée(s) ; aussi vu sur la page : icims |
| Hudson River Trading | greenhouse (API vérifiée, empreinte sur la page) | 7 | 45 | 7 | 100 % | 1 | 6 | 6 (6) | ats:greenhouse:wehrtyou : 87 annonce(s) listée(s) |
| Jump Trading | greenhouse (API vérifiée, empreinte sur la page) | 41 | 103 | 41 | 100 % | 2 | 31 | 31 (31) | ats:greenhouse:jumpcrypto : 3 annonce(s) listée(s) ; ats:greenhouse:jumptrading : 99 annonce(s) listée(s) |
| DRW | greenhouse (API vérifiée) | 14 | 109 | 14 | 100 % | 25 | 14 | 27 (14) | ats:greenhouse:drweng : 164 annonce(s) listée(s) |
| Two Sigma | non établie (page non lue) | n/d | 0 | 0 | — | 3 | n/d | 0 (0) | NON COUVERT — éteinte (décision de Ben du 13/10/2026) : ses conditions interdisent tout accès automatisé sans accord écrit — connecteur gardé, on n'y touche plus ; page carrière non lue (site fermé aux robots) |
| D. E. Shaw | deshaw (API vérifiée, empreinte sur la page) | 12 | 25 | 12 | 100 % | 3 | 9 | 11 (11) | ats:deshaw:deshaw.com : 103 annonce(s) listée(s) — réservée au propriétaire |
| Point72 | greenhouse (API vérifiée, empreinte sur la page) | 23 | 111 | 23 | 100 % | 28 | 18 | 41 (19) | ats:greenhouse:point72 : 215 annonce(s) listée(s) |
| Balyasny | salesforce (empreinte sur la page) | n/d | 0 | 0 | — | 6 | n/d | 3 (0) | NON COUVERT — portail Salesforce (Aura) : annonces servies par le protocole interne du framework, lié à des jetons de version — pas d'adresse publique stable |
| Squarepoint | greenhouse (API vérifiée) | 9 | 31 | 9 | 100 % | 0 | 5 | 5 (5) | ats:greenhouse:squarepointcapital : 93 annonce(s) listée(s) |
| Qube | greenhouse (API vérifiée) | 13 | 122 | 13 | 100 % | 14 | 12 | 20 (12) | ats:greenhouse:quberesearchandtechnologies : 201 annonce(s) listée(s) ; www.qube-rt.com : robots.txt interdit /careers/ |
| G-Research | gresearch (API vérifiée, empreinte sur la page) | 9 | 46 | 9 | 100 % | 11 | 8 | 18 (8) | ats:gresearch:gresearch.com : 67 annonce(s) listée(s) — réservée au propriétaire |
| XTX Markets | greenhouse (API vérifiée, empreinte sur la page) | 0 | 1 | 0 | 100 % | 2 | 0 | 2 (0) | ats:greenhouse:xtxmarketstechnologies : 7 annonce(s) listée(s) |
| Flow Traders | greenhouse (API vérifiée, empreinte sur la page) | 8 | 35 | 8 | 100 % | 6 | 2 | 5 (2) | ats:greenhouse:flowtraders : 44 annonce(s) listée(s) |
| Da Vinci | greenhouse (API vérifiée) | 5 | 8 | 5 | 100 % | 3 | 1 | 1 (1) | ats:greenhouse:davinciderivatives : 15 annonce(s) listée(s) |
| Maven Securities | greenhouse (API vérifiée) | 8 | 17 | 8 | 100 % | 3 | 4 | 5 (4) | ats:greenhouse:mavensecuritiesholdingltd : 39 annonce(s) listée(s) |
| Tower Research | greenhouse (API vérifiée, empreinte sur la page) | 19 | 66 | 19 | 100 % | 21 | 16 | 29 (17) | ats:greenhouse:towerresearchcapital : 98 annonce(s) listée(s) |
| Virtu | greenhouse (API vérifiée, empreinte sur la page) | 15 | 36 | 15 | 100 % | 5 | 15 | 19 (15) | ats:greenhouse:virtu : 49 annonce(s) listée(s) |
| Five Rings | greenhouse (API vérifiée, empreinte sur la page) | 11 | 0 | 0 | 0 % | 0 | 4 | 0 (0) | ats:greenhouse:fiveringsllc : 17 annonce(s) listée(s) |
| Radix Trading | greenhouse (API vérifiée, empreinte sur la page) | 8 | 0 | 0 | 0 % | 0 | 1 | 0 (0) | ats:greenhouse:radixuniversity : 8 annonce(s) listée(s) ; ats:greenhouse:radixexperienced : 7 annonce(s) listée(s) |
| Akuna Capital | greenhouse (API vérifiée, empreinte sur la page) | 9 | 0 | 0 | 0 % | 8 | 7 | 3 (0) | ats:greenhouse:akunacapital : 40 annonce(s) listée(s) |
| Old Mission | greenhouse (API vérifiée) | 0 | 0 | 0 | 100 % | 1 | 0 | 0 (0) | ats:greenhouse:oldmissioncapital : 0 annonce(s) listée(s) ; aussi vu sur la page : ashby |
| Man Group | greenhouse (API vérifiée, empreinte sur la page) | 2 | 0 | 0 | 0 % | 10 | 2 | 6 (0) | ats:greenhouse:mangroup : 56 annonce(s) listée(s) |
| Google | google (API vérifiée, empreinte sur la page) | 20 | 47 | 20 | 100 % | 171 | 20 | 109 (20) | COUVERTURE PARTIELLE — le robots.txt de Google interdit les pages suivantes des résultats : seuls les 20 stages les plus récents sont lus à chaque passage (76 ouverts le 12/10/2026) ; ats:google:google.com/careers : 20 annonce(s) listée(s) |
| Meta | non établie (page non lue) | n/d | 1 | 0 | — | 48 | n/d | 26 (0) | NON COUVERT — les Conditions de service de Meta interdisent de collecter des données sur ses produits par des moyens automatisés sans autorisation préalable : aucun connecteur ; page carrière non lue (site fermé aux robots) |
| Apple | non établie (page non lue) | n/d | 0 | 0 | — | 50 | n/d | 39 (0) | NON COUVERT — éteinte (décision de Ben du 13/10/2026) : ses conditions interdisent tout accès automatisé au site — connecteur gardé, on n'y touche plus ; page carrière non lue (site fermé aux robots) |
| Microsoft | eightfold (API vérifiée, empreinte sur la page) | 100 | 691 | 99 | 99 % | 74 | 88 | 142 (98) | ats:eightfold:apply.careers.microsoft.com : 1580 annonce(s) listée(s) |
| Amazon | non établie (page non lue) | n/d | 1 | 0 | — | 243 | n/d | 98 (0) | NON COUVERT — éteinte : les Conditions of Use d'Amazon interdisent « any use of data mining, robots, or similar data gathering and extraction tools » — connecteur gardé ; page carrière non lue (site fermé aux robots) |
| NVIDIA | workday (API vérifiée) | 244 | 261 | 244 | 100 % | 184 | 179 | 334 (185) | ats:workday:nvidia/NVIDIAExternalCareerSite : 244 annonce(s) listée(s) |
| Goldman Sachs | non établie (page non lue) | n/d | 0 | 0 | — | 60 | n/d | 13 (0) | NON COUVERT — site maison (higher.gs.com) dont le robots.txt interdit les résultats ; higher.gs.com : robots.txt interdit /roles |
| JPMorgan | oracle (API vérifiée, empreinte sur la page) | 161 | 185 | 161 | 100 % | 129 | 128 | 187 (127) | ats:oracle:jpmc/CX_1001 : 383 annonce(s) listée(s) |
| Morgan Stanley | eightfold (API vérifiée) | 6 | 19 | 6 | 100 % | 15 | 6 | 15 (9) | COUVERTURE PARTIELLE — le site campus (tal.net, 111 annonces lues le 12/10/2026) sert un défi anti-robot depuis le 13/10 : sorti de la collecte, seul le site Eightfold (postes confirmés) est lu ; ats:eightfold:morganstanley.eightfold.ai : 347 annonce(s) listée(s) ; www.morganstanley.com : robots.txt illisible, collecte suspendue |
| Jefferies | non établie (page non lue) | n/d | 0 | 0 | — | 3 | n/d | 0 (0) | NON COUVERT — tal.net (jefferies.tal.net) : défi anti-robot « Quick Check Needed » avant la liste ; page carrière non lue (site fermé aux robots) |
| BNP Paribas | non établie (page non lue) | n/d | 0 | 0 | — | 39 | n/d | 23 (0) | NON COUVERT — pare-feu applicatif : « Access Denied » (403) pour un robot déclaré ; page carrière non lue (site fermé aux robots) |
| Société Générale | socgen (API vérifiée, empreinte sur la page) | 213 | 419 | 213 | 100 % | 46 | 142 | 202 (178) | COUVERTURE PARTIELLE — le sitemap ne donne pas le contrat : une offre étudiante dont le nom de page ne le dit pas n'est pas vue (193 vues sur 257 comptées par le site le 12/10/2026) ; ats:socgen:careers.societegenerale.com : 1009 annonce(s) listée(s) — réservée au propriétaire ; aussi vu sur la page : taleo |
| Natixis | site maison (aucune empreinte) | n/d | 0 | 0 | — | 21 | n/d | 19 (0) | NON COUVERT — application du groupe BPCE dont le robots.txt interdit les pages d'offres (/emploi/, /emplois/, la recherche) |
| UBS | site maison (aucune empreinte) | n/d | 0 | 0 | — | 54 | n/d | 18 (0) | NON COUVERT — BrassRing (jobs.ubs.com) : la recherche demande une session et un jeton anti-falsification, pas de sitemap des offres |
| Airbus | non établie (page non lue) | n/d | 0 | 0 | — | 71 | n/d | 64 (0) | NON COUVERT — ligne écrite, éteinte en attendant la décision de Ben : les conditions d'airbus.com interdisent d'extraire le contenu de « notre Site », à lui de dire si elles valent pour son site Workday (713 offres étudiantes listées à blanc le 13/10/2026) ; page carrière non lue (site fermé aux robots) |
| CEA | talentsoft (API vérifiée, empreinte sur la page) | 447 | 466 | 447 | 100 % | 38 | 402 | 494 (461) | ats:talentsoft:www.emploi.cea.fr : 447 annonce(s) listée(s) — réservée au propriétaire |
| Stellantis | talentsoft (API vérifiée, empreinte sur la page) | 424 | 465 | 424 | 100 % | 20 | 416 | 461 (443) | ats:talentsoft:jobs.groupe-psa.com : 424 annonce(s) listée(s) — réservée au propriétaire |
| Framatome | talentsoft (API vérifiée, empreinte sur la page) | 244 | 262 | 244 | 100 % | 4 | 224 | 236 (232) | ats:talentsoft:framatome-career.talent-soft.com : 244 annonce(s) listée(s) — réservée au propriétaire |
| MBDA | non établie (page non lue) | n/d | 0 | 0 | — | 40 | n/d | 26 (0) | NON COUVERT — mbda-systems.com sert un défi anti-robot (403) ; chez Workday, son robots.txt n'autorise que le board britannique (MBDA-UK), pas de board français ; page carrière non lue (site fermé aux robots) |
| Dassault Systèmes | non établie (page non lue) | n/d | 0 | 0 | — | 67 | n/d | 62 (0) | NON COUVERT — ses conditions interdisent « the use of robots, data mining or any other similar data collection and/or extraction tool » ; page carrière non lue (site fermé aux robots) |
| EDF | non établie (page non lue) | n/d | 0 | 0 | — | 9 | n/d | 8 (0) | NON COUVERT — ses conditions interdisent toute extraction de ses bases de données ; le site répond 403 à un robot déclaré ; page carrière non lue (site fermé aux robots) |
| Safran | non établie (page non lue) | n/d | 0 | 0 | — | 29 | n/d | 6 (0) | NON COUVERT — défi anti-robot (403) pour un robot déclaré ; page carrière non lue (site fermé aux robots) |
| Thales | phenom (empreinte sur la page) | n/d | 0 | 0 | — | 74 | n/d | 53 (0) | NON COUVERT — le robots.txt de son site Workday interdit /Careers/ ; son site carrière (Phenom) est lisible par sitemap et pages d'offre, connecteur non écrit |
| Sopra Steria | smartrecruiters (empreinte sur la page) | n/d | 0 | 0 | — | 37 | n/d | 30 (0) | NON COUVERT — site carrière Attrax, reprise du contenu interdite (réservable au propriétaire) ; connecteur non écrit |
