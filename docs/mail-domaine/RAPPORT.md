# Courrier — la preuve par le domaine de l'employeur (28/10/2026)

Brief « mail-domaine » de Cowork, plainte de Ben du 28/10 : « Entreprises ne se met pas à jour
avec mes mails : Pinterest et plein d'autres m'ont refusé explicitement et ça n'apparaît pas. »
Branche `mail-domaine`, migration **196** (écrite, testée en local, **non appliquée**).
Règle et refus : `docs/MAILSYNC.md` § 1 bis.

## 1. Constat (prod, lecture seule, 28/10)

- Seul le compte de Ben a du courrier. 33 messages attendaient pour une preuve ou une lecture :
  28 « domaine inconnu » (9 refus, 8 tests, 4 entretiens, 7 accusés) et 5 « lecture incertaine ».
- Les 4 refus de `pinterest.com` du 10/10 étaient lus, rattachés à leur carte, citation retrouvée,
  expéditeur authentifié — mais l'employeur n'était « prouvé » que par une plateforme, le domaine
  de l'annonce (`pinterestcareers.com`, Greenhouse) ou un domaine déjà appliqué à la main.
- Pire : appliquer un e-mail à la main rendait son domaine « connu »… pour les e-mails suivants
  seulement. Ceux déjà en attente (les trois autres refus de Pinterest) ne bougeaient jamais.
- Fonctions de prod `mail_record`, `mail_discover`, `mail_effect`… : md5 du source identique au
  dépôt (vérifié avant de les remplacer).

## 2. Ce qui change

1. **Preuve élargie** (`scraper/mail/proof.py`, même règle pour un message rattaché et une
   candidature trouvée) : en plus de `platform`, `posting`, `known`, deux preuves —
   `official` (page carrière du registre, `mail_domains` vérifié de `top_firms.yaml`, sous tous
   les noms d'une firme) et `name` (libellé du domaine = nom d'une entreprise où la personne a
   déjà une carte, ou alias explicite du Réseau, sur `.com/.net/.org/.edu` seulement ; un code pays
   passe par `mail_domains`). Refus : services grand public, services partagés (`SHARED_SENDERS`),
   agendas, autres extensions (`janestreet.careers`, `.io`, `.ch`), inclusion, début de nom, nom
   réduit, et le nom cité seul par une trouvée sans carte (revue de sécurité du 28/10).
   Le catalogue n'a pas de colonne « domaine de l'entreprise » : il prouve par l'adresse des
   annonces (`posting`).
   `mail_domains` ajouté pour DRW seulement (`drwholdings.com` → 301 vers `drw.com`, vérifié).
   Deux ATS vus au registre ajoutés aux plateformes (`tal.net` Oleeo, `talent-soft.com`), et
   AmplifyME aux plateformes de test (un test pour Millennium le 13/10).
2. **Rejeu** (`mail_redecide`, `scraper/mail/redecide.py`, `scraper/mail_redecide.py`) : la
   décision de `mail_record` / `mail_discover` sortie dans `mail_decide` / `mail_found_settle`
   (la même, pas une copie), rejouée dans l'ordre des dates, sur l'état réel ; essai à blanc par
   point de sauvegarde ; idempotent ; annulable. La preuve est refaite pour chaque message, même
   en attente de lecture. En fin de passe (`sync.finish`) seulement avec `KAIRO_MAIL_REDECIDE=1`
   (éteint par défaut : le premier rejeu se voit à blanc puis s'applique à la main).
3. **Lecture** : quelques mots d'accusé et de refus qui manquaient (« thanks for your
   application », « thank you for submitting », « we'll review », « other applicants »).
4. **Décision** (aucune preuve relâchée) : un refus sur une carte en Refusé posée à la main (sans
   étape) ou en Sans nouvelles pose son étape datée ; déjà refusée par une étape → noté ; un accusé
   dont aucune carte possible n'est en Wishlist → noté (choisir ne changerait rien).
5. **Entreprises** (`app/src/lib/timeline.ts`, `currentStepOf`) : voir § 4.
6. **Audit** : `mail_message.sender_proof` (comment l'expéditeur est prouvé) et `redecided_at`.

## 3. Essai à blanc sur la prod (lecture seule, 29/10, règles après la revue de sécurité)

`uv run python mail_redecide.py --dry-run` (sans la 196 en prod : la preuve et la lecture sont
calculées, le sort ne l'est pas) :

```
propriétaire : 33 en attente (domain 28, reading 5)
  tranchés : 23 (rejection 9, ack 7, assessment 6, interview 1) · preuve : official 8, name 7, platform 7, déjà prouvé 1 · lecture sûre : 20/23
  inchangés : 10
  sort : migration 196 absente — la base le décidera à l'application
— 1 compte(s), 23 tranché(s), sort non calculé (196 absente) — essai à blanc : rien écrit
```

**Sort prévu** — la vraie `mail_redecide` de la 196, rejouée en local sur un instantané minimal de
la prod (candidatures, offres, étapes, lignes du courrier sans objet ni citation, instantané
effacé ensuite) ; l'essai à blanc et l'application y donnent exactement le même résultat, un
second passage ne touche plus rien :

| Expéditeur | Lecture | Sort |
|---|---|---|
| pinterest.com ×4 | refus | **appliqué** (Refusé) |
| monzo.com | refus | **appliqué** |
| dataiku.com | refus | **appliqué** (carte déjà en Refusé : l'étape datée entre) |
| imc.com | refus | **appliqué** (idem) |
| mail.amazon.jobs (Amazon) | refus | **appliqué** (idem) |
| mail.amazon.jobs (AWS) | refus du 16/10 | à vérifier : carte en Wishlist (`not_sent`) |
| mail.amazon.jobs (AWS) ×2 | accusés | 1 **appliqué** (Wishlist → Candidaté), 1 lecture incertaine |
| mavensecurities.com | test | **appliqué** |
| imc.com | test | à vérifier : carte déjà en Refusé (`not_live`) |
| amplifyme.com ×4 / ×2 | tests / « assessment completed » | autre poste chez Millennium / lecture incertaine |
| infosys.com | entretien | à vérifier : plus ancien que la dernière étape (`stale`) |
| drwholdings.com | accusé (trouvée) | autre poste chez DRW |
| ashbyhq.com (Mistral) | accusé (lecture) | autre poste chez Mistral |
| us.greenhouse-mail.io (Waymo) | accusé (lecture) | noté (candidature déjà envoyée) |

Total : **10 appliqués** (8 des 9 refus), 12 à vérifier pour une autre raison, 1 noté.
**Inchangés (10)** : hudson-trading.com ×2, careers.gs.com, oracle.com (Goldman), taglitbri.global ×2,
birthrightisrael.com (trouvée sans carte : le nom cité ne prouve pas), HackerRank IMC (citation
introuvable), Resmed et Akuna (lecture toujours incertaine).

## 4. Pourquoi Entreprises n'affichait pas « Refusé »

Pas la même source que le Pipeline : le Pipeline range par la **colonne** (`application.status`),
Entreprises lisait la **dernière étape** de la timeline (`currentStepOf`). Glisser une carte en
Refusé (ou « Refusé » dans la fiche) change la colonne sans écrire d'étape. En prod, 6 cartes de
Ben : Akuna, Amazon, Da Vinci (dernière étape « envoyée » → Entreprises : en cours), Jump, Meta
(dernière étape « wishlist » → pas même comptées comme candidatures), IMC (dernière étape « test
en ligne »). Aujourd'hui leur proposait encore « Relancer ». Correctif : une issue posée à la main
(Refusé, Sans nouvelles, Offre) fait foi quand la dernière étape est d'une autre colonne ; tout le
reste ne change pas. Les 7 cartes refusées par une étape étaient déjà bien lues. Pour Pinterest,
la cause était la seule § 1 : les refus n'avaient jamais été appliqués.

## 5. Les autres raisons d'attente, au vu des vrais messages

- **ambiguous (4)** : 3 viennent de **cartes en double** au même intitulé — Pinterest « Machine
  Learning Intern 2027 (Toronto) » ×2 (créées les 04 et 06/10), Citadel « Quantitative Research
  Analyst Intern – BS/MS (Europe) » ×3 (Citadel ×1, Citadel Securities ×2). La règle est juste,
  les données non : **à fusionner par Ben**. Le 4ᵉ (accusé de Jump, deux cartes déjà envoyées) :
  désormais noté (196).
- **other_post (4, Optiver)** : intitulés internes (« AMS - QR Intern 2026/2027 ») contre ceux de
  l'annonce (« Quantitative Research Internship (2027 Start) ») — rien ne prouve laquelle :
  garder ; Ben clique « Rattacher ».
- **no_title (4)** : garder (pas de carte sans intitulé). Deux se rattacheraient avec un alias du
  Réseau : « IMC » pour IMC Trading (HackerRank « IMC Amsterdam SWE »), « JPMorganChase ».
- **not_sent (2)** : Optiver (la carte est passée en Entretien depuis : le message a été décidé sur
  l'état du jour) et Resmed (refus Workday sur une carte en Wishlist). **Proposé, pas codé** : un
  refus d'un expéditeur prouvé dont l'intitulé de la carte est écrit prouve l'envoi → l'appliquer
  (la carte passe en Refusé) ; et rejouer aussi `not_sent` / `stale` quand la carte change.
- **reading (5)** : 2 tranchés par les mots ajoutés (Mistral, Waymo) ; Akuna et Resmed restent
  incertains (citations hors des mots attendus, non lues ici) ; IMC sans citation retrouvée.

## 5 bis. Relectures

Standards (aucune entorse) et conformité au brief, puis revue de sécurité : corrigés — le nom
cité seul ne prouve plus une trouvée (une carte créée par n'importe quel domaine signé),
`name` restreint à `.com/.net/.org/.edu`, PayPal / Apple / Stripe / Shopify / Adobe ajoutés aux
services partagés, noms de `top_firms.yaml` limités à la recherche des domaines officiels, preuve
refaite pour une lecture en attente, rejeu de fin de passe éteint par défaut, une seule
correspondance preuve → `found_proof`, témoin liste des preuves base ↔ worker. Gardés et dits :
le rejeu des lectures en attente (mêmes garanties que la preuve), les mots ajoutés, les deux
assouplissements de la décision, `currentStepOf` pour tous ses lecteurs.

## 6. Tests et CI (locale ; base jetable, stubs + toutes les migrations)

- Scraper : `ruff check .`, suite complète — résultat dans la réponse à Cowork. Nouveaux :
  `tests/test_mail_proof.py` (59, dont les 26 en-têtes enregistrés anonymisés de
  `tests/fixtures/mail/domain_proof.json`), `tests/test_mail_redecide_db.py` (15), 4 dans
  `test_mail_sync.py`, 5 dans `test_mail_db.py` ; tests mis à jour quand ils écrivaient l'ancienne
  règle (`janestreet.com`, `gresearch.co.uk`, `qube-rt.com` désormais prouvés).
- App : `npm test` 1241/1241 (SQL compris), `tsc`, `eslint` (1 avertissement d'avant, hors
  branche), `next build`.
- `ci-rest` non rejouée : aucun de ses tests ne touche au courrier ni à la timeline.

## 7. À faire

**Cowork** : appliquer la **196** ; `cd scraper && uv run python mail_redecide.py --dry-run`
(avec la 196, l'essai donne le sort exact), puis `--apply` ; mettre à jour le checkout du Mac
(LaunchAgent du courrier) ; Railway suit main. Ensuite seulement, si Ben le veut, allumer le rejeu
de fin de passe (`KAIRO_MAIL_REDECIDE=1` sur le service Railway et dans le LaunchAgent).

**Ben, à décider** :
1. Le rejeu de fin de passe (`KAIRO_MAIL_REDECIDE=1`) : l'allumer après le premier `--apply` ?
2. `hudson-trading.com` (HRT) et `gs.com` (Goldman) : les confirmer → `mail_domains` ; sinon
   appliquer un de leurs e-mails (preuve `known`).
3. Le refus sur une carte en Wishlist (§ 5, AWS du 16/10, Resmed) : l'appliquer ?
4. Les doublons Pinterest et Citadel : à fusionner.
5. Les mots ajoutés, AmplifyME en plateforme de test, `SHARED_SENDERS` (un agenda ne prouve plus).
