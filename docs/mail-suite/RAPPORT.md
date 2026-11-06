# Courrier — accusés encore manqués (07/11/2026)

## Diagnostic et correction

Lecture prod uniquement (`supabase db query --linked`) et Gmail uniquement via
`mail_replay.py --dry-run`; aucune écriture prod.

1. **Point72/Cubist** : l'alias existait, mais aucun domaine explicite ne prouvait Cubist ;
   `cubistsystematic.com` est désormais `mail_domains` de la firme Point72, jamais déduit du nom.
2. **Apple** : `email.apple.com` héritait du refus global de `apple.com` (service partagé). Un
   sous-domaine partagé n'est accepté que s'il est écrit exactement dans `mail_domains` pour la
   firme ; `apple.com` et les autres messages Apple restent refusés.
3. **Da Vinci** : `mail_decide` notait tout accusé d'une carte Refusé. La 202 exige une étape de
   refus datée antérieure, puis ajoute une nouvelle étape `sent` sur la même carte : le modèle
   timeline conserve les deux cycles sans créer de carte.
4. **Jump / Cloudflare** : la 200 sait déjà faire partir une carte Repéré quand elle est rattachée,
   mais l'ancien accusé était noté et les rejeux récents sont ambigus entre plusieurs cartes. La
   202 réarme les accusés notés qui visent Repéré/Refusé ; un rattachement unique passe en
   Candidaté, plusieurs vraies cartes restent à choisir (jamais de choix arbitraire).
5. **Amazon multilingue** : la preuve de citation ne couvrait que FR/EN. Les formulations écrites
   FR/DE/ES/IT/NL/PT sont reconnues sans traduction ; la fixture reprend la citation DE gardée.
6. **Amazon “Keep track…”** : le modèle pouvait le rendre `ack`; l'objet exact est désormais
   forcé à `other`, test dédié sur la réponse enregistrée.
7. **JPMorgan HackerRank** : vérifié en prod le 07/11 : le message « EMEA SEP 2027 » auparavant
   `no_title` est `applied`, rattaché à sa carte par la 200 (#131). Aucun correctif supplémentaire.

Les réponses observées sont enregistrées et anonymisées dans
`scraper/tests/fixtures/mail/missed_applications_0611.json` (domaine, objet, citation, jamais le
corps, aucune adresse personnelle).

## Rejeu prod à blanc

Le réessai base sans relire la boîte a terminé : **56** en attente avant, **4 appliqués**, **1
noté**, **51** encore en attente, rien écrit. La relecture Gmail complète a été lancée pendant 13
minutes puis interrompue : `claude-cli` n'a rendu aucune réponse (règle propriétaire respectée :
aucun basculement vers une API facturée). Elle doit être relancée après disponibilité de Claude.

État lu / résultat attendu après 202 + rejeu (les états « maintenant » ont pu évoluer depuis le
brief ; aucune mutation n'a été faite par cette session) :

| Firme | Avant du brief → après règles/rejeu |
|---|---|
| JPMorgan | `no_title` → **appliqué** (vérifié prod) |
| IMC | invitation/merci en attente → **notés sur la carte existante** (vérifié prod) |
| Snowflake | second HackerRank → **noté sur le test existant** (vérifié prod, 27/10) |
| Goldman Sachs | test `careers.gs.com` → **appliqué** (vérifié prod) |
| Apple | `domain` → domaine **official** ; autre poste reste à rattacher/ajouter, sans création arbitraire |
| Point72 | accusé Cubist absent → **lisible et prouvé Point72** à la relecture Gmail |
| Jump | Repéré → **Candidaté si rattachement unique** ; la carte Systems est déjà `applied` en prod |
| Cloudflare | Repéré → **Candidaté si rattachement unique** ; la carte Austin est déjà `applied` en prod |
| Amazon | DE `reading` → **accusé sûr** ; “Keep track…” → **noté `other`** |

Commande Cowork, après application de la 202 et disponibilité de Claude :

```sh
cd ~/Projects/kairo/scraper
uv run python mail_replay.py --user 18142fb3-2c50-439b-b672-07f75ea2f332 --dry-run --details --fresh
uv run python mail_replay.py --user 18142fb3-2c50-439b-b672-07f75ea2f332 --apply
```

## Validation

- `scraper/tests/pg/embedded.sh reset` sur port local isolé : migrations 001→202 répétées.
- Tests ciblés SQL : 83 passés ; lecture/preuve : 97 passés ; `ruff check .` vert.
- Suite scraper : **3389 passés, 68 ignorés**, 1 avertissement préexistant, 6 min 59 s.
- Migration **202**, additive, retour arrière dans `supabase/rollback/202_mail_ack_cycles_down.sql` ;
  non appliquée (Cowork uniquement).
- Skills lus/appliqués : diagnostic, TDD et revue à deux axes. La revue a fait ajouter la preuve
  stricte d'un refus daté, le statut documentaire de la 202 et les fixtures enregistrées.
