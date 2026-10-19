# Publier l'extension — ce que Ben fait lui-même

Rien ici ne peut être fait par une session : compte personnel, paiement, envoi à Google.

## Une fois (≈ 15 min)

1. **Compte développeur** : https://chrome.google.com/webstore/devconsole avec le compte Google
   de Benabens. Frais d'inscription uniques (5 $ au 12/10/2026, à vérifier sur la page), validation en
   deux étapes obligatoire sur ce compte Google.
2. Dans « Account » : nom de l'éditeur (« Benabens » ou « Kairo »), adresse e-mail de contact,
   la vérifier (Google envoie un lien). Déclarer le statut « trader » demandé pour l'Union européenne
   (c'est une activité professionnelle : oui, avec l'adresse de l'EI).

## À chaque version

1. `cd extension && npm run package` → `release/kairo-copilot-<version>-webstore.zip`.
2. Tableau de bord › « New item » (ou « Package » › « Upload new package » pour une mise à jour) :
   téléverser ce zip.
3. Onglet **Store listing** : coller les textes de [FICHE.md](FICHE.md), ajouter les trois captures de
   `store/screenshots/`, l'icône `icons/icon-128.png`.
4. Onglet **Privacy practices** : coller [PERMISSIONS.md](PERMISSIONS.md), URL de la politique
   `https://app.kairocareer.app/legal/extension` (la page doit être en ligne : elle arrive avec la
   fusion de la PR #17).
5. Onglet **Distribution** : « Unlisted » (non répertoriée) pour la première soumission, tous pays.
6. « Submit for review ». Délai annoncé par Google : quelques jours, plus long pour un nouveau
   compte développeur.

## Mettre à jour la version en ligne (0.3.0 → 0.4.x, point 30 du test du 17/10)

La fiche existe déjà : c'est une mise à jour, pas un nouvel élément.
1. `cd extension && npm run package` → `release/kairo-copilot-<version>-webstore.zip` (sans `key` :
   le Web Store garde son propre identifiant).
2. Tableau de bord › l'élément Kairo › **Package** › « Upload new package » : téléverser ce zip.
   La version du manifeste doit être plus grande que celle en ligne (sinon Google refuse).
3. **Privacy practices** : recoller la ligne `storage` de [PERMISSIONS.md](PERMISSIONS.md) (elle a
   changé : documents du compte par lien court, onglet ↔ candidature). Rien d'autre ne change :
   aucune autorisation nouvelle depuis la 0.3.0.
4. « Submit for review ». Les notes de version, si on veut les donner : [VERSIONS.md](VERSIONS.md).
5. Après acceptation : rien à reposer côté Vercel (même identifiant). Désinstaller la version
   chargée à la main si les deux sont dans le même Chrome — l'app choisit déjà celle qui est
   connectée (point 29), mais une seule évite toute confusion.

## Publier par l'API — BRANCHÉ (19/10/2026)

Une fois (Ben, ≈ 5 min) : client OAuth « Application de bureau » dans Google Cloud (projet du client Kairo, API
« Chrome Web Store API » activée), puis `node extension/scripts/setup-cws-secrets.mjs` (demande l'ID et le secret,
ouvre le consentement Google, pose les 5 secrets GitHub). Ensuite, à chaque version : monter la version de
`extension/manifest.json` (+ `package.json`), fusionner, pousser l'étiquette `extension-vX.Y.Z` → le workflow
`.github/workflows/extension-publish.yml` construit, envoie et soumet à l'examen. Cowork peut le faire seul.
Limite : la page « Pratiques de confidentialité » ne passe pas par l'API — à refaire à la main seulement si une
autorisation ou sa justification change.

## Publier par l'API (notes d'origine)

Google expose l'API Chrome Web Store **v2** (`developer.chrome.com/docs/webstore/using-api`,
vérifié le 17/10/2026). Elle permettrait à une action GitHub de pousser chaque version. Rien
n'est branché : il faut d'abord des identifiants que seul Ben peut créer, et ils n'iront jamais
dans le dépôt.

Ce que Ben ferait, une fois :
1. Google Cloud (projet Kairo) : activer « Chrome Web Store API » ; écran de consentement OAuth
   (type External) ; client OAuth « Web application » avec l'adresse de redirection
   `https://developers.google.com/oauthplayground`.
2. OAuth Playground : obtenir un jeton de rafraîchissement pour ce client (portée Chrome Web
   Store), avec le compte Google qui publie (validation en deux étapes obligatoire).
3. Tableau de bord du Web Store › Publisher › Settings : relever le **Publisher ID** ; l'**ID de
   l'élément** est dans l'adresse de sa fiche.
4. Poser cinq secrets GitHub (jamais ailleurs) : `CWS_CLIENT_ID`, `CWS_CLIENT_SECRET`,
   `CWS_REFRESH_TOKEN`, `CWS_PUBLISHER_ID`, `CWS_EXTENSION_ID`.

Ce que l'action ferait ensuite, à chaque version (trois appels) :
- jeton d'accès : `POST https://oauth2.googleapis.com/token` (client + jeton de rafraîchissement) ;
- téléverser le zip : `POST https://chromewebstore.googleapis.com/upload/v2/publishers/$CWS_PUBLISHER_ID/items/$CWS_EXTENSION_ID:upload` ;
- publier : `POST https://chromewebstore.googleapis.com/v2/publishers/$CWS_PUBLISHER_ID/items/$CWS_EXTENSION_ID:publish`,
  puis suivre `…:fetchStatus`.
Chaque version repasse par la revue de Google. Décision à prendre par Ben : brancher l'action
(déclenchée sur une étiquette `extension-v*`), ou garder le geste à la main ci-dessus.

## Quand Google a accepté

1. Copier l'**identifiant** de l'extension (32 lettres, dans l'adresse de sa fiche) et l'adresse de
   la fiche.
2. Les donner à Cowork, qui pose deux variables sur Vercel puis redéploie l'app :
   - `NEXT_PUBLIC_KAIRO_EXTENSION_ID=<identifiant>` — l'app parle à cette extension (elle essaie
     aussi l'identifiant de la version chargée à la main, qui continue de marcher) ;
   - `NEXT_PUBLIC_KAIRO_EXTENSION_URL=https://chromewebstore.google.com/detail/<nom>/<identifiant>`
     — le lien « Installer l'extension » de Réglages › Copilote et de la fiche.
3. Essai : installer depuis le lien, connecter avec un code, ouvrir une offre.

## En attendant le Web Store : la version à charger à la main

`release/kairo-copilot-<version>-unpacked.zip` : à décompresser, puis chrome://extensions › « Mode
développeur » › « Charger l'extension non empaquetée ». Son identifiant est fixe
(`koempadekkdkmdmfikghfdomhmmfhjao`), déjà connu de l'app : rien à configurer. Chrome ne garde une
extension non empaquetée active que tant que le mode développeur est allumé.
