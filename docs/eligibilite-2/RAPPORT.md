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
à rank-v9. Les anciennes extractions doivent être rejouées car `requirements_checked_at` ne
versionne pas le schéma : `requirements.py --days 0 --kind all --recheck`, puis `rerank.py --all`.

Mesure du 07/11 : 15 611 annonces avec texte, environ 3 123 lots de cinq. Propriétaire : 0 $
marginal via `claude-cli` (abonnement) ; équivalent API Haiku 5.5 estimé à 4,67 $ (2,33 $ en
Message Batches), voie payante interdite pour le propriétaire.

## Vérification

Production : `SELECT` uniquement. Le 08/11, `offers_health.py check --dry-run` rend encore
`open` pour Amazon RIVR et BlockTech : le dernier listing local ne constitue pas un scan frais.
Après fusion, lancer d'abord `run.py --only boards`, puis vérifier ces deux identifiants à blanc.
Tests ciblés : 193 réussis ; ruff réussi. Aucun appel LLM ni écriture distante.
