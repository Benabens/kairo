# Échéances : page, bilan collé, export pour un agent IA (20/10/2026)

Demande de Ben (relayée par Cowork le 20/10) : « un endroit dans Kairo où je peux lâcher un texte comme ça, et il fait un agenda avec tout, jour par jour, et aussi en liste à puces que je peux coller à un agent IA… une feature à part avec toutes les deadlines ». Branche `agenda`, migrations 160 et 161 (écrites et testées en local, **non appliquées**). Glossaire : `CONTEXT.md` ; décision d'architecture : `docs/adr/0001-echeance-source-unique-agenda.md`.

## Ce qui change

- **Page `/echeances`** (sidebar sous Pipeline, ⌘K « Aller aux Échéances »), pour tous les comptes : entretiens (heure, durée, plateforme, lien), tests en ligne (plateforme, durée, langage, date limite exacte ou « ~ », jour prévu « à faire mercredi »), dates limites de candidature des cartes du Wishlist (lues dans le catalogue, pas recopiées), relances que la personne a datées, rappels du Réseau. Vue **jour par jour** (en retard, aujourd'hui, demain, cette semaine, plus tard, sans date) ou **liste** ; case « fait » ; « Afficher les faites » ; fiche d'une échéance (ajouter, modifier, supprimer avec confirmation dans la boîte, jamais de `confirm()` du navigateur).
- **Coller un bilan** : la personne colle son point libre ; le texte part en file (job `agenda_extract`), le worker du compte le lit, l'écran montre ce que Kairo a lu — une ligne par élément, avec sa citation — et n'écrit rien avant « Écrire N changements ». Propositions : ajouter une échéance, la mettre à jour (même entreprise, même type, autre date), cocher « fait » celle qui correspond, passer une candidature du Wishlist à Envoyée (« En attente de réponse »), passer une candidature à Refus, ou, sans candidature dans Kairo, l'ajouter au Pipeline (non coché, intitulé à taper). Une ligne avec quelque chose à vérifier (date illisible, jour de la semaine qui ne tient pas, deux candidatures possibles, jour prévu après la date limite) n'est jamais cochée d'office.
- **Copier pour un agent IA** : liste à puces Markdown par jour (heure, quoi, entreprise, durée, plateforme, langage, date limite si rangée au jour prévu, contrainte, lien), « En retard » en tête, « Sans date » à la fin. **Exporter (.ics)** : un événement par échéance datée (heure dite = instant exact ; jour seul ou « ~ » = toute la journée, marquée approximative), rappels du Réseau exclus.
- **Aujourd'hui** : les blocs Échéances et Agenda lisent la même source que la page (`useAgendaEntries`) ; « Toutes les échéances » mène à la page. L'ancienne lecture de l'agenda dans les étapes de la timeline est retirée (son test est porté sur la nouvelle voie).
- **Fiche d'une candidature** : une étape datée à venir saisie dans « Parcours » (test en ligne « à faire avant le », entretien fixé) écrit aussi son échéance (clé `event:<étape>`), pour qu'il n'existe qu'une source.

## Les règles tenues

- **Vercel n'appelle aucun modèle** : `POST /api/agenda/bilan` enfile, `GET` suit, `DELETE` ferme (bilan et lecture effacés de la ligne). Propriétaire → `claude-cli` (son Mac), autres → `sdk` avec quota, sur la voie rapide de la Capture (`FAST_LANES`).
- **Le modèle cite, le code date** : le prompt (`scraper/agenda_extract.py`) interdit tout calcul ; l'app retrouve chaque citation dans le texte (sinon l'élément est écarté et compté), lit jour / heure / durée dans le fuseau du compte (`when.ts`, Europe/Zurich, heure d'hiver comprise), garde « ~ » approximatif, laisse vide ce qu'elle ne sait pas lire et le dit.
- **Rattachement** par le nom normalisé de l'entreprise ou un alias **explicite** du Réseau, jamais par ressemblance ; deux candidatures vivantes possibles : la personne choisit. Rattachée, l'échéance prend le nom tel que la candidature l'écrit.
- **Rien d'inventé ni de bloquant** : sans la 160, l'agenda d'Aujourd'hui revient aux étapes datées de la timeline et la page le dit ; sans la 161, « Coller un bilan » répond « pas encore disponible ».

## Migrations (à appliquer par Cowork — l'app tolère leur absence, mais voir l'ordre avec mailsync)

- **160 `echeance`** : table par compte (RLS `(select auth.uid())`), « quand » cohérent (`echeance_when_check`), candidature rattachée du même compte (trigger), clé d'origine unique par compte (`event:`, `email:`, `paste:`), citation ≤ 500, 2 000 lignes par compte ; `service_role` peut lire / écrire / modifier (suivi des e-mails), pas supprimer. Reprise unique des rendez-vous à venir de la timeline (sautée si une échéance du même jour existe déjà). Additive, rejouable, retour arrière `supabase/rollback/160_echeance_down.sql`. Tests : `scraper/tests/test_echeance_db.py` (25, deux comptes).
- **161 `agenda_job`** : type `agenda_extract` ajouté à `llm_job_kind_check` **en gardant les types déjà admis** (les deux formes d'écriture lues ; illisible → la migration s'arrête sans rien changer), RPC `agenda_job_enqueue` / `agenda_job_close` / `agenda_job_purge`, cadence 20 par heure. Retour arrière `supabase/rollback/161_agenda_job_down.sql`. Tests : `scraper/tests/test_agenda_job_db.py` (10).
- 162-164 : non utilisées.

## Après la fusion (gestes de Cowork)

1. Appliquer 160 puis 161 (`supabase db push` ou SQL), les enregistrer. **Ordre avec mailsync (PR #67)** : la 160 avant que le suivi des e-mails lise son premier message — un e-mail appliqué entre sa 155 et la 160 n'aurait que son étape, sans échéance (la reprise de la 160 ignore volontairement les étapes lues dans un e-mail).
2. Déployer l'app (`./deploy.sh` depuis un worktree propre). Railway (`kairo-llm-worker`) suit main : il sert les bilans des comptes publics.
3. Mac du propriétaire : le LaunchAgent `com.ben.kairo-capture-worker` tourne depuis `~/Projects/kairo/scraper` (checkout principal) — le mettre à jour (`git pull`) puis `launchctl kickstart -k gui/$(id -u)/com.ben.kairo-capture-worker`, sinon le bilan de Ben reste « Lecture en cours » puis « pas revenue à temps ».
4. `prelaunch` avant la fusion (fonction d'IA ouverte aux comptes publics).

## Coordination avec mailsync

Contrat donné le 20/10 et accepté : mailsync n'a ni table ni page d'échéances ; sa migration 155 écrit dans `public.echeance` (`source = 'email'`, `source_key = 'email:<sha-256 du message>'`, `on conflict do nothing`, garde `to_regclass` si la 160 n'est pas encore là) et son « Annuler » supprime sa ligne par une fonction propriétaire. Une étape lue dans un e-mail n'écrit pas d'échéance côté app (`echeanceOfStep` ignore la source `email`). Sa 156 reconstruit `llm_job_kind_check` de la même façon que la 161 : l'ordre d'application ne fait perdre aucun type.

## Ce que Ben doit tester (avec son texte du 20/10)

Sur `/echeances`, « Coller un bilan », coller le bilan tel quel, « Lire le bilan ». Attendu :

| Dans le bilan | Ce que l'aperçu doit dire |
|---|---|
| Mardi 20/10 : 13h00–13h30 entretien Teams | mar. 20 oct. 13:00 · 30 min · Teams |
| avant minuit 5 épreuves en ligne, idéalement 14h–16h30 | mar. 20 oct. avant 23:59 · note « idéalement 14h–16h30 » |
| 21h30–22h00 entretien | mar. 20 oct. 21:30 · 30 min |
| Jeudi 22/10 : ~11h50 HackerRank 80 min en C++, fin de prolongation, à faire mercredi | jeu. 22 oct. avant ~11:50 · 80 min · C++ · prévu mer. 21 oct. · note « fin de prolongation » |
| avant minuit module Zap-N | jeu. 22 oct. avant 23:59 |
| ~ven 30/10 CodeSignal 70 min | ~ven. 30 oct. (sans heure) · 70 min |
| ven 6/11 15h22 HackerRank 75 min | ven. 6 nov. avant 15:22 |
| mer 18/11 22h03 CodeSignal 70 min, résultats au fil de l'eau, faire tôt | mer. 18 nov. avant 22:03 · note |
| sans date limite : HackerRank 60 min, viser cette semaine | sans date · note « viser cette semaine » |
| Fait : … | « Cocher « fait » : … » si l'échéance existe, sinon « Pas dans tes échéances » |
| En attente de réponse : … | Wishlist → Envoyée ; déjà envoyée → rien |
| Refus : … | candidature → Refus ; sans candidature → « Ajouter au Pipeline » (non coché) |

Puis : « Écrire », vérifier la page et Aujourd'hui ; « Copier pour un agent IA » et coller dans Claude ; « Exporter (.ics) » et l'ouvrir dans Calendrier. À savoir : un mot comme « mercredi » se lit à partir du jour où le bilan est collé (collé après ce mercredi, le jour prévu est signalé et pas gardé).

## Revue (mp-code-review, deux axes) — ce qui a été corrigé, ce qui est laissé

Corrigé : mise à jour par bilan qui vidait des valeurs et la clé d'origine ; heure comparée en texte (« +00:00 » ≠ « .000Z » : tout recollage proposait une mise à jour) ; jour UTC à trois endroits ; étape refusée qui laissait son échéance ; « Fait » qui ne touchait pas la candidature ; Aujourd'hui qui lisait d'autres dates limites que la page ; « cette semaine » glissante ; reprise 160 qui reprenait les étapes lues dans un e-mail ; libellés « Refus / Envoyée » au lieu des colonnes du Pipeline ; doublons (`fold`, liens, interrupteurs du worker).
Laissé, exprès : les noms `run_capture_job` / `pick_capture_jobs` / `purge_captures` du worker servent désormais les deux voies rapides (les renommer touche les tests et la doc de la Capture pour rien) ; les routes du bilan réutilisent `captureSession` (même garde : session vérifiée avant tout ce qui coûte) ; les types de l'agenda d'Aujourd'hui restent dans `dashboard.ts` ; les dates « Début / Fin » des événements suivis sont gardées dans la page (Aujourd'hui les montrait déjà).

## Défauts posés, à confirmer par Ben

- Quota des bilans pour les comptes publics : 30 / 300 par mois (`agenda_extractions_per_month`, hors offre affichée, comme la Capture), interrupteur `KAIRO_AGENDA_PUBLIC` (absent = ouvert).
- Fuseau : Europe/Zurich pour tous les comptes ; pas encore de réglage par compte (`ACCOUNT_TIME_ZONE`, une ligne à changer quand il existera).
- Politique de confidentialité mise à jour (§ 4 et sous-traitant Anthropic) : le bilan va au modèle Claude, gardé quinze minutes au plus ; date du 20/10.

## Mesures

- App : 864 tests (dont 49 pour `lib/agenda` : quand, bilan, agenda, exports, timeline), tsc, eslint, `next build` propres après rebase sur main (Entretiens #64).
- Worker : 11 tests `test_agenda_extract.py`, capture et plafonds inchangés.
- SQL : 35 tests (deux comptes) ; base locale rejouée de 001 à 161 (avec la 142) ; suite complète du scraper 2 176 tests verts.
- Bout en bout (vrai PostgREST, deux comptes) : `agenda-rest.test.mts` (3, ajouté au job CI) ; les jobs de la CI rejoués en local, verts — la CI GitHub de la PR n'a pas pu démarrer (« recent account payments have failed or your spending limit needs to be increased » : facturation GitHub du compte, à régler par Ben dans Billing & plans).
- Essai réel (CLI, abonnement, bilans fictifs) : 21 éléments sur 21 cités, 0 date calculée ; rejoués dans `readBilan`, aperçu conforme au tableau ci-dessus.
- Playwright (démo) 1440 et 390 px, sombre et clair : aucun débordement horizontal, aucune erreur console ; collage du bilan d'exemple → 9 lignes, 6 écritures sûres cochées, choix demandé pour deux entreprises à plusieurs candidatures.

## Hors de ce chantier

- Fiche d'une candidature : y lister ses échéances (aujourd'hui elles se voient dans la page et dans Aujourd'hui).
- Réglage du fuseau par compte.
- Abonnement calendrier en continu (URL .ics) au lieu d'un fichier exporté.
