# Audit de couverture des sources — 2026-10-13 (apres-etape-b-repetition)

> **Projection, pas la prod.** Catalogue réel du 13/10 (export de la base en lecture seule) + ce que la collecte à blanc
> des sources de l'étape B a rendu + les annonces NVIDIA et Microsoft que le nouveau dédoublonnage garde. Rapport produit
> le 13/10 AVANT la lecture des conditions d'utilisation : il suppose les huit sources de l'étape B activées, alors
> qu'elles sont livrées éteintes (`docs/CATALOGUE-PUBLIC.md`) ; le site campus de Morgan Stanley, encore au registre à ce
> moment-là, en est sorti depuis, et les raisons des entreprises non couvertes ont été précisées (`docs/SOURCES.md` § 10).
> État réel mesuré : `coverage-2026-10-13-apres.md` (794 sur 824).

Produit par `scraper/audit_coverage.py` (lecture seule ; méthode : docs/SOURCES.md).
« Offres étudiantes » = stages, alternances, programmes et premiers postes, d'après la source elle-même quand elle le dit, sinon d'après le titre.

28 entreprise(s) mesurée(s) sur 37 · 1846 offre(s) étudiante(s) retrouvée(s) au catalogue sur 1846 à la source · 241 requête(s) envoyée(s).

| Entreprise | Plateforme | Offres étudiantes à la source | En base (hors LinkedIn / Indeed) | dont étudiantes retrouvées | Couverture | LinkedIn / Indeed | Note |
|---|---|---:|---:|---:|---:|---:|---|
| Millennium | eightfold (API vérifiée, empreinte sur la page) | 45 | 132 | 45 | 100 % | 54 | ats:eightfold:campusjobs.mlp.com : 45 annonce(s) listée(s) ; ats:eightfold:mlp.eightfold.ai : 221 annonce(s) listée(s) |
| Jane Street | janestreet (API vérifiée, empreinte sur la page) | 70 | 128 | 70 | 100 % | 0 | ats:janestreet:open-roles : 230 annonce(s) listée(s) |
| Optiver | greenhouse (API vérifiée) | 35 | 128 | 35 | 100 % | 5 | ats:greenhouse:optiverus : 160 annonce(s) listée(s) |
| Citadel | non établie (page non lue) | n/d | 0 | 0 | — | 5 | NON COUVERT — défi anti-robot (403) pour un robot déclaré : non contourné ; www.citadel.com : défi anti-robot (HTTP 403) |
| Citadel Securities | non établie (page non lue) | n/d | 0 | 0 | — | 7 | NON COUVERT — défi anti-robot (403) pour un robot déclaré : non contourné ; www.citadelsecurities.com : défi anti-robot (HTTP 403) |
| IMC | greenhouse (API vérifiée) | 37 | 135 | 37 | 100 % | 14 | ats:greenhouse:imc : 176 annonce(s) listée(s) |
| Susquehanna (SIG) | jibe (API vérifiée, empreinte sur la page) | 105 | 105 | 105 | 100 % | 53 | ats:jibe:careers.sig.com : 105 annonce(s) listée(s) ; aussi vu sur la page : icims |
| Hudson River Trading | greenhouse (API vérifiée) | 8 | 45 | 8 | 100 % | 1 | ats:greenhouse:wehrtyou : 86 annonce(s) listée(s) ; www.hudsonrivertrading.com : défi anti-robot (HTTP 403) |
| Jump Trading | greenhouse (API vérifiée, empreinte sur la page) | 44 | 103 | 44 | 100 % | 2 | ats:greenhouse:jumpcrypto : 4 annonce(s) listée(s) ; ats:greenhouse:jumptrading : 105 annonce(s) listée(s) |
| DRW | greenhouse (API vérifiée) | 16 | 106 | 16 | 100 % | 24 | ats:greenhouse:drweng : 174 annonce(s) listée(s) |
| Two Sigma | avature (API vérifiée, empreinte sur la page) | 10 | 34 | 10 | 100 % | 3 | ats:avature:careers.twosigma.com : 61 annonce(s) listée(s) |
| D. E. Shaw | deshaw (API vérifiée, empreinte sur la page) | 13 | 23 | 13 | 100 % | 3 | ats:deshaw:deshaw.com : 101 annonce(s) listée(s) |
| Point72 | greenhouse (API vérifiée, empreinte sur la page) | 22 | 99 | 22 | 100 % | 27 | ats:greenhouse:point72 : 221 annonce(s) listée(s) |
| Balyasny | salesforce (empreinte sur la page) | n/d | 0 | 0 | — | 6 | NON COUVERT — portail Salesforce (my.site.com), pas d'API publique |
| Squarepoint | greenhouse (API vérifiée) | 9 | 31 | 9 | 100 % | 0 | ats:greenhouse:squarepointcapital : 93 annonce(s) listée(s) |
| Qube | greenhouse (API vérifiée) | 13 | 113 | 13 | 100 % | 14 | ats:greenhouse:quberesearchandtechnologies : 193 annonce(s) listée(s) ; www.qube-rt.com : robots.txt interdit /careers/ |
| G-Research | gresearch (API vérifiée, empreinte sur la page) | 8 | 45 | 8 | 100 % | 9 | ats:gresearch:gresearch.com : 67 annonce(s) listée(s) |
| XTX Markets | greenhouse (API vérifiée, empreinte sur la page) | 0 | 1 | 0 | 100 % | 2 | ats:greenhouse:xtxmarketstechnologies : 7 annonce(s) listée(s) |
| Flow Traders | greenhouse (API vérifiée, empreinte sur la page) | 7 | 30 | 7 | 100 % | 6 | ats:greenhouse:flowtraders : 47 annonce(s) listée(s) |
| Da Vinci | greenhouse (API vérifiée) | 6 | 8 | 6 | 100 % | 3 | ats:greenhouse:davinciderivatives : 16 annonce(s) listée(s) |
| Maven Securities | greenhouse (API vérifiée) | 10 | 17 | 10 | 100 % | 3 | ats:greenhouse:mavensecuritiesholdingltd : 43 annonce(s) listée(s) |
| Tower Research | greenhouse (API vérifiée, empreinte sur la page) | 16 | 62 | 16 | 100 % | 21 | ats:greenhouse:towerresearchcapital : 94 annonce(s) listée(s) |
| Virtu | greenhouse (API vérifiée, empreinte sur la page) | 15 | 35 | 15 | 100 % | 5 | ats:greenhouse:virtu : 47 annonce(s) listée(s) |
| Google | google (API vérifiée, empreinte sur la page) | 20 | 27 | 20 | 100 % | 157 | COUVERTURE PARTIELLE — le robots.txt de Google interdit les pages suivantes des résultats : seuls les 20 stages les plus récents sont lus à chaque passage (76 ouverts le 12/10/2026) ; ats:google:google.com/careers : 20 annonce(s) listée(s) |
| Meta | site maison (aucune empreinte) | n/d | 1 | 0 | — | 42 | NON COUVERT — site maison, pas d'API publique connue ; non sondé plus loin |
| Apple | apple (API vérifiée, empreinte sur la page) | 81 | 81 | 81 | 100 % | 42 | ats:apple:jobs.apple.com : 81 annonce(s) listée(s) |
| Microsoft | eightfold (API vérifiée, empreinte sur la page) | 76 | 84 | 76 | 100 % | 61 | ats:eightfold:apply.careers.microsoft.com : 181 annonce(s) listée(s) |
| Amazon | amazon (API vérifiée, empreinte sur la page) | 592 | 593 | 592 | 100 % | 223 | ats:amazon:amazon.jobs : 592 annonce(s) listée(s) |
| NVIDIA | workday (API vérifiée) | 215 | 216 | 215 | 100 % | 153 | ats:workday:nvidia/NVIDIAExternalCareerSite : 215 annonce(s) listée(s) |
| Goldman Sachs | non établie (page non lue) | n/d | 0 | 0 | — | 56 | NON COUVERT — site maison (higher.gs.com) dont le robots.txt interdit les résultats ; higher.gs.com : robots.txt interdit /roles |
| JPMorgan | oracle (API vérifiée, empreinte sur la page) | 175 | 185 | 175 | 100 % | 116 | ats:oracle:jpmc/CX_1001 : 409 annonce(s) listée(s) |
| Morgan Stanley | eightfold (API vérifiée) | 5 | 6 | 5 | 100 % | 15 | COUVERTURE PARTIELLE — le site campus (tal.net, 111 annonces lues le 12/10/2026) sert un défi anti-robot depuis le 13/10 : non contourné, seul le site Eightfold est lu tant qu'il dure ; ats:eightfold:morganstanley.eightfold.ai : 275 annonce(s) listée(s) ; ats:talnet:morganstanley.tal.net/1 : Blocked: morganstanley.tal.net : défi anti-robot (page de contrôle) ; www.morganstanley.com : robots.txt illisible, collecte suspendue |
| Jefferies | tal.net (empreinte sur la page) | n/d | 0 | 0 | — | 3 | NON COUVERT — tal.net (jefferies.tal.net) derrière un défi anti-robot |
| BNP Paribas | non établie (page non lue) | n/d | 0 | 0 | — | 39 | NON COUVERT — pare-feu applicatif : 403 pour tout robot déclaré ; page carrière : HTTP 403 |
| Société Générale | socgen (API vérifiée, empreinte sur la page) | 193 | 327 | 193 | 100 % | 43 | COUVERTURE PARTIELLE — le sitemap ne donne pas le contrat : une offre étudiante dont le nom de page ne le dit pas n'est pas vue (193 vues sur 257 comptées par le site le 12/10/2026) ; ats:socgen:careers.societegenerale.com : 1025 annonce(s) listée(s) ; aussi vu sur la page : taleo |
| Natixis | site maison (aucune empreinte) | n/d | 0 | 0 | — | 19 | NON COUVERT — application JavaScript du groupe BPCE (page vide sans navigateur) ; non sondé plus loin |
| UBS | site maison (aucune empreinte) | n/d | 0 | 0 | — | 50 | NON COUVERT — jobs.ubs.com répond 500 à l'adresse essayée ; plateforme non établie |
