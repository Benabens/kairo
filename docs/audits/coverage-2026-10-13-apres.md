# Audit de couverture des sources — 2026-10-13 (apres)

Produit par `scraper/audit_coverage.py` (lecture seule ; méthode : docs/SOURCES.md).
« Offres étudiantes » = stages, alternances, programmes et premiers postes, d'après la source elle-même quand elle le dit, sinon d'après le titre.

20 entreprise(s) mesurée(s) sur 37 · 794 offre(s) étudiante(s) retrouvée(s) au catalogue sur 824 à la source · 210 requête(s) envoyée(s).

| Entreprise | Plateforme | Offres étudiantes à la source | En base (hors LinkedIn / Indeed) | dont étudiantes retrouvées | Couverture | LinkedIn / Indeed | Note |
|---|---|---:|---:|---:|---:|---:|---|
| Millennium | eightfold (API vérifiée, empreinte sur la page) | 45 | 132 | 45 | 100 % | 54 | ats:eightfold:campusjobs.mlp.com : 45 annonce(s) listée(s) ; ats:eightfold:mlp.eightfold.ai : 221 annonce(s) listée(s) |
| Jane Street | janestreet (API vérifiée, empreinte sur la page) | 70 | 128 | 70 | 100 % | 0 | ats:janestreet:open-roles : 230 annonce(s) listée(s) |
| Optiver | greenhouse (API vérifiée) | 35 | 128 | 35 | 100 % | 5 | ats:greenhouse:optiverus : 160 annonce(s) listée(s) |
| Citadel | non établie (page non lue) | n/d | 0 | 0 | — | 5 | NON COUVERT — site maison, annonces dans le HTML (pas d'API vue) — connecteur à écrire ; www.citadel.com : défi anti-robot (HTTP 403) |
| Citadel Securities | non établie (page non lue) | n/d | 0 | 0 | — | 7 | NON COUVERT — site maison, annonces dans le HTML (pas d'API vue) — connecteur à écrire ; www.citadelsecurities.com : défi anti-robot (HTTP 403) |
| IMC | greenhouse (API vérifiée) | 37 | 135 | 37 | 100 % | 14 | ats:greenhouse:imc : 176 annonce(s) listée(s) |
| Susquehanna (SIG) | icims (empreinte sur la page) | n/d | 0 | 0 | — | 53 | NON COUVERT — iCIMS / Jibe (careers.sig.com) — connecteur à écrire |
| Hudson River Trading | greenhouse (API vérifiée) | 8 | 45 | 8 | 100 % | 1 | ats:greenhouse:wehrtyou : 87 annonce(s) listée(s) ; www.hudsonrivertrading.com : défi anti-robot (HTTP 403) |
| Jump Trading | greenhouse (API vérifiée, empreinte sur la page) | 44 | 103 | 44 | 100 % | 2 | ats:greenhouse:jumpcrypto : 4 annonce(s) listée(s) ; ats:greenhouse:jumptrading : 105 annonce(s) listée(s) |
| DRW | greenhouse (API vérifiée) | 16 | 106 | 16 | 100 % | 24 | ats:greenhouse:drweng : 174 annonce(s) listée(s) |
| Two Sigma | avature (empreinte sur la page) | n/d | 0 | 0 | — | 3 | NON COUVERT — Avature (careers.twosigma.com), liste en HTML — connecteur à écrire |
| D. E. Shaw | site maison (aucune empreinte) | n/d | 0 | 0 | — | 3 | NON COUVERT — site maison, aucune empreinte de plateforme sur la page ; non sondé plus loin |
| Point72 | greenhouse (API vérifiée, empreinte sur la page) | 22 | 99 | 22 | 100 % | 27 | ats:greenhouse:point72 : 221 annonce(s) listée(s) |
| Balyasny | salesforce (empreinte sur la page) | n/d | 0 | 0 | — | 6 | NON COUVERT — portail Salesforce (my.site.com), pas d'API publique |
| Squarepoint | greenhouse (API vérifiée) | 9 | 31 | 9 | 100 % | 0 | ats:greenhouse:squarepointcapital : 93 annonce(s) listée(s) |
| Qube | greenhouse (API vérifiée) | 13 | 113 | 13 | 100 % | 14 | ats:greenhouse:quberesearchandtechnologies : 193 annonce(s) listée(s) ; www.qube-rt.com : robots.txt interdit /careers/ |
| G-Research | site maison (aucune empreinte) | n/d | 0 | 0 | — | 9 | NON COUVERT — site maison, aucune empreinte de plateforme sur la page ; non sondé plus loin |
| XTX Markets | greenhouse (API vérifiée, empreinte sur la page) | 0 | 1 | 0 | 100 % | 2 | ats:greenhouse:xtxmarketstechnologies : 7 annonce(s) listée(s) |
| Flow Traders | greenhouse (API vérifiée, empreinte sur la page) | 7 | 30 | 7 | 100 % | 6 | ats:greenhouse:flowtraders : 47 annonce(s) listée(s) |
| Da Vinci | greenhouse (API vérifiée) | 6 | 8 | 6 | 100 % | 3 | ats:greenhouse:davinciderivatives : 16 annonce(s) listée(s) |
| Maven Securities | greenhouse (API vérifiée) | 10 | 17 | 10 | 100 % | 3 | ats:greenhouse:mavensecuritiesholdingltd : 43 annonce(s) listée(s) |
| Tower Research | greenhouse (API vérifiée, empreinte sur la page) | 16 | 62 | 16 | 100 % | 21 | ats:greenhouse:towerresearchcapital : 94 annonce(s) listée(s) |
| Virtu | greenhouse (API vérifiée, empreinte sur la page) | 15 | 35 | 15 | 100 % | 5 | ats:greenhouse:virtu : 47 annonce(s) listée(s) |
| Google | site maison (aucune empreinte) | n/d | 7 | 0 | — | 157 | NON COUVERT — site maison, aucune empreinte de plateforme sur la page ; pas d'API publique connue |
| Meta | site maison (aucune empreinte) | n/d | 1 | 0 | — | 42 | NON COUVERT — site maison, pas d'API publique connue ; non sondé plus loin |
| Apple | site maison (aucune empreinte) | n/d | 0 | 0 | — | 42 | NON COUVERT — site maison, pas d'API publique connue ; non sondé plus loin |
| Microsoft | eightfold (API vérifiée, empreinte sur la page) | 76 | 76 | 68 | 89 % | 61 | ats:eightfold:apply.careers.microsoft.com : 180 annonce(s) listée(s) |
| Amazon | site maison (aucune empreinte) | n/d | 1 | 0 | — | 223 | NON COUVERT — site maison avec JSON public (amazon.jobs/search.json) — connecteur à écrire |
| NVIDIA | workday (API vérifiée) | 215 | 194 | 193 | 90 % | 153 | ats:workday:nvidia/NVIDIAExternalCareerSite : 215 annonce(s) listée(s) |
| Goldman Sachs | non établie (page non lue) | n/d | 0 | 0 | — | 56 | NON COUVERT — site maison (higher.gs.com) dont le robots.txt interdit les résultats ; higher.gs.com : robots.txt interdit /roles |
| JPMorgan | oracle (API vérifiée, empreinte sur la page) | 175 | 185 | 175 | 100 % | 116 | ats:oracle:jpmc/CX_1001 : 410 annonce(s) listée(s) |
| Morgan Stanley | eightfold (API vérifiée) | 5 | 6 | 5 | 100 % | 15 | ats:eightfold:morganstanley.eightfold.ai : 275 annonce(s) listée(s) ; www.morganstanley.com : robots.txt illisible, collecte suspendue |
| Jefferies | tal.net (empreinte sur la page) | n/d | 0 | 0 | — | 3 | NON COUVERT — tal.net (jefferies.tal.net) derrière un défi anti-robot |
| BNP Paribas | non établie (page non lue) | n/d | 0 | 0 | — | 39 | NON COUVERT — pare-feu applicatif : 403 pour tout robot déclaré ; page carrière : HTTP 403 |
| Société Générale | taleo (empreinte sur la page) | n/d | 0 | 0 | — | 43 | NON COUVERT — site maison au-dessus de Taleo (socgen.taleo.net) — pas de connecteur Taleo |
| Natixis | site maison (aucune empreinte) | n/d | 0 | 0 | — | 19 | NON COUVERT — application JavaScript du groupe BPCE (page vide sans navigateur) ; non sondé plus loin |
| UBS | site maison (aucune empreinte) | n/d | 0 | 0 | — | 50 | NON COUVERT — jobs.ubs.com répond 500 à l'adresse essayée ; plateforme non établie |
