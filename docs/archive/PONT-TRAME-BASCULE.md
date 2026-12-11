# Pont Kairo ↔ Trame — ce qui est prêt, comment basculer

> **✅ BASCULE TERMINÉE — 27/09/2026 (#47).** Migration 013 appliquée (26/09), import `--skip-seed` (2 contacts + 4 faits),
> organisations créées, schéma `trame` exposé, Google actif (client dédié « Kairo »), **app Trame basculée sur la base Kairo**
> (repo trame `a3ff009`). Détail, vérifications et rollback : CLAUDE.md, bloc « Trame BASCULÉ sur la base Kairo ».


État au 18/09/2026 (commits #32→#35). L'analyse et le plan sont dans
[PONT-TRAME.md](PONT-TRAME.md) (option A retenue) ; ce document dit ce qui est
**construit et testé hors production**, et ce qu'il reste à faire **avec le feu
vert explicite de Ben**. Rien n'a été appliqué au projet Kairo de production,
rien n'a été touché dans le projet Trame.

## Ce qui est prêt

| Pièce | Où | État |
|---|---|---|
| Migration `013_trame_schema.sql` | `supabase/migrations/` | écrite, **non appliquée en prod** ; appliquée 2× sur une base locale (idempotente) |
| Script export / import | `scraper/import_trame.py` | export Trame fait le 18/09 (lecture seule) ; import répété en local avec et sans `--skip-seed` |
| RPC du pont | `public.trame_contacts_for_opportunity(uuid)` + `trame_organizations()`, `trame_link_company(text, uuid)`, `trame_unlink_company(text)` | dans la 013, `security invoker`, refusés à `anon` |
| UI Kairo | fiche d'une offre : bloc « Ton réseau ici » (`app/src/components/modal/trame-network.tsx`) | tsc / eslint / build verts ; invisible tant que le RPC n'existe pas en prod |
| Tests | `scraper/tests/test_trame_bridge_db.py` (16, SQL), `test_import_trame.py` (5, purs) | 162 tests verts au total |

### Base locale de répétition (Phase 1 du plan)

Pas de Docker ni de Postgres sur la machine : la répétition a utilisé un
**Postgres 18 embarqué** (paquet npm `embedded-postgres`, binaire dans le
scratchpad de session, aucune installation système) avec un stub du schéma
`auth` de Supabase (`auth.users`, `auth.uid()`, rôles `anon` /
`authenticated` / `service_role`, droits par défaut sur `public`). Les
migrations Kairo 001→012 puis la 013 s'y appliquent sans modification.

Pour rejouer : lancer un Postgres, appliquer le stub puis les migrations, puis

```bash
KAIRO_TEST_DB_URL=postgresql://postgres:postgres@127.0.0.1:54329/postgres \
  uv run pytest tests/test_trame_bridge_db.py -q
```

## Ce qui a été testé, et comment

- **`trame.organization_match_key`** : `UBS` / `ubs` / ` UBS ` → `ubs` ;
  `Société Générale` → `societe generale` ; `L'Oréal` → `l oreal` ; `P&G` →
  `p g` ; `Julius Bär` → `julius bar` ; `UBS Investment Bank` garde ses mots
  (`ubs investment bank`) ; vide et NULL → vide.
- **RPC** (JWT simulé) : `ubs` et `UBS Investment Bank` (via alias) trouvent
  Marc ; un ancien poste (`end_date`) est exclu ; `UBS Group` sans alias,
  `Ubs Bank` (proche mais différent), entreprise vide et offre inconnue → 0
  ligne, **jamais de fuzzy**. Un autre utilisateur → 0 ligne ; session sans
  `sub` → 0 ligne ; rôle `anon` → `permission denied`.
- **Lier / délier** : lier `UBS Group` → UBS fait apparaître Marc ; relier au
  même org = no-op ; relier à Pictet → refus « déjà lié » ; délier l'alias
  canonique `UBS` → refus ; lier depuis un autre utilisateur vers l'org de Ben
  → refus « organisation inconnue ».
- **Trigger d'alias canonique** : chaque organisation reçoit l'alias de son
  nom ; une organisation dont le nom est déjà l'alias d'une autre est créée
  **sans** alias (collision signalée par l'import, décision manuelle).
- **`trame.search_people`** qualifié fonctionne (`marc`, `recruteuse`).
- **Import** (snapshot réel du 18/09 : 30 personnes, 9 organisations, 45
  rattachements, 51 faits, 44 interactions, 17 liens, 5 rappels, un seul
  `owner_id` = `SEED_OWNER_ID`) :
  - `--skip-seed --dry-run` puis `--skip-seed` : 2 personnes + 4 faits
    importés, 0 organisation (les deux vrais contacts, « Maire de
    Bougy-Villars » et « Trader croisé au ski », n'ont pas d'organisation) ;
    relance → **refus** (« contient déjà des lignes ») ;
  - import complet sur une seconde base : 30 / 9 / 45 / 51 / 44 / 17 / 5,
    9 alias canoniques par trigger, 0 collision, `owner_id` tous remappés ;
    RPC : `UBS` et `ubs` → 6 contacts, `Pictet` → 3, `UBS Investment Bank`,
    `Julius Bär`, `Google` → 0 ; `EXPLAIN ANALYZE` 0,2 ms.
- **UI en mode fixtures** (sans Supabase, Playwright + Chrome) : fiche
  Anthropic → bloc avec 2 contacts ; fiche Stripe → pas de bloc, bouton
  « Lier « Stripe » à une organisation Trame » qui ouvre le sélecteur ; 0
  erreur console.

## Ce qu'il reste à faire pour basculer (dans l'ordre, avec feu vert)

### 0. Sauvegardes — sans elles, on n'importe pas

1. Export Trame (déjà fait, à refaire juste avant la bascule pour le delta) :
   `cd scraper && uv run python import_trame.py export --trame-env /Users/abensurbenjamin/Projects/trame/app/.env.local`
   → `scraper/output/trame-export-<date>.json` (gitignoré ; **le garder**).
2. Sauvegarde Kairo : le free tier n'a pas de backups automatiques et
   `supabase db dump` exige Docker. Installer `libpq` (`brew install libpq`)
   puis `pg_dump "$KAIRO_DB_URL" -Fc -f kairo-avant-trame.dump` et **vérifier
   qu'il se restaure** (`pg_restore -l`). La 013 n'écrit rien dans `public`,
   mais la règle du plan est : pas de backup vérifié, pas d'import.
3. Ne rien supprimer ni modifier dans le projet Trame `ncuuwktwslvbleplulhd`
   : il reste la source et le plan de repli.

### 1. Appliquer la migration 013 sur Kairo

`supabase db push --linked` (comme pour 011 et 012 ; la commande nue, sans
`echo y |`). Vérifier dans le SQL editor : `select count(*) from trame.person`
= 0, `select * from public.trame_organizations()` = 0 ligne. **Le Data API
n'expose pas `trame`** : Kairo ne passe que par les RPC de `public`.

### 2. Importer

Il faut l'URL de connexion Postgres du projet Kairo (Dashboard → Connect,
session pooler ou connexion directe, avec le mot de passe de la base). Puis :

```bash
cd scraper
uv run python import_trame.py import --snapshot output/trame-export-<date>.json \
  --db-url "postgresql://postgres.<ref>:<mot de passe>@…:5432/postgres" \
  --owner-email <adresse du propriétaire, voir SECRETS.local.md> --skip-seed --dry-run     # 1) répétition
uv run python import_trame.py import … --skip-seed                    # 2) pour de vrai
```

**Recommandation : `--skip-seed`.** Sans lui, les 28 personnes et 9
organisations de démo (UBS, Pictet, EPFL…) arrivent dans Kairo et une offre
UBS afficherait « tu connais 6 personnes chez UBS » — faux, et c'est
exactement ce qui détruirait la confiance dans la feature. Avec lui, seuls les
2 vrais contacts (sans organisation) sont importés : le pont ne montre rien
tant que Ben n'a pas créé d'organisations et rattaché des contacts dans
Trame, puis lié des employeurs depuis Kairo. Le script refuse tout import si
`trame.*` contient déjà des lignes pour Ben (pas de fusion, pas de
suppression) : un import raté se corrige à la main avant de relancer.

### 3. Trame vers le projet Kairo

1. Dashboard Kairo → Settings → API → **Exposed schemas** : ajouter `trame`
   (PostgREST). Sans ça, l'app Trame ne voit aucune table.
2. Code Trame (3 fichiers : `src/lib/supabase/client.ts`, `server.ts`,
   `proxy-session.ts`) : passer `{ db: { schema: "trame" } }` aux
   `createBrowserClient` / `createServerClient`. Les appels `.from("person")`
   et `.rpc("search_people")` restent tels quels (résolus dans `trame`).
   Regénérer `db-types.ts` avec `--schema trame`.
3. Auth sur le projet Kairo : activer le provider **Google** (Trame se
   connecte en OAuth) et ajouter les Redirect URLs de
   `https://trame-nine.vercel.app` ; le verrou d'inscription (migration 003)
   n'accepte que l'adresse du propriétaire (voir `SECRETS.local.md`), ce qui convient.
4. Env Trame (Vercel) : `NEXT_PUBLIC_SUPABASE_URL` / `ANON_KEY` du projet
   Kairo. **Ne jamais** relancer `npm run seed` de Trame contre Kairo (il
   efface toutes les lignes du propriétaire avant de réinsérer le seed).
5. À partir de là, les migrations Trame vivent dans
   `kairo/supabase/migrations/` (source unique) — celles du dépôt Trame
   deviennent de la documentation.

### 4. Kairo : lien profond et déploiement

`NEXT_PUBLIC_TRAME_URL=https://trame-nine.vercel.app` dans `app/.env.local`
(déjà en liste blanche de `deploy.sh`), puis `./deploy.sh`. Sans cette
variable, les noms s'affichent sans lien. Le déploiement de l'UI peut se
faire avant la 013 : tant que le RPC n'existe pas, la fiche s'affiche sans
bloc (l'erreur est avalée côté serveur).

### Rollback

- Trame : remettre les anciennes variables d'environnement Vercel (le projet
  Trame est intact).
- Kairo : la 013 est additive. `drop schema trame cascade;` puis `drop
  function public.trame_contacts_for_opportunity(uuid), public.trame_organizations(),
  public.trame_link_company(text, uuid), public.trame_unlink_company(text);`
  et retirer la ligne 013 de `supabase_migrations.schema_migrations`. Aucune
  donnée Kairo n'a bougé.

## Risques

1. **Seed de démo importé par erreur** → faux « tu connais quelqu'un ». Parade :
   `--skip-seed` par défaut dans le runbook ; l'import complet n'a de sens que
   pour une base de test.
2. **Alias posé sur la mauvaise organisation** depuis Kairo. Parade : refus de
   re-pointer une clé déjà liée, bouton « Délier », alias canonique
   inamovible depuis Kairo.
3. **Collision de clé canonique** (deux organisations Trame dont les noms se
   normalisent pareil, ex. « UBS » et « U.B.S. ») : la seconde reste sans alias
   et n'apparaît jamais dans Kairo tant que ce n'est pas résolu à la main —
   l'import le signale.
4. **Auth** : Trame passe sur l'Auth de Kairo (Google OAuth + magic link) ; la
   session Trame actuelle sera perdue, il faudra se reconnecter. L'UUID Auth
   change : c'est prévu (remappage `owner_id`), mais tout ce qui aurait
   mémorisé l'ancien UUID côté Trame (aucun cas trouvé dans le code) casserait.
5. **Connexion directe à la base** : l'import exige le mot de passe Postgres
   de Kairo et une connexion 5432 (pooler en mode session, pas transaction —
   la table temporaire l'exige). Ne jamais mettre ce mot de passe dans un
   `.env` versionné.
6. **`photo_url`** : une seule valeur dans Trame, chemin d'asset relatif
   (`/assets/salome-dubois.webp`, seed) — aucun objet Storage à migrer.
7. **Version PostgreSQL** : répété sur Postgres 18 ; Supabase Kairo tourne
   sur 15/17. Aucune syntaxe propre à 18 n'est utilisée, mais le `db push`
   reste la première application sur la vraie version.
8. **Dev local de Kairo** (`DEV_SKIP_AUTH`, service role sans JWT) :
   `auth.uid()` est null, le RPC ne renvoie rien et « lier » ne trouve aucune
   organisation. Le pont ne se teste qu'avec une vraie session (prod ou
   magic link en local).
