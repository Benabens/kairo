# Rattacher un entretien à une candidature (27/10/2026)

> Branche `mcp-rattacher`. Demande de Ben : « rattache l'entretien Infosys, et ça doit aussi être
> faisable par le MCP ». **Aucune migration** : `interview` (142), `application_event` (022),
> `application`, `echeance` (160), `company_alias_groups` (150), sous le jeton du compte.

## 1. Les trois outils

| Outil | Type | Ce qu'il fait | Annotations (ro / destr. / idem.) | Confirmation |
|---|---|---|---|---|
| `entretiens_a_rattacher` | lecture | les entretiens SANS candidature (le plus récent d'abord, ≤ 50), chacun avec les candidatures suivies de la même entreprise : nom normalisé identique (« même nom ») ou alias EXPLICITE du Réseau (« alias du Réseau »), jamais une ressemblance ; si l'un n'en a aucune, les noms exacts des entreprises suivies | oui / non / oui | — |
| `rattacher_entretien` | écriture | exactement le bouton « Rattacher » de la fiche (ci-dessous) | non / **oui** / oui | oui |
| `detacher_entretien` | écriture | le lien seul, comme « Candidature : Aucune » dans l'app : le parcours de la candidature et sa colonne ne bougent pas | non / **oui** / oui | oui |

Les candidatures mises de côté (`ignored`) ne sont ni proposées ni acceptées, comme dans le
formulaire de l'app. Destructif = la carte est recalculée (colonne, prochaine action) ; rejouer le
même rattachement ne change plus rien (« déjà rattaché », aucune question).

## 2. Une seule règle : celle de l'app

Le bouton « Rattacher » (`interview-form.tsx` → `store.noteInterview`) écrit : le lien
`interview.application_id`, l'étape datée de la timeline (`interviews/link.ts` : type → étape, midi
UTC du jour de l'entretien, titre en note), la carte recalculée depuis sa timeline (colonne
Entretien sauf offre / refus / sans nouvelles, étape courante, prochaine action, dates) et, pour un
entretien du jour ou à venir, son échéance (`event:<étape>`).

Pour que le MCP ne porte pas une règle différente, ce calcul est devenu UNE fonction pure de l'app :

- `app/src/lib/step-plan.ts` : `planStep` (ce que fait `store.addEvent`) et `deriveApplication`
  (ce que fait `store.syncDerived`) — le store les appelle désormais ;
- `app/src/lib/interviews/link.ts` : `planLink` = `linkEffect` + `planStep` (ce que fait
  `store.noteInterview`, qui l'appelle).

Le serveur MCP est livré seul (image `mcp/`) : `npm run sync:link` regroupe ce code de l'app
(esbuild, `scripts/sync-link.mts`) dans `src/kairo/generated/link-plan.ts`, versionné, avec
l'empreinte du regroupement. Témoins (`src/kairo/rattachement.test.mts`) : l'empreinte doit
correspondre au code actuel de l'app ; la copie rend EXACTEMENT ce que rend `planLink` de l'app
sur une grille de plus de 1 000 cas (8 colonnes × 7 types × 5 timelines × 3 instants × échéances
oui / non) ; et les `paths` de `.github/workflows/ci-mcp.yml` couvrent chaque fichier de l'app que
le regroupement contient (liste tirée du metafile d'esbuild), pour que la CI du MCP se lance quand
l'un d'eux change.

Écritures (`src/kairo/rattachement.ts`), dans l'ordre de l'app pour le lien, rejouables pour le reste :

1. le lien, EN PREMIER comme l'app, conditionné par sa valeur lue (modifié ailleurs → `conflit`,
   rien d'écrit) ;
2. la carte : UPDATE ÉTROIT des seules colonnes recalculées (`status`, `current_step`,
   `next_action`, `next_action_date`, `next_due_at`, `applied_at`, `last_contact_at`), conditionné
   par `updated_at` — jamais une ligne relue entière, donc ni dossier ni notes réécrits ;
3. l'échéance d'un entretien du jour ou à venir : `echeance`, ligne de l'app (`toRow`), id stable ;
4. l'étape EN DERNIER : `application_event`, id stable (`stableUuid`).

Tant que l'étape manque, un nouvel appel recalcule et termine : un entretien **déjà rattaché dont
l'étape manque** (panne au milieu, ou rattachement ancien fait « à la colonne seule ») n'est pas
« déjà rattaché » : l'outil propose d'ajouter l'étape (confirmation), sans réécrire le lien. L'étape
notée, rejouer ne change plus rien (testé : pannes sur l'échéance puis sur l'étape, rien en double).

Le dossier de candidature n'est jamais lu : la règle de l'app ne le consulte que pour une carte
dont le dossier est en préparation. Le calcul se fait avec une SONDE à sa place ; si la règle y
touche, seule la PRÉSENCE d'un dossier est demandée à la base (un filtre `dossier is not null`,
aucun contenu ne sort). Pas de dossier → le calcul de l'app avec « aucun dossier » (ce qu'elle lit
alors). Un dossier → l'outil répond `dossier_en_preparation` (« rattache-le depuis sa fiche dans
l'app »), sans question ni écriture — jamais un résultat calculé à moitié. Prudent : une carte
`approved` dont la dernière étape décide de tout est aussi renvoyée vers l'app (la règle lit le
dossier avant de regarder la timeline).

Paywall vérifié avant la question (`kairo_has_access`) ; propriétaire = `kairo_is_owner()`
(libellés « ton Mac » / cloud de la prochaine action, comme l'app).

## 3. Écarts connus (assumés)

- Le formulaire de l'app renvoie aussi les autres champs de l'entretien tels qu'affichés ;
  `rattacher_entretien` n'écrit que le lien.
- Comme l'app, un entretien rattaché LE JOUR MÊME est lu comme un rendez-vous du jour : prochaine
  action « Entretien technique le 27 oct. » et échéance du jour ; rattaché le lendemain, « Attendre
  la suite, relancer le … » (règle de `nextActionFor`, `timeline.ts`). Le jour de la prochaine
  action est le jour UTC (comme `store.syncDerived`), celui de l'échéance le jour à Zurich.
- Comme l'app, changer de candidature laisse l'étape notée dans l'ancienne.
- `detacher_entretien` ne dit qu'une étape reste dans le parcours que s'il l'y lit (même étape, même jour).
- Le script de la partie 4 suit l'ordre du bouton (lien, étape, carte, échéance) et refuse un
  entretien rattaché à une AUTRE candidature ; interrompu au milieu, la suite se fait depuis la
  fiche ou par `rattacher_entretien`.

## 3 bis. Tests

`src/capabilities/tools/{rattacher-entretien,detacher-entretien,entretiens-a-rattacher}.test.mts`
(banc commun `src/testing/rattacher-db.ts`, sentinelle dans les notes : rien ne sort) — dont le
passage par le moteur MRTR (question d'abord, `requestState` à usage unique), pannes et reprise,
paywall, conflit, changement de candidature, rattachement ancien sans étape ; témoins et sonde du
dossier : `src/kairo/rattachement.test.mts` ; règle pure côté app : `app/src/lib/__tests__/step-plan.test.mts`.
Évals de sélection d'outils (`evals/`, API Anthropic payante) : NON relancées ; les deux outils
d'écriture sont ajoutés à leurs listes (interdits en lecture, relance « oui, vas-y »).

## 4. Le rattachement Infosys (fait en prod le 27/10/2026, 23:49)

`app/scripts/link-interview.mts` (session du compte : lien de connexion généré par la service-role
puis échangé, toutes les écritures sous RLS ; les fonctions d'écriture de l'app — `updateInterview`,
`persistEvent`, `persistApplication`, `writeEcheance` — et `planLink`) :

```
cd app
npx tsx scripts/link-interview.mts --entretien <id> --candidature <id> --compte <e-mail> [--essai] --env-file .env.local
```

Avant → après, relu en base sous la session : entretien Infosys (technique, 27/10) → candidature
« Infosys — Summer Intern » ; carte Candidaté / Envoyée → **Entretien / Entretien technique** ;
prochaine action « Entretien technique le 27 oct. — Entretien technique InStep » (27/10) ;
timeline + « Entretien technique 27/10 » ; échéance du 27/10 (`event:…`). Second passage : « déjà
rattaché », rien d'écrit.
