# Landing Kairo — contenu (source de vérité)

Gelé le 26/09/2026 à partir des notes de projet de Ben. Aucune maquette n'invente de texte,
de chiffre, de logo ni de témoignage en dehors de ce fichier. Tout texte marqué
**[provisoire]** sera réécrit par Ben (phase copy) : l'afficher tel quel avec
`data-copy="<clé>"` pour qu'il le retrouve.

## Ce qu'est Kairo (faits)

- CRM personnel de recherche d'opportunités, pour un étudiant (Ben, EPFL).
- Un scraper relit **chaque nuit** les job boards de firmes quant, tech et finance
  (Greenhouse, Lever, Workday…), plus bourses, hackathons, programmes.
- Chaque offre reçoit un **score 0-100** (règles + LLM) **avec sa justification écrite**.
- Paliers de score (A = le haut du panier). Offres écartées : jamais supprimées, visibles
  sous « Écartées » avec la raison.
- Le tri : like → Wishlist, ignorer ; puis suivi des candidatures en kanban.
- Keyboard-first (⌘K), UI façon Linear.
- Nom : **Kairos**, en grec, le moment opportun. Emblème : la stèle-comète (le « i » :
  un disque au-dessus de deux barres). Métaphore de l'app : l'horizon (« l'horizon est
  dégagé », « passés sous l'horizon »).

## Chiffres (snapshot du corpus réel, 17/09/2026)

4 439 offres relues · 1 861 stages · 175 du cycle 2027 · 44 en palier A · 22 firmes.
→ Si le repo permet de les recompter en lecture seule (outputs du scraper, base), le
faire et dater. Sinon afficher ceux-ci avec « au 17 sept. 2026 ».
**Jamais** de stat de vanité (utilisateurs, uptime, « trusted by »).

## Positionnement

Huntr, Teal, Simplify, Careerflow, Jobscan, Otta… vendent tous « organise tes
candidatures ». Kairo vend l'inverse : **arrête d'en regarder 4 439, en voilà 44.**
La place libre est celle du **tri**, pas du rangement.

## Copy [provisoire]

- pill : dernier run · ce matin 06:04
- H1 : 4 439 offres. 44 pour toi.
- sub : Kairo relit chaque nuit les job boards de 22 firmes quant, tech et finance, score
  chaque offre contre ton profil, et jette le reste avant ton réveil.
- CTA 1 : Rejoindre la waitlist · CTA 2 : Comment le score marche
- H2 : Le produit, c'est ce qu'il jette.

## Traduction Resend → Kairo (sections sous le hero)

| Resend | Kairo |
|---|---|
| bloc de code | **log de scrape** : `06:00:02 greenhouse/janestreet → 34` (lignes réalistes, firmes de la liste des sources du repo) |
| journal de livraison + chips Delivered/Bounced | **décisions de la nuit** : chips *Gardé 94* / *Écarté* + la raison écrite |
| mur de logos clients | **mur de sources** : les firmes relues chaque nuit, en texte (pas de logos) — on n'a pas de clients, on a des sources |

Liste des firmes et exemples de lignes : à prendre dans le repo (config du scraper,
`scraper/`), pas inventés.

## Waitlist

Formulaire email simple. En maquette : non branché, état de succès simulé côté client,
sans prétendre à un nombre d'inscrits.
