# Banc du copilote : 30 vrais formulaires Greenhouse

Mesures du 09/10/2026, sur les mêmes 30 formulaires, à trois états du cerveau du copilote :

- **avant** : `copilot-s1` au commit `bf90bd2`, l'état du premier essai de Ben ;
- **lot 1** : `f6e135f`, « que ça remplisse tout » (bloc Education, moyenne, choix au jugement des listes, facultatifs hors compte) ;
- **lot 2** : `190bffe` (le modèle propose sur toutes les listes, valeurs fausses corrigées, onzième type de case, règles écrites pour ce que le profil sait, même réponse d'un formulaire à l'autre). `copilot-s1` est aujourd'hui à `c1ee66d` : le même cerveau, plus une fusion de main.

## En bref

Pour un compte au profil complet, sur 815 champs, avec le modèle :

| | Avant | Lot 1 | Lot 2 | Lot 2, avec les onze règles de consentement |
|---|---|---|---|---|
| Champs remplis | 328 (40 %) | 562 (69 %) | 612 (75 %) | 638 (78 %) |
| dont « sûrs » | 310 | 417 | 439 | 463 |
| dont « à vérifier » | 18 | 145 | 173 | 175 |
| Champs requis remplis (sur 622) | 254 (41 %) | 472 (76 %) | 519 (83 %) | 542 (87 %) |
| Champs « à régler » au panneau | 487 | 155 | 108 | 84 |
| Formulaires dont tout le requis est rempli | 1 sur 30 | 1 | 4 | 6 |

La dernière colonne est la configuration du compte de Ben. Sans modèle, le lot 2 remplit 479 champs (59 %) et 391 requis (63 %).

Cinq faits à retenir :

1. **Le copilote est passé de 40 % à 78 % des champs, et de 41 % à 87 % des requis.** Six formulaires sont prêts, six autres sont à un seul champ requis de l'être. J'ai refait de mon côté la mesure que kcop-s1 annonce dans son rapport : mêmes chiffres, au champ près.
2. **Plus aucune valeur fausse n'est écrite dans un champ « sûr ».** Il y en avait six avant, quatre après le lot 1. J'en avais annoncé cinq puis trois : la sixième m'avait échappé, voir plus bas.
3. **Le modèle répond maintenant à presque tout, et dit quand il n'a rien pour le faire.** 135 choix, contre 118 au lot 1, et 9 refus contre 57. Pour 92 de ces choix, le panneau affiche « Ton profil ne le dit pas ». La relecture à la main trouve quatre réponses fausses, toutes « à vérifier ».
4. **Les 80 requis encore vides ne dépendent plus du modèle.** Droit au travail quand l'annonce ne dit pas son pays (13), bloc Expérience de Greenhouse (12), notes (11), consentements hors des règles (10). Le plus gros levier restant est une décision : les rubriques de profil que kcop-s1 propose.
5. **Quatre champs requis ont été perdus entre le lot 1 et le lot 2**, chez Coinbase, et c'est une bonne nouvelle déguisée : ils étaient remplis par accident.

## Ce qui est mesuré

**Les formulaires.** 30 annonces de stage du catalogue Kairo, vivantes le 09/10, sur 19 boards : 10 de sociétés de trading (Hudson River Trading, IMC, Optiver, Jump Trading, Jane Street, Jump Crypto), 16 d'entreprises technologiques (Stripe, Databricks, Cloudflare, Datadog, Pinterest, Figma, SpaceX, Neuralink, Samsara, Scale AI) et 4 de fintech (Coinbase, Robinhood, Affirm). 14 postes en Europe, 16 en Amérique du Nord. Un formulaire est hébergé par l'employeur (Jane Street, sur janestreet.com), deux sont servis par l'instance européenne de Greenhouse (IMC). Aucune banque : le catalogue n'en a pas sur Greenhouse, et la seule annonce Brex a disparu. La liste est dans `scraper/bench/forms.json`.

**Les entrées.** Pour chaque annonce, deux fichiers publics : le schéma de l'API des job boards (`schema.json`) et le relevé de la page (`survey.json`), pris sur le formulaire vide par le script de page de l'extension, dans les conditions d'un remplissage. Par board, les listes de son bloc Education (diplômes, disciplines, écoles), lues comme le worker les lit. Rien n'a été saisi, aucun bouton cliqué, rien envoyé. Les mêmes fichiers servent aux trois mesures.

**Le compte joué.** « Ada Martin », fictive : bachelor en informatique à l'EPFL, à Lausanne, citoyenne européenne. Son profil remplit toutes les rubriques de `apply/profile.example.yaml` (moyenne et barème de conversion, cours, CV, relevé de notes, disponibilités, droit au travail par pays, réponses démographiques) et elle a une banque de réponses. À partir du lot 1, le profil porte en plus les rubriques que ce lot a créées (mois de début et de fin d'études, lycée, échelle de la moyenne). Aucune donnée d'une vraie personne.

**Le cerveau.** Le vrai : `copilot.resolve` et le planificateur, sans rien de simulé. Chaque champ du dossier reçoit l'état que le panneau montrera : **sûr**, **à vérifier**, ou **vide** (« à toi »). Depuis le lot 1, un champ facultatif laissé vide n'est plus compté « à régler » : la colonne « facultatifs hors compte » le dit.

**Les mesures.** Sans modèle ou avec (claude-cli, Haiku 5.5), pour un compte sans règle de consentement (le compte par défaut) ou avec toutes ses règles sur « cocher pour moi » (dix types jusqu'au lot 1, onze depuis le lot 2).

Le banc retrouve le premier essai de Ben sur Hudson River Trading (annonce 8257369) : 36 champs, 12 remplis avant ; 29 au lot 1 ; 30 au lot 2 avec les onze règles, et les 27 requis sont remplis.

## Résultats

<!-- banc:début -->
### Taux global

| Mesure | Champs | Remplis | dont sûrs | dont à vérifier | Vides | dont facultatifs hors compte | Requis remplis | Formulaires prêts |
|---|---|---|---|---|---|---|---|---|
| Avant | 815 | 328 (40,2 %) | 310 | 18 | 487 | 0 | 254 / 622 (40,8 %) | 1 / 30 |
| Avant, avec modèle | 815 | 328 (40,2 %) | 310 | 18 | 487 | 0 | 254 / 622 (40,8 %) | 1 / 30 |
| Avant, dix règles de consentement | 815 | 334 (41,0 %) | 316 | 18 | 481 | 0 | 259 / 622 (41,6 %) | 1 / 30 |
| Lot 1, sans modèle | 815 | 444 (54,5 %) | 417 | 27 | 371 | 103 | 359 / 622 (57,7 %) | 1 / 30 |
| Lot 1, sans modèle, dix règles | 815 | 454 (55,7 %) | 427 | 27 | 361 | 103 | 368 / 622 (59,2 %) | 1 / 30 |
| Lot 1, avec modèle | 815 | 562 (69,0 %) | 417 | 145 | 253 | 98 | 472 / 622 (75,9 %) | 1 / 30 |
| Lot 1, avec modèle, dix règles | 815 | 572 (70,2 %) | 427 | 145 | 243 | 97 | 480 / 622 (77,2 %) | 2 / 30 |
| Lot 2, sans modèle | 815 | 479 (58,8 %) | 439 | 40 | 336 | 100 | 391 / 622 (62,9 %) | 1 / 30 |
| Lot 2, sans modèle, onze règles | 815 | 503 (61,7 %) | 463 | 40 | 312 | 100 | 414 / 622 (66,6 %) | 1 / 30 |
| Lot 2, avec modèle | 815 | 612 (75,1 %) | 439 | 173 | 203 | 95 | 519 / 622 (83,4 %) | 4 / 30 |
| Lot 2, avec modèle, onze règles | 815 | 638 (78,3 %) | 463 | 175 | 177 | 93 | 542 / 622 (87,1 %) | 6 / 30 |

### Par formulaire

Champs remplis / champs · requis remplis / requis.

| Formulaire | Entreprise — poste | Avant | Lot 1, avec modèle | Lot 2, sans modèle | Lot 2, avec modèle |
|---|---|---|---|---|---|
| wehrtyou/8257369 | Hudson River Trading — Data Scientist Intern - 2027 | 12 / 36 · requis 10 / 27 | 29 / 36 · requis 26 / 27 | 24 / 36 · requis 21 / 27 | 29 / 36 · requis 26 / 27 |
| wehrtyou/8052083 | Hudson River Trading — Software Engineering Internship (C++ or Python) – Summer 2027 | 12 / 36 · requis 11 / 29 | 29 / 36 · requis 27 / 29 | 23 / 36 · requis 21 / 29 | 29 / 36 · requis 27 / 29 |
| imc/4939846101 | IMC — Trader Intern | 10 / 27 · requis 8 / 20 | 16 / 27 · requis 13 / 20 | 12 / 27 · requis 11 / 20 | 16 / 27 · requis 14 / 20 |
| imc/4842595101 | IMC — Quant Performance Engineer Intern - Summer 2027 | 12 / 32 · requis 10 / 28 | 23 / 32 · requis 21 / 28 | 21 / 32 · requis 19 / 28 | 25 / 32 · requis 23 / 28 |
| optiverus/8713409002 | Optiver — Software Engineer Internship (2027 Start) | 7 / 31 · requis 6 / 26 | 19 / 31 · requis 18 / 26 | 14 / 31 · requis 14 / 26 | 20 / 31 · requis 20 / 26 |
| optiverus/8713435002 | Optiver — Software Engineer Internship (2027 Start) | 7 / 33 · requis 6 / 28 | 19 / 33 · requis 18 / 28 | 15 / 33 · requis 15 / 28 | 21 / 33 · requis 21 / 28 |
| jumptrading/8000323 | Jump Trading — Campus Systems Engineer (Intern) | 7 / 19 · requis 6 / 13 | 11 / 19 · requis 8 / 13 | 9 / 19 · requis 8 / 13 | 12 / 19 · requis 9 / 13 |
| jumptrading/7848371 | Jump Trading — Campus Quantitative Trader (Intern) | 7 / 19 · requis 6 / 13 | 11 / 19 · requis 8 / 13 | 9 / 19 · requis 8 / 13 | 12 / 19 · requis 9 / 13 |
| janestreet/8589868002 | Jane Street — Software Engineer | 16 / 23 · requis 8 / 11 | 18 / 23 · requis 10 / 11 | 16 / 23 · requis 8 / 11 | 19 / 23 · requis 11 / 11 |
| jumpcrypto/7374010 | Jump Crypto — Campus Intern Crypto Researcher 2026 LDN | 8 / 10 · requis 5 / 5 | 8 / 10 · requis 5 / 5 | 8 / 10 · requis 5 / 5 | 8 / 10 · requis 5 / 5 |
| stripe/8130805 | Stripe — Software Engineer, Intern (Summer or Winter) | 10 / 28 · requis 7 / 19 | 17 / 28 · requis 13 / 19 | 15 / 28 · requis 13 / 19 | 17 / 28 · requis 15 / 19 |
| stripe/8194291 | Stripe — Data Analyst, Intern | 13 / 34 · requis 9 / 23 | 23 / 34 · requis 17 / 23 | 23 / 34 · requis 16 / 23 | 26 / 34 · requis 19 / 23 |
| databricks/6866531002 | Databricks — Software Engineering Intern (2027 Start) - Berlin | 9 / 21 · requis 7 / 16 | 13 / 21 · requis 11 / 16 | 14 / 21 · requis 12 / 16 | 15 / 21 · requis 13 / 16 |
| databricks/8847738002 | Databricks — Software Engineering Intern (2027 Start) - London | 9 / 21 · requis 7 / 16 | 13 / 21 · requis 11 / 16 | 14 / 21 · requis 12 / 16 | 15 / 21 · requis 13 / 16 |
| cloudflare/8245197 | Cloudflare — Software Engineer Intern (2027) | 10 / 24 · requis 8 / 20 | 17 / 24 · requis 15 / 20 | 14 / 24 · requis 12 / 20 | 20 / 24 · requis 18 / 20 |
| datadog/8114186 | Datadog — Software Engineering Intern | 11 / 36 · requis 9 / 33 | 27 / 36 · requis 25 / 33 | 19 / 36 · requis 17 / 33 | 30 / 36 · requis 28 / 33 |
| datadog/8052118 | Datadog — Software Engineering Intern (Summer) | 10 / 33 · requis 6 / 27 | 26 / 33 · requis 22 / 27 | 20 / 33 · requis 15 / 27 | 30 / 33 · requis 25 / 27 |
| pinterest/8214757 | Pinterest — Machine Learning Intern 2027 (Zurich) | 14 / 23 · requis 12 / 16 | 17 / 23 · requis 13 / 16 | 16 / 23 · requis 12 / 16 | 17 / 23 · requis 13 / 16 |
| pinterest/8138034 | Pinterest — Software Engineering Intern 2027 (Dublin) | 15 / 22 · requis 13 / 15 | 18 / 22 · requis 14 / 15 | 17 / 22 · requis 13 / 15 | 18 / 22 · requis 14 / 15 |
| figma/6143238004 | Figma — Software Engineer Intern (Summer 2027) | 12 / 21 · requis 8 / 14 | 15 / 21 · requis 11 / 14 | 15 / 21 · requis 10 / 14 | 19 / 21 · requis 14 / 14 |
| figma/6152695004 | Figma — Software Engineer Intern (London, United Kingdom) (Summer 2027) | 11 / 18 · requis 9 / 14 | 14 / 18 · requis 12 / 14 | 12 / 18 · requis 10 / 14 | 16 / 18 · requis 14 / 14 |
| spacex/8621757002 | SpaceX — Summer 2027 Software Engineering Internship/Co-op | 11 / 44 · requis 7 / 33 | 29 / 44 · requis 25 / 33 | 18 / 44 · requis 14 / 33 | 30 / 44 · requis 26 / 33 |
| neuralink/6607398003 | Neuralink — Electrical Engineer Intern, Robotics and Surgery Engineering | 11 / 25 · requis 11 / 21 | 17 / 25 · requis 17 / 21 | 15 / 25 · requis 15 / 21 | 18 / 25 · requis 18 / 21 |
| samsara/8082091 | Samsara — Software Engineering Internship - San Francisco | 14 / 35 · requis 13 / 30 | 23 / 35 · requis 22 / 30 | 17 / 35 · requis 16 / 30 | 25 / 35 · requis 24 / 30 |
| scaleai/4730846005 | Scale AI — Software Engineering Intern (Summer 2027) | 12 / 22 · requis 9 / 15 | 18 / 22 · requis 14 / 15 | 19 / 22 · requis 14 / 15 | 19 / 22 · requis 14 / 15 |
| scaleai/4730845005 | Scale AI — Software Engineering Intern (Summer 2027) | 10 / 18 · requis 6 / 10 | 14 / 18 · requis 9 / 10 | 15 / 18 · requis 9 / 10 | 15 / 18 · requis 9 / 10 |
| coinbase/8168315 | Coinbase — Software Engineer Intern | 11 / 36 · requis 9 / 31 | 21 / 36 · requis 19 / 31 | 13 / 36 · requis 10 / 31 | 24 / 36 · requis 21 / 31 |
| coinbase/8175441 | Coinbase — Machine Learning Engineer Intern | 11 / 34 · requis 9 / 29 | 19 / 34 · requis 17 / 29 | 13 / 34 · requis 10 / 29 | 22 / 34 · requis 19 / 29 |
| robinhood/8241738 | Robinhood — Data Science Intern (Summer 2027) | 12 / 24 · requis 11 / 20 | 16 / 24 · requis 15 / 20 | 16 / 24 · requis 15 / 20 | 19 / 24 · requis 18 / 20 |
| affirm/8011590003 | Affirm — Software Engineer Intern (Summer 2027) | 14 / 30 · requis 8 / 20 | 22 / 30 · requis 16 / 20 | 23 / 30 · requis 16 / 20 | 26 / 30 · requis 19 / 20 |

### Top 15 des motifs de champs vides

Champs vides (dont requis) ; classés sur la première mesure.

| # | Motif | Avant | Lot 1, avec modèle | Lot 2, sans modèle | Lot 2, avec modèle | Formulaires |
|---|---|---|---|---|---|---|
| 1 | Bloc « Education » de Greenhouse (école, diplôme, discipline, dates) | 106 (98) | 0 | 0 | 0 | 22 |
| 2 | Consentements, accusés de lecture, politiques à accepter | 36 (35) | 36 (35) | 36 (35) | 34 (33) | 19 |
| 3 | Identité d'usage (prénom d'usage, pronoms, nom légal, prononciation) | 33 (10) | 32 (9) | 27 (4) | 27 (4) | 23 |
| 4 | Études demandées par une liste maison (année de diplôme, année d'étude, diplôme, école) | 33 (31) | 8 (7) | 17 (13) | 5 (2) | 18 |
| 5 | Précisions conditionnelles (« If other, please specify ») | 26 (0) | 26 (0) | 28 (0) | 28 (0) | 14 |
| 6 | « Comment as-tu connu l'entreprise ? » | 24 (20) | 2 (0) | 24 (20) | 2 (0) | 21 |
| 7 | Notes : GPA, échelle, mention, SAT / ACT | 22 (16) | 13 (10) | 14 (11) | 14 (11) | 8 |
| 8 | Droit au travail et visa non résolus | 21 (18) | 20 (17) | 16 (13) | 16 (13) | 16 |
| 9 | Déclarations (conflit d'intérêts, proche d'un officiel, âge, non-concurrence, salaire) | 20 (20) | 14 (14) | 20 (20) | 6 (6) | 9 |
| 10 | Disponibilité : date de début, durée, cohorte, présence au bureau | 19 (19) | 3 (3) | 19 (19) | 3 (3) | 12 |
| 11 | Lettre de motivation (fichier) | 18 (1) | 18 (1) | 18 (1) | 18 (1) | 18 |
| 12 | Préférences de poste : équipe, domaine, 1er / 2e / 3e choix | 18 (18) | 0 | 18 (18) | 1 (1) | 9 |
| 13 | Déjà candidat, déjà employé, déjà passé en entretien ici | 15 (15) | 15 (15) | 15 (15) | 0 | 15 |
| 14 | Bloc « Expérience » de Greenhouse (employeur, poste, dates) | 14 (12) | 14 (12) | 14 (12) | 14 (12) | 2 |
| 15 | Autres offres, échéances, processus en cours | 14 (10) | 13 (9) | 14 (10) | 6 (2) | 13 |

#### 1. Bloc « Education » de Greenhouse (école, diplôme, discipline, dates)

- Hudson River Trading — « School » (liste)
- IMC — « Degree » (liste)
- Optiver — « Discipline » (liste)

Ce qu'il faudrait : Fermé par le premier lot : école par la recherche du board (alias du profil), diplôme et discipline dans les listes du board, mois et années depuis le profil. À surveiller : ces listes viennent d'une API à part ; si elle ne répond pas, le bloc redevient vide.

#### 2. Consentements, accusés de lecture, politiques à accepter

- Hudson River Trading — « Reminder that you can only apply for one role. The system will not allow you to apply for more than one. Please ensure that you are apply… » (liste, 1 option)
- IMC — « Privacy Statement » (liste, 1 option)
- Optiver — « I acknowledge that by submitting my application I will be able to take the assessment within the given timeframe (7 calendar days). » (liste, 1 option)

Ce qu'il faudrait : Posés à la personne par conception, cochés seulement par la règle de son compte. Avec le onzième type du lot 2 (« accusé de lecture »), les règles en ferment 24 sur 36 ; le modèle en tranche 2, qui sont en fait des déclarations. Restent 10 : des Oui / Non de certification, un enregistrement d'entretien, des conditions générales, une clause d'arbitrage — hors des règles par conception.

#### 3. Identité d'usage (prénom d'usage, pronoms, nom légal, prononciation)

- Hudson River Trading — « Preferred First Name » (texte)
- Optiver — « What are your pronouns? » (liste, 4 options)
- Jane Street — « Pronouns » (texte)

Ce qu'il faudrait : Le lot 2 reprend le prénom du profil quand le prénom d'usage est requis (à vérifier). Restent les pronoms et le nom d'usage : des rubriques facultatives du profil, jamais déduites.

#### 4. Études demandées par une liste maison (année de diplôme, année d'étude, diplôme, école)

- Hudson River Trading — « Based on your expected graduation date, when is the earliest you are eligible to begin full-time employment (not internship employment) a… » (liste, 21 options)
- IMC — « What is the current year of your studies? » (liste, 7 options)
- Optiver — « Please re-confirm your expected university graduation time frame with the ability to work full time, including any anticipated, but not y… » (liste, 4 options)

Ce qu'il faudrait : Le lot 2 les remplit par règle écrite, sans modèle : année, mois, saison ou période de fin d'études, diplôme préparé. Le modèle garde l'année d'étude, le lieu du lycée et l'école à reconfirmer. Reste la liste de 400 écoles de Jump Trading, tronquée.

#### 5. Précisions conditionnelles (« If other, please specify »)

- Hudson River Trading — « If yes, what company (or companies) do you have an offer from? » (texte)
- IMC — « If residing in another country, please specify. » (texte)
- Optiver — « If other, please specify » (texte)

Ce qu'il faudrait : Hors du compte « à régler » depuis le premier lot, plus jamais remplies d'office depuis le second. Reste à les relier à leur question mère, pour les poser seulement si « Other » ou « Yes » y a été choisi.

#### 6. « Comment as-tu connu l'entreprise ? »

- Hudson River Trading — « When did you first hear about HRT? » (liste, 6 options)
- IMC — « How did you hear about us? » (liste, 15 options)
- Optiver — « How did you hear about Optiver? » (liste, 22 options)

Ce qu'il faudrait : Choisi par le modèle, qui le dit (« Ton profil ne le dit pas ») et répond la même chose d'un formulaire à l'autre depuis le lot 2. La source reste inventée : la rubrique `application.source_default` proposée par kcop-s1 en ferait un fait.

#### 7. Notes : GPA, échelle, mention, SAT / ACT

- Hudson River Trading — « What is your overall college/university GPA? » (liste, 14 options)
- IMC — « What is your current academic performance rating? » (liste, 7 options)
- Optiver — « What is your undergraduate academic performance rating? » (liste, 10 options)

Ce qu'il faudrait : Le premier lot convertit la moyenne vers une tranche et son échelle, avec la raison affichée (HRT, IMC). Restent : les mentions (« academic performance rating » d'Optiver et d'IMC), les trois GPA de SpaceX (un par diplôme), et SAT / ACT — une rubrique du profil, et l'option « did not take » sinon. Jamais le modèle.

#### 8. Droit au travail et visa non résolus

- Hudson River Trading — « Will you now, or in the future, require visa sponsorship to legally work in the country specified for this position? » (liste, 2 options)
- IMC — « Is there any other context you’d like to share about your U.S. Immigration sponsorship needs? » (texte long)
- Optiver — « To be eligible for this role, you must have the right to work in the UK for the full duration of the London Summer 2027 Internship. Optiv… » (liste, 2 options)

Ce qu'il faudrait : Le lot 2 lit les options en phrases, « eligible / permission to work in… » et le pays nommé dans la question. Restent les annonces dont le lieu ne dit pas le pays (« In-Office », « San Francisco - SF9 », « Hybrid - San Francisco, CA », « Chicago; New York »), les listes à trois branches et le statut de citoyenneté. Jamais deviné, jamais confié au modèle : le pays du poste pourrait venir de l'offre du catalogue.

#### 9. Déclarations (conflit d'intérêts, proche d'un officiel, âge, non-concurrence, salaire)

- Jump Trading — « Non-compete/Notice period comments » (texte)
- Databricks — « Please confirm whether any of the below applies to you. Select all that apply. Note: This information will only be used to ensure complia… » (choix multiple, 4 options)
- SpaceX — « Can you perform all of the essential functions of this role with or without reasonable accommodations? » (liste, 2 options)

Ce qu'il faudrait : Au jugement du modèle, en « à vérifier », par décision de Ben du 09/10 : c'est la personne qui relit et envoie. Chaque réponse dit qu'elle est sans appui. Restent les choix multiples de conformité (Databricks) et le texte libre de non-concurrence (Jump Trading).

#### 10. Disponibilité : date de début, durée, cohorte, présence au bureau

- Stripe — « Internship Information: Please choose which cohort works best for you. » (liste, 2 options)
- Cloudflare — « A successful internship may lead to consideration for a full-time opportunity. If you were to receive a full-time offer, when would you b… » (liste, 2 options)
- Datadog — « Are you available for a 6-month internship? » (liste, 2 options)

Ce qu'il faudrait : Le modèle répond d'après `earliest_start` et les fenêtres du profil, y compris quand la réponse élimine la candidature (« None of these dates work for me ») : à vérifier, à juste titre. Restent les « I confirm my availability… », tenues pour des attestations.

#### 11. Lettre de motivation (fichier)

- Hudson River Trading — « Cover Letter » (fichier)

Ce qu'il faudrait : Presque toujours facultative, et hors du compte « à régler ». Requise (1 formulaire) : une rubrique `documents.cover_letter`, ou la zone « Enter manually » remplie par un texte rédigé, à vérifier.

#### 12. Préférences de poste : équipe, domaine, 1er / 2e / 3e choix

- Optiver — « If you do not meet the eligibility requirements for the Software Engineering Internship in London, would you like to be considered for Op… » (liste, 2 options)
- Cloudflare — « Area of interest in Software Engineering » (liste, 3 options)
- Datadog — « Which opportunity are you most interested in? » (liste, 10 options)

Ce qu'il faudrait : Du jugement : le modèle choisit d'après l'intitulé de l'offre, ou « No preference » quand la liste l'offre. Une rubrique d'intérêts dans le profil en ferait des faits.

#### 13. Déjà candidat, déjà employé, déjà passé en entretien ici

- IMC — « Have you previously applied to this role or a similar role with us this season? i.e any 2027 roles or programmes? » (liste, 2 options)
- Optiver — « In the past 8 months, have you applied to and completed an assessment, or interviewed for a technology role (full-time, internship, or ea… » (liste, 2 options)
- Jane Street — « Have you interviewed with Jane Street before? » (liste, 2 options)

Ce qu'il faudrait : Le modèle répond « No », d'après `employment` quand il le peut. Kairo sait mieux : les candidatures du Pipeline pour cette entreprise diraient « déjà candidat » par règle.

#### 14. Bloc « Expérience » de Greenhouse (employeur, poste, dates)

- Coinbase — « Company name » (texte)
- Coinbase — « Title » (texte)
- Coinbase — « Start date month » (liste)

Ce qu'il faudrait : Même gabarit que le bloc Education, pas encore traité. `employment.current` est une phrase libre (« EPFL — Teaching Assistant ») : il faut la rubrique structurée que kcop-s1 propose (`employment.positions` : employeur, intitulé, dates), puis le même remplissage par règle. Premier motif de requis vide qui ne dépend que d'une décision.

#### 15. Autres offres, échéances, processus en cours

- Hudson River Trading — « Do you have any upcoming offer deadlines? » (liste, 4 options)
- IMC — « Do you have any existing interview processes, offers or pressing deadlines? » (texte long)
- Optiver — « Do you have any other offers we should be aware of as we process your application? » (liste, 2 options)

Ce qu'il faudrait : Le modèle répond « No » en le disant sans appui. Une réponse par défaut réglable dans le profil en ferait un fait ; le texte libre associé reste vide.

Motifs suivants : Compétences : langages de programmation, niveaux, langues parlées, affiliations (14 → 2 → 13 → 1) ; Questions démographiques hors des cinq réponses du profil (11 → 11 → 2 → 2) ; Employeur actuel ou précédent, intitulé du poste, expérience de stage (10 → 6 → 9 → 5) ; Bureau ou lieu préféré (10 → 2 → 10 → 2) ; Lieu de résidence (pays, région, État, code postal) (8 → 3 → 5 → 2) ; Questions ouvertes propres à l'employeur (aucun bloc de réponse ne correspond) (6 → 6 → 6 → 6) ; Relevé de notes et autres documents à déposer (5 → 5 → 7 → 7) ; Offre réservée master / doctorat (le formulaire exige un diplôme au-dessus du profil) (2 → 2 → 2 → 2) ; Liens supplémentaires (2 → 2 → 2 → 2).
<!-- banc:fin -->

## Mise à jour du 18/11/2026 (PR #19 rebasée sur main, 989 commits depuis le 09/10)

Le banc est resté en brouillon depuis le lot 2 : sa base (`copilot-s1`) a fusionné dans main
le 12/10 (#17), et `app/src/lib/copilot.ts` a continué d'évoluer sans que le portage Python
(`copilot_forms_bench.py::state_of`, miroir à la main de `fieldState`) ni le profil fictif
d'Ada (`bench/ada/profile.yaml`) ne soient retouchés. Deux rattrapages, aucun nouveau relevé
de page ni appel au modèle :

1. **`state_of` avait deux branches en retard sur `fieldState`** (ajoutées à l'app le 12/10 et
   le 13/10, après la mesure du lot 2) : un document que le cerveau dit « à valider » (formulaire
   inconnu) et une réponse sensible fermée de confiance « moyenne » (droit au travail déduit des
   pays déclarés, `apply/work_rights.py`) n'étaient comptés « sûrs » qu'à tort. Corrigé, avec un
   test de parité rouge d'abord.
2. **Le profil fictif d'Ada n'était plus complet** au sens de son propre contrat (« toutes les
   rubriques de `apply/profile.example.yaml` ») : `skills.programming_languages`,
   `role_preference`, `research`, `availability.semester_end` / `next_semester_start` et
   `application.heard_from` / `relative_at_employer` sont apparus dans le modèle depuis le lot 2
   et manquaient au profil du banc. Complété avec des valeurs fictives plausibles, `research`
   laissé vide (rien d'inventé).

**Chiffres sans modèle, mêmes 30 formulaires, commit `554bd9ca`** (fichiers
`docs/copilot-bench/554bd9ca-sans-modele{,-regles}.json`) :

| Mesure | Champs | Remplis | dont sûrs | dont à vérifier | Requis remplis | Formulaires prêts |
|---|---|---|---|---|---|---|
| Lot 2, sans modèle (aujourd'hui) | 815 | 508 (62,3 %) | 466 | 42 | 411 / 622 (66,1 %) | 1 / 30 |
| Lot 2, sans modèle, archivé (190bffe) | 815 | 479 (58,8 %) | 439 | 40 | 391 / 622 (62,9 %) | 1 / 30 |
| Lot 2, sans modèle, onze règles (aujourd'hui) | 815 | 532 (65,3 %) | 490 | 42 | 434 / 622 (69,8 %) | 1 / 30 |
| Lot 2, sans modèle, onze règles, archivé (190bffe) | 815 | 503 (61,7 %) | 463 | 40 | 414 / 622 (66,6 %) | 1 / 30 |

Les chiffres bougent (+29 champs, +20 requis sans règles ; +29 champs, +20 requis avec les onze
règles) : presque entièrement les nouvelles rubriques du profil, qui ferment par des faits une
partie des motifs #4 (études par liste maison), #6 (source de la candidature), #9
(déclarations) et #12 (préférences de poste) déjà réduits par les règles écrites du lot 2 — la
correction de `state_of` ne déplace que des champs déjà remplis entre « sûr » et « à vérifier »,
jamais vers ou depuis « vide ». **Les colonnes « avec modèle » du tableau principal ci-dessus
restent celles du lot 2 (`190bffe`) : pas réévaluées ici, ce chantier n'appelle pas le modèle.**

## Lecture

**Ce que chaque lot a fermé.** Le lot 1 a fermé le bloc Education (106 champs, par règle, en « sûr ») et la moyenne, puis ouvert le choix du modèle dans les listes. Le lot 2 a déplacé du modèle vers des règles écrites ce que le profil sait déjà : fin d'études dans les listes maison, diplôme préparé, pays de résidence, langues parlées, droit au travail quand les options sont des phrases. Sans modèle, le copilote remplit ainsi 479 champs au lieu de 444. Le lot 2 a aussi laissé le modèle proposer sur les Oui / Non et les déclarations, par décision de Ben : la relation passée avec l'entreprise (15 champs que le modèle refusait), 8 déclarations et 7 questions sur les autres offres de plus.

**Ce qui reste requis et vide, dans la configuration de Ben (80 champs).** Droit au travail (13), bloc Expérience de Greenhouse (12), notes (11), consentements hors des règles (10), déclarations à choix multiples ou en texte libre (6), pronoms et nom d'usage (4), employeur (4), textes libres (3), documents (3), disponibilité (3). Aucun n'est à la portée du modèle : soit le cerveau le lui interdit à raison (droit au travail, notes, consentements), soit il manque une rubrique au profil.

**Six formulaires prêts, six à un champ près.** Prêts : Hudson River Trading (8257369), Jane Street, Jump Crypto, Pinterest Dublin, Figma (les deux). Les règles de consentement font la différence entre quatre et six : avec le onzième type, l'accusé de lecture, elles ferment 24 des 36 consentements, contre 10 avec les dix premiers.

**Le compte « à régler » est devenu lisible.** 487 champs à régler avant, 84 aujourd'hui dans la configuration de Ben : moins de trois par formulaire en moyenne. 93 champs vides sont facultatifs et sortis du compte.

**Par secteur et par région, au lot 2 avec le modèle.** Trading : 72 % des champs. Technologie : 78 %. Fintech : 73 %. Europe et Amérique du Nord : 75 % chacune. Les formulaires les moins remplis sont ceux de Coinbase (66 % et 68 % du requis : bloc Expérience et droit au travail) et de Jump Trading (69 % : entre autres une liste de 400 écoles, tronquée).

**Les quatre champs perdus chez Coinbase.** Au lot 1, « Are you legally authorized to work in the country where this position is located? » et la question de sponsoring étaient remplies sur les deux annonces Coinbase. Elles l'étaient parce que le lieu « Hybrid - San Francisco, CA » était lu comme le Canada, et que le profil d'Ada donne par hasard les mêmes réponses pour le Canada et les États-Unis. Le lot 2 a corrigé cette lecture, à raison ; mais il ne reconnaît pas encore les États-Unis dans ce lieu, et les quatre champs sont vides. Avec un profil autorisé au Canada et pas aux États-Unis, le lot 1 aurait écrit quatre réponses fausses en « sûr ».

## Valeurs fausses dans un champ « sûr »

Relecture à la main de tous les champs remplis, à chaque mesure. Un champ « sûr » est écrit sans marque de relecture.

| Formulaires | Question | Ce que le copilote écrivait | Avant | Lot 1 | Lot 2 |
|---|---|---|---|---|---|
| Hudson River Trading (2) | « Please also write in your high school/secondary school below. » | `2024`, l'année de fin de lycée, au lieu du nom du lycée. | faux | corrigé | corrigé |
| Optiver (2) | « Please confirm your postgraduate discipline(s) » (facultatif) | `Computer Science` : la discipline du bachelor, reportée sur un diplôme que le profil n'a pas. | faux | faux | plus en « sûr », voir ci-dessous |
| Stripe (1) | « Please upload your academic record document » (champ de fichier) | `EPFL`, un texte dans un champ de fichier. | faux | faux | corrigé |
| SpaceX (1) | « Portfolio » (champ de fichier) | L'adresse du site personnel, un texte dans un champ de fichier. | faux | faux | corrigé |

**Une correction de ma part.** Mes deux premières relectures annonçaient cinq valeurs fausses avant et trois après le lot 1. Il y en avait six et quatre : j'avais lu « Portfolio → site personnel » comme juste sans regarder que le champ était un dépôt de fichier. C'est la correction du lot 2 (« un champ de fichier ne reçoit jamais un texte ») qui me l'a montré.

**Ce qui reste.**

- **Optiver, « postgraduate discipline(s) ».** La règle du lot 2 ne l'écrit plus, mais le modèle la reprend et propose la même valeur, `Computer Science`, en « à vérifier ». La valeur fausse est donc toujours dans le formulaire, avec une marque de relecture en plus. Une question qu'une règle vient de refuser ne devrait pas être offerte au modèle.
- **Stripe (8194291), « If you did not see your University listed in the previous question, please let us know your school name here ».** Toujours remplie d'office avec `EPFL`, en « sûr », alors que l'école a été trouvée dans la liste. Le lot 2 a corrigé la variante « If you do not see… » de l'autre annonce Stripe et celle d'IMC, pas celle-ci.

Le risque relevé chez Optiver Londres est levé : « you must have the right to work in the UK » reçoit maintenant « No, I do not meet this requirement », ce qui est juste pour ce profil.

## Ce que le modèle choisit

Relecture à la main des 135 choix du modèle au lot 2 (kcop-s1 indique ne pas l'avoir faite). Tous sont « à vérifier ». Aucun ne touche le droit au travail, une question démographique, une note, une case de consentement ou le bloc Education.

**Ce qui a changé depuis le lot 1.**

- **Le modèle dit quand il n'a rien.** 92 choix sur 135 portent la raison « Ton profil ne le dit pas : … », affichée dans le panneau. Les 43 autres citent le fait du profil qui les appuie.
- **Il ne refuse presque plus.** 9 refus contre 57. Les questions « as-tu d'autres offres », « as-tu déjà candidaté ici », « es-tu un agent public » reçoivent « No », avec la mention que le profil ne le dit pas. C'est la décision de Ben : la personne relit et envoie.
- **La même question reçoit la même réponse dans une même mesure.** Les deux formulaires d'Optiver, de Hudson River Trading, de Jump Trading, de Coinbase, de Datadog et de Figma reçoivent des réponses identiques.
- **Il choisit « No preference » quand la liste l'offre** (Datadog), au lieu d'inventer un ordre de préférences.

**Par sujet.** Source de la candidature (22), préférences de poste (17), disponibilité (16), relation passée avec l'entreprise (15), déclarations (14), études (12), compétences (12), lieu préféré (8), autres offres (8), employeur (4), résidence (3), divers (4).

**Quatre réponses fausses.**

- **Optiver (2), « postgraduate discipline(s) » → « Computer Science ».** Voir plus haut.
- **Jane Street, « Recruiting Timelines : do you have any recruiting timelines we should be aware of? » → « Yes ».** Le modèle lit « timelines » comme la disponibilité du profil. Déjà faux au lot 1, alors que toutes les autres questions sur les offres en cours reçoivent « No ».
- **Affirm, « Which U.S. State or Canadian Province do you reside in? » → « California ».** Le profil vit à Lausanne. La liste n'a aucune option « hors des États-Unis » : il n'y a pas de bonne réponse, et le modèle en invente une. Cette question devrait rester à la personne.

**Trois réponses qui éliminent la candidature, et qui sont justes.** « None of these dates work for me » (Datadog), « I am not available for either program period » (Pinterest Zurich), « enrollment status : None of the above » (SpaceX) : les périodes proposées commencent avant la date de début du profil, ou le diplôme est fini au début du stage. La marque « à vérifier » est ici indispensable, et elle est là.

**Ce qui reste fragile.**

- **Les compétences sont inventées** : six durées d'expérience par langage chez SpaceX, « Python » ailleurs. Le copilote le dit, mais d'une mesure à l'autre les valeurs changent (« C : 10 months + » au lot 1, « 6-9 months » au lot 2).
- **D'une mesure à l'autre, les estimations changent** : la source chez Jane Street passe de « University job board » à « LinkedIn », le type d'ingénierie chez Pinterest de « Backend » à « Full Stack ». En production, le worker relit les réponses déjà données par le compte ; le banc ne voit que la stabilité à l'intérieur d'une mesure.
- **Une raison reprise d'un autre formulaire peut être fausse.** Chez Jump Trading, l'annonce de Chicago et New York reçoit « Amsterdam » comme autre lieu souhaité, avec la raison « l'offre cite déjà Amsterdam », qui vient de l'annonce de Londres et Amsterdam.

## Ce qu'il reste à écrire en règles

Relevé sur les 30 formulaires au lot 2. Le lot 2 a fermé la plupart des points de la liste précédente (date de fin d'études prise pour un Oui / Non, prénom d'usage requis, « Are you Hispanic/Latino? », « eligible to work in… », options en phrases, langues parlées, pays de résidence).

- **Le pays du poste, quand le lieu de l'annonce ne le dit pas** (10 requis) : « Hybrid - San Francisco, CA » (Coinbase, 4), « San Francisco - SF9 » (Samsara, 2), « In-Office » (Cloudflare), « Chicago; New York » (Jump Trading), et deux annonces dont les bureaux sont dans des pays où le profil n'a pas la même réponse (Hudson River Trading, Jump Trading), qui restent à la personne à raison. Le catalogue Kairo connaît souvent le pays de l'offre : il pourrait le donner au cerveau.
- **Les listes à trois branches et le statut de citoyenneté** (3 requis) : Datadog Paris (« Yes, no restriction » / « Yes, but I will need sponsorship in the future » / « No »), SpaceX.
- **Le bloc Expérience de Greenhouse** (12 requis, Coinbase) : attend la rubrique `employment.positions`.
- **Les notes** (11 requis) : mentions d'Optiver et d'IMC, trois GPA de SpaceX, SAT / ACT.
- **« I confirm my availability for a Summer 2027 internship »** (Scale AI, 2 requis) : un Oui / Non tenu pour une attestation, donc ni répondu par la disponibilité du profil, ni réglable par une règle de consentement.
- **Statut militaire, LGBTQ+** (Robinhood) : toujours rangés dans la classe « droit au travail ».
- **Employeur** (4 requis) : « current or previous employer », « job title » (Stripe).
- **Listes d'États sans option « hors des États-Unis »** (Affirm) : à laisser à la personne plutôt qu'au modèle.

## Limites du banc

- **Un relevé par formulaire, celui du formulaire vide.** Les questions qu'une réponse révèle ensuite ne sont pas vues. Chez Jane Street, le bloc « étudiant » replié est compté tel que le dossier le porte.
- **Le banc mesure ce que le cerveau décide, pas ce que l'extension écrit.** L'écriture dans la page a son propre banc (14 témoins rejoués hors ligne, `extension/bench`).
- **Un seul profil.** Une bachelor européenne : aux États-Unis elle a besoin d'un sponsoring. Un profil américain ou de master prendrait d'autres branches. L'épisode Coinbase montre qu'un seul profil peut cacher une erreur.
- **Aucune vérité terrain automatique.** Le banc compte les champs remplis ; qu'une valeur soit juste se vérifie à la main (`run --review`), et cette relecture peut manquer une erreur, comme la mienne l'a fait une fois.
- **L'état d'un champ est porté à la main** depuis `fieldState` et `panelFields` (`app/src/lib/copilot.ts`) : à revérifier quand ces fonctions changent. Vérifié au lot 2.
- **Avec le modèle, la mesure n'est pas reproductible au champ près.** Les comptes le sont restés d'une passe à l'autre (deux passes indépendantes du lot 2 donnent 638, 542 et 6), pas les options choisies.
- **Les profils des trois mesures ne sont pas identiques** : chacun remplit toutes les rubriques que son commit connaît.

## Refaire la mesure

```bash
cd scraper
uv run python copilot_forms_bench.py record                    # schémas et listes Education (API publique)
(cd ../extension && node bench/survey.mjs)                     # relevés des pages (3 s entre deux, 40 par jour)
uv run python copilot_forms_bench.py run --out ../docs/copilot-bench/<commit>-sans-modele.json
uv run python copilot_forms_bench.py run --llm --out ../docs/copilot-bench/<commit>-modele.json --review /tmp/relecture.tsv
uv run python copilot_forms_bench.py run --llm --rules all --out ../docs/copilot-bench/<commit>-modele-regles.json
uv run python copilot_forms_bench.py report "libellé=fichier.json" "+libellé=fichier.json" …
```

`report` réécrit le bloc « Résultats » : une colonne par mesure, dans l'ordre donné ; une mesure précédée de `+` ne figure qu'au taux global. Les mesures sont gardées dans `docs/copilot-bench/` : des comptes et des libellés publics de formulaires, jamais une valeur. Tests : `uv run pytest tests/test_copilot_forms_bench.py`.
