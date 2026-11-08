# Éligibilité dure, offres mortes et courrier — 8 novembre 2026

## Résultat par cas

| Cas | Constat production en lecture seule | Après ce chantier |
|---|---|---|
| AMD Dublin | texte complet ; pays IE et début janvier déjà extraits, mais absents des `signals` v4 | pays et début imposé deviennent des conditions citées ; contradiction profil → non éligible |
| TD Dublin | janvier–juillet et obligation de disponibilité présents ; une copie déjà extraite | début comparé à `profile.earliest_start` (champ déjà dans Bienvenue et Réglages) |
| Iliad | texte complet, « dernière année … de master », jamais extrait | règle textuelle citée + schéma `study_stage=final_master` |
| TWO WAY | texte Indeed complet : « 6 to 12-month internship », aucune alternance/professionnalisation | aucune exclusion inventée ; une vraie citation d'alternance est désormais reconnue et ferme génériquement |
| CFM | reprise LinkedIn sans texte ni copie directe | reste à vérifier : aucune phrase ne prouve la dernière année de master |
| Amazon RIVR | reprise Indeed ouverte ; absente d'Amazon Jobs | Amazon est désormais un board complet : l'absence titre+lieu après recherche publique fraîche l'expire |
| BlockTech | reprise Indeed encore ouverte ; board Ashby direct présent mais pas ce poste Amsterdam | la règle #135 est confirmée ; elle conclut seulement avec le fichier du scan courant |
| Thales | hôte de recrutement non écrit ; `email.apple.com` déjà officiel Apple mais jamais ATS | `jobalerts.thalesgroup.com` est une plateforme exacte, fixture anonymisée ; Apple inchangé |

## Cause Booking et reprise

Booking avait `degree_country=NL`, mais #135 n'avait pas incrémenté la version des faits : le
rerank de 23:05 a conservé les `signals` v4 sans `eligibility`. La version passe à 5 et le barème
à rank-v9. `requirements.py --stale-schema` sélectionne uniquement les extractions auxquelles il
manque une clé du schéma courant ; lancer `--days 0 --kind all --stale-schema`, puis `rerank.py --all`.

Mesure du 08/11 : 14 929 anciennes extractions, environ 2 986 lots de cinq. Propriétaire : 0 $
marginal via `claude-cli` (abonnement) ; équivalent API Haiku 5.5 estimé à 4,46 $ (2,23 $ en
Message Batches), voie payante interdite pour le propriétaire.

## Vérification

Production : `SELECT` uniquement. Le 08/11, `offers_health.py check --dry-run` rend encore
`open` pour Amazon RIVR et BlockTech : le dernier listing local ne constitue pas un scan frais.
Après fusion, lancer d'abord `run.py --only boards`, puis vérifier ces deux identifiants à blanc.
Le test enregistré du board BlockTech complet rend bien `absent_from_employer_board`; la variante
partielle reste `unknown`. Tests ciblés réussis ; ruff réussi. Aucun appel LLM ni écriture distante.
