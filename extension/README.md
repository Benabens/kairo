# Kairo — copilote de candidature (extension Chrome)

L'extension remplit le formulaire de candidature dans TON Chrome, un panneau latéral dit d'où
vient chaque réponse, tu relis, **tu cliques toi-même sur Envoyer** et tu fais le captcha.
Depuis le 12/10/2026 elle sert **tous les comptes** : elle parle à `https://app.kairocareer.app`,
et le cerveau des comptes publics tourne sur Railway. Exploitation, mise en prod, coûts, essai de
bout en bout : **`docs/COPILOT.md`**. Fiche du Chrome Web Store et paquets : `store/`.
Spec : `docs/COPILOT-SPEC.md`. Plateformes : formulaires Greenhouse (`greenhouse.io`) et le
formulaire personnalisé de Jane Street. Historique du jalon S1 : `docs/copilot-s1/RAPPORT-S1.md`.

## Ce qu'il y a dans ce dossier

| Où | Quoi |
|---|---|
| `src/page/` | script de page : pilotes (`drivers/`), relevé (`survey.ts`), adaptateur Greenhouse (`adapters/`), marques (`marks/`), agent (`agent.ts`) |
| `src/background/` | service worker : session, appels à Kairo, onglets — le seul à tenir un jeton |
| `src/panel/` | panneau latéral (React, tokens de l'app) |
| `tests/page/` | chaque module à son interface, dans un vrai Chromium, monde isolé |
| `tests/e2e/` | la vraie extension chargée, faux Kairo local ; `witnesses.spec.ts` = banc de niveau 2 |
| `bench/` | 14 vrais formulaires enregistrés, rejoués hors ligne (`bench/README.md`) ; `hosted.spec.ts` = chaque contrôle du gabarit de Jane Street |

Le contrat avec l'app est `app/src/lib/copilot.ts` (types + fonctions pures, importé par alias).

## Commandes

```bash
npm ci
npm run build          # dist/ → l'app en ligne (https://app.kairocareer.app), identifiant fixe : à charger « non empaquetée »
npm run build:dev      # dist/ → l'app lancée en local (http://localhost:3005) ; l'extension s'appelle alors « … (dev) »
npm run package        # release/ → le zip du Chrome Web Store (sans clé) + le zip à charger à la main
npm run store:shots    # store/screenshots/ → les captures de la fiche (vraie extension, profil fictif)
npm test               # types + tests unitaires + tests de page
npx playwright test --project=e2e     # vraie extension + banc des 14 témoins (≈ 1 min 30)
npx playwright test --project=bench   # les témoins chargent hors ligne, rien ne sort
node bench/hidden-tab.mjs             # essai « onglet caché » en CDP brut
```

## Essayer en local sur le compte de Ben (son Mac, son abonnement)

Avant la première fois :
1. **Base** : migrations `080`, `081`, `083`, `084`, `087` (appliquées) ; **`088`** (onzième type
   de case : les accusés de lecture) et **`089`** (le copilote pour tous les comptes) — à
   appliquer, Cowork (`docs/COPILOT.md`). Sans la 088 rien ne casse : les accusés de lecture
   restent « à toi ». Sans la 089, seul le compte de Ben peut ouvrir un remplissage.
2. **Fonction Supabase `copilot-pair`** déployée (Cowork ; `supabase/functions/copilot-pair/`,
   deux fichiers, `verify_jwt = false`). C'est elle qui échange le code contre la session de
   l'extension : la clé de service ne quitte pas Supabase, elle n'est jamais sur Vercel.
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
4. Clique l'icône Kairo : le panneau s'ouvre et demande un code (la première fois, ou après une
   déconnexion). Dans l'app locale, où tu es connecté : **Réglages › Copilote › « Connecter
   l'extension »** affiche un code de 8 caractères, valable 5 minutes, à usage unique ;
   tape-le dans le panneau. (Même bouton dans la fiche : « Plus » › « Connecter l'extension ».)
   Pour la déconnecter : Réglages › Copilote › « Déconnecter », ou « Se déconnecter » dans le panneau.
   Choisis ton CV une fois (« Choisir mon CV ») : il reste sur cet appareil.
5. Dans l'app locale : fiche d'une offre **Greenhouse** › « Candidater avec le
   copilote ». L'onglet du formulaire s'ouvre ; clique l'icône Kairo sur cet onglet.
   Le copilote ne sert que l'onglet dont l'adresse est CELLE du formulaire de l'annonce (même
   entreprise, même numéro) : un formulaire embarqué dans la page carrière d'un employeur, ou
   un lien vers une autre annonce, ne reçoit rien — ouvre toujours par ce bouton.
6. Relis (« à toi » d'abord, puis « à vérifier » — dans le panneau ou dans la page). Chaque champ
   « à vérifier » dit pourquoi ; quand Kairo a d'autres réponses possibles, il les propose :
   **Garder**, l'alternative (un clic l'écrit dans la page, avec le champ qui va avec — l'échelle
   avec la tranche d'une moyenne), ou **Choisir moi-même**. Sinon : **ok** ou corrige. Les
   facultatifs laissés vides sont repliés à part : rien à régler. Les cases de consentement que tes règles couvrent — accusés de lecture compris, une fois la 088 appliquée — sont cochées (« cochée · ta règle … »,
   un clic pour décocher) ; les autres sont « à toi ». Clique **Submit** dans la page, fais le captcha.
7. La carte passe en « Candidaté ». Si le panneau demande « As-tu bien envoyé ? », réponds.

**Jane Street** (formulaire sur `janestreet.com`) : même parcours, mais l'extension n'a aucun droit
permanent sur ce site. C'est ton clic sur l'icône, à l'étape 5, qui lui ouvre CET onglet et y pose
le script (`activeTab`) : sans ce clic, rien ne se remplit. Ce chemin n'est pas rejoué par le banc
(il déclare le site d'office) : c'est le premier point à me confirmer. Recharge l'extension après
`build:dev` (deux permissions de plus, sans avertissement : `activeTab`, `scripting`). Les pronoms
restent à toi ; la confirmation (« Thank you for your application ») n'a jamais été vue.

**Pour que tout se remplisse**, ton profil (`apply/profile.yaml`, structure dans
`apply/profile.example.yaml`) porte, en plus de l'identité : `education.gpa` avec son échelle
(« 4.61 / 6 »), et si tu veux `gpa_pass`, `gpa_best`, `gpa_tables` (ta table de conversion :
elle passe devant la proportion) ; `education.high_school` et `high_school_country` ;
`start_month` / `graduation_month` (sinon septembre / juin, « à vérifier »). Un remplissage
interrompu (onglet fermé) se reprend par le même bouton « Ouvrir dans le copilote ». Après une
mise à jour du code : relance le worker et recharge l'extension.

À me dire après chaque essai : le captcha est-il apparu ? l'accusé de réception est-il arrivé ?
le panneau a-t-il vu la confirmation tout seul ? combien de champs « à vérifier » partis non relus ?

## Ce que S1 ne fait pas

- Formulaires hébergés par un autre employeur que Jane Street : il faut une entrée de recette
  (`HOSTED`, `src/page/adapters/greenhouse-recipe.ts`) et son adresse (`HOSTED_FORMS`,
  `app/src/lib/copilot.ts`) — sans elles, le panneau dit « Aucune candidature Kairo sur cette page ».
- Formulaire Greenhouse embarqué (cadre) dans la page carrière d'un employeur : jamais rempli.
  Seul le document principal d'un onglet sert un remplissage (revue de sécurité du 08/10) ;
  l'ouvrir pour ce cas demandera une recette par employeur, comme Jane Street.
- Cases de consentement : cochées par TA règle, type par type (migration 083 ; tes dix types sont
  sur « cocher pour moi », réglables dans Réglages › Copilote). Restent à toi : une case que Kairo
  ne reconnaît pas ou qui engage à autre chose, et les attestations en question Oui / Non.
- Mémoire des réponses, question « retenir ? », lot de plusieurs onglets, envoi auto : S2 et S5.
- Lever, Ashby et formulaires inconnus : faits (docs/COPILOT-PLATFORMS.md). Workday : pas encore.
