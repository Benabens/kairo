# Réseau › Chemins — qui peut t'ouvrir une porte dans une entreprise

Référence de la fonction « Chemins vers une entreprise » (brief de Ben du 20/10/2026). Vocabulaire :
`CONTEXT.md` (toi, ton parcours, lien, preuve, contact direct, carnet, chemin, affinité, à confirmer).
Le reste du Réseau : `docs/RESEAU.md`.

## Ce que c'est
- **`/reseau/chemins`** (onglet « Chemins » de l'en-tête du Réseau, ⌘K « Chercher un chemin vers une
  entreprise ») : une entreprise → les **chemins** vers quelqu'un qui y est lié, du plus court au plus chaud,
  chacun dit en une phrase (« Léa Abensur (sœur) → Sabrina M. (ami·e) → travaille chez QRT ») avec ses
  preuves ; **À confirmer** (le carnet contredit une fiche) ; **Sans chemin** (liés à l'entreprise, aucun lien
  prouvé avec toi), triés par ce qu'ils partagent avec ton parcours, chacun avec « Écrire à … » (un premier
  message, vouvoyé, qui dit ce que vous partagez : « écrire à quelqu'un de l'EPFL »).
- **Fiche d'offre** : « Trouver un contact » — visible à côté de l'action principale quand la candidature est en
  entretien (OA, appel, entretien technique, final), dans « Plus » sinon. Ouvre la page avec
  `?entreprise=<nom>&offre=<id>` : le brouillon reprend l'intitulé et l'étape. Aussi sur la fiche d'un entretien
  (page Entretiens).
- **Brouillon** : « Écrire à … » (1er degré) ou « Demander à … » (au-delà : on écrit à la personne que tu
  connais, pour qu'elle fasse le lien). Tu / vous (défaut : vous pour un lien faible sans mot de toi), copier,
  ouvrir le profil LinkedIn, e-mail. **Kairo n'envoie rien.**
- **Ton parcours** (colonne de droite) : tes écoles, employeurs, clubs, groupes dont tu fais partie, villes **où
  tu vis**. Repris d'un clic du profil candidat (comptes publics ; celui du propriétaire vit sur son Mac). Une
  organisation tapée se retrouve par ses alias (« EPFL » trouve « École polytechnique fédérale de Lausanne »
  si l'alias existe). **D'où tu viens** (« Strasbourg », « ma communauté ») : un groupe que tu crées et dont tu
  fais partie — Kairo ne connaît pas l'origine d'un contact, seulement son lieu (où il est).
- **Ton carnet** : import de tes exports, résumé par source, effacement d'un carnet entier.
- **Fiche contact** : « Pour toi » (famille, ami·e proche, camarade de promo, collègue, connaissance, connu·e
  de nom seulement + tes mots) ; **Personnes liées** typées (ajouter, typer, retirer).

## Le graphe, et d'où vient chaque lien
| Lien | Où il vit | Preuve |
| --- | --- | --- |
| toi → contact | `person.tie_kind` / `tie_label` (145), sinon `met_*`, sinon `last_contact_at`, sinon le carnet reconnu | ta saisie · rencontre notée · échange noté · ton export |
| toi → personne du carnet | `reseau.carnet_entry` (147) | ton export (date de mise en relation LinkedIn) |
| contact → organisation | `person_organization` (+ `source_kind`, `source_ref`, 145) | note de la Capture (citation obligatoire) · ta saisie · import (lot obligatoire) |
| personne du carnet → entreprise | `carnet_entry.company_key` (posée par la base) | ton export |
| contact ↔ contact | `person_link` (+ `kind`, `source_kind`, `evidence`, 145) | ta saisie (· note, plus tard) |
| deux personnes passées par la même ENTREPRISE | calculé, si leurs dates ne disent pas le contraire | les deux appartenances (les deux preuves sont montrées) |
| toi → école, employeur, club, groupe, ville | `reseau.self_tie` (146) | ta saisie · ton profil (un clic) |
| contact → groupe | `person_group_member` (021) | ta saisie (groupe créé par toi) |

## Règles (dures)
- **Entreprise = clés exactes.** Son nom normalisé par la base (`reseau.organization_match_key`) et, si ce nom
  est l'alias d'une organisation du Réseau, tous les alias de cette organisation (`reseau_company_keys`, 148).
  Jamais de ressemblance : « Qube Research & Technologies » ne trouve « QRT » que si la personne les a liés
  (bouton « Lier » de la page quand rien ne correspond, ou « Lier à une organisation » de la fiche d'offre).
- **Direct sur preuve seulement.** Ta saisie > rencontre > échange > carnet ; « connu·e de nom seulement » posé
  par toi n'est jamais contredit par une preuve. Un contact sans preuve est « sans chemin ».
- **Rien de deviné.** Aucun lien entre deux personnes d'après un nom de famille, un lieu ou un indice ; aucune
  appartenance (communauté, origine, religion, orientation…) : seuls comptent les liens et groupes posés par la
  personne. Une entreprise commune ne relie deux personnes que si leurs dates n'interdisent pas qu'elles s'y
  soient croisées, et toujours comme lien faible ; une école, un club, un événement communs ne sont jamais un
  pont (des milliers d'anciens de l'EPFL ne se connaissent pas) : seulement une affinité avec ton parcours.
- **Le carnet ne remplace jamais une fiche.** Une personne du carnet reconnue (identité stricte, ci-dessous)
  complète une fiche sans poste actuel ; si la fiche dit autre chose, c'est « à confirmer » : aucun chemin tant
  que la personne n'a pas tranché ; « Garder la fiche » ne repropose plus cette entreprise, d'aucune source
  (`dismissed_company_keys`, une liste : chaque refus est gardé). « Ignorer » écarte une personne du carnet pour
  toujours (`dismissed`), même après un nouvel import et dans les autres sources qui portent le même profil, le
  même e-mail ou la même clé. Limite : une ligne Google / vCard sans e-mail est reconnue par nom + entreprise ;
  si l'entreprise change, c'est une nouvelle ligne (jamais rapprochée par le seul nom).
- **Rien n'est envoyé, rien ne part vers un modèle.** Recherche et brouillon sont des règles (`paths.ts`,
  `path-draft.ts`) ; le brouillon ne contient que ce que la recherche a prouvé (aucun chiffre, aucune date
  ajoutés), en formules non genrées. Vouvoiement par défaut quand la personne à qui tu écris n'est qu'un lien
  faible (carnet seul, simple connaissance) ou pour un premier message « Sans chemin ».

## Classement
1. **Degré** = nombre de personnes sur le chemin (« connaît quelqu'un chez » en compte une de plus) ; 3 au plus.
2. **Chaleur** = le lien le plus faible du chemin : fort (famille, ami·e proche, camarade ; Personnes liées
   famille / ami / camarade), moyen (collègue, rencontre, échange), faible (connaissance, carnet seul,
   organisation commune).
3. À chaleur égale : ce que tu as dit toi-même avant un import, puis le lien avec l'entreprise (y travaille,
   stage, y a travaillé, connaît quelqu'un, à préciser), puis les affinités, puis le dernier échange.
Une personne = un chemin (le meilleur) ; 25 chemins au plus.

## Données et code
- Migrations **145** (provenance, `tie_*`, `person_link` typé), **146** (`self_tie`), **147** (`carnet_entry`,
  `reseau_carnet_import`, `reseau_carnet_summary`, `reseau_carnet_at`, `reseau_carnet_keep_fiche`, règle
  `carnet_import`), **148**
  (`reseau_company_keys`, règle `chemins`). Additives, rejouables, RLS `owner_id = (select auth.uid())`,
  fonctions `security invoker` fermées à `anon`, déclencheurs qui refusent une organisation, un groupe ou un
  contact d'un autre compte. Retours arrière : `supabase/rollback/14[5-8]_*_down.sql`.
- Sans elles, l'app tourne : la page dit « indisponible » (148), sans carnet (147), sans parcours (146) ; la
  fiche contact cache « Pour toi » et garde les Personnes liées en lecture (145). Ordre : appliquer les quatre,
  puis déployer.
- Pur et testé : `app/src/lib/reseau/paths.ts` (graphe, recherche, phrases), `path-draft.ts` (brouillon),
  `carnet-import.ts` (lecture des exports, nettoyage serveur). Serveur : `paths-server.ts` (lectures sous la
  session, tolérantes), `paths-actions.ts` (actions). Écran : `components/reseau/chemins-page.tsx`,
  `chemins-aside.tsx`, `contact-ties.tsx`.
- Tests : `lib/__tests__/reseau-chemins*.test.mts`, `reseau-carnet.test.mts` ; SQL à deux comptes
  `scraper/tests/test_reseau_chemins_db.py` ; bout en bout par un vrai PostgREST
  `lib/__tests__/reseau-chemins-rest.test.mts` (`tests/pg/rest.sh`).

## Importer son carnet
- **LinkedIn** : Paramètres › Confidentialité des données › Obtenir une copie de vos données › cocher
  « Relations » (Connections) › Demander l'archive. Le fichier `Connections.csv` arrive par e-mail (souvent en
  moins d'une heure). Colonnes lues : First Name, Last Name, URL, Email Address (rare : seulement si la relation
  l'autorise), Company, Position, Connected On.
- **Google** : contacts.google.com › Exporter › « Google CSV » (ou vCard). **iPhone / Mac** : Contacts ›
  Exporter une vCard. Colonnes lues : nom, entreprise, poste, premier e-mail, profil LinkedIn s'il est en URL.
- Lu **dans le navigateur** ; rien d'autre ne part (ni téléphone, ni adresse, ni anniversaire, ni note, ni
  libellé). Envoi par lots de 1 000 (8 Mo et 30 000 lignes au plus par fichier) ; un import coupé se reprend en
  relançant le même fichier (même ligne mise à jour, rien en double).
- **Identité stricte** (par la base) : même profil LinkedIn, même e-mail, ou même nom ET même entreprise (alias
  explicites) — un seul candidat, sinon aucun rapprochement ; un rapprochement déjà posé n'est jamais remplacé.

## Données de tiers (RGPD)
- **Base légale** : celle du Réseau (politique de confidentialité, § 3) — intérêt légitime de la personne à
  tenir son carnet de contacts professionnels pour sa recherche ; pour un usage strictement personnel,
  exemption domestique. L'éditeur héberge pour le compte, sans usage propre.
- **Minimisation** : sept champs, aucun contenu libre ; rien vers un modèle d'IA ; journal = des nombres
  (`chemins.search`, `carnet.import`), jamais un nom, une entreprise ou un e-mail.
- **Information** : politique de confidentialité § 3 (carnet, « rien de deviné »), mise à jour le 20/10 —
  **à relire par Ben**.
- **Effacement** : un carnet entier par source (Réseau › Chemins, deux temps) ; tout avec le compte (cascade) ;
  la demande d'une personne importée passe par l'éditeur (§ 3, « Droits des personnes enregistrées »).
  « Ignorer » garde la ligne (pour ne pas la reproposer) : ce n'est pas un effacement.

## Limites connues, suite possible
- Une personne du carnet ne s'ajoute pas encore au Réseau d'un clic (« Ajouter au Réseau ») ; elle reste au
  carnet.
- « Même promo » n'est pas calculé : ni ton parcours ni les fiches ne portent l'année de promotion ; dis-le avec
  « camarade de promo ».
- La Capture ne lit pas encore un lien entre deux personnes dans une note (« sa cousine Léa ») : saisie dans la
  fiche seulement. Le texte d'un lien (« cousins ») se lit dans les deux sens : l'écrire symétrique.
- Les faits d'une fiche (« À garder en tête ») ne sont pas lus par la recherche.
- Alias candidats proposés quand une organisation ne correspond à aucune entreprise du catalogue (demande de
  Cowork du 20/10, bug #31) : non fait ici, à confirmer.
