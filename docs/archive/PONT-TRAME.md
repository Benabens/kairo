# Pont Kairo ↔ Trame

Analyse basée sur les migrations SQL présentes dans les deux dépôts. Elle ne suppose pas que les bases de production sont parfaitement alignées avec ces migrations : les comptages et contraintes doivent être vérifiés avant migration.

## 1. Représentation des entreprises et organisations

| Sujet | Kairo | Trame |
|---|---|---|
| Entité | Pas d'entité entreprise dédiée. | `organization` est une entité normalisée. |
| Nom | `opportunity.company text not null default ''`, répété sur chaque offre. | `organization.name text not null`. |
| Identité | L'offre référence seulement son propre UUID ; aucune clé d'entreprise. | `organization.id uuid`, relié aux personnes par `person_organization.org_id`. |
| Type | Aucun type d'entreprise. | `organization.kind org_kind` : `école`, `entreprise`, `club`, `event`. |
| Lien avec une personne | Aucun. | `person_organization` porte `role`, `start_date`, `end_date`, `is_primary`. `person.title` est aussi dénormalisé pour l'affichage. |
| Propriétaire/RLS | Les tables Kairo n'ont pas d'`owner_id`; tout utilisateur `authenticated` a actuellement accès à toutes les lignes. L'inscription est toutefois limitée à une adresse. | Chaque ligne porte `owner_id = auth.uid()` et les policies exigent `owner_id = auth.uid()`. |
| Déduplication du nom | Aucune : les variantes coexistent dans `opportunity.company`. | Index unique sur `(owner_id, lower(name))` : insensible à la casse, mais pas aux accents, à la ponctuation ni aux variantes métier. |
| Recherche | Pas de normalisation d'entreprise. | Extension `unaccent`, mais utilisée par la recherche plein texte des personnes/faits/interactions, pas par l'unicité des organisations. |

### Frictions de rapprochement

- **Casse et espaces** : `UBS`, `ubs` et ` UBS ` ne sont pas normalisés côté Kairo. Trame ne couvre que la casse via `lower(name)`.
- **Accents et ponctuation** : `Société Générale`/`Societe Generale`, `L'Oréal`/`L Oreal` ou `P&G`/`P & G` peuvent diverger.
- **Raisons sociales** : suffixes comme `SA`, `AG`, `Ltd`, `Inc.` ou `Group` varient selon la source.
- **Marque, division, filiale** : `UBS`, `UBS Group`, `UBS Switzerland AG` et `UBS Investment Bank` ne sont pas nécessairement la même entité juridique, mais peuvent devoir pointer vers le même réseau. Ce choix ne peut pas être déduit sûrement par une simple distance de chaînes.
- **Historique professionnel** : `person_organization.end_date` permet de distinguer un poste passé, mais une date absente ne garantit pas que le poste est encore actuel. `is_primary` et `person.title` peuvent aussi diverger de `role`.
- **Intégrité Trame** : les clés étrangères de `person_organization` ciblent les UUID, pas le couple `(owner_id, id)` ; la cohérence de propriétaire entre lignes n'est donc pas imposée par la base. Il n'existe pas non plus de contrainte anti-doublon personne–organisation.
- **Identités Auth** : deux projets Supabase ont des espaces Auth distincts. La même adresse email peut avoir deux UUID différents ; un JWT Kairo n'est pas accepté par le projet Trame.

Le rapprochement recommandé est déterministe : une clé normalisée pour les différences mécaniques, plus une table d'alias validés manuellement pour les divisions et filiales. Un fuzzy match peut suggérer un alias dans un écran d'administration, mais ne doit pas produire directement un contact dans Kairo.

## 2. Trois stratégies

Les coûts sont des ordres de grandeur pour un développeur connaissant les deux apps, hors saisie manuelle des alias.

| Option | Principe | Avantages | Inconvénients / risques | Coût initial |
|---|---|---|---|---|
| **A. Un projet Supabase, deux schémas** | Garder Kairo dans `public`, importer Trame dans `trame`, partager Auth et exposer un RPC de rapprochement. | Une seule base, un seul Auth, jointures SQL directes, pas de secret `service_role` inter-app, transaction et sauvegarde communes. Les domaines restent séparés par schéma. | Migration initiale de Trame, remappage des `owner_id`, configuration PostgREST du schéma `trame`, qualification des types/fonctions. Les migrations des deux dépôts portent déjà les mêmes numéros `001/002` : un seul dépôt doit devenir propriétaire des migrations de base. | **Moyen : 1,5–3 jours** avec répétition à blanc. |
| **B. Deux projets, Kairo lit Trame par API** | Une route serveur Kairo appelle un RPC/API Trame avec un secret serveur, ou une route Trame protégée par secret partagé. | Aucun déplacement de données, faible risque immédiat, déploiement indépendant, rollback trivial. | Deux Auth et deux projets à maintenir ; le JWT Kairo ne fonctionne pas chez Trame. Il faut donc conserver un `service_role`/secret côté serveur, filtrer explicitement l'unique propriétaire, versionner le contrat et gérer latence, panne et rotation du secret. Pas de jointure SQL entre projets. | **Faible : 0,5–1,5 jour**. |
| **C. Fusion complète** | Mettre toutes les tables dans un même schéma et faire évoluer les deux produits comme un seul modèle. | Requêtes simples et possibilité d'unifier les concepts à terme. | Couplage maximal, chevauchement des concepts `activity`/`interaction` et deux helpers de timestamps à rationaliser, migration et régression plus larges, frontière produit perdue. Chaque évolution d'une app peut affecter l'autre. | **Élevé : 4–7 jours**, puis coût de coordination permanent. |

## 3. Recommandation

**Choisir A : un projet Supabase, avec Kairo inchangé dans `public` et Trame dans `trame`.**

Pour un développeur solo, l'option B est la plus rapide aujourd'hui mais ajoute durablement le composant le plus fragile : une authentification machine entre deux projets, avec un secret puissant et un contrat réseau à maintenir. L'option A concentre l'effort dans une migration bornée d'environ 30 contacts, puis ramène l'exploitation à un seul projet, un seul utilisateur Auth et un RPC SQL.

Il ne faut pas déplacer les 14 000+ offres : le projet Kairo devient la cible, `public.opportunity` reste en place et seules les données Trame sont importées. Ce compromis conserve deux domaines lisibles sans le coût d'une fusion complète.

Architecture cible :

```text
Projet Supabase Kairo
├── public.*                 Kairo existant, inchangé
├── trame.*                  tables, types, fonctions et RLS de Trame
└── public.trame_contacts_for_opportunity(uuid)
                              RPC de lecture utilisé par Kairo
```

Toutes les futures migrations de cette base doivent avoir une source canonique unique, recommandée ici : `kairo/supabase/migrations`. Le dépôt Trame garde ses migrations historiques comme documentation, mais ne les applique plus directement au projet partagé.

## 4. Plan de migration de l'option A

### Phase 0 — Inventaire et sauvegarde

1. Relever dans chaque production : version des migrations, UUID du compte Auth, compte par table, UUID min/max et nombre de relations orphelines.
2. Faire un export complet de Trame et un snapshot/backup de Kairo. Exporter les tables Trame en conservant les UUID et les timestamps.
3. Ne supprimer ni ne modifier le projet Trame source. Le garder en lecture seule jusqu'à validation et au moins une sauvegarde restaurée avec succès.
4. Mesurer les doublons Trame : `lower(name)` côté organisations et couples personne–organisation. Les résoudre ou les documenter avant l'import.

### Phase 1 — Répétition hors production

1. Créer une base locale, une branche Supabase ou un projet temporaire depuis les migrations Kairo.
2. Ajouter une nouvelle migration, avec un identifiant non conflictuel, qui crée `trame`, ses enums, sa configuration FTS, ses fonctions, tables, index, triggers et policies avec des noms qualifiés (`trame.person`, etc.).
3. Installer `unaccent` une seule fois dans un schéma d'extensions connu et qualifier son appel. Ne pas recopier aveuglément les objets Trame actuellement créés dans `public`.
4. Configurer le Data API pour `trame` uniquement si l'app Trame interroge ses tables directement ; accorder `USAGE`/droits minimaux aux rôles nécessaires. Kairo ne doit utiliser que le RPC public du pont.

### Phase 2 — Identité et modèle de correspondance

1. Utiliser l'utilisateur Auth Kairo comme identité cible. Ne pas copier `auth.users` depuis Trame et ne pas tenter de préserver son ancien UUID Auth.
2. À l'import, remplacer chaque ancien `owner_id` Trame par l'UUID Auth Kairo. Faire ce remappage dans une table temporaire explicite, jamais par recherche implicite pendant les inserts.
3. Ajouter `trame.organization_alias` avec au minimum : `organization_id`, `owner_id`, `alias`, `match_key`, `created_at`. Activer la même RLS par propriétaire que sur le reste de Trame et imposer `unique (owner_id, match_key)` pour qu'une clé ne puisse pas pointer silencieusement vers deux organisations.
4. Calculer `match_key` par une fonction commune : minuscules, `unaccent`, ponctuation transformée en espaces, espaces consécutifs réduits, trim. Ne pas retirer automatiquement les mots métier comme `investment bank`.
5. Créer un alias pour chaque nom canonique, puis les variantes connues : par exemple `UBS Investment Bank` → organisation canonique `UBS`. Une collision doit provoquer une revue manuelle, pas un choix arbitraire.

### Phase 3 — Import Trame

Importer dans une transaction, en conservant les UUID métier, dans l'ordre des dépendances :

1. `person`, `organization` ;
2. `person_organization` ;
3. `fact`, `interaction` ;
4. `person_link` ;
5. `reminder` ;
6. `organization_alias`.

Laisser les triggers recalculer `search_tsv`. Vérifier après chaque groupe les comptes, clés étrangères, `owner_id`, dates et timestamps. Les tables Kairo ne sont pas réécrites : les 14 000+ offres ne subissent donc ni transformation ni verrouillage long.

### Phase 4 — RPC, RLS et bascule

1. Créer le RPC de lecture du pont. Préférer `security invoker` avec RLS active et droits minimaux. Si `security definer` est nécessaire, fixer le `search_path`, refuser `auth.uid() is null`, filtrer explicitement tous les `owner_id` et retirer l'exécution à `anon`/`public`.
2. Tester le RPC avec le JWT Kairo, puis vérifier qu'il retourne zéro ligne en `anon` et avec un autre utilisateur de test.
3. Pointer une version de staging de Trame vers l'URL et la clé publique du projet Kairo, avec le schéma `trame`. Refaire une connexion via Auth Kairo ; ne jamais exposer la clé `service_role` au navigateur.
4. Passer Trame brièvement en lecture seule, exporter le delta éventuel, le rejouer, puis basculer sa production.
5. Garder l'ancien projet Trame intact et réversible. Le rollback consiste à remettre les anciennes variables d'environnement ; aucune donnée Kairo n'a été déplacée.

### Risques et tests obligatoires

| Risque | Parade / test |
|---|---|
| Mauvais remappage `owner_id`, lignes invisibles sous RLS | Comparer tous les `owner_id` à l'UUID cible ; tests owner/anon/autre utilisateur. |
| Perte de relations lors de l'import | Préserver les UUID ; importer dans l'ordre ; requêtes anti-orphelins après import. |
| Collision de migrations `001/002` | Nouvelle séquence canonique dans Kairo ; ne jamais faire appliquer les deux historiques au même projet. |
| Faux positif d'organisation | Tests exacts, casse, accents, ponctuation, alias et cas négatifs ; aucune correspondance fuzzy automatique. |
| Alias ambigu entre filiale et groupe | Contrainte unique sur `match_key` et décision manuelle. Ajouter plus tard une relation parent–filiale si le besoin réel apparaît. |
| Régression Kairo sur 14 000+ offres | Aucun backfill d'`opportunity.company`. Tester le RPC sur une offre par UUID et examiner `EXPLAIN ANALYZE` ; la lecture part de la PK de l'offre puis d'un index d'alias. |
| Régression Trame | Comparer les comptes de chaque table, ouvrir plusieurs fiches, créer/modifier un contact, une interaction et un rappel, puis relire depuis une nouvelle session. |

Jeu de tests minimal du matching : `UBS`, `ubs`, ` UBS `, une variante accentuée, `UBS Investment Bank` via alias, chaîne vide, entreprise inconnue et un nom volontairement proche qui **ne doit pas** matcher.

## 5. Requête et emplacement dans Kairo

Hypothèse : chaque nom canonique et alias possède un `match_key` pré-calculé et indexé. La fonction `trame.organization_match_key(text)` ne fait que la normalisation mécanique décrite plus haut.

```sql
with target as (
  select
    o.id,
    o.company,
    trame.organization_match_key(o.company) as match_key
  from public.opportunity o
  where o.id = $1
    and btrim(o.company) <> ''
),
matched_org as (
  select distinct a.organization_id
  from target t
  join trame.organization_alias a
    on a.owner_id = auth.uid()
   and a.match_key = t.match_key
)
select
  p.id as person_id,
  p.slug,
  coalesce(
    nullif(btrim(concat_ws(' ', p.first_name, p.last_name)), ''),
    p.descriptor,
    'Contact sans nom'
  ) as person_name,
  org.name as organization_name,
  coalesce(po.role, p.title) as role,
  p.met_at,
  p.met_context,
  p.last_contact_at,
  last_i.happened_at as last_interaction_at,
  last_i.title as last_interaction_title
from matched_org m
join trame.organization org
  on org.id = m.organization_id
 and org.owner_id = auth.uid()
join trame.person_organization po
  on po.org_id = org.id
 and po.owner_id = auth.uid()
join trame.person p
  on p.id = po.person_id
 and p.owner_id = auth.uid()
left join lateral (
  select i.happened_at, i.title
  from trame.interaction i
  where i.person_id = p.id
    and i.owner_id = auth.uid()
  order by i.happened_at desc, i.created_at desc
  limit 1
) last_i on true
where po.end_date is null
order by po.is_primary desc, p.last_contact_at desc nulls last;
```

Cette requête doit être encapsulée dans `public.trame_contacts_for_opportunity(p_opportunity_id uuid)` ; le client n'envoie qu'un UUID d'offre, jamais un `owner_id`.

### UI Kairo

- Charger le RPC **uniquement à l'ouverture de `DetailModal`**, puis mettre en cache par `match_key`. Ne pas lancer une requête par ligne dans l'Inbox : avec 14 000+ offres, ce serait un N+1 inutile.
- Afficher une section **« Réseau Trame »** dans la colonne principale, après « Pourquoi ce score »/« Prochaine action » et avant « Description » ou « Activité ».
- Pour chaque résultat : nom, rôle, organisation, `met_context`/`met_at`, dernier contact, puis un lien profond `Ouvrir dans Trame` basé sur `person.slug`.
- Sans résultat, masquer la section ou afficher sobrement « Aucun contact connu dans cette organisation ». Une panne de Trame/RPC ne doit jamais bloquer l'ouverture de la fiche d'opportunité.
- Un badge dans les lignes de feed peut être ajouté plus tard uniquement à partir du cache ; le premier livrable doit rester dans la modale de détail.
