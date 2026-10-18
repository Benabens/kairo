# Onglet « Privacy practices » du tableau de bord — textes à coller

Le Web Store demande un objet unique, une justification par autorisation, et une déclaration sur
les données. Tout ce qui suit décrit le code de `extension/` ; `app/src/lib/__tests__/legal.test.mts`
vérifie que la liste des autorisations du manifeste est bien celle-ci.

## Single purpose

```
Kairo fills in job application forms on supported applicant tracking sites with the user's own answers, prepared in their Kairo account, and lets them review every field in a side panel before they submit the application themselves.
```

## Justifications (une par autorisation)

| Autorisation | Texte à coller |
|---|---|
| `sidePanel` | `Shows the user's prepared answers next to the application form, grouped as "sure", "to check" and "yours", so they can review and correct each field before submitting.` |
| `storage` | `Keeps the extension's session with the user's Kairo account, the resume file the user may pick in the side panel (it stays on the device and is only attached to the form being filled), which open tab serves which copilot run (tab number, run id, the targeted job posting and, on an employer's own site, the site the user approved), the current send queue, and — at the user's click on the final button — which fields the copilot had written (yes/no flags, never an answer), all cleared when the browser starts (the click flags as soon as the submission is seen), and display preferences. Documents stored in the user's Kairo account are fetched through a short-lived link only when a form asks for them, attached to that form, and never kept on the device.` |
| `activeTab` | `Some employers host the application form on their own website. The extension only gets access to such a tab when the user clicks its icon on that tab, instead of asking for a broad host permission. On a site it does not know, it then asks the user to confirm that site in the side panel before reading or writing anything, and only fills identity, contact, education, resume and links.` |
| `scripting` | `Used together with activeTab: injects the extension's own bundled content script into the tab the user clicked on, to read the form's questions and write the user's answers. No remote code is injected.` |
| Host `https://*.greenhouse.io/*` | `Greenhouse hosts the application forms the extension fills. The content script reads the form's questions (labels, field types, options) and writes the user's answers into it. It never clicks the submit button.` |
| Hosts `https://jobs.lever.co/*`, `https://jobs.eu.lever.co/*` | `Lever hosts the application forms the extension fills. The content script reads the form's questions (labels, field types, options) and writes the user's answers into it. It never clicks the submit button and never touches the hCaptcha.` |
| Host `https://jobs.ashbyhq.com/*` | `Ashby hosts the application forms the extension fills. The content script reads the form's questions (labels, field types, options) and writes the user's answers into it, including Ashby's Yes/No toggle buttons, which are form controls. It never clicks the submit button, never uses the "Autofill from resume" uploader and never touches the reCAPTCHA.` |
| Host `https://app.kairocareer.app/*` | `The extension's only backend: the user's Kairo account. It sends the form's questions and the result of each write, and receives the answers prepared for that application.` |

**Remote code** : `No, I am not using remote code` (tout le JavaScript est dans le paquet ; aucun
`eval`, aucun script chargé du réseau).

## Data usage (cases à cocher)

| Catégorie | Cocher ? | Pourquoi |
|---|---|---|
| Personally identifiable information | **Oui** | nom, e-mail, téléphone écrits dans le formulaire |
| Health information | **Oui** | seulement si la personne a enregistré dans son profil une réponse à la question facultative sur le handicap : l'extension l'écrit alors dans le formulaire qui la pose. Mieux vaut le déclarer que l'omettre |
| Financial and payment information | Non | |
| Authentication information | **Oui** | jetons de session du compte Kairo, gardés dans le stockage de l'extension |
| Personal communications | Non | |
| Location | Non | (la ville du profil est une donnée d'identité, pas une position) |
| Web history | Non | |
| User activity | Non | aucun suivi des clics ou de la navigation |
| Website content | **Oui** | les questions du formulaire de candidature et ce que la personne y a saisi |

Les trois certifications à cocher (elles sont vraies) :
- I do not sell or transfer user data to third parties, outside of the approved use cases
- I do not use or transfer user data for purposes that are unrelated to my item's single purpose
- I do not use or transfer user data to determine creditworthiness or for lending purposes

## Si le relecteur demande un compte de test

Créer un compte Kairo dédié (adresse `+webstore`), y remplir un profil candidat fictif, et donner
dans « Test instructions » : l'adresse, la marche à suivre en quatre lignes (se connecter à
app.kairocareer.app, Réglages › Copilote › Connecter l'extension, taper le code dans le panneau,
ouvrir une offre Greenhouse et cliquer « Candidater avec le copilote »).
