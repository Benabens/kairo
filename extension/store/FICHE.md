# Fiche du Chrome Web Store — textes à coller

Tableau de bord : https://chrome.google.com/webstore/devconsole · paquet : `release/kairo-copilot-<version>-webstore.zip`
(`npm run package`). Le nom et la description courte viennent du manifeste (`_locales/fr`, `_locales/en`) :
rien à ressaisir pour eux. Marche à suivre complète : [PUBLIER.md](PUBLIER.md).

| Champ | Valeur |
|---|---|
| Catégorie | Productivité › Outils (« Workflow & Planning » dans la version anglaise du tableau de bord) |
| Langue par défaut | Français ; ajouter l'anglais (onglet « Store listing » › « Add language ») |
| Site officiel | https://kairocareer.app |
| Page d'assistance | mailto de contact de Kairo (celui de `/legal/mentions`) |
| Politique de confidentialité | https://app.kairocareer.app/legal/extension |
| Visibilité | « Non répertoriée » pour commencer (installable par lien), « Publique » ensuite |
| Captures (1280 × 800) | `store/screenshots/01…03` (`npm run store:shots` les régénère) |
| Icône de la fiche (128 × 128) | `icons/icon-128.png` |

## Français

**Nom** (manifeste) : Kairo — copilote de candidature

**Description courte** (manifeste, 95 caractères) :
Remplit les formulaires de candidature des offres que tu suis dans Kairo. Tu relis, tu envoies.

**Description détaillée** :

```
Kairo remplit le formulaire de candidature à ta place. Tu relis, tu corriges, et c'est toi qui envoies.

COMMENT ÇA MARCHE
1. Dans Kairo (kairocareer.app), ouvre une offre et clique « Candidater avec le copilote ».
2. Le formulaire de l'employeur s'ouvre dans un onglet. Kairo y écrit ce que ton profil sait : identité, études, CV, liens, droit au travail.
3. Le panneau à côté de la page range chaque champ en trois groupes : sûr, à vérifier, à toi.
4. Tu relis, tu cliques sur le bouton d'envoi du site. Ta carte passe en « Candidaté » dans Kairo.

CE QUI REND LE COPILOTE FIABLE
• Chaque champ « à vérifier » dit pourquoi, et propose ses autres réponses possibles d'un clic.
• Une question sans réponse dans ton profil t'est posée. Kairo n'invente ni diplôme, ni expérience, ni autorisation de travail.
• Les cases de consentement ne sont cochées que selon les règles que tu as écrites, type par type.
• Le bouton final reste le tien : rien ne part sans ton clic.
• La même question reçoit la même réponse d'une candidature à l'autre.

CE QUE L'EXTENSION NE FAIT PAS
• Elle ne lit ni ton historique, ni tes autres onglets, ni tes mots de passe.
• Elle ne contourne aucune protection anti-robot et ne crée aucun compte à ta place.
• Elle ne vend aucune donnée et n'affiche aucune publicité.
• Tes réponses sur le droit au travail, l'identité et les questions démographiques ne sont jamais envoyées à une IA.

POUR COMMENCER
Il te faut un compte Kairo (gratuit) et ton profil candidat rempli dans Réglages. Connecte l'extension une fois : Kairo affiche un code, tu le tapes dans le panneau.

Sites de candidature pris en charge aujourd'hui : Greenhouse, Lever et Ashby. D'autres arrivent.
Confidentialité : https://app.kairocareer.app/legal/extension
```

## English

**Name** (manifest): Kairo — job application copilot

**Short description** (manifest, 89 characters):
Fills in job application forms for the offers you track in Kairo. You review, you submit.

**Detailed description**:

```
Kairo fills in the job application form for you. You review, you correct, and you are the one who submits.

HOW IT WORKS
1. In Kairo (kairocareer.app), open an offer and click "Candidater avec le copilote" (apply with the copilot).
2. The employer's form opens in a tab. Kairo writes what your profile knows: identity, education, resume, links, work authorization.
3. The side panel sorts every field into three groups: sure, to check, yours.
4. You review, then click the site's own submit button. Your card moves to "Applied" in Kairo.

WHY YOU CAN TRUST IT
• Every "to check" field says why, and offers its other possible answers in one click.
• A question your profile cannot answer is asked to you. Kairo never invents a degree, an experience or a work authorization.
• Consent boxes are only ticked according to the rules you wrote yourself, type by type.
• The final button stays yours: nothing is sent without your click.
• The same question gets the same answer from one application to the next.

WHAT THE EXTENSION DOES NOT DO
• It does not read your history, your other tabs or your passwords.
• It does not bypass any anti-bot protection and never creates an account on your behalf.
• It sells no data and shows no ads.
• Your answers about work authorization, identity and demographic questions are never sent to an AI.

GETTING STARTED
You need a Kairo account (free) and your candidate profile filled in under Settings. Connect the extension once: Kairo shows a code, you type it into the panel.

The interface is in French for now. Application sites supported today: Greenhouse, Lever and Ashby. More are coming.
Privacy: https://app.kairocareer.app/legal/extension
```
