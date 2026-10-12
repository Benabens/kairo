# Banc de formulaires témoins (spec § 14.1)

De VRAIS formulaires de candidature publics, enregistrés vides avec leurs scripts, rejoués hors ligne dans Chromium à leur vraie adresse.

**Enregistrer** — `node bench/record.mjs <url> <nom> [--note "piège"]…` écrit `fixtures/<ats>/<nom>/` :
`form.har` (échanges réseau ; les corps sont dans `fixtures/<ats>/_resources/`, un fichier par empreinte, partagé entre témoins), `dom.html` (DOM hydraté, styles en ligne, ni script ni réseau : niveau 1), `api.json` (description publique du formulaire, servie aussi au rejeu) et `meta.json` (`url` finale, `variant`, `notes` = pièges, `controls`, `remote` = suggestions relevées).
Adresse à donner : `https://job-boards.greenhouse.io/embed/job_app?for=<board>&token=<id>` ou la page de l'annonce (`…/<board>/jobs/<id>`) — pas `boards.greenhouse.io/embed/…`, que son robots.txt interdit (le script refuse). Formulaire maison d'un employeur : `--ats greenhouse --board <board>`.
`node bench/record.mjs --dom <nom>` refait `dom.html` et le décompte depuis l'archive, sans réseau.

**Rejouer** — `replay(context, nom)` (`replay.ts`) branche l'archive sur un contexte Playwright et rend `{ url, missed, blocked }` : `page.goto(url)` charge la vraie page sans rien demander au réseau ; `missed` = ce que l'archive n'a pas su servir (coupé, 0 attendu). `witnesses()` liste les témoins. `OFFLINE_ARGS` (arguments de lancement) coupe en plus la résolution de noms. `spyFinalButton(context)` + `finalButton(page)` : le bouton final n'a reçu aucun événement. `answerLiveCalls(context)`, avant `goto`, pour les tests qui saisissent (voir plus bas).
`npx playwright test --project=bench` : chaque témoin charge, s'hydrate, rien ne sort (`smoke.spec.ts`) ; `hosted.spec.ts` éprouve un par un les contrôles du gabarit personnalisé de Jane Street (listes « maison », téléphone, Chosen, radios masqués, bloc révélé, confirmation d'e-mail) sur son vrai JavaScript.

**Règles** (dans le code de `record.mjs`, pas seulement ici)
- Formulaires publics, sans cookie ni connexion, enregistrés VIDES. Seul profil : le fictif (« Ada Martin », EPFL, Lausanne, Suisse) ; seules saisies : ses requêtes dans les listes à recherche distante (ville, école), préfixe par préfixe, puis effacées.
- Jamais d'envoi : aucun clic sur un bouton, aucune touche Entrée ; toute requête autre que GET est coupée à l'enregistrement.
  Seule exception, par décision explicite de Ben du 12/10 : les deux lectures `POST` par lesquelles la page publique d'Ashby affiche son formulaire (chemin que son `robots.txt` interdit). Conditions tenues dans le code — navigateur identifié, rien de tapé ni cliqué, aucun autre appel non-GET, corps des requêtes jamais gardé : en-tête de `record.mjs`, et `docs/COPILOT-PLATFORMS.md` § Ashby.
- Captcha et mesure d'audience coupés à l'enregistrement et au rejeu (`blocked.json`) ; ni cookie ni jeton d'envoi de fichier dans l'archive (caviardé). Restent les identifiants publics que la page sert à tout visiteur (clé du géocodeur, de Google Picker, de site reCAPTCHA).
- Rythme humain : 3 s entre deux chargements, 40 par 24 h (`.loads.log`). Rien sur LinkedIn ni Indeed. Budget : 30 Mo pour `fixtures/` (`du -sh`).

**Ce que le rejeu ne tient pas** — tout ce que la page ne demande qu'à partir d'une saisie qui n'a pas été faite :
l'e-mail part à un service de validation dès que le champ perd le focus, un fichier déposé est posté aussitôt dans le stockage de Greenhouse (avant tout bouton final) : `answerLiveCalls` y répond sans rien laisser sortir et rend la liste de ce qui serait parti. Une requête de recherche hors du profil fictif (« Lausanne, Vaud »…) est un manque, et une recherche de ville qui échoue DÉSACTIVE le champ. Taper dans Degree / Discipline lance une recherche distante absente de l'archive (les ouvrir suffit : leurs options y sont).

## Témoins Greenhouse

Pièges communs au gabarit React : listes react-select (options absentes du DOM tant que la liste est fermée) ; téléphone = liste « Country » + champ ; CV / lettre : « Enter manually » ouvre une zone de texte ; reCAPTCHA Enterprise (coupé). Gabarit « classique » (non React) : introuvable — les 9 boards essayés par `boards.greenhouse.io` redirigent tous (301) vers le gabarit React.

| Nom | Entreprise | Gabarit | Contrôles visibles | Pièges |
|---|---|---|---|---|
| `pinterest-swe-intern-zurich` | Pinterest | react | 24 | ville et école distantes (« EPFL » inconnu, nom complet connu), Degree chargé à l'ouverture, lettre de motivation, démographique + consentement obligatoire |
| `pinterest-masters-ml-usa` | Pinterest | react | 22 | 3 démographiques dont une liste multiple, consentement obligatoire, ville distante |
| `janestreet-swe-london` | Jane Street | custom | 17 | hébergé sur janestreet.com (l'adresse Greenhouse répond 404) ; listes « maison », bandeau de cookies, bloc révélé par « student = Yes », fausses cases (div), radios masqués, cases cachées pré-cochées, la page ne suit pas l'API |
| `stripe-data-analyst-intern` | Stripe | react | 35 | Education obligatoire (école distante, Degree et Discipline chargés à l'ouverture), EEO, 15 champs texte |
| `discord-policy-lead-page` | Discord | react | 25 | page complète de l'annonce ; EEO + 7 démographiques dont une liste multiple |
| `doctolib-data-quality-intern-paris` | Doctolib | react | 19 | formulaire en français (bouton « Envoyer ma candidature »), consentements RGPD à cocher, réponse libre révélée par « Préfère s'auto-décrire » |
| `jetbrains-accounts-payable-eu` | JetBrains | react | 13 | hébergé en Europe (`job-boards.eu.greenhouse.io`, services « eu »), consentement RGPD, page complète |
| `monzo-software-engineer-intern` | Monzo | react | 29 | choix multiples sous deux formes (groupes de cases, 6 listes multiples), réponses libres conditionnelles |
| `datadog-applied-science-intern-paris` | Datadog | react | 35 | 3 listes multiples + un groupe de cases, école : « EPFL » connu, nom complet inconnu ; pas de ville |
| `databricks-apm-new-grad` | Databricks | react | 29 | 4 dépôts de fichier (CV, lettre, 2 relevés), deux entrées pour la même école, EEO |
| `figma-data-science-intern` | Figma | react | 20 | 4 blocs EEO |
| `robinhood-brokerage-ops-intern` | Robinhood | react | 25 | 5 démographiques dont une réponse libre conditionnelle, Education obligatoire |
| `cloudflare-engineering-manager` | Cloudflare | react | 17 | case d'accusé de lecture (choix multiple à une option), EEO |
| `getyourguide-internal-controls` | GetYourGuide | react | 17 | consentements RGPD à cocher, lettre de motivation obligatoire |
