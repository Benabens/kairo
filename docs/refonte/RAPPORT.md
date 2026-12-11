# Refonte UX « Kravio » — état au 17/10/2026 (branche `ux-refonte-kravio`)

Référence : `design-refs/refonte/reference-kravio-crop.jpg`. Briefs : `docs/prompts/PROMPT-REFONTE-KRAVIO.md` (labo),
`docs/prompts/PROMPT-REFONTE-SUITE.md` (choix et suite). **En prod depuis le 17/10 au soir** (PR #46 et #47, main `fea4d29`) ;
migration 130 appliquée et enregistrée par Cowork ; audit `docs/audits/prelaunch/PRELAUNCH-AUDIT-2026-10-17-refonte.md`.

## Choix de Ben (labo du 17/10), appliqués

| Décision | Choix |
|---|---|
| Thème par défaut | sombre ; le clair au choix (carte du compte, Réglages › Apparence) |
| Accent du clair | périwinkle de Kairo (assombri pour tenir sur blanc) |
| Titres de section de la sidebar | petites capitales (exception écrite dans DESIGN.md) |
| Salutation | « Aujourd'hui » + la date, sans « Bonjour » ni emoji |
| Étapes du Pipeline dans la sidebar | repliées hors du Pipeline |
| Topbar | ni cloche ni engrenage |
| Densité | aérée |

## Aujourd'hui, refait (« pas de bling-bling, pas de théâtre de productivité »)

Plus de cartes de chiffres ni de graphique. Six cartes, chaque ligne mène à sa fiche : **Meilleures offres** (signaux les mieux
notés pas encore triés) · **À faire** (todo + tâches auto) · **Où j'en suis** (candidatures envoyées, dernières nouvelles d'abord,
filtre Oui / Non / En cours) · **Échéances** (12 jours) · **Réseau** (encart) · **Agenda** (semaine ou 12 jours : entretiens, tests
en ligne, dates limites, rappels). Logique pure et testée : `app/src/lib/dashboard.ts`, `app/src/lib/todo.ts`.

**À faire** : écrire une ligne (Entrée), la cocher (case animée), elle se replie dans « Terminées ». Les tâches auto (relance due,
dossier à valider ou à envoyer, réponse ou offre à traiter, test en ligne, entretien du jour ou du lendemain, date limite demain)
ne sont jamais stockées : elles disparaissent quand c'est fait ; cochée à la main, une tâche auto est « vue » jusqu'à sa prochaine
échéance.

**Stockage** : migration additive `supabase/migrations/130_todo.sql` (table `todo` par compte, RLS `(select auth.uid())`,
1 000 lignes au plus) + retour arrière `supabase/rollback/130_todo_down.sql` + tests SQL à deux comptes
(`scraper/tests/test_todo_db.py`). **Appliquée et enregistrée en prod (Cowork, 17/10).** Sans elle, la liste vivrait
dans le navigateur (« sur cet appareil ») et passe en base d'elle-même quand la table apparaît (`components/today/use-todos.ts`).

## Toute l'app dans ce langage

Un seul jeu de tokens, deux thèmes (`app/src/styles/tokens.css`) : aucun composant ne lit le thème. Cartes d'écran bordées sans
ombre (rayon 12), en-tête à icône, segments, rangées agenda dedans. Vérifié en clair et en sombre, 1440 et 390 px : Aujourd'hui,
Inbox, Pipeline, fiche d'offre, Réseau, fiche contact, Capture (et sa page téléphone), Réglages, ⌘K, Aide, connexion, pages
légales, 404. Le kanban et le copilote gardent leur fonctionnement ; seul le visuel suit les tokens.

## Mesures

- `tsc`, `eslint`, `npm test`, `next build` : voir la PR (CI).
- Tests SQL du scraper (`-k "db or tenancy"`, base locale avec 001→130) : 435 passés.
- Contrastes mesurés sur le rendu, deux thèmes : `docs/refonte/contrastes.txt` (texte ≥ 4,5:1 partout). Bords des champs de
  saisie (`--field-line`, 17/10) : ≥ 3:1 partout dans l'app, 3,35:1 au plus faible — `docs/refonte/bords-champs.txt`.
- Clavier : tout Aujourd'hui se parcourt à la touche Tab, focus visible sur chaque élément (0 manquant).
- Captures : `docs/refonte/captures/{sombre,clair}/<écran>-{1440,390}.png` (`docs/refonte/captures.mjs`).

## Ce que Ben doit tester

1. Aujourd'hui en sombre puis en clair (carte du compte › Thème clair) ; recharger : le choix tient.
2. À faire : ajouter deux tâches, en cocher une (elle se replie), la rouvrir depuis « Terminées », en supprimer une puis « Annuler ».
   Cocher une tâche auto (éclair) puis « Annuler ».
3. Où j'en suis : Oui / Non / En cours. Agenda : Semaine / 12 jours, cliquer un entretien (fiche) et un rappel (fiche contact).
4. Sidebar : déplier les étapes du Pipeline, cliquer « Entretien » (la colonne se signale).
5. 390 px (téléphone) : Aujourd'hui, Inbox, fiche.

Le labo du 17/10 reste dans `mockups/labo-refonte/` (historique des options).
