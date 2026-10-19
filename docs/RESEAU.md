# Réseau — contacts, Capture et liens avec les offres

Référence active de l'espace **Réseau** de Kairo (l'historique de sa construction est dans
`docs/archive/`). Design : `DESIGN.md` § Réseau. IA de la Capture : `docs/LLM-ROUTING.md`.

## Ce que c'est
- **`/reseau`** : les contacts de Ben — recherche sans accents, groupes éditables, filtres
  organisation / tag, tri par dernier échange ou « à réchauffer », `j`/`k`/`↵`, `/`.
- **Fiche contact** (modal) : organisations actuelles ET passées avec le **type de lien**
  (`current` y travaille · `intern` stage · `past` y a travaillé · `knows_someone` connaît
  quelqu'un) et la citation de la note qui le justifie ; offres ouvertes chez ces
  organisations ; faits à garder en tête ; interactions ; rappels ; personnes liées ; cadence
  (aucune par défaut) ; coordonnées ; groupes ; tags.
- **`/capture`** (entrée de sidebar, touche `n` partout, ⌘K) : une note en vrac → l'IA propose
  une fiche → Ben relit et valide ; rien n'est écrit avant, et l'écriture est tout ou rien.
  Historique des dernières captures. Au téléphone, `/capture` sert une page légère hors shell
  (réécriture selon l'appareil, `next.config.ts` → `/capture/rapide`) ; raccourci PWA et
  partage (`manifest.ts`). Une notification LinkedIn collée (« X a commencé un nouveau poste
  chez Y ») est lue sans IA et produit une **proposition** de changement de poste.
  La note, jusqu'à 6 000 caractères, ainsi qu'un sous-ensemble des contacts existants sont
  transmis à l'IA qui la lit : Gemini pour le propriétaire ; Claude (son abonnement) quand
  Gemini ne répond pas ; Claude par l'API pour tout autre compte, dans son quota. Dans ces deux
  derniers cas la note passe par la file (`llm_job` « capture_extract »), où elle ne reste
  pas : la fiche minimale s'affiche tout de suite et se complète quand la lecture arrive, sans
  rien reprendre de ce que la personne a tapé. Un champ n'est rempli que s'il est dans la note.
  Ces transferts doivent être reflétés dans l'information de confidentialité (`lib/legal.ts`) ;
  cette documentation technique ne constitue pas une validation juridique. Sans session valide,
  les routes refusent la requête avant les fixtures et avant tout appel. Seul le bypass local
  explicite `DEV_SKIP_AUTH=true` peut exercer les fixtures sans Supabase.
- **`/reseau/chemins`** (20/10) : qui peut t'ouvrir une porte dans une entreprise — chemins prouvés, carnet
  importé (LinkedIn, Google, vCard), ton parcours, brouillon de message. Référence : `docs/CHEMINS.md`.
- **Offres** : bloc « Ton réseau ici » dans la fiche d'offre ; bloc Réseau d'Aujourd'hui
  (rappels + « N signaux 70+ où tu as un contact ») ; filtre Inbox « Avec un contact »
  (`/inbox?reseau=1`).

## Données (schéma Postgres `reseau`)
`person` (+ `tie_kind`, `tie_label`, 145), `organization`, `person_organization` (+ `relation_kind`,
`evidence`, `source_kind`, `source_ref` : la preuve du lien, 145), `organization_alias`, `fact`, `interaction`,
`reminder`, `person_link` (+ `kind`, `source_kind`, `evidence`, 145), `person_group`, `person_group_member`,
`self_tie` (ton parcours, 146), `carnet_entry` (le carnet, 147). Un lien sans type (`relation_kind` vide, migration 117) est un lien « à
préciser » : la note citait l'organisation sans dire le lien. Il n'est jamais lu comme « y
travaille » (`relationFromDb`), se précise par le sélecteur de la fiche ou par une note suivante,
et vient après les liens connus (`relationRank`). RLS propriétaire `owner_id = (select auth.uid())`. Migrations
013 → 024 (024 = nom définitif du schéma et des RPC) ; le schéma doit être exposé au Data API
(`db_schema`) pour que l'app le lise.

RPC (`public`, security invoker, refusées à `anon`) :
- `reseau_contacts_for_opportunity_v2(uuid)` — contacts liés à l'entreprise d'une offre, tous
  types de lien (v1 sans suffixe : postes actuels seulement) ;
- `reseau_network_opportunities()` — (offre, contact, organisation, type) pour les offres
  ouvertes ; lue page par page (limite PostgREST de 1 000 lignes) ;
- `reseau_organizations()`, `reseau_link_company(text, uuid)`, `reseau_unlink_company(text)` —
  le rapprochement entreprise ↔ organisation passe **uniquement** par des alias explicites
  (`reseau.organization_match_key`), jamais de fuzzy.

## Code
- Logique pure et testée : `app/src/lib/reseau/` (`capture.ts`, `relations.ts`, `reminders.ts`,
  `contacts.ts`, `network-offers.ts`, `job-change.ts`, `dates.ts`, `phone.ts`) —
  `app/src/lib/__tests__/reseau.test.mts`.
- Serveur : `lib/reseau/server.ts` (lectures tolérantes), `lib/reseau/actions.ts` (écritures,
  journal d'annulation de la Capture), `app/api/reseau/extract/` (lecture d'une note : Gemini
  pour le propriétaire, sinon file ; suivi et fermeture du job — `docs/LLM-ROUTING.md`).
  Store client séparé : `lib/reseau/store.tsx`.
- Tests SQL (Postgres embarqué `scraper/tests/pg/embedded.sh`) :
  `test_reseau_db.py`, `test_reseau_bridge_db.py`, `test_migration_024_db.py`.

## Limites connues
- En bypass dev local (service-role, sans session), les RPC filtrent sur `auth.uid()` : le bloc
  « Ton réseau ici » et les offres ouvertes sont vides en local. Pour vérifier une RPC :
  `set local role authenticated` + claims du propriétaire, dans une transaction annulée.
- Pas de suppression de contact dans l'interface (les données ne sont jamais effacées). Le carnet, lui,
  s'efface par source (Réseau › Chemins) : ce sont des données de tiers importées en masse.
