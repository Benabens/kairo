# Offres mortes et « en process » par entreprise — rapport (17/10/2026)

Test réel du 17/10 (note du vault « Copilote — test réel Millennium », points **#32**, **#39** et **#38**).
Branche `offers-health`, migrations **125** et **126** (écrites, testées en local, **non appliquées**).

## 1. Ce qui a changé

### Offres mortes (#32, #39)

- **Une annonce se vérifie au plus près de sa plateforme** (`scraper/liveness.py`) : Greenhouse et Lever
  par l'API de l'annonce (404 = retirée) ; un connecteur du registre (Workday, Eightfold…) par son propre
  `detail()` ; sinon la page — code HTTP, redirection vers une page d'erreur (`?error=true`), et contenu
  (« Page not found », « job no longer available », « n'est plus disponible »… cherchés dans le titre et
  en tête de texte seulement). **Ashby** : la page d'une annonce vivante porte son titre
  (`<title>Poste @ Société</title>`, og:title) ; une annonce retirée rend la coquille seule
  (`<title>Jobs</title>`) — c'est le « Page not found » que Ben a vu, en 200.
  Toujours `PoliteHttp` (1 req/s par hôte, robots.txt, KairoBot) par `public_client()`. Défi anti-robot,
  robots.txt fermé, panne, réponse illisible : verdict « inconnu », **jamais** « retirée ». LinkedIn / Indeed
  jamais lus. Workday / Eightfold : 404 de leur API, ou API qui ne rend plus rien pour l'annonce (« liste
  vide ») = retirée ; une adresse Workday ajoutée par un compte (sans board au registre) se lit aussi par
  l'API, la plateforme étant reconnue à l'adresse.
- **Absente du board = expirée** : chaque board liste maintenant TOUTES ses annonces au scan, avant le
  filtre de titres (`ATSBoardsSource.listings` → `run.py` écrit `*.listing.json`). Greenhouse, Lever,
  Ashby rendent leur liste entière : une annonce du catalogue qui n'y est plus est expirée. Un connecteur
  peut ne lire qu'une recherche ou s'arrêter à N pages : l'absence y est **vérifiée une par une** (25 par
  board et par nuit). Garde-fou : une liste complète vidée d'un coup (≥ 3 annonces ouvertes) n'est pas crue
  sur parole, elle se vérifie aussi. L'annonce revient dans la liste → rouverte. Rapprochement par
  identifiant d'annonce (une adresse change d'hôte : `boards.` → `job-boards.greenhouse.io`).
- **La tête de chaque compte** (ses 60 premières offres de l'Inbox) **et sa file « À envoyer »** (candidatures
  `saved`) sont interrogées une à une chaque jour (`kairo_offer_health_head`, sans celles vérifiées depuis
  moins de 20 h). Une reprise LinkedIn / Indeed : sa copie directe en décide (expirée → expirée) ; sans
  copie, **son âge** — plus de **60 jours** depuis sa date la plus récente → présumée retirée.
- **Quand** : `.github/workflows/scrape.yml`, après l'ingestion et avant le classement
  (`offers_health.py boards` puis `head`). Sans la 125, la passe se saute (exit 0).
- **Expirée = fermée, jamais supprimée** (migration 125) : `opportunity.expired_at / expired_reason /
  expired_evidence / alive_checked_at`. Sort de l'Inbox (`inbox_view`, `inbox_counts` : corps de la 032 +
  `expired_at is null`, preuve TS = SQL rejouée), des échéances d'Aujourd'hui et de la file « À envoyer ».
  Une reprise d'agrégateur copie d'une annonce retirée l'est avec elle (`copy_of_expired`), jamais une
  annonce directe.
- **Fiche** : bandeau « RETIRÉE · Annonce retirée le 17 oct. » + pourquoi + ce qui a été vu ; plus de bouton
  copilote. **Pipeline** : badge RETIRÉE sur la carte (le lieu s'efface, la société se rogne avant le badge).
- **Copilote** : `POST /batches` refuse une offre retirée (409 `offer_expired`, rien n'est créé) ;
  `GET /runs/:id` passe un remplissage vivant en `blocked` / `posting_closed` si l'annonce est retirée
  depuis — même déjà bloqué pour une autre raison (« Formulaire introuvable » sur une page morte) ; tant que
  la base dit l'annonce retirée, ni la page (`PATCH`) ni un relevé (`POST survey`, 409 `offer_expired`) ne
  le relancent ; fermé par la page seule (l'extension a vu l'annonce close, Kairo non), il reste rouvrable.
  Le panneau dit « Offre retirée : l'annonce n'est plus en ligne. » (coordonné avec la session `copilot-s5` :
  elle ne touche ni `postBatch`, ni `getRun`, ni cette ligne).

### « En process » par entreprise (#38)

- Migration **126** : `company_process` (une ligne par compte et entreprise : depuis quand, note), RLS
  `(select auth.uid())`, test à deux comptes ; ni anon ni worker. Clé = `reseau.organization_match_key`,
  posée par la base. **Alias explicites seulement** : `company_process_list` rend, pour chaque ligne, son
  nom + les alias de l'organisation du Réseau que ce nom désigne (« QRT » ↔ « Qube Research &
  Technologies » si Ben les a liés dans le Réseau) ; jamais par ressemblance (« Qube » seul ne marche pas).
- **Saisie à la main** : fiche › Plus › « Je suis en process chez X » (date, note) ; Modifier / Retirer sur
  la ligne. **Pipeline › « En process »** (à côté de « Couloirs ») : la liste, Retirer, et « Ajouter » une
  entreprise par son nom — même sans offre dans Kairo (téléphone : feuille en bas d'écran).
- **Inbox** : badge EN PROCESS sur les offres de l'entreprise (infobulle : depuis quand, note).
  **Pipeline** : même badge ; la file « À envoyer » garde ces lignes **hors du lot**, avec la raison.
- **Copilote** : la fiche pose la question avant (« Tu es déjà en process chez QRT (depuis le 12 oct.).
  Préparer quand même une nouvelle candidature ? » → « Préparer quand même » / « Annuler ») ; le serveur
  refuse sans `confirm_in_process: true` (409 `company_in_process`) — y compris si la fiche ne savait pas.
- **Gmail** : non codé (proposition § 6).

## 2. Mesure en prod (lecture seule, 17/10 au soir)

**Tête de l'Inbox de Ben (100 premières) + file « À envoyer » (20)** — passées par `liveness` sans rien
écrire : **9 mortes sur 120**, 1 inconnue.

| Où | Note | Offre | Verdict |
|---|---|---|---|
| tête | 88 | IMC Trading — Hardware Engineer Intern | API Greenhouse : annonce inconnue |
| tête | 86 | IMC Trading — 2027 Quant Research Intern (IIT Bombay) | API Greenhouse : annonce inconnue |
| tête | 86 | Pinely — Machine Learning Research (Intern) | page Ashby vide |
| tête | 85 | QRT — 2026 Internship, Quantitative Developer (LinkedIn) | reprise de 86 j sans annonce directe |
| tête | 84 | Goldman Sachs — 2027 EMEA Paris Core Quant Strats (Indeed) | reprise de 62 j sans annonce directe |
| tête | 82 | On Ag — Intern Software Engineer (Indeed) | reprise de 86 j |
| tête | 81 | Asymmetrica — Quantum Computing Intern (Indeed) | reprise de 85 j |
| tête | 79 | Virtu — 2027 Quant Strategist Intern (LinkedIn) | reprise de 86 j |
| file | — | Mistral — Applied Scientist / Research Engineer Intern (LinkedIn) | reprise de 90 j |
| tête | 85 | MongoDB — 2027 SWE Intern Dublin | **inconnu** (HTTP 503 : rien n'est conclu) |

**Boards Greenhouse / Lever / Ashby (51 boards, 4 846 offres du catalogue)** : **1 027 absentes** de leur
board aujourd'hui (21 %) — expirées au premier passage. Échantillon de 21 vérifiées une par une (Okta,
Robinhood, SpaceX, Spotify, OpenAI, IMC, Flow Traders) : **21/21 confirmées mortes**, 0 faux positif.
Pinely : 0 absente — son API Ashby liste encore ses 19 annonces (l'entreprise est passée à Workable) ;
seule la vérification de la page les attrape.

Après le premier passage en prod : Inbox et file sans ces offres ; `select expired_reason, count(*) from
opportunity where expired_at is not null group by 1` pour le décompte réel (rien n'est appliqué ici).

## 3. Mise en prod (Cowork)

1. **Appliquer 125 puis 126** (additives, rejouables ; retours arrière `supabase/rollback/125_*`, `126_*`).
2. Fusionner la PR (CI verte), déployer l'app (`./deploy.sh`). L'app tolère l'absence des migrations
   (aucune offre retirée, rien de refusé), mais l'Inbox ne les filtre qu'avec la 125.
3. Le scan du lendemain (06:00 UTC) fait la première passe ; pour ne pas attendre :
   `cd scraper && uv run python run.py --only boards && uv run python offers_health.py boards --dry-run`
   (relire le bilan) puis sans `--dry-run`, puis `offers_health.py head`. Une offre : `offers_health.py check --offer <id>`.
4. Extension : rien à reconstruire pour le refus (côté serveur) ; la nouvelle phrase du panneau part avec
   la prochaine version de l'extension (aujourd'hui elle dit « Cette annonce est fermée. »).

## 4. Ce que Ben doit tester

- Inbox : Pinely ML Research, IMC Hardware, la vieille reprise QRT 2026 ne sont plus là (après la passe).
- Ouvrir une de ces offres depuis le Pipeline (si suivie) : bandeau « Annonce retirée », pas de bouton copilote.
- Fiche d'une offre QRT › Plus › « Je suis en process chez Qube Research & Technologies » (date de l'OA,
  note) → badge EN PROCESS sur les autres offres QRT de l'Inbox ; « Candidater avec le copilote » pose la
  question ; « Préparer quand même » ouvre le copilote. Pour que « QRT » et « Qube Research &
  Technologies » soient la même entreprise : les lier dans le Réseau (fiche › Lier à une organisation).
- Même chose pour Squarepoint Capital. La file « À envoyer » doit montrer ces lignes « Hors file ».

## 5. Décisions pour Ben

- **Âge d'une reprise LinkedIn / Indeed sans annonce directe : 60 jours** (au-delà : présumée retirée).
  Aujourd'hui : 6 offres de la tête (dont Goldman Sachs à 62 j). Plus prudent : 90 jours
  (`KAIRO_AGGREGATOR_MAX_AGE_DAYS` en variable du workflow, ou `--aggregator-days`), sans code.
- Pinely a quitté Ashby pour **Workable** : éteindre le board Ashby (`registry.yaml`) — ses annonces sont
  fermées par la passe de tête — et, si Pinely t'intéresse, un connecteur Workable (sa liste publique, conditions d'utilisation à lire d'abord).

## 6. Proposé, pas codé : détection par Gmail

Le connecteur Gmail lit les e-mails des plateformes (Greenhouse, Lever, Ashby, HackerRank, CodeSignal,
Codility…) : une invitation à un OA, à un entretien ou un accusé de réception chez une entreprise sans
candidature Kairo → **proposer** « En process chez X ? » dans Aujourd'hui (jamais posé sans un clic de
Ben, comme le changement de poste du Réseau). Expéditeur + objet seulement, jamais le corps dans un
prompt ni un journal ; rapprochement par les mêmes alias explicites. À cadrer : quel compte Gmail (celui
de Ben seulement au début), quelle fréquence (la passe de nuit), et l'accord explicite de lecture.

## 7. Limites connues

- **À l'ouverture d'une fiche** (« si c'est peu coûteux ») : pas de vérification en direct. Vercel ne lit jamais
  une adresse externe (règle du dépôt) et la politesse (robots.txt, 1 req/s) vit dans le scraper ; la fiche lit
  le verdict de la nuit. Le moins coûteux et le plus juste serait l'extension : elle a déjà la vraie page
  ouverte et sait la dire close (`posting_closed`) — lui faire signaler ce cas à Kairo (`offers_health.py
  check --offer` côté worker) fermerait l'offre pour tous. À décider avec la session copilote.
- SmartRecruiters (Ubisoft, seul board, robots.txt fermé) ne donne pas de liste : seule la passe de tête.

- Workday / Eightfold / sites maison : une annonce de tête qui n'est pas dans une liste du jour est
  vérifiée par le `detail()` du connecteur ; une page en JavaScript sans API reste « inconnue ».
- Une offre d'un board sorti du registre (Jane Street et DeepMind sur Greenhouse) n'est plus listée nulle
  part : seule la passe de tête la ferme, si elle est en tête.
- Le contenu « page not found » n'a pas été relevé sur une vraie page 200 (cas réels : Ashby par le titre,
  Greenhouse par la redirection) ; la règle est tenue par un test de forme minimale.
- Les alertes e-mail ne filtrent pas l'expiration (offres de moins de 48 h : sans objet en pratique).

## 8. Commandes

```
cd scraper && uv run pytest tests/test_liveness.py tests/test_offers_health.py tests/test_board_listing.py
./tests/pg/embedded.sh up && KAIRO_TEST_DB_URL=… uv run pytest tests/test_offer_expiry_db.py tests/test_company_process_db.py
cd app && KAIRO_TEST_DB_URL=… npx tsx --test src/lib/__tests__/inbox-view-sql.test.mts   # preuve TS = SQL avec offres expirées
uv run python offers_health.py boards|head [--dry-run] · check --offer <id>
```

Captures (données de démonstration) : `captures/` — Inbox (badge), fiche en process (ligne, formulaire,
question 1440 et 390), fiche d'une offre retirée, Pipeline (badge RETIRÉE, menu « En process » 1440 et 390).

## 9. Relecture avant la PR (mp-code-review, deux axes)

Corrigé : contraste du texte secondaire dans l'encadré de la question (ink-3) ; `company_process` dans
`docs/TENANCY.md` § 2 et test à deux comptes par un vrai PostgREST (`tenancy-rest.test.mts`) ; colonne
`status` (jamais lue) retirée de la 126 ; annonce directe reconnue par `dedupe.direct_posting` ; le journal
de la CI ne nomme jamais une offre ajoutée par un compte ; `check` respecte le seuil d'âge ; lecture des
expirations par paquets de 100 (une adresse GET de 500 identifiants dépassait) ; date du formulaire à l'heure
locale ; remplissage « retirée » collant et pris même s'il était bloqué ; une exception d'un connecteur ne
coupe plus la passe ; Workday « liste vide » et adresses sans board ; entrée depuis le Pipeline ; la file
« À envoyer » connaît les annonces retirées dès le chargement ; phrase du panneau juste aussi quand c'est
l'extension qui voit l'annonce close. Gardé (justifié) : la file garde hors du lot les entreprises en process
(sinon le lot entier serait refusé par le serveur) ; badge RETIRÉE au Pipeline et échéances d'Aujourd'hui
filtrées (« sortie de l'Inbox » vaut pour tout ce qui sert à trier) ; réouverture automatique quand l'annonce
revient (sinon une absence passagère d'un board fermerait une offre pour toujours) ; seuil d'âge réglable
(décision à Ben) ; `getRun` écrit l'état bloqué (le remplissage doit vraiment s'arrêter, pas seulement
s'afficher arrêté) ; une lecture par clé à chaque interrogation du panneau (toutes les 2 s, coût négligeable).
