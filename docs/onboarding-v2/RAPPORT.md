# Accueil d'un nouveau compte, refait de bout en bout (15-16/11/2026)

> **Décision de Ben (16/11) : « C'est la B que j'aime. Mets en place toute la B. »** L'assistant en étapes est
> l'unique accueil ; A, C, le paramètre `?v=`, le cookie `kairo-onb-v`, l'aperçu `?apercu=1`, les polices de C et le
> labo sont retirés (§ 3, § 6). Les sections 1-2 et 4-5 décrivent ce qui reste vrai.

Branche `onboarding-v2`. Verdict de Ben du 15/11 : « L'écran du début c'est horrible… regarde comment marche la
première connexion chez les concurrents et refais tout ça. » Avant : `/login` → `/abonnement` → `/bienvenue` = un
seul long formulaire vertical → Aujourd'hui.

**Aucune migration.** Tout passe par les colonnes et RPC existantes (`profile`, `company_target`, `llm_job_enqueue`).

## 1. Ce que font les concurrents (vu le 15/11)

Les écrans réels sont presque tous derrière un compte ou en JS : vus par leurs pages produit et leurs centres
d'aide officiels, plus des vidéos de démonstration. Rien d'inventé ; ce qui n'a pas pu être vu est dit.

- **Jobright** : préférences en puces (fonction, type de poste dont stage, lieux et télétravail, parrainage de
  visa), puis CV lu, puis offres classées avec un score tout de suite. `jobright.ai/onboarding-v3/signup` n'affiche
  qu'un écran d'inscription ; la forme exacte de la progression n'a pas pu être vue.
- **Simplify** (help.simplify.jobs) : rôle cible en puces, lieux, CV **facultatif** qui *ajoute* au profil sans
  rien remplacer, saisie à la main possible ; la jauge « Profile Strength » et sa liste de ce qui manque arrivent
  ensuite, dans le profil, pas pendant l'accueil.
- **Aplyr** (help.aplyr.ai) : barre de progression en haut, écran qui annonce ce qu'on va régler, CV d'abord avec
  « préremplir le reste depuis mon CV » coché, étapes préremplies qu'on corrige.
- **Tsenta** (help.tsenta.com, ex-AutoJobs, distinct d'Aplyr) : CV → vérification du profil extrait → autorisation
  de travail → réglages.
- **Teal** (help.tealhq.com) : l'outil d'abord (extension, tracker avec trois offres d'exemple), le profil plus tard.

Constantes reprises : une question par écran, progression visible, puces plutôt que champs, tout est passable,
rien n'est définitif, fin sur de la valeur réelle. Écarté : les offres d'exemple de Teal (Ben : aucun chiffre ni
contenu inventé) ; la fin montre les vraies offres notées du compte, ou dit honnêtement pourquoi il n'y en a pas.

## 2. Le parcours livré

1. **Connexion** (`/login`) : Google et lien par e-mail, une phrase sur Kairo, pied légal sans la page de
   l'extension (`LegalFooter entry`).
2. **Paiement** (`/abonnement`) : même logique Stripe, dans le même cadre que la connexion (à gauche les quatre
   temps du parcours, l'étape en cours marquée ; à droite la carte). Au retour de Stripe
   (`/bienvenue?abonnement=actif`, QA du 15/11 sur main), le premier écran confirme « Ton abonnement Kairo Pro est actif ».
3. **Sept questions**, une par écran, chacune passable (« Plus tard ») et enregistrée aussitôt :
   CV → parcours (niveau, langues) → ce que tu cherches (type, domaines, phrase) → quand → où (villes, partout,
   pays sans visa / avec visa : **pèse sur la note, ne cache rien**) → entreprises (familles + recherche dans les
   175, rêve / cible) → connecter (Gmail, Kairo dans Claude → `/aide/claude`, e-mail du jour).
4. **Fin** : les cinq premières offres notées pour ce profil, lues en base toutes les 4 s jusqu'à ce qu'elles
   arrivent. Profil vide (tout passé) : « Il manque ce que tu cherches », avec le lien vers Réglages.
5. **Aujourd'hui** : liste discrète « Ton profil » (huit lignes au plus : CV, niveau et langues, ce que tu cherches,
   début et durée, où, entreprises, Gmail, Claude), chaque ligne manquante mène à sa section de Réglages
   (ancres `#ce-que-tu-cherches`, `#ou-travailler`, `#set-cibles`, `#documents`, `#courrier`). Masquable ;
   disparaît quand tout est renseigné ; jamais pour le propriétaire.

**Enregistrement et reprise.** `saveStep` fond le morceau de l'étape dans le profil (`applyOnboardingPatch`, mêmes
contrôles que la fin) et pose le cookie `kairo-onb` = `étape|espaces|compte` : la reprise ne sert qu'au compte qui
l'a posé (un autre compte sur le même navigateur repart du début). `finish` pose `onboarded_at` puis enfile
`rerank` et `rescore` : **aucun job de notation avant**, le worker ne note pas un compte dont l'accueil n'est pas fini.
Seule exception, voulue : « Connecter Gmail » (étape Connecter) enfile la lecture du Courrier (`mail_gmail`, quota
et plafonds du plan), qui ne note rien.

**Le CV** est lu dans le navigateur par des règles (`lib/cv/split` de Mon CV + `lib/onboarding-cv.ts`) : niveau
d'études le plus haut, langues, compétences, chacun avec sa ligne citée ; l'en-tête (nom, contact) n'est jamais lu.
Le PDF est déposé dans les documents du compte (même chemin que Réglages). Rien n'est envoyé à une IA.

## 3. La direction retenue : B · Assistant en étapes

Choisie par Ben le 16/11 parmi trois (A Conversation, B Assistant en étapes, C Landing → app). Plein écran, DA de
l'app : les sept étapes nommées en haut (faites en teinte d'accent et cliquables, en cours pleine, suivantes en gris ;
au téléphone, les numéros seuls à 44 px, le nom reste lu par un lecteur d'écran), une question par page, « Ton
profil » qui se remplit à droite (sous la question au téléphone), Retour · Plus tard · Continuer dans la barre du bas.
Code : `components/onboarding/assistant.tsx` (écran), `flow.tsx` (enchaînement), `steps.tsx` (questions), `entry.tsx`
(cadre de la connexion et du paiement), `styles/onboarding.css`.

**Retouches du 16/11 après la revue de captures** : à la fin, les étapes du haut ne se rouvrent plus (l'accueil est
déjà enregistré, une correction y aurait été perdue : c'est Réglages qui modifie) ; les familles d'entreprises passent
à la ligne au lieu d'être coupées au bord, en boutons `aria-pressed` (ce n'étaient pas de vrais onglets) ; le champ
de fichier du CV n'est plus un arrêt clavier sans nom ; un seul `h1` sur la connexion et le paiement (la promesse
devient un paragraphe dans un `aside`) ; « après le scan » retiré du texte de l'e-mail du jour.

## 4. Conflits et écarts à signaler

- **CV lu par des règles, pas par l'IA** (le brief disait « l'IA en tire… ») : Vercel n'appelle jamais un LLM et
  le contenu d'un CV ne quitte pas le navigateur (règles Mon CV). Ce qui n'est pas lisible n'est pas deviné.
- **Le niveau d'études devient facultatif** à l'accueil (il était exigé par l'ancien formulaire) : tout est passable.
- **Alternance et CDI** ne sont pas des espaces de Kairo : « Un premier emploi » couvre le CDI, l'alternance n'est
  pas proposée.
- **Pas d'aperçu des notes en direct** pendant les questions : la notation ne part qu'à la fin (voir § 2).
- **Lien « Extension Chrome »** : retiré du pied de la connexion et du paiement seulement ; la page reste dans
  Réglages et les pages légales (fiche du Chrome Web Store).

## 5. Vérifications

- Parcours réel d'un compte neuf, six scénarios Playwright (bureau 1440 et téléphone 390, les trois directions) :
  avec CV, sans CV, tout « Plus tard », reprise après fermeture (B après « Quand », C après « Ce que tu cherches »).
  Profil, entreprises cibles et jobs contrôlés en base ; 0 erreur console.
  Banc : `scripts/opening` (Postgres embarqué + PostgREST + passerelle `sim_gateway.mjs` : faux Auth, faux modèle,
  stockage en mémoire), tout en local.
- `tsc`, `eslint src`, `npm test` (1378 réussis, 1 sauté, après rebase sur main), `npm run build` : propres.
- Revue de captures (`design-critique`) puis corrections : contraste de l'aide d'une puce choisie (C), actions de
  « Connecter » sous leur texte au téléphone, « Modifier » à 44 px au doigt, en-tête de A opaque, titre serif
  équilibré, fin de B centrée.
- Retour de Stripe (`/abonnement?billing=success` → `/bienvenue?abonnement=actif`) : la confirmation s'affiche dans
  A, B et C, bureau et téléphone, puis disparaît à l'étape suivante ; 0 erreur console.

## 6. Le labo (retiré)

Le labo des trois directions (`mockups/labo-onboarding/`, ports 8905 et 3006) a servi au choix du 16/11 ; il est
retiré du dépôt avec l'aperçu `?apercu=1` qu'il utilisait.

## 7. Vérification du 16/11 (direction B seule, après rebase sur main)

Banc local `scripts/opening` (Postgres embarqué + PostgREST + `sim_gateway.mjs`), **build de production** servi par
`next start`, cinq comptes neufs : bureau avec CV et reprise après « Quand » ; bureau sans CV et reprise après « Ce
que tu cherches » ; bureau « Plus tard » à chaque étape ; téléphone 390 px avec CV ; téléphone « Plus tard » partout et
reprise après « Où ». Pour chacun : retour de Stripe confirmé sur le premier écran puis disparu ; profil, entreprises
cibles et jobs (`rerank`, `rescore` enfilés à la fin seulement) contrôlés en base ; fin sur les offres réelles (ou
« Il manque ce que tu cherches » si tout est passé) ; Aujourd'hui avec « Ton profil » ; compte accueilli : `/`,
`/inbox` restent, `/bienvenue` et `/bienvenue?step=cv` renvoient vers `/`. axe-core (WCAG 2.1 AA + bonnes pratiques)
sur la connexion, le paiement, les sept étapes et la fin, bureau et téléphone : 0 violation ; aucun débordement
horizontal. Console : seulement le script Vercel Analytics absent hors Vercel. `tsc`, `eslint src`, `npm test` (1378
réussis, 1 sauté), `npm run build` : propres. Logique Stripe non touchée.
