# Kairo — copilote de candidature (extension Chrome)

L'extension remplit le formulaire de candidature dans TON Chrome, un panneau latéral dit d'où
vient chaque réponse, tu relis, **tu cliques toi-même sur Envoyer** et tu fais le captcha.
Spec : `docs/COPILOT-SPEC.md`. Jalon S1 : formulaires Greenhouse hébergés sur `greenhouse.io`,
pour le compte propriétaire. Rapport du jalon : `docs/copilot-s1/RAPPORT-S1.md`.

## Ce qu'il y a dans ce dossier

| Où | Quoi |
|---|---|
| `src/page/` | script de page : pilotes (`drivers/`), relevé (`survey.ts`), adaptateur Greenhouse (`adapters/`), marques (`marks/`), agent (`agent.ts`) |
| `src/background/` | service worker : session, appels à Kairo, onglets — le seul à tenir un jeton |
| `src/panel/` | panneau latéral (React, tokens de l'app) |
| `tests/page/` | chaque module à son interface, dans un vrai Chromium, monde isolé |
| `tests/e2e/` | la vraie extension chargée, faux Kairo local ; `witnesses.spec.ts` = banc de niveau 2 |
| `bench/` | 14 vrais formulaires enregistrés, rejoués hors ligne (`bench/README.md`) |

Le contrat avec l'app est `app/src/lib/copilot.ts` (types + fonctions pures, importé par alias).

## Commandes

```bash
npm ci
npm run build:dev      # dist/ → parle à l'app lancée en local (http://localhost:3005)
npm run build          # dist/ → parle à https://kairocareer.app
npm test               # types + tests unitaires + tests de page
npx playwright test --project=e2e     # vraie extension + banc des 14 témoins (≈ 1 min 30)
npx playwright test --project=bench   # les témoins chargent hors ligne, rien ne sort
node bench/hidden-tab.mjs             # essai « onglet caché » en CDP brut
```

## Essayer sur une vraie candidature (Ben, S1)

Avant la première fois :
1. **Base** : migrations `080`, `081`, `084` appliquées (Cowork).
2. **E-mail de connexion** : le modèle « Magic Link » de Supabase (Auth › Email templates) doit
   contenir `{{ .Token }}` — c'est le code que le panneau demande. Sans lui, pas de connexion.
3. **Fichiers locaux** dans ce worktree (gitignorés, à copier depuis ton dépôt principal) :
   `app/.env.local`, `scraper/.env`, `apply/profile.yaml`.
4. **Profil admis ?** `cd scraper && uv run python copilot_worker.py --check` — il nomme toute
   clé absente de `apply/profile.example.yaml` (une clé hors liste arrête le worker).

À chaque session :
1. `cd app && npm run dev -- -p 3005` (l'app de cette branche ; aucune mise en prod).
2. `cd scraper && uv run python copilot_worker.py` (le cerveau : ton Mac, ton abonnement).
3. `cd extension && npm run build:dev`, puis `chrome://extensions` › mode développeur ›
   « Charger l'extension non empaquetée » › `extension/dist`. Son identifiant doit être
   `koempadekkdkmdmfikghfdomhmmfhjao` (sinon le bouton de la fiche ne la trouve pas).
4. Clique l'icône Kairo : le panneau s'ouvre. Connecte-toi (adresse, puis code reçu par e-mail).
   Choisis ton CV une fois (« Choisir mon CV ») : il reste sur cet appareil.
5. Dans l'app locale : fiche d'une offre **Greenhouse** suivie › **Plus** › « Ouvrir dans le
   copilote ». L'onglet du formulaire s'ouvre ; clique l'icône Kairo sur cet onglet.
6. Relis (« à toi » d'abord, puis « à vérifier » : **ok** ou corrige — dans le panneau ou dans la
   page). Coche toi-même les cases de consentement. Clique **Submit** dans la page, fais le captcha.
7. La carte passe en « Candidaté ». Si le panneau demande « As-tu bien envoyé ? », réponds.

À me dire après chaque essai : le captcha est-il apparu ? l'accusé de réception est-il arrivé ?
le panneau a-t-il vu la confirmation tout seul ? combien de champs « à vérifier » partis non relus ?

## Ce que S1 ne fait pas

- Formulaires hébergés ailleurs que `greenhouse.io` (Jane Street : `janestreet.com`) : pas de
  permission « site par site » encore — le panneau dit « Aucune candidature Kairo sur cette page ».
- Cases de consentement : jamais cochées par le copilote dans cette livraison (la règle « cocher
  pour moi », décidée le 07/10 au soir, arrive avec la migration 083).
- Mémoire des réponses, question « retenir ? », lot de plusieurs onglets, envoi auto : S2 et S5.
- Lever, Ashby, Workday, formulaires inconnus : S2-S3.
