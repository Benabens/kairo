# emails/ — gabarit commun des e-mails de Kairo (React Email)

Direction « Nuit » (choix de Ben au labo, 24/11/2026) : sombre, 560 px, logo PNG servi par
l'app, une phrase « pourquoi », UN bouton, les détails, un pied court. Source :
`src/tokens.ts` (couleurs, paliers de note, logo), `src/kit.tsx` (coque et briques),
`src/copy.ts` (tous les textes), `src/mails.tsx` (les e-mails et leurs fragments).

    npm ci
    npm run build      # écrit les gabarits là où chaque expéditeur les lit (liste ci-dessous)
    npm run check      # échoue si un gabarit généré n'est plus à jour
    npm test           # rendu, contraste ≥ 4,5:1, un seul bouton, aucune accolade, objets Supabase
    npm run logos      # le PNG du logo → app/public/logo/email/ (à redéployer avec l'app)
    npm run shots -- <dossier html> <dossier png>   # captures 680 et 390 px (Playwright)

Ce que `build` écrit (ne jamais les retoucher à la main) :

| Fichier | Lu par | E-mails |
|---|---|---|
| `supabase/templates/{magic_link,confirmation,invite}.html` | Supabase (posés par Cowork : `scripts/auth/email-templates.mjs --apply`) | code de connexion, création de compte, invitation |
| `app/src/lib/mail/templates.gen.ts` | `app/src/lib/billing-mail.ts` | reçu Kairo Pro |
| `scraper/notify/templates/*` | `scraper/notify/` | résumé du jour, Reconnecte Gmail, échec d'une passe, veille des modèles |
| `sentinelle/src/templates.gen.ts` | `sentinelle/src/render.ts` | panne, rétabli, semaine, rappel |
| `scripts/backup/alert.json` | `scripts/backup/nightly.sh` | échec de la sauvegarde |

Emplacements : `{{nom}}` reçoit une valeur échappée, `{{nom_html}}` du HTML déjà rendu ; une clé
absente lève (même contrat dans l'app, le scraper et la sentinelle). Règles et expéditeurs :
`docs/EMAIL.md`. Histoire du chantier : `docs/plans/emails-v2.md`.
