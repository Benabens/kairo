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
