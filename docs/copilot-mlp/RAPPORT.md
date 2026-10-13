# Copilote — les 11 blocages du test réel Millennium (13/10/2026)

Branche `copilot-mlp`. Source : la note du vault « Copilote — test réel Millennium (2026-10-13) ».
Rien n'est appliqué ni déployé par cette session : migrations **110** et **111** à appliquer par
Cowork, puis fusion, déploiement, reconstruction de l'extension (§ 4). Valable pour tous les
comptes : rien n'est écrit pour une personne, une école ou un employeur.

## 1. Point par point

| # | Blocage | Cause (prouvée comment) | Ce qui change |
|---|---|---|---|
| 1 | Millennium « site de l'employeur » | l'étiquette se lisait dans l'adresse seule | `platformOfOffer` (`app/src/lib/ats.ts`) : la **source** de l'offre d'abord (`ats:eightfold:…`), l'adresse ensuite. Une étiquette, qui n'ouvre aucun droit : ce que le copilote remplit se décide toujours sur la page |
| 2 | Notes perdues, offres jamais notées | **voir § 2** | migration 110 ; rien à corriger côté mise en file |
| 3 | Connexion obligatoire | Eightfold demande un compte candidat | file : « connexion requise » avant de partir (Eightfold, Workday, Oracle) ; extension : mur de connexion reconnu → `blocked` / `login_required`, rien n'y est lu, écrit ni cliqué, reprise seule quand la page montre la suite |
| 4 | Lot orphelin | le site créait le lot AVANT de savoir si une extension répondait (un essai existant le disait : « extension absente : le remplissage est créé ») | `kairo:ping` avant tout POST ; serveur : un remplissage `queued` jamais ouvert depuis 30 min est abandonné (une file entamée n'est pas touchée) |
| 5 | 4 s de silence | 4 s d'attente par identifiant, aucun état | ping à 800 ms (second essai à 1,5 s si une extension est installée) ; « préparation du copilote… » dès le clic ; un second clic ne double rien |
| 6 | Toast sans lien | `NEXT_PUBLIC_KAIRO_EXTENSION_URL` absente | lien « Guide d'installation » → `/aide/extension` (installer à la main, connecter, recharger, mettre à jour) |
| 7 | Extension muette | **voir § 3** | toute demande du site reçoit une réponse ; le site dit « Recharge-la » quand elle est installée mais muette |
| 8 | File mal ordonnée | tri par plateforme, puis dossier, puis échéance | **note corrigée puis échéance** (décision de Ben du 13/10) ; agrégateurs derrière, puis « niveau demandé au-dessus du tien » (`rank_flags` = `niveau:trop-haut`, calcul inchangé), dit sur la ligne |
| 9 | 4 offres Millennium, plafond de 2 | le plafond de l'annonce n'était lu nulle part | `scraper/apply_limits.py` + migration 111 ; file : les mieux classées partent, les autres « hors file », avec la phrase de l'annonce ; serveur : refus au-delà de N (409 `employer_limit`) |
| 10 | Google refuse la connexion dans un Chrome piloté | propre au navigateur de test | produit : le guide le dit (« dans quel navigateur ») ; rien à coder |
| 11 | « Créez votre profil » | étape du compte, hors du formulaire | reconnue (petit formulaire qui demande le nom sous un titre qui le dit) : nom prérempli « à vérifier », le bouton reste à la personne et son clic n'est PAS pris pour l'envoi ; file : « connexion requise, puis 1 clic de toi » |

## 2. Les notes Millennium (point 2)

**Cause, prouvée en prod (lecture seule) puis reproduite par un test rouge.** Ce n'est pas
l'upsert. Le 12/10 :

- 22:09:54 UTC — l'ingestion (`score.py --backend none`) crée les offres du catalogue et pose,
  pour le propriétaire, une lecture **sans note** : le verdict des règles seul (`rule_action = keep`) ;
- 22:12:32 — `kairo_reconcile_private_offers` (097) trouve donc « une lecture déjà là », qu'elle
  prend pour la lecture faite sur le texte complet, et ne déplace PAS celle de l'offre privée,
  qui portait la note ; la suppression de l'offre privée emporte cette lecture en cascade.

État constaté : les 4 lectures ont `score` NULL, `rule_action = keep`. Le journal
(`opportunity_merge_log`, 4 lignes) copie l'offre (`to_jsonb(opportunity)`), pas la lecture, qui
vit dans `opportunity_user` : **les 4 notes n'y sont pas**. Aucune sauvegarde ne les a non plus
(créées le 12/10 à 16:52, fusionnées à 22:12, entre les dumps de 02:40).

**Correction (migration 110)** : la lecture du catalogue reste la référence, mais ce qu'elle n'a
pas, celle de l'offre privée le lui donne — la note si elle n'en a aucune (même lecture que
`ranking.interest`), l'éligibilité, l'alerte déjà envoyée. Une note reprise est marquée à
recalculer (`rank_version` vide). Le journal garde désormais la lecture (`private_reading`).
7 tests (`scraper/tests/test_reconcile_notes_db.py`), dont la contre-épreuve : fonction de la 097
rétablie → 4 rouges.

**Requête de réparation des 4 offres.** Les valeurs (80 / 80 / 80 / 86) ne sont dans aucune
table : c'est à Cowork de dire laquelle avait 86. N'écrit que si la lecture n'a aucune note ;
rejouable ; `rank_version` vide → `rerank.py` recalcule la faisabilité.

```sql
with notes (catalogue_id, note) as (values
  ('864c1117-3c3e-49dd-810f-9a885b23cee2'::uuid, :note_qr_paris),   -- 2027 Quantitative Researcher Intern, Paris
  ('332c2077-c1ea-467a-bf0a-86a44bffb1d4'::uuid, :note_qr_zug),     -- 2027 Quantitative Researcher Intern, Zug
  ('7945ed3e-8d5e-4a7b-800a-7fa80033363e'::uuid, :note_qr_dublin),  -- 2027 Quantitative Researcher Intern, Dublin
  ('dab157cf-e4e2-4e44-8836-d7d25aa74649'::uuid, :note_ai_dublin)   -- 2027 Applied AI Engineer Intern, Dublin
)
update public.opportunity_user ou
   set score = n.note, base_score = n.note,
       score_reason = 'Note posée à la main le 12/10, rétablie après la fusion du 12/10 (migration 110).',
       base_reason  = 'Note posée à la main le 12/10, rétablie après la fusion du 12/10 (migration 110).',
       rank_version = null, rank_flags = '{}'
  from notes n
  join public.opportunity_merge_log m on m.catalogue_id = n.catalogue_id   -- les 4 fusions du 12/10, compte compris
 where ou.opportunity_id = n.catalogue_id and ou.user_id = m.user_id
   and ou.score is null and ou.base_score is null
returning ou.opportunity_id, ou.score;
```

À savoir avant de la lancer : ces notes étaient posées sur des offres sans description. Le
rescore de la nuit note ces 4 offres sur leur texte complet de toute façon (elles sont « sans
note, non écartées » : prioritaires). Une note rétablie avec `score_version` vide sera ensuite
refaite par l'IA comme « ancienne stratégie ». La requête ne sert donc qu'à les revoir classées
tout de suite.

**Les 1 066 offres de la première collecte.** Vérifié en prod : 1 066 offres sans note et non
écartées pour le propriétaire, dont 618 des nouveaux connecteurs (Eightfold 195, Workday 190,
Oracle 181, Jane Street 52) — exactement ce que prend `rescore.py` (`score` NULL, pas « drop »,
pas copie), lancé sans plafond par la nuit du Mac (`rescore_all.sh`, `--limit 0`). Aucune source
n'est filtrée. Comptes publics : `account_score.py` lit tout le catalogue visible du compte
(`ats:*`, `custom:*`), mis en file chaque jour par `enqueue_daily`. **Non mesurable aujourd'hui** :
aucun compte public n'a encore de lecture en prod ; établi par lecture du code et par les tests
existants (`test_sources_db` : les sources des nouveaux connecteurs sont visibles de tout compte).
Rien à corriger.

## 3. L'extension « ne répondait plus » (point 7)

Deux causes, chacune reproduite avec la vraie extension :

1. **Un service worker périmé.** Extension chargée depuis un dossier (`--load-extension`), dossier
   reconstruit, Chrome relancé : c'est l'ANCIEN service worker qui tourne — cinq relances de suite
   dans l'essai, même en changeant la version du manifeste — jusqu'à un rechargement explicite
   (`chrome://extensions` › Recharger). Or un service worker laissait sans réponse un message
   qu'il ne connaît pas : le site lit alors « The message port closed before a response was
   received », mot pour mot ce qui a été observé. Le dossier de `kairo-run` avait été reconstruit
   le 12/10 à 23:58.
2. **Chrome relancé, Kairo injoignable.** Après une relance il n'y a plus de jeton d'accès ; si
   l'échange du jeton échoue par le réseau, `kairo:batch` n'attrapait pas l'exception : aucune
   réponse du tout.

Le site prenait ces silences pour « extension absente ». Désormais (`extension/src/background/sw.ts`,
`tests/e2e/site-messages.spec.ts`) : message inconnu → `unsupported` (avec la version), mal formé →
`invalid`, panne → `offline` (la session est gardée), erreur → `server` ; et le ping dit si une
session est gardée. Côté site : vivante au ping mais muette sur la demande, ou installée et muette
→ « Recharge-la » (jamais « installe-la »).

**Pour Cowork** : après chaque `npm run build` de l'extension, la **recharger** dans
`chrome://extensions`. Relancer Chrome ne suffit pas.

## 4. Gestes de Cowork, dans l'ordre

1. **Migrations** (additives, rejouables, éprouvées sur Postgres local — 284 tests SQL verts) :
   `110_reconcile_keeps_notes.sql` puis `111_apply_limit.sql`. Le code marche sans elles : sans la
   110 la réconciliation garde son défaut ; sans la 111 aucun plafond n'est connu, rien n'est refusé.
2. (Au choix) la requête de réparation du § 2.
3. **Fusionner la PR**, puis `./deploy.sh` depuis un worktree propre de `main`. Railway redéploie
   seul (`scraper/**`). Variable nouvelle, facultative : `NEXT_PUBLIC_KAIRO_EXTENSION_ZIP` (adresse
   https, ou `/downloads/….zip`, du paquet « unpacked ») — sans elle le guide n'a pas de lien de
   téléchargement.
4. **Rattrapage des plafonds** (catalogue déjà en base), après la 111 :
   `cd scraper && uv run python apply_limits.py --backfill` (essai à blanc), puis `--apply`.
   Mesuré le 13/10 sur le catalogue réel : 59 annonces — Millennium 40 (plafond 2), ByteDance 9 et
   TikTok 8 (2), World Bank 1 (3), Brown Brothers Harriman 1 (2).
5. **Extension 0.3.0** : `cd extension && npm run build`, puis **Recharger** dans
   `chrome://extensions` (voir § 3). Paquets : `npm run package`. Le paquet du Chrome Web Store en
   attente est la 0.2.0 : la 0.3.0 sera une mise à jour, aucune autorisation nouvelle.

## 5. Ce que Ben doit tester

1. Pipeline › « À envoyer » : les Millennium en tête (dès qu'elles sont notées), « Eightfold ·
   connexion requise, puis 1 clic de toi », deux « hors file » avec la phrase de l'annonce ; les
   stages PhD en bas, « niveau demandé au-dessus du tien ».
2. Chrome sans l'extension, « Candidater avec le copilote » : toast immédiat « préparation… »,
   puis « n'est pas installée » avec « Guide d'installation » ; **aucun** lot en base
   (`select count(*) from copilot_run where state = 'queued' and created_at > now() - interval '5 minutes'`).
3. Millennium dans le vrai Chrome : annonce ouverte → « Postuler » → icône Kairo → oui pour ce
   site → le panneau dit « Ce site demande une connexion… » ; se connecter ; le copilote reprend.
   **Premier essai réel** de la reprise et de l'étape « Créez votre profil » (§ 6).

## 6. Limites, dites telles quelles

- **Eightfold derrière un compte : non enregistrable.** Le mur de connexion et « crée ton profil »
  sont éprouvés de bout en bout (vraie extension, vrai cerveau) sur un portail FICTIF à page
  unique (`extension/tests/fixtures/login-wall.html`), pas sur le gabarit réel. Si Eightfold ne
  met pas ces écrans dans un `<form>`, le mode générique ne les verra pas : à constater au premier
  essai de Ben. Aucun adaptateur Eightfold « plein périmètre » n'est écrit : après la connexion,
  c'est le mode générique (identité, coordonnées, études, CV, liens).
- **Reprise après une connexion qui change de site** (Google, Microsoft) : l'accès de l'extension à
  l'onglet (`activeTab`) tombe à la première navigation hors du site. Le panneau le dit : « si rien
  ne repart, reclique l'icône Kairo ». Aucune autorisation n'a été ajoutée au manifeste.
- **Plafonds par période** (« 3 applications within a 6-month period » — Coinbase 148 annonces,
  Figma, Optiver, Salesforce) : volontairement non lus. Les tenir demande les dates d'envoi.
- **Plafond et employeur** : rapprochés par le nom de société exact (casse et espaces près), comme
  le reste du projet (jamais de ressemblance approximative).
- **Lignes « hors file »** : vues à l'écran avec des lignes d'exemple (1440 et 390), pas avec les
  vraies données de Ben.
- **Jane Street** (`ats:janestreet:…`, formulaire Greenhouse hébergé chez l'employeur) reste
  étiqueté « site de l'employeur » dans la file : non traité ici.
