# Ce que coûte Kairo, par compte et par mois — pour décider du prix (09/10/2026)

Demande de Ben : « fait un audit de quoi coute cmb, pour decider du prix ».

> **Décidé le 09/10 au soir par Ben : grille A — 9 € par mois, 79 € par an.** Codée dans
> `app/src/lib/plans.ts` et le script Stripe. Du § 7, le point 5 (priorité des abonnés dans la
> file) est fait ; le point 1 (rattrapage à l'abonnement) vient dans une PR suivante. La
> mécanique de rétractation (§ 9) reste à trancher.

**En une phrase : le coût n'est pas ce qui fixe le prix.** Un abonné Pro coûte moins de 0,25 $
d'IA et de serveur le premier mois, moins de 0,10 $ ensuite. Ce qui pèse sur un abonnement, ce
sont les cotisations sociales de la micro-entreprise (≈ 21 % du prix) et Stripe (4 à 6 %). Les
frais fixes se couvrent avec 2 à 10 abonnés selon le prix. Le prix se décide donc sur ce que le Pro apporte —
et aujourd'hui il apporte peu (§ 7).

## 1. D'où viennent les chiffres

### Mesuré

| Donnée | Valeur | Source |
|---|---|---|
| Usage d'IA facturé en prod | **aucun** : `llm_usage`, `llm_job` et `apply_job` sont vides | base de prod, lecture seule, 09/10 — un seul compte (Ben), dont la notation passe par son abonnement Claude et n'écrit pas d'usage |
| Tokens par offre notée | 150 en entrée, 90 en sortie | `docs/PRICING-DECISIONS.md` : mesuré le 06/10 sur 600 vraies annonces, avec Haiku 4.5 |
| Catalogue visible d'un compte tiers | 4 191 offres (369 stages, 3 434 emplois, 388 programmes) sur 22 910 | base de prod, 09/10 : sources ouvertes seulement (migration 070) |
| Offres ouvertes nouvelles | 376 en 14 jours, soit **27 par jour** (5 à 47 selon le jour) | base de prod, 26/09 → 09/10 |
| Worker de notation au repos | 0,048 Go de mémoire, 0,0002 vCPU | Railway, moyenne sur 48 h, projet du 07/10 |
| Worker Candidater au repos | 0,050 Go de mémoire, 0,0025 vCPU | idem |
| Taille de la base | 96 Mo | base de prod, 09/10 |

### Tarifs officiels, relevés le 09/10/2026

| Fournisseur | Tarif | Page |
|---|---|---|
| Anthropic, Claude Haiku 5.5 | 0,10 $ par million de tokens en entrée, 0,50 $ en sortie (prompts ≤ 100 000 tokens) ; moitié prix par lots ; 5 fois plus au-delà de 100 000 tokens | platform.claude.com/docs/en/about-claude/pricing |
| Stripe, France | carte standard de l'EEE : 1,5 % + 0,25 € ; carte premium de l'EEE : 2,8 % + 0,25 € ; Royaume-Uni : 2,5 % + 0,25 € ; internationale (Suisse comprise) : 3,15 % + 0,25 € ; abonnements (Billing) : + 0,7 % ; litige : 20 € | stripe.com/fr/pricing |
| Vercel | Hobby : 0 $, usage personnel et non commercial ; Pro : 20 $ par mois, 20 $ de crédit inclus, 1 To de transfert | vercel.com/pricing |
| Supabase | Gratuit : base de 500 Mo, 1 Go de fichiers, 5 Go de sortie, 50 000 utilisateurs actifs, projet mis en pause après une semaine sans activité ; Pro : à partir de 25 $ par mois, 8 Go de disque, sauvegardes quotidiennes 7 jours | supabase.com/pricing |
| Railway | Hobby : 5 $ par mois dont 5 $ d'usage ; mémoire ≈ 10 $ par Go et par mois ; processeur ≈ 20 $ par vCPU et par mois ; sortie 0,05 $ par Go | railway.com/pricing |
| Resend | Gratuit : 3 000 e-mails par mois, 100 par jour ; Pro : 20 $ par mois pour 50 000 | resend.com/pricing |
| Google, Gemini (Capture, alias `gemini-flash-latest`) | Gemini 3.8 Flash (modèle courant d'après la page) : 0,75 $ / 3,75 $ par million de tokens jusqu'au 31/12/2026, puis 1,50 $ / 7,50 $ ; 3.5 Flash-Lite : 0,30 $ / 2,50 $ ; offre gratuite : contenus utilisés pour améliorer les produits | ai.google.dev/gemini-api/docs/pricing |
| URSSAF, micro-entrepreneur 2026 | prestations de services commerciales (BIC) : 21,2 % du chiffre d'affaires ; autres prestations (BNC) : 25,6 % | autoentrepreneur.urssaf.fr (L'essentiel du statut), urssaf.fr (évolution des taux) — relevé par recherche, la page n'a pas répondu à la lecture directe |
| Domaines | 3 domaines chez Spaceship : 26,64 $ la première année, ≈ 34 $ par an ensuite | vault `projet/Benabens/Domaines.md` |
| Change | 1 € = 1,1206 $ | BCE, taux de référence du 09/10/2026 |

### Hypothèses (à recaler dès les premiers vrais comptes)

1. **Haiku 5.5 compte ≈ 30 % de tokens en plus** que Haiku 4.5 pour le même texte
   (`docs/PRICING-DECISIONS.md`, d'après Anthropic) : 195 tokens en entrée et 117 en sortie par
   offre. Aucun appel facturé n'a encore eu lieu.
2. **Un essai à blanc de candidature** dans le cloud occupe 1 Go et 1 vCPU pendant 2 minutes :
   non mesuré (aucun n'a tourné pour un compte tiers).
3. **Une Capture** : 2 500 tokens en entrée, 500 en sortie. Non mesuré.
4. **Le copilote** : coût par formulaire jamais mesuré. Ordre de grandeur repris de
   `docs/PRICING-DECISIONS.md` pour un dossier (4 000 / 1 600 tokens) : ≈ 0,002 $ avec Haiku 5.5.
5. **Cotisations sociales** : un abonnement à un logiciel en ligne est traité ici comme une
   prestation de services commerciale (21,2 %). Si l'URSSAF la classe en BNC, c'est 25,6 %. Sans
   ACRE. À confirmer — c'est la plus grosse ligne.
6. **Part de Kairo dans les frais partagés** : un tiers des domaines ; Railway dans le crédit
   du forfait déjà payé pour Cortex.

## 2. Coûts unitaires

| Opération | Calcul | Coût |
|---|---|---|
| Une offre notée, en direct | 195 × 0,10 $ + 117 × 0,50 $, par million | 0,000078 $ |
| Une offre notée, par lot | moitié prix | 0,000039 $ |
| Un essai à blanc de candidature (hypothèse 2) | 120 s × (1 Go + 1 vCPU) | 0,0014 $ |
| Une Capture avec Gemini 3.8 Flash (hypothèse 3) | 2 500 × 0,75 $ + 500 × 3,75 $, par million | 0,0037 $ (0,0075 $ en 2027) |
| Un e-mail (lien de connexion, alerte, confirmation) | offre gratuite de Resend | 0 $ jusqu'à 3 000 par mois |

Mille offres notées coûtent 4 à 8 centimes.

## 3. Ce que coûte un compte, par mois

Ce qu'un compte tiers peut réellement faire aujourd'hui (`docs/OPENING-CHECKLIST.md` § 9) : faire
noter ses offres, préparer des dossiers. La Capture par l'IA, les alertes e-mail et le copilote
sont réservés au propriétaire : leur ligne vaut 0 aujourd'hui, et le coût « si on l'ouvre » est
donné à côté.

| Poste | Gratuit | Pro | Remarque |
|---|---|---|---|
| **Notation initiale** (une fois) | 40 offres en direct : **0,003 $** | 300 offres en direct : **0,023 $** | Sans essai gratuit, tout le monde commence en Gratuit : les 300 ne servent qu'à qui s'abonne avant sa première notation (§ 7, point 1) |
| **Notation quotidienne**, au quota | 10 par jour : 300 par mois, **0,012 $** | 150 par jour : limité par le catalogue, pas par le quota | Par lots |
| — Pro, premier mois | | tout le stock visible, 4 191 offres au plus : **0,16 $** | |
| — Pro, ensuite | | les nouvelles offres, 27 par jour : ≈ 810 par mois, **0,03 $** | Le quota de 150 par jour n'est jamais atteint en régime |
| **Dossiers** (préparation + essai à blanc, sans IA dans le cloud) | 3 par mois : **0,004 $** | 30 par mois : **0,04 $** | Hypothèse 2 |
| **Copilote** | 0 (fermé) | 0 (fermé) | S'il s'ouvre : ≈ 0,002 $ par formulaire, hypothèse 4, à mesurer |
| **Capture** par l'IA | 0 (fermée) | 0 (fermée) | Si elle s'ouvre à 60 par mois : 0,22 $, puis 0,45 $ en 2027 |
| **Alertes** e-mail | 0 (fermées) | 0 (fermées) | Si elles s'ouvrent : des e-mails Resend, gratuits jusqu'à 3 000 par mois |
| **Total, premier mois, au maximum** | **≈ 0,02 $** | **≈ 0,23 $** | |
| **Total, mois suivants, au maximum** | **≈ 0,016 $** | **≈ 0,07 $** | |
| Plafond codé par compte | 0,50 $ | 4 $ | Très au-dessus du coût réel : c'est un garde-fou contre l'abus, pas un budget |

À retenir :
- **1 000 comptes gratuits** au maximum de leurs quotas coûtent ≈ 16 $ par mois (14 €). Un
  compte gratuit endormi depuis 30 jours n'est plus noté.
- **Le Pro est limité par le catalogue, pas par son quota** : 27 offres nouvelles par jour,
  toutes catégories confondues, avant même le tri par le profil. Le « 150 par jour » se vend
  mal parce qu'il ne se remplit pas.
- Chaque compte ajoute aussi quelques e-mails de connexion par mois et, par estimation, moins
  de 2 Mo de base par an : sans effet tant que les offres gratuites de Resend et de Supabase
  tiennent (§ 4).

## 4. Frais fixes, par mois

| Poste | Aujourd'hui | Quand ça change | Montant |
|---|---|---|---|
| Vercel Pro | obligatoire pour vendre (Hobby = non commercial) | dès l'ouverture avec le Pro | 20 $ = 17,85 € |
| Railway (deux workers) | 1,04 $ d'usage au repos, dans le crédit du forfait Hobby payé pour Cortex | un forfait de plus si Cortex consomme le crédit | 0 à 5 $ |
| Domaine | un tiers de 34 $ par an | — | 0,94 $ = 0,84 € |
| Médiateur de la consommation | 30 à 50 € pour 3 ans | — | ≈ 1,1 € |
| Supabase | gratuit (96 Mo sur 500) | base > 500 Mo, fichiers > 1 Go, ou choix de ne plus dépendre de l'offre gratuite avec des clients | 0 puis 25 $ = 22,31 € |
| Resend | gratuit | plus de 100 e-mails par jour (≈ 60 connexions quotidiennes, ou les alertes ouvertes) | 0 puis 20 $ = 17,85 € |
| Sentry, sonde, Turnstile, GitHub Actions | offres gratuites | — | 0 |
| IA du catalogue (échéances, exigences, notes de Ben) | abonnement Claude de Ben, hors Kairo | — | 0 |

| Palier | Total |
|---|---|
| **Minimal** (ouverture) | **≈ 21 € par mois** |
| + Supabase Pro | ≈ 43 € par mois |
| + Resend Pro | ≈ 61 € par mois |

Non compté : le temps de Ben, son abonnement Claude, et l'impôt sur le revenu.

## 5. Ce qu'un abonné rapporte vraiment

Pour un abonnement mensuel, carte standard de l'EEE, cotisations à 21,2 %, 0,07 $ de coût
variable :

| Prix | Stripe (1,5 % + 0,25 € + 0,7 %) | Cotisations sociales | IA et serveur | **Reste** | Reste si carte suisse ou hors EEE | Reste si BNC (25,6 %) |
|---|---|---|---|---|---|---|
| 9 € | 0,45 € | 1,91 € | 0,06 € | **6,58 €** | 6,43 € | 6,19 € |
| 15 € | 0,58 € | 3,18 € | 0,06 € | **11,18 €** | 10,93 € | 10,52 € |
| 19 € | 0,67 € | 4,03 € | 0,06 € | **14,24 €** | 13,93 € | 13,41 € |

- Les 0,25 € fixes de Stripe pèsent 2,8 % d'un abonnement à 9 €, 1,3 % à 19 €.
- La cible de départ paie souvent avec une carte suisse : compter 3,15 % au lieu de 1,5 %.
- Un remboursement intégral (§ 8) coûte les frais Stripe, qui ne sont pas rendus (0,45 à
  0,67 €), plus au pire 0,17 € d'IA.

## 6. Seuil de rentabilité

Nombre d'abonnés mensuels qui couvrent les frais fixes :

| Prix | Frais minimaux (21 €) | + Supabase Pro (43 €) | + Resend Pro (61 €) |
|---|---|---|---|
| 9 € | 4 | 7 | 10 |
| 15 € | 2 | 4 | 6 |
| 19 € | 2 | 4 | 5 |

Mille comptes gratuits ajoutent 14 € par mois : un ou deux abonnés de plus. **Kairo est
rentable dès une poignée d'abonnés, quel que soit le prix retenu.** La question n'est pas
« combien pour couvrir », c'est « combien de personnes paieront, et pour quoi ».

## 7. Ce que le Pro devrait contenir pour valoir son prix

Aujourd'hui le Pro vend du volume (150 offres notées par jour au lieu de 10, 30 dossiers au
lieu de 3), et ce volume ne se remplit pas : le catalogue visible apporte 27 offres par jour.
Pour quelqu'un qui cherche un stage, la différence entre Gratuit et Pro est presque invisible
après le premier mois.

Ce qui en ferait une offre, classé par rapport valeur / coût :

| # | Contenu | Coût par abonné et par mois | Travail |
|---|---|---|---|
| 1 | **Rattrapage à l'abonnement** : les 300 meilleures offres notées dans la minute qui suit le paiement (aujourd'hui, s'abonner ne change rien d'immédiat) | 0,023 $, une fois | petit |
| 2 | **Alertes e-mail** : une offre au-dessus de ton seuil, un e-mail tout de suite — et un rappel avant une échéance | 0 $, puis Resend Pro (frais fixe) | moyen : les alertes ne partent aujourd'hui que vers Ben |
| 3 | **Capture par l'IA** du Réseau, avec un quota (par exemple 60 par mois) | ≤ 0,22 $ (0,45 $ en 2027) | petit, mais clé Gemini payante d'abord (l'offre gratuite réutilise les contenus) |
| 4 | **Copilote de candidature** : l'extension qui remplit le formulaire — c'est la seule chose pour laquelle un étudiant paie sans hésiter | ≈ 0,002 $ par formulaire, à mesurer | gros : jalon S4, encore réservé au propriétaire |
| 5 | **Priorité dans la file** : la notation d'un abonné passe devant | 0 $ | petit |
| 6 | Tout le catalogue noté, sans quota du jour | ≤ 0,16 $ le premier mois | petit (le quota ne limite déjà presque rien) |

Avec 1, 2 et 5, le Pro devient défendable ; avec 4, il se vend. Sans rien de tout cela, il
vaut le prix d'un pourboire.

## 8. Trois grilles

Annuel = huit à neuf mois payés pour douze ; en annuel, les frais Stripe tombent à ≈ 2,5 % du prix.

| Grille | Mensuel | Annuel | Reste par mois (mensuel / annuel) | Pour | Contre |
|---|---|---|---|---|---|
| **A — étudiant** | **9 €** | **79 €** (6,58 € par mois, −27 %) | 6,58 € / 4,96 € | Prix qu'un étudiant paie sans demander à personne ; cohérent avec un Pro qui n'apporte que du volume ; meilleur taux de passage du Gratuit au Pro | Les 0,25 € de Stripe pèsent ; il faut 7 abonnés pour porter Supabase Pro ; remonter un prix plus tard est difficile |
| **B — actuel** | **15 €** | **120 €** (10 € par mois, −33 %) | 11,18 € / 7,58 € | Déjà dans le code et les CGV ; sous les outils de candidature américains cités dans `docs/PRICING-DECISIONS.md` ; marge confortable | Ne se justifie pas avec le Pro d'aujourd'hui ; sans essai gratuit, 15 € prélevés le premier jour pour du volume, c'est un taux de remboursement élevé |
| **C — avec copilote** | **19 €** | **149 €** (12,42 € par mois, −35 %) | 14,24 € / 9,43 € | Tient si le Pro contient le copilote, les alertes et la Capture ; laisse de la place pour un tarif étudiant | Invendable avant le jalon S4 |

Deux remarques qui valent pour les trois :
- **La recherche de stage est saisonnière.** Un abonné mensuel s'en va quand il a signé.
  L'annuel, ou un « pass saison » de quatre mois, colle mieux à l'usage qu'un mensuel sans fin.
- **Sans essai gratuit, c'est le plan Gratuit qui sert d'essai** — et le remboursement sous
  14 jours (ci-dessous) qui rassure au moment de payer.

**Ma recommandation** : ouvrir en **grille A (9 € par mois, 79 € par an)** avec les points 1 et 5
du § 7 faits avant l'ouverture, et passer à 15 € pour les nouveaux abonnés quand les alertes et
le copilote sont dans le Pro. Garder 15 € dès maintenant n'est pas une erreur de coût — la
marge est là dans les trois cas — c'est un pari sur une offre qui n'existe pas encore.

## 9. Sans essai gratuit : le droit de rétractation

Décision de Ben (09/10) : « jveux pas d'essaie de 7 jours on passe direct en abonnement ».
L'essai est retiré du code, des CGV et de Réglages. L'essai « limitait l'enjeu » de la
rétractation (`docs/LEGAL-TODO.md`) ; sans lui, 15 € sont prélevés le premier jour et la
question devient centrale. Je ne suis pas juriste : voici les deux mécaniques, et celle que je
recommande de faire valider.

| | A. Renonciation expresse (texte actuel) | B. Rétractation maintenue, remboursement |
|---|---|---|
| Principe | À la commande, le client coche : « je demande que le service commence tout de suite et je renonce à mon droit de rétractation » | À la commande, le client coche : « je demande que le service commence tout de suite ». Il garde 14 jours pour se rétracter ; il est remboursé |
| Fondement invoqué | Exception du contenu numérique fourni sans support matériel (art. L. 221-28, 13°) | Régime des services commencés à la demande du client pendant le délai (art. L. 221-25) : la loi permet de ne facturer que la part déjà fournie |
| Fragilité | Kairo ressemble plus à un *service* numérique qu'à un *contenu* numérique : la renonciation pourrait ne pas tenir. C'est le point déjà signalé au juriste | Aucune de principe ; il faut fournir le formulaire type de rétractation et dire comment l'exercer |
| Coût | 0, tant que personne ne conteste | Par remboursement : les frais Stripe (0,45 à 0,67 €) et au pire 0,17 € d'IA |
| Effet commercial | Aucun filet pour le client, juste après la suppression de l'essai | « Remboursé sous 14 jours, sur simple e-mail » : remplace l'essai |

**Recommandation : B, en remboursement intégral** plutôt qu'au prorata — plus simple à
expliquer et à exécuter (un clic dans Stripe), plus généreux que ce que la loi demande, et sans
calcul contestable. Un seul remboursement par personne. À écrire, une fois décidé : CGV § 6,
la phrase de la case de la page de paiement (`checkoutConsentText`), l'e-mail de confirmation,
la ligne de Réglages → Abonnement, le formulaire type de rétractation en annexe des CGV, et une
procédure de remboursement à côté de `docs/ACCOUNT-DELETION.md`. Demi-journée de travail.
**En attendant la décision, le texte actuel (mécanique A) reste en place.**

## 10. Ce qui reste à décider (Ben)

1. ~~La grille~~ : **A, 9 € par mois et 79 € par an** (décidé le 09/10).
2. La rétractation : A (renonciation, texte actuel) ou B (remboursement sous 14 jours).
3. Ce qui entre dans le Pro avant l'ouverture (§ 7) : au minimum les points 1 et 5 ?
4. Supabase Pro dès l'ouverture (22 € par mois) ou seulement au premier seuil.

Rien de tout cela n'est codé. À recaler après la première semaine réelle : `llm_usage` (coût
par offre), la consommation des workers, le taux de remboursement.
