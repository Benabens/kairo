# Audit de couverture des sources — 2026-10-13 (apres-etape-d-repetition)

> **Projection, pas la prod.** Catalogue réel du 13/10 après-midi (export de la base en lecture seule : étapes A à C
> collectées, Google et Susquehanna comprises) + les annonces que les sept sources réservées de l'étape D ont listées à
> blanc le 13/10 (Société Générale, G-Research, D. E. Shaw : collecte complète de l'étape B ; Airbus, CEA, Stellantis,
> Framatome : listes complètes, cinq fiches lues par site). Ces sept sources sont réservées au propriétaire : aucun autre
> compte ne voit leurs offres. Les entreprises marquées « page carrière non lue » n'ont reçu aucune requête de cet audit.
> Rapport produit AVANT la relecture de l'étape D : il suppose Airbus collectée (715 offres étudiantes à la source, 713 au
> catalogue projeté), alors que sa ligne est livrée ÉTEINTE en attendant une décision — sans elle : 2 254 offres
> étudiantes retrouvées sur 2 270, 28 entreprises mesurées. Thales et Sopra Steria y sont « non lues » ; elles sont de
> nouveau sondées depuis. Les six boards de fournisseur ajoutés ensuite ne sont pas dans la liste de référence.
> Dernier état réel mesuré : `coverage-2026-10-13-apres.md` (794 sur 824, avant l'étape D).

Produit par `scraper/audit_coverage.py` (lecture seule ; méthode : docs/SOURCES.md).
« Offres étudiantes » = stages, alternances, programmes et premiers postes, d'après la source elle-même quand elle le dit, sinon d'après le titre.

29 entreprise(s) mesurée(s) sur 47 · 2967 offre(s) étudiante(s) retrouvée(s) au catalogue sur 2985 à la source · 376 requête(s) envoyée(s).

| Entreprise | Plateforme | Offres étudiantes à la source | En base (hors LinkedIn / Indeed) | dont étudiantes retrouvées | Couverture | LinkedIn / Indeed | Note |
|---|---|---:|---:|---:|---:|---:|---|
| Millennium | eightfold (API vérifiée, empreinte sur la page) | 45 | 134 | 45 | 100 % | 54 | ats:eightfold:campusjobs.mlp.com : 45 annonce(s) listée(s) ; ats:eightfold:mlp.eightfold.ai : 221 annonce(s) listée(s) |
| Jane Street | janestreet (API vérifiée, empreinte sur la page) | 70 | 137 | 70 | 100 % | 0 | ats:janestreet:open-roles : 229 annonce(s) listée(s) |
| Optiver | greenhouse (API vérifiée) | 35 | 130 | 35 | 100 % | 5 | ats:greenhouse:optiverus : 160 annonce(s) listée(s) |
| Citadel | non établie (page non lue) | n/d | 0 | 0 | — | 5 | NON COUVERT — défi anti-robot (403) pour un robot déclaré : non contourné ; page carrière non lue (site fermé aux robots) |
| Citadel Securities | non établie (page non lue) | n/d | 0 | 0 | — | 7 | NON COUVERT — défi anti-robot (403) pour un robot déclaré : non contourné ; page carrière non lue (site fermé aux robots) |
| IMC | greenhouse (API vérifiée) | 37 | 135 | 37 | 100 % | 14 | ats:greenhouse:imc : 175 annonce(s) listée(s) |
| Susquehanna (SIG) | jibe (API vérifiée, empreinte sur la page) | 105 | 105 | 105 | 100 % | 53 | ats:jibe:careers.sig.com : 105 annonce(s) listée(s) ; aussi vu sur la page : icims |
| Hudson River Trading | greenhouse (API vérifiée) | 8 | 45 | 8 | 100 % | 1 | ats:greenhouse:wehrtyou : 90 annonce(s) listée(s) ; www.hudsonrivertrading.com : défi anti-robot (HTTP 403) |
| Jump Trading | greenhouse (API vérifiée, empreinte sur la page) | 44 | 103 | 44 | 100 % | 2 | ats:greenhouse:jumpcrypto : 4 annonce(s) listée(s) ; ats:greenhouse:jumptrading : 105 annonce(s) listée(s) |
| DRW | greenhouse (API vérifiée) | 16 | 107 | 16 | 100 % | 24 | ats:greenhouse:drweng : 171 annonce(s) listée(s) |
| Two Sigma | non établie (page non lue) | n/d | 0 | 0 | — | 3 | NON COUVERT — éteinte (décision de Ben du 13/10/2026) : ses conditions interdisent tout accès automatisé sans accord écrit — connecteur gardé, on n'y touche plus ; page carrière non lue (site fermé aux robots) |
| D. E. Shaw | deshaw (API vérifiée, empreinte sur la page) | 13 | 23 | 13 | 100 % | 3 | ats:deshaw:deshaw.com : 100 annonce(s) listée(s) — réservée au propriétaire |
| Point72 | greenhouse (API vérifiée, empreinte sur la page) | 22 | 103 | 22 | 100 % | 27 | ats:greenhouse:point72 : 221 annonce(s) listée(s) |
| Balyasny | salesforce (empreinte sur la page) | n/d | 0 | 0 | — | 6 | NON COUVERT — portail Salesforce (Aura) : annonces servies par le protocole interne du framework, lié à des jetons de version — pas d'adresse publique stable |
| Squarepoint | greenhouse (API vérifiée) | 9 | 31 | 9 | 100 % | 0 | ats:greenhouse:squarepointcapital : 93 annonce(s) listée(s) |
| Qube | greenhouse (API vérifiée) | 13 | 117 | 13 | 100 % | 14 | ats:greenhouse:quberesearchandtechnologies : 196 annonce(s) listée(s) ; www.qube-rt.com : robots.txt interdit /careers/ |
| G-Research | gresearch (API vérifiée, empreinte sur la page) | 8 | 45 | 8 | 100 % | 9 | ats:gresearch:gresearch.com : 67 annonce(s) listée(s) — réservée au propriétaire |
| XTX Markets | greenhouse (API vérifiée, empreinte sur la page) | 0 | 1 | 0 | 100 % | 2 | ats:greenhouse:xtxmarketstechnologies : 7 annonce(s) listée(s) |
| Flow Traders | greenhouse (API vérifiée, empreinte sur la page) | 8 | 30 | 7 | 88 % | 6 | ats:greenhouse:flowtraders : 47 annonce(s) listée(s) |
| Da Vinci | greenhouse (API vérifiée) | 6 | 8 | 6 | 100 % | 3 | ats:greenhouse:davinciderivatives : 16 annonce(s) listée(s) |
| Maven Securities | greenhouse (API vérifiée) | 9 | 17 | 9 | 100 % | 3 | ats:greenhouse:mavensecuritiesholdingltd : 41 annonce(s) listée(s) |
| Tower Research | greenhouse (API vérifiée, empreinte sur la page) | 16 | 62 | 16 | 100 % | 21 | ats:greenhouse:towerresearchcapital : 94 annonce(s) listée(s) |
| Virtu | greenhouse (API vérifiée, empreinte sur la page) | 15 | 35 | 15 | 100 % | 5 | ats:greenhouse:virtu : 47 annonce(s) listée(s) |
| Google | google (API vérifiée, empreinte sur la page) | 20 | 27 | 20 | 100 % | 160 | COUVERTURE PARTIELLE — le robots.txt de Google interdit les pages suivantes des résultats : seuls les 20 stages les plus récents sont lus à chaque passage (76 ouverts le 12/10/2026) ; ats:google:google.com/careers : 20 annonce(s) listée(s) |
| Meta | non établie (page non lue) | n/d | 1 | 0 | — | 42 | NON COUVERT — les Conditions de service de Meta interdisent de collecter des données sur ses produits par des moyens automatisés sans autorisation préalable : aucun connecteur ; page carrière non lue (site fermé aux robots) |
| Apple | non établie (page non lue) | n/d | 0 | 0 | — | 43 | NON COUVERT — éteinte (décision de Ben du 13/10/2026) : ses conditions interdisent tout accès automatisé au site — connecteur gardé, on n'y touche plus ; page carrière non lue (site fermé aux robots) |
| Microsoft | eightfold (API vérifiée, empreinte sur la page) | 74 | 87 | 74 | 100 % | 61 | ats:eightfold:apply.careers.microsoft.com : 176 annonce(s) listée(s) |
| Amazon | non établie (page non lue) | n/d | 1 | 0 | — | 224 | NON COUVERT — éteinte : les Conditions of Use d'Amazon interdisent « any use of data mining, robots, or similar data gathering and extraction tools » — connecteur gardé ; page carrière non lue (site fermé aux robots) |
| NVIDIA | workday (API vérifiée) | 223 | 225 | 223 | 100 % | 161 | ats:workday:nvidia/NVIDIAExternalCareerSite : 223 annonce(s) listée(s) |
| Goldman Sachs | non établie (page non lue) | n/d | 0 | 0 | — | 56 | NON COUVERT — site maison (higher.gs.com) dont le robots.txt interdit les résultats ; higher.gs.com : robots.txt interdit /roles |
| JPMorgan | oracle (API vérifiée, empreinte sur la page) | 173 | 185 | 173 | 100 % | 116 | ats:oracle:jpmc/CX_1001 : 410 annonce(s) listée(s) |
| Morgan Stanley | eightfold (API vérifiée) | 5 | 6 | 5 | 100 % | 15 | COUVERTURE PARTIELLE — le site campus (tal.net, 111 annonces lues le 12/10/2026) sert un défi anti-robot depuis le 13/10 : sorti de la collecte, seul le site Eightfold (postes confirmés) est lu ; ats:eightfold:morganstanley.eightfold.ai : 273 annonce(s) listée(s) ; www.morganstanley.com : robots.txt illisible, collecte suspendue |
| Jefferies | non établie (page non lue) | n/d | 0 | 0 | — | 3 | NON COUVERT — tal.net (jefferies.tal.net) : défi anti-robot « Quick Check Needed » avant la liste ; page carrière non lue (site fermé aux robots) |
| BNP Paribas | non établie (page non lue) | n/d | 0 | 0 | — | 39 | NON COUVERT — pare-feu applicatif : « Access Denied » (403) pour un robot déclaré ; page carrière non lue (site fermé aux robots) |
| Société Générale | socgen (API vérifiée, empreinte sur la page) | 204 | 327 | 189 | 93 % | 43 | COUVERTURE PARTIELLE — le sitemap ne donne pas le contrat : une offre étudiante dont le nom de page ne le dit pas n'est pas vue (193 vues sur 257 comptées par le site le 12/10/2026) ; ats:socgen:careers.societegenerale.com : 1045 annonce(s) listée(s) — réservée au propriétaire ; aussi vu sur la page : taleo |
| Natixis | site maison (aucune empreinte) | n/d | 0 | 0 | — | 21 | NON COUVERT — application du groupe BPCE dont le robots.txt interdit les pages d'offres (/emploi/, /emplois/, la recherche) |
| UBS | site maison (aucune empreinte) | n/d | 0 | 0 | — | 50 | NON COUVERT — BrassRing (jobs.ubs.com) : la recherche demande une session et un jeton anti-falsification, pas de sitemap des offres |
| Airbus | workday (API vérifiée, empreinte sur la page) | 715 | 713 | 713 | 100 % | 56 | ats:workday:ag/Airbus : 715 annonce(s) listée(s) — réservée au propriétaire |
| CEA | talentsoft (API vérifiée, empreinte sur la page) | 397 | 397 | 397 | 100 % | 31 | ats:talentsoft:www.emploi.cea.fr : 397 annonce(s) listée(s) — réservée au propriétaire |
| Stellantis | talentsoft (API vérifiée, empreinte sur la page) | 448 | 448 | 448 | 100 % | 17 | ats:talentsoft:jobs.groupe-psa.com : 448 annonce(s) listée(s) — réservée au propriétaire |
| Framatome | talentsoft (API vérifiée, empreinte sur la page) | 247 | 247 | 247 | 100 % | 4 | ats:talentsoft:framatome-career.talent-soft.com : 247 annonce(s) listée(s) — réservée au propriétaire |
| MBDA | non établie (page non lue) | n/d | 0 | 0 | — | 40 | NON COUVERT — mbda-systems.com sert un défi anti-robot (403) ; chez Workday, son robots.txt n'autorise que le board britannique (MBDA-UK), pas de board français ; page carrière non lue (site fermé aux robots) |
| Dassault Systèmes | non établie (page non lue) | n/d | 0 | 0 | — | 62 | NON COUVERT — ses conditions interdisent « the use of robots, data mining or any other similar data collection and/or extraction tool » ; page carrière non lue (site fermé aux robots) |
| EDF | non établie (page non lue) | n/d | 0 | 0 | — | 7 | NON COUVERT — ses conditions interdisent toute extraction de ses bases de données ; le site répond 403 à un robot déclaré ; page carrière non lue (site fermé aux robots) |
| Safran | non établie (page non lue) | n/d | 0 | 0 | — | 29 | NON COUVERT — défi anti-robot (403) pour un robot déclaré ; page carrière non lue (site fermé aux robots) |
| Thales | non établie (page non lue) | n/d | 0 | 0 | — | 61 | NON COUVERT — le robots.txt de son site Workday interdit /Careers/ ; son site carrière (Phenom) est lisible par sitemap et pages d'offre, connecteur non écrit ; page carrière non lue (site fermé aux robots) |
| Sopra Steria | non établie (page non lue) | n/d | 0 | 0 | — | 36 | NON COUVERT — site carrière Attrax, reprise du contenu interdite (réservable au propriétaire) ; connecteur non écrit ; page carrière non lue (site fermé aux robots) |
