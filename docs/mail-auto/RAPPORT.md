# Courrier — application sûre, Gmail expiré et rapprochements (07/11/2026)

## Résultat

- Gmail expiré : bandeau global, refermable pour la journée, ligne Aujourd'hui, lien Courrier ;
  Resend une fois par incident (migration 203), puis reprise automatique depuis le curseur.
- Lecture sûre : les plateformes existantes restent fermées et extensibles ; ajout strict des
  hôtes dédiés Amazon Jobs / Meta Recruiting. Citation, authentification, employeur prouvé,
  firme et poste uniques restent obligatoires ; tout effet reste annulable.
- Rattachement : l'identifiant d'annonce cité prime et doit apparaître dans l'URL officielle ;
  le titre cité départage ensuite ; le sélecteur affiche lieu et date de candidature.

## Essai à blanc prod (lecture seule, 07/11)

La boîte Gmail du compte de test n'était plus connectée : aucun message frais n'a pu être relu.
Le rejeu des décisions existantes, sans écriture, part de **66** en attente (état actuel, et non
les 56 du brief) : **5 seraient appliqués**, **25 notés**, **36 resteraient en réessai** et
**0 attendrait silencieusement la personne**. Raisons restantes : ambigu 15, autre poste 9,
lecture 8, carte close 2, domaine 1, pas envoyée 1. Le plan local n'a pas été appliqué.

Cas demandés : Amazon ID `10571716` choisit Berlin plutôt que Dublin (test rouge/vert) ; Mirakl
garde « Software Engineer Intern - Ads » plutôt que « AI research intern » (test rouge/vert) ;
GSA passe d'abord par les alias explicites et les cartes existantes (règle déjà portée par 200,
pas de ligne GSA dans le rejeu actuel) ; Cloudflare reste ambigu si deux cartes subsistent, mais
le choix affiche désormais lieu + date. BlockTech est encore `reading` dans les données gardées :
sans boîte connectée, son corps ne peut pas être relu et aucune sûreté n'est inventée.

## Validation

Migration 001→203 répétée sur Postgres local isolé (port 55491). Tests ciblés mail : 100 verts ;
app : 1 318 tests verts (1 ignoré), TypeScript vert, ESLint sans erreur (un avertissement
préexistant), build Next vert. Deux captures 1440/390 ont vérifié le responsive du serveur mais
ont abouti à Connexion faute de session locale : le bandeau authentifié reste à contrôler dans
la preview de PR. La première suite scraper avec la base locale a été invalidée par un reset
concurrent (3 173 verts avant interruption) ; la relance propre est verte : 2 526 tests et
401 sous-tests réussis, 944 ignorés.
Migration 203 additive, non appliquée ; retour `supabase/rollback/203_mail_gmail_incident_down.sql`.
