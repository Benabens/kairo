# Historique par entreprise — « Déjà postulé chez cette boîte ? » (20/10/2026)

Idée de Ben (16 et 20/10), pour tous les comptes : sur chaque offre, ce que le compte a déjà envoyé dans l'entreprise, jusqu'où c'est allé, où ça a bloqué, et quand il peut retenter. **Aucun effet sur la note ni le classement** : rien de ce chantier n'est lu par le scraper ni par `scoring/`. Vocabulaire : `CONTEXT.md` (entreprise, candidature en cours, étape atteinte, blocage, délai de recandidature, règle de saison, Repostuler).

## Ce qui change

- **La marque** (Inbox, Aujourd'hui › Meilleures offres, fiche) : « Candidature en cours », « 2 candidatures en cours », « Déjà postulé · refus en mars », « Refus en mars · repostuler dans 2 mois », « Refus en mars · tu peux repostuler », « Refus en mars · une candidature par saison », « Déjà postulé · sans nouvelles », « Offre reçue en juin ». Elle parle des AUTRES candidatures de l'entreprise (jamais de celle de l'offre elle-même) et seulement de celles parties chez l'employeur. Au survol : le détail. Un clic ouvre la fiche sur l'historique. Sur téléphone, elle passe sur sa propre ligne au lieu d'être rognée.
- **La fiche** : sous l'entreprise, la marque déroule « Tes candidatures chez X » — chaque candidature, son état (« Refus après le test en ligne », « En cours · entretien technique »), ses dates, la raison notée sur l'étape « Refus », les notes ; puis « en process » (126) s'il est noté, le plafond de candidatures de ses annonces (111), quand repostuler, le délai et d'où il vient (phrase de l'annonce citée), et « Noter un délai » (0 à 36 mois, 0 = aucun délai ; le sien passe devant celui des annonces).
- **Aujourd'hui › Repostuler** : les offres ouvertes, notées 70 ou plus pour le compte, des entreprises où il a été refusé, sans candidature en cours, dont le délai CONNU est écoulé. Absente quand il n'y a rien.
- **File « À envoyer »** : trop tôt pour repostuler = hors du lot, « Hors file · repostuler chez Figma possible le 30 déc. : confirme depuis la fiche » ; double candidature = dite sur la ligne (« candidature en cours chez Pinterest »), elle part quand même.
- **Copilote** : avant de préparer une candidature trop tôt (ou malgré une règle de saison alors qu'une candidature est déjà partie), la fiche pose la question — « Trop tôt pour repostuler chez Figma ? Son annonce dit : « … » Ta dernière candidature : refus le 1 oct. Repostuler possible à partir du 30 déc. Préparer quand même ? ». Le serveur tient la même règle : 409 `reapply_too_early` sans `confirm_reapply: true`. Jamais un blocage.
- **Le délai lu dans l'annonce** (`scraper/reapply_delays.py`, sur le modèle d'`apply_limits.py`) : par des règles, avec la phrase mot pour mot ; branché sur l'ingestion et `add_postings.py`.

Le code central est pur et partagé : `app/src/lib/company-history.ts` (fiche, listes, file, serveur du copilote). Le panneau (`components/history/company-history.tsx`) ne dépend que d'un historique : réutilisable tel quel par une page Entreprises.

## Migrations (écrites et testées sur Postgres local, AUCUNE appliquée)

| | Contenu | Sans elle |
|---|---|---|
| **150** `company_reapply` | délai noté par la personne (RLS `(select auth.uid())`), `company_reapply_set/list`, `company_alias_groups` (noms réunis par les alias explicites du Réseau) | historique calculé quand même, noms réunis par égalité seulement, « Noter un délai » répond « indisponible » |
| **151** `opportunity.reapply_wait / reapply_quote` | délai de l'annonce (durée ISO 8601) ou règle de saison (phrase seule) ; garde : écrit par le service seul, citation présente dans la description, tombe si le texte change | aucun délai d'annonce connu |
| **152** `company_key` + index + `company_open_offers` | liste Repostuler (clé d'entreprise indexée : 2,3 s de parcours du catalogue sans l'index, mesuré en prod) | pas de carte Repostuler |

Ordre : 150, 151, 152 (indépendantes). **Après la 151** : `cd scraper && uv run python reapply_delays.py --backfill` (essai), puis `--backfill --apply`. Retours arrière : `supabase/rollback/15{0,1,2}_*_down.sql`.

## Mesures

- Lecture des délais sur le catalogue de prod (lecture seule, 20/10) : **112 annonces lues sur 114** candidates, 11 entreprises — IMC 33 (règle de saison), Figma 30 (90 jours après un refus), Optiver 24 (8 mois après un test ou un entretien) + 12 (saison), Maven 6, Deutsche Bank 3, Nomura 2, Anthropic 1, Deloitte 1 (saison). Les 2 non lues le sont à raison (AstraZeneca : « one application per candidate based on the role's criteria » ; P&G : « reapplying processes »).
- Tests : 33 lectures d'annonces (pytest), 18 tests SQL à deux comptes (150-152), 16 tests du module d'historique, 2 de la file, 3 routes du copilote, 1 du client ; suite de l'app 800+ verte.
- CI GitHub NON LANCÉE sur la PR #65 (« recent account payments have failed or your spending limit needs to be increased » : facturation du compte GitHub, comme pour #64). Les trois jobs de `ci.yml` rejoués en local sur la branche rebasée (base jetable 001→152, PostgREST 16.4) : App (847 tests dont inbox-view SQL, tsc, eslint, build), Scraper (ruff, pytest complet, répétition de la transition « plusieurs comptes »), Bout en bout à deux comptes (46 + 21 tests) — tous verts.
- Rendu vérifié en 1440 et 390, thèmes sombre et clair (mode démo) : aucun défilement horizontal ; contraste du ton « trop tôt » en thème clair ≈ 4,7:1 ; marque ≥ 11 px ; Entrée sur la marque ouvre la fiche sur l'historique.

## Décisions prises par défaut (à confirmer par Ben)

1. **Le délai se compte depuis la dernière trace** de la dernière candidature TERMINÉE (le refus, s'il est daté). Le plus prudent : Optiver compte depuis le test ou l'entretien, Figma depuis le refus ; compter depuis l'envoi dirait « tu peux » trop tôt. Une candidature encore en cours ne fait partir aucun délai : c'est une double candidature, dite, jamais retenue (relecture du 20/10).
2. **Le délai d'une annonce vaut pour toute l'entreprise**, même quand la phrase dit « for this position » : la question cite la phrase, la personne juge.
3. **Règle de saison** (« one application per role each year ») : pas de date (année civile ou douze mois ? on ne devine pas) ; le copilote demande dès qu'une candidature de l'entreprise est terminée ; jamais dans Repostuler.
4. **Sans délai connu, pas de Repostuler** : une entreprise qui t'a refusé avant-hier n'est pas une invitation. « Noter un délai » (même 0) l'y fait entrer.
5. **Repostuler** : note ≥ 70 (seuil par défaut de l'Inbox), échéance non passée, espace courant.
6. **Double candidature** : dite (marque, file), jamais retenue ; le copilote ne demande rien pour elle seule (Millennium en accepte deux, Pinterest douze).
7. **Une carte passée en « Refus » sans étape datée** : la date est son dernier contact (posé quand la carte change de colonne), jamais sa dernière modification (une note écrite en octobre ne déplace pas un refus de mars). Sans aucune date : « Déjà postulé · refus », sans délai calculé.
8. **« Préparer le dossier »** (fiche) ne pose pas la question, comme pour « en process » (126) : seul le copilote la pose. À aligner si tu veux.
9. **La file retient** une candidature trop tôt hors du lot (comme « en process ») : elle se confirme depuis la fiche, où la marque ouvre l'historique.

## Ce que Ben doit tester (après application des migrations et déploiement)

1. Inbox : une offre d'une entreprise où une candidature est partie (Pinterest, Databricks, Optiver chez toi) montre « Candidature en cours » ; clic → fiche ouverte sur l'historique.
2. Fiche d'une offre Optiver ou Figma : le délai de l'annonce apparaît, cité ; « Noter un délai » → 6 mois → la marque change partout.
3. Passer une candidature en « Refus » (avec une note sur l'étape) → la marque des autres offres de l'entreprise dit « Déjà postulé · refus en octobre », la raison est dans le panneau.
4. Copilote sur une offre de cette entreprise avec un délai noté : la question, « Préparer quand même » ouvre le copilote, « Annuler » ne crée rien.
5. File « À envoyer » : une offre trop tôt passe « Hors file », une double candidature est signalée et part.
6. Lier une entreprise à une organisation du Réseau (« Ton réseau ici ») : ses candidatures sous l'autre nom rejoignent l'historique.
