# Adaptateur Workday — ce qui est fait, ce qui manque pour l'écrire sans deviner (P3, 17/10)

Points 31 et 41 du test réel (note du vault, NVIDIA « System Software Engineering Intern » sur
`nvidia.wd5.myworkdayjobs.com`, rempli à la main par l'agent le 17/10).

## Fait (branche `copilot-s5-p3`)

- **Plus jamais « Ouverture du formulaire… » à vie.** Une seule table, `NOT_FILLED`
  (`app/src/lib/ats.ts`, Workday seul) : la file « À envoyer » dit « pas encore pris en charge, à
  remplir toi-même » avant de partir ; à l'ouverture d'un remplissage sur Workday — ou quand
  l'onglet y arrive en route (« Postuler » d'un agrégateur), ou sur un onglet Workday sans
  rattachement — le panneau dit : « Workday n'est pas encore pris en charge par le copilote. Ce
  site demande un compte par entreprise : connecte-toi toi-même dans cet onglet (je ne le fais
  jamais), puis remplis le formulaire dans la page. Une fois envoyée, passe la candidature en
  « postulé » dans Kairo. » Jamais « Remplir cette page ? » (mode générique) sur Workday.
- **Filet pour tout autre site** : un formulaire qui ne s'est pas présenté au copilote une minute
  après que le panneau l'attend dit quoi faire (se connecter, recharger, cliquer l'icône).
- **Pas fait exprès** : les règles du cerveau tirées des notes (caractères refusés, adresse
  LinkedIn complète, menu à deux niveaux) n'ont aucun formulaire à servir tant que Workday n'est
  pas rempli — les écrire maintenant, ce serait du code sans appelant ni banc.
- La file « À envoyer » disait déjà « connexion requise » pour Workday (`loginFirst`).

## Pas fait : l'adaptateur lui-même — pourquoi

1. **Aucun formulaire Workday à éprouver.** Au-delà de la première page, tout est derrière un
   compte par employeur. Le banc n'enregistre que des pages publiques, sans cookie ni
   connexion (`extension/bench/record.mjs`, règle écrite) ; et le copilote ne se connecte
   jamais. Écrire les pilotes (listes à deux niveaux, relecture du Degree, expériences une par
   une) sans une page réelle pour les rejouer, c'est livrer du code faux plus vite.
2. **Pas un préalable, un confort** : `activeTab` + `scripting` posent déjà le script au clic
   sur l'icône. Déclarer `https://*.myworkdayjobs.com/*` (et `*.myworkdaysite.com`) éviterait ce
   clic à chaque étape, au prix d'un avertissement à la mise à jour et d'une relecture du Web
   Store. Décision de Ben, qui peut attendre l'adaptateur.

## Ce qu'il faut de Ben pour le faire (une décision qui bloque, une qui peut attendre)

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
| Compte par entreprise (connexion Google possible) | l'adaptateur reconnaît la page de connexion → `blocked / login_required` (comme le mode générique sait déjà le faire) | la personne se connecte ; le copilote reprend quand le formulaire s'affiche |
| Workday préremplit depuis le CV déposé | `agent.ts` (contrôle « occupé ») | comme Greenhouse (point 33) : jamais écrasé, montré, à relire |

Mesure attendue avant de dire « pris en charge » : le seuil du banc (≥ 95 % de contrôles justes
du premier coup) sur au moins trois formulaires Workday enregistrés.
