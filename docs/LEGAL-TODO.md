# Pages légales — état et reste à faire (06/10/2026, chantier 4 du lancement public)

Éditeur : **Benabens — Benjamin Abensur EI** (micro-entreprise), SIREN 130 707 144, APE 5829C, franchise en base (TVA non applicable, art. 293 B du CGI). Droit français.
Source : vault Brain, `projet/Benabens/Création micro-entreprise.md`. Tout part de `app/src/lib/legal.ts`.
**Adresse : jamais affichée** (décision de Ben du 05/12/2026) — le siège déclaré est un domicile privé.
Pages, e-mails et landing écrivent « adresse de domiciliation en cours, communiquée sur simple demande »
(`editorAddress()`), en attendant une domiciliation (point 0 ci-dessous).

Langues (05/12/2026) : anglais par défaut à `/legal/*`, français à `/fr/legal/*` (mêmes slugs, lien
« Version française » / « English version » en tête de page). L'app, en français, lie le français ;
la landing anglaise lie `/legal/*`, la française `/fr/legal/*`.

## En place
| Page | Contenu |
|---|---|
| `/legal/mentions` | éditeur, SIREN, SIRET « en cours d'attribution », APE, TVA, hébergeurs, médiation, signalement |
| `/legal/cgv` | Free / Pro 15 €/mois (offres notées par jour, dossiers par mois — plus de quota d'« échéances » depuis le 09/10 : elles sont lues une fois pour tous), payant dès la souscription (plus d'essai gratuit depuis le 09/10), commande, résiliation, rétractation, garanties légales, médiation |
| `/legal/cgu` | compte (16 ans), notes de l'IA indicatives, **Candidater** (validation de chaque envoi, responsabilité des réponses, attestations), Réseau, usages interdits |
| `/legal/confidentialite` | RGPD + nLPD : données, bases légales, **contacts de tiers du Réseau**, IA, 10 sous-traitants (Sentry et GitHub ajoutés le 09/10 — adresses à relire ; Vercel Web Analytics le 26/10), transferts, durées, droits (CNIL, PFPDT) |
| `/legal/cookies` | cookies essentiels seulement (session Supabase, `kairo-space`), stockage local, mesure d'audience sans cookie (Vercel Web Analytics), tiers (Google, Stripe) |

Au paiement : case obligatoire dans Stripe Checkout (CGV + CGU, exécution immédiate, renonciation à la
rétractation), rappel dans Réglages → Abonnement, e-mail de confirmation de commande (si Resend est branché).

## À faire par Ben avant d'encaisser
0. **Adresse de domiciliation** (obligatoire : LCEN art. 6-III pour les mentions légales, C. conso.
   L. 221-5 et L. 111-1 pour la vente à distance — une adresse « sur demande » ne suffit pas durablement).
   Prendre une domiciliation commerciale (société de domiciliation agréée, ~10-30 €/mois, ou espace de
   coworking qui domicilie), transférer le siège de l'EI au guichet unique (INPI), puis poser la ligne
   dans `EDITOR.address` (`lib/legal.ts`) : elle s'affiche alors dans les mentions, les CGV et les reçus.
1. **Médiateur de la consommation** (CM2C ou SMP, ~30-50 € pour 3 ans) : adhérer, puis remplir la
   constante `MEDIATOR` de `lib/legal.ts` (nom, adresse postale, site en `https://`). `/legal/cgv` § 10 et
   `/legal/mentions` l'affichent toutes deux (`<MediatorLine />`) ; tant qu'elle est vide elles montrent
   « adhésion en cours, coordonnées publiées ici dès réception ».
2. **SIRET** : à réception, remplacer `siret: "en cours d'attribution"` dans `lib/legal.ts` (14 chiffres).

   **Décision de Ben (09/10 au soir)** : la vente ouvre sans attendre ces deux pièces (« j'ai géré ça, ça
   arrive bientôt »). Le garde-fou qui fermait le paiement en live est retiré. En attendant, les pages
   écrivent « SIRET : en cours d'attribution » et « médiateur : adhésion en cours, coordonnées publiées ici
   dès réception » (`MEDIATOR_PENDING`). À compléter dès réception — `/api/billing/diag` les rappelle
   (`legalPending`). Risque connu de Ben : un professionnel qui vend à des particuliers doit leur indiquer
   son médiateur ; tant que l'adhésion n'est pas effective, l'information publiée est incomplète.
3. **Stripe live** au nom de l'EI (SIRET, pièce d'identité, IBAN) puis `scripts/setup-stripe-live.sh`
   (`docs/BILLING.md`). Dans le dashboard : URL des conditions = `/legal/cgv` (obligatoire pour la case du
   Checkout). Plus d'essai gratuit depuis le 09/10 : pas de rappel de fin d'essai à activer.
4. **Gemini (Capture)** : passer la clé sur l'offre payante. La politique affirme que les prestataires d'IA
   n'entraînent pas leurs modèles sur les données ; c'est faux pour l'offre gratuite de Gemini, et la Capture
   contient des données de tiers. Depuis le 13/10 (migration 115) Gemini ne lit QUE les notes du compte de
   l'éditeur ; celles des autres comptes sont lues par Claude (API Anthropic). La politique (§ 3, § 4, liste
   des sous-traitants) a été réécrite en ce sens le 13/10 : **à relire par Ben**. Ouvrir Gemini aux autres
   comptes reste conditionné à la clé payante.
5. **Signer / accepter les contrats de sous-traitance (DPA)** de Vercel, Supabase, Railway, Resend, Anthropic,
   Google, Stripe, Sentry, GitHub (un clic dans chaque console) et vérifier leurs adresses dans `lib/legal.ts`.
6. **Relecture par un juriste, recommandée avant l'ouverture.** Points à lui montrer en priorité :
   - renonciation au droit de rétractation : Kairo est-il un « contenu numérique » (renonciation possible,
     L. 221-28 13°) ou un « service numérique » (rétractation possible 14 jours, paiement au prorata) ? Le texte
     retient la première lecture. **Depuis le 09/10 il n'y a plus d'essai gratuit** (décision de Ben) : 15 €
     sont prélevés le premier jour et ce point devient central. Deux mécaniques et une recommandation
     (rétractation maintenue, remboursement intégral sous 14 jours) : `docs/PRICING-COSTS.md` § 9. Le texte
     actuel (renonciation) reste en place jusqu'à la décision de Ben ;
   - Candidater : partage de responsabilité, respect des conditions des sites employeurs ;
   - Réseau : qualification (sous-traitant de l'utilisateur) et information des personnes enregistrées ;
   - réponses sensibles des dossiers (handicap, origine, genre) : données de l'article 9 RGPD, consentement explicite ;
   - âge minimal (16 ans) et souscription par un mineur.

## Engagements écrits dans les pages, à tenir par le code ou par Ben
| Engagement | Où | Aujourd'hui |
|---|---|---|
| Suppression du compte sur demande, données effacées sous 30 jours | CGU § 2, confidentialité § 7 | à la main (e-mail), procédure : `docs/ACCOUNT-DELETION.md` — pas de bouton |
| Compte inactif 2 ans → avertissement puis effacement | confidentialité § 7 | rien d'automatique |
| Captures d'écran des formulaires gardées 90 jours | confidentialité § 7 | à faire respecter par le chantier 3 (Storage) |
| Journaux techniques ≤ 90 jours | confidentialité § 7 | à vérifier avec l'outil de suivi d'erreurs du chantier 5 |
| Réponses sensibles jamais envoyées à une IA ni journalisées | confidentialité § 2 | règle déjà tenue (CLAUDE.md), à garder dans le cloud (chantier 3) |
| Résiliation en ligne, effet en fin de période | CGV § 5 | portail Stripe (configuration Kairo créée par le script) |
| Changement de prix annoncé 30 jours avant | CGV § 8 | à la main |
| Réponse aux demandes RGPD sous un mois, aux signalements sous 7 jours | confidentialité § 8, mentions | à la main |
| E-mail de confirmation de commande | CGV § 3 | envoyé seulement si `RESEND_API_KEY` + `KAIRO_MAIL_FROM` sont posées |
| Aucun traceur ; mesure d'audience sans cookie ni identifiant persistant (Vercel Web Analytics, 26/10 ; l'adresse part sans ses paramètres, `lib/analytics.ts`) | cookies, confidentialité § 2 et § 5 | vrai aujourd'hui ; un outil d'analyse ou de suivi d'erreurs avec cookie obligerait à revoir la page (et à poser un bandeau) |

## À réécrire avant d'ouvrir l'envoi auto à d'autres comptes
La spec du copilote (§ 9.6, PR #10) ajoute un réglage « envoi auto », réservé au propriétaire en v1. Les CGU
§ 4 écrivent « Vous validez chaque envoi » et « Aucune candidature ne part sans que vous ayez relu le dossier
et confirmé l'envoi » : vrai tant que ce réglage n'existe que pour Ben. **Avant de l'ouvrir à un autre compte**,
réécrire CGU § 4 (consentement à l'envoi sans relecture, périmètre, comment l'éteindre, responsabilité
inchangée de l'utilisateur), le rappel de la politique de confidentialité § 2 (« après votre validation »), et
faire relire ce point par le juriste.

## Non fait, hors périmètre
- Registre des traitements (obligatoire, document interne) : à rédiger à partir de la politique de confidentialité.
- Version anglaise des pages.
