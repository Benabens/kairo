# Adaptateur Workday — ce qui est fait, ce qui manque pour l'écrire sans deviner (P3, 17/10)

Points 31 et 41 du test réel (note du vault, NVIDIA « System Software Engineering Intern » sur
`nvidia.wd5.myworkdayjobs.com`, rempli à la main par l'agent le 17/10).

## Fait (branche `copilot-s5-p3`)

- **Plus jamais « Ouverture du formulaire… » à vie.** À l'ouverture d'un remplissage sur Workday
  (ou SmartRecruiters), l'extension le passe tout de suite en `blocked / unsupported` avec la
  plateforme ; le panneau dit : « Workday n'est pas encore pris en charge par le copilote. Ce
  site demande un compte par entreprise : connecte-toi toi-même dans cet onglet (je ne le fais
  jamais), puis remplis le formulaire dans la page. Ta candidature reste suivie dans Kairo. »
  (`extension/src/background/platform.ts`, `sw.ts › openRun`, `panel/view.ts › statusLine`).
- **Filet pour tout autre site** : un formulaire qui ne s'est pas présenté au copilote au bout
  d'une minute dit quoi faire (se connecter, recharger, cliquer l'icône) au lieu d'attendre.
- La file « À envoyer » disait déjà « connexion requise » pour Workday (`loginFirst`).

## Pas fait : l'adaptateur lui-même — pourquoi

1. **Aucun formulaire Workday à éprouver.** Au-delà de la première page, tout est derrière un
   compte par employeur. Le banc n'enregistre que des pages publiques, sans cookie ni
   connexion (`extension/bench/record.mjs`, règle écrite) ; et le copilote ne se connecte
   jamais. Écrire les pilotes (listes à deux niveaux, relecture du Degree, expériences une par
   une) sans une page réelle pour les rejouer, c'est livrer du code faux plus vite.
2. **Une autorisation nouvelle.** Le manifeste devrait déclarer `https://*.myworkdayjobs.com/*`
   (et `*.myworkdaysite.com`) : Chrome montrera un avertissement à la mise à jour, et le Web
   Store relira l'extension. C'est une décision de Ben.

## Ce qu'il faut de Ben pour le faire (deux décisions)

- **(a) Enregistrer un vrai formulaire Workday avec SA session**, sans rien envoyer : Ben se
  connecte sur un Workday d'employeur, ouvre une candidature, et le script d'enregistrement
  garde chaque étape (DOM + réponses du site), cookies et jetons caviardés, aucun clic sur
  « Submit ». C'est une exception à la règle « sans cookie ni connexion » du banc, à écrire dans
  `record.mjs` comme celle d'Ashby (décision explicite du 12/10). Sans elle : pas de banc.
- **(b) Ajouter l'autorisation d'hôte Workday** au manifeste (avertissement à la mise à jour).

## L'adaptateur, d'après les notes #41 (à suivre quand (a) et (b) sont tranchés)

| Note #41 | Où dans le code | Règle |
|---|---|---|
| Un pas par étape : My Information → Experience → Questions → Disclosures → Review | `page/adapters/workday.ts` (nouveau, sur `form-adapter.ts`) ; `step` du relevé | un relevé par étape, comme le mode générique en plusieurs étapes ; jamais « Save and Continue » cliqué par le copilote (le bouton est à elle) |
| « How did you hear » = menu à deux niveaux (Job Board › LinkedIn Jobs) | pilote `drivers/workday_prompt.ts` (nouveau) | la provenance du profil (`application.heard_from`) lue dans les mots des DEUX niveaux ; sinon à elle |
| École = texte libre | règle existante (`_known` texte) | rien de nouveau |
| Degree = liste (« Bachelors ») relue après sélection (un clic a enregistré « Juris Doctor ») | pilote : relire la valeur affichée après chaque choix | écart → `verify_failed`, le champ repasse « à toi » ; jamais laissé faux |
| Dates d'études = années seules | `apply/dates.py` | l'année, jamais un mois inventé |
| Descriptions refusées si elles contiennent `< > [ ] " { } \` | cerveau, au moment d'écrire un texte pour Workday | ces caractères retirés et la personne prévenue (« caractères refusés par Workday retirés ») |
| LinkedIn refusé sans `https://www.linkedin.com/in/…/` | cerveau (`links.linkedin`) | l'adresse du profil mise à cette forme exacte, seulement si c'est bien un profil `/in/` |
| Expériences pro une par une (mois / année, « I currently work here ») | pilote : « Add » puis remplir, par expérience | depuis le profil (`employment`) — pas depuis le PDF du CV, que le worker n'ouvre jamais (règle du 13/10) |
| Compte par entreprise (connexion Google possible) | `blocked / login_required` (mode générique, déjà en place) | la personne se connecte ; le copilote reprend quand le formulaire s'affiche |
| Workday préremplit depuis le CV déposé | `agent.ts` (contrôle « occupé ») | comme Greenhouse (point 33) : jamais écrasé, montré, à relire |

Mesure attendue avant de dire « pris en charge » : le seuil du banc (≥ 95 % de contrôles justes
du premier coup) sur au moins trois formulaires Workday enregistrés.
