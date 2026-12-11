# Chantier — Export des données complet (18/11/2026)

Brief Cowork 20261118-183053-1891. Worktree `worktrees/export-donnees`, branche `export-donnees`.

## Objectif
`kairo_account_export()` (141) ne couvre que 26 des 88 tables par compte. Le redéfinir pour
couvrir TOUTES les tables à colonne de compte (`user_id`, `owner_id`, `added_by` → `auth.users`),
avec exclusion explicite et motivée (secrets, jetons, journaux internes), pour tous les comptes.

## Constat (mesuré en prod le 18/11, lecture seule)
- 87 tables par compte dans `public` + `reseau` ; 141 en exporte 26 ; la 223 : 78 exportées, 9 écartées (secrets, compteurs).
- Compte de Ben : `opportunity_user` = 40 339 lignes ≈ 39 Mo de JSON ; le reste ≈ 3 Mo.
  Une réponse de fonction Vercel plafonne à 4,5 Mo → **l'export actuel ne peut pas aboutir
  pour Ben** et ne passerait pas à l'échelle pour un compte public qui grossit.
- Fichiers : 5 buckets par compte (apply-documents, apply-captures, cv-adapted,
  interview-files, skill-post-images) ; la route n'en liait que 2 documents fixes.

## Conception
1. **Catalogue** `kairo_account_export_catalog()` (SQL, privé) : une ligne par table par compte
   → section, colonne de compte, exportée ou non, colonnes retirées / gardées, raison.
2. **Manifeste** `kairo_account_export()` (rate limit inchangé, 3/jour) : format
   `kairo-export-2`, compte, abonnement (liste blanche), sections + nombre de lignes,
   `not_exported` (table + raison), fichiers du compte (bucket + chemin).
3. **Pages** `kairo_account_export_page(section, after, limit)` : lignes du compte seul, par
   curseur sur la clé primaire (OFFSET mesuré à 4 s la 40e page en prod, curseur ≈ 40 ms), ≤ 1000 ; ouvert seulement si un export a été lancé dans les
   dernières 24 h (compteur `account_export`). Pas de paywall (droit d'accès).
4. **Route** : manifeste + liens signés de TOUS les fichiers (createSignedUrls par bucket).
5. **Bouton** : manifeste via la route, pages via la RPC directe (Supabase, pas de limite 4,5 Mo),
   assemble le JSON dans le navigateur et le télécharge.
6. **Test** `scraper/tests/test_account_export_db.py` : échoue si une table à colonne de compte
   n'est ni exportée ni écartée avec raison ; si un bucket n'est pas couvert ; si une colonne
   au nom de secret sort ; isolation entre deux comptes ; pages fermées sans export lancé.
7. Politique de confidentialité si elle liste le contenu.

## Étapes
- [x] 1. Tests SQL en rouge (mp-tdd)
- [x] 2. Migration 223 (vert) : 14 tests export, 924 tests SQL locaux verts, REST paywall 5/5
- [x] 3. Route + bouton + tests app ; tsc / eslint / 1 422 tests / build verts
- [x] 4. Revue mp-code-review (2 axes) : aucune fuite (isolation, injection, search_path, droits
      prouvés sur base locale) ; corrigé : curseur, exclusions trop larges (journaux des calculs
      exportés), liste blanche `opportunity`, tables filles, politique ; prelaunch : voir plus bas
- [x] 5. PR #186 ; aucune CI GitHub active sur ce diff → rejoué en local (commentaire de la PR) ;
      prelaunch 0 🔴 (`docs/audits/prelaunch/PRELAUNCH-AUDIT-2026-11-18-export.md`)
- [x] 6. Fusion (#186, `c0c36086`) + déploiement + 223 en prod (21/11), export réel sur le compte de Ben vérifié (toutes sections)

## Critère de fin
PR fusionnée, CI verte, 223 en prod (Cowork), app déployée, export téléchargé sur le compte de
Ben avec toutes les sections du manifeste présentes et complètes (compte de lignes = manifeste).

## État
- 18/11 : **migration prête : `supabase/migrations/223_account_export_complete.sql`** — à appliquer
  par Cowork, puis fusion de #186 + déploiement de l'app AUSSITÔT (l'app d'avant téléchargerait le
  manifeste seul). En attente du signal « migration appliquée ».
- 21/11 : **EN PROD.** main fusionnée, revue à deux axes (corrigé : liste blanche `mail_gmail`, lien du
  fichier révoqué après 1 min, écart de lignes dit dans le message), squash `c0c36086`. Ordre retenu :
  app déployée (compatible 141) PUIS 223 appliquée (`supabase db query --linked -f`, `migration repair
  --status applied 223`) ; fonctions de prod = local (empreintes), droits sans `anon`. Export réel sur le
  compte de Ben : `kairo-export-2`, 78/78 sections, 44 164 lignes, `mismatches` vide, 64 fichiers tous
  signés, aucune colonne de secret ; journaux Vercel sans erreur.
