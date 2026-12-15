# Recherche en labo — partie 1 : programmes de recherche d'été (26/10/2026)

Branche `recherche` (PR partie 1). Partie 2 (écrire à un labo) : branche `recherche-labos`, empilée.
Glossaire : `CONTEXT.md` › « Recherche en labo » (programme de recherche, condition d'éligibilité,
éligibilité, établissement reconnu, dossier académique).

## Ce qui est livré

- **Un type d'offre** `research_program` dans l'espace Programmes (« Programme de recherche », étiquette
  « Recherche ») — pas un concept parallèle : l'Inbox, ⌘K, la fiche, le Pipeline, Échéances et le copilote le
  traitent comme toute offre. Pourquoi un type et pas `excellence_program` : sa lecture (conditions
  d'éligibilité, dossier académique) et son classement (éligibilité) lui sont propres, et le filtre « Type »
  de l'Inbox le sépare.
- **Un registre curé** `scraper/research_programs.yaml` : **76 programmes réels** vérifiés un par un sur leur
  page officielle (4 recherches parallèles, aucune ligne reprise d'une liste), **61 collectés — 31 ouverts à
  tous, 30 réservés au propriétaire** (conditions du site qui interdisent la reprise, `tos_restricted`),
  15 éteints avec leur raison (`off_reason`) ; une ligne sans `enabled: true` reste éteinte ; 88 établissements
  avec leurs noms exacts. Copie pour l'app tenue par un
  témoin (`app/src/lib/fixtures/research-institutions.json`).
- **Collecte** (scan quotidien, jamais `season`) : `run.py` pose une ligne de catalogue par programme, SANS
  réseau, avec un **résumé écrit par Kairo** ; `research_programs.py sync` lit chaque page (et ses sous-pages
  officielles, `pages:`) une fois par jour par `PoliteHttp` et en garde le texte dans **`research_page`**,
  table que seuls les workers lisent (voir « Conditions d'utilisation »).
- **Lecture** (job `research_read`, propriétaire, abonnement `claude-cli`, jamais Vercel) : le modèle ne rend
  que des **citations** rangées par rubrique ; le code (`research_read.py`) les vérifie mot pour mot et **lit
  lui-même** la date limite (année en clair, sinon rien ; une date passée = édition close, jamais une date
  limite à venir), les dates, la durée, le financement (une somme, « stipend », « unpaid »… sinon jeté), les
  pays (noms, adjectifs, UE/EEE, groupes écrits au registre), les années et niveaux d'études, les
  établissements (noms du registre, par égalité, sigles en capitales seulement). Garde-fous tirés de la
  lecture réelle : un titre de section n'est pas une condition, une phrase qui restreint n'est jamais
  « ouvert », une restriction d'une seule filière (« placements at JPL ») reste « à vérifier », le nom du
  programme (« RISE Germany », « MIT Summer Research Program ») n'est ni un pays ni un établissement.
- **Éligibilité par compte** (`scoring/eligibility.py`, pur, sans modèle) : éligible / à vérifier / non
  éligible, chaque écart avec la phrase de la page. Non éligible SEULEMENT quand une condition citée et le
  profil se contredisent ; profil muet, école non reconnue, condition illisible ou ouverture non dite :
  à vérifier. Écrite dans la lecture du compte (`fit_verdict` / `fit_gaps`) par `rerank.py` : un changement
  d'études enfile `rerank` comme tout changement de profil.
- **Classement rank-v6** : non éligible ×0,3 (descend, jamais caché ni à 0), à vérifier ×0,9 ; la raison
  cite l'exigence ; le visa reste à la règle du lieu. Aucune renotation IA (seul `rank_version` change).
  La note d'intérêt vient de l'IA comme pour toute offre ; un programme reste dans la fenêtre de lecture
  de l'IA quel que soit son âge (`account_score.py`).
- **Profil** (migration 192) : école, pays d'inscription, nationalités (5 au plus), année d'études —
  Réglages › Études (badge « Recherche »), suggestions des établissements du registre, « Reconnue : EPFL ».
  Rien de ceci ne part à un modèle ni dans un journal (la nationalité n'entre que dans l'empreinte du barème).
- **Page Labos** (`/labos`, sidebar) : la liste des programmes (date limite + compte à rebours,
  financement, éligibilité et sa raison, note), tri « Date limite / Note », interrupteur « Éligibles
  seulement », bandeau quand le profil d'études est incomplet, états vides. Chaque ligne est un lien vers la
  fiche (`OfferLink`), « Au Pipeline » quand il est suivi.
- **Fiche** d'un programme : bloc « Le programme » (date limite citée, dates, financement, dossier à
  préparer — « Kairo ne le rédige pas, le copilote n'y écrit rien ») puis « Éligibilité » avec les mots
  du programme (Éligible / À vérifier / Non éligible ; Rempli / À vérifier / Non rempli).
- **Échéances** : la date limite est lue là où elle vit (`opportunity.deadline`, ADR 0001) ; un programme
  au Wishlist apparaît dans Échéances et Aujourd'hui (vérifié dans l'app). Pas de copie dans `echeance`
  (le brief disait « table echeance » ; la règle « dates limites du catalogue lues là où elles vivent,
  jamais recopiées » de CLAUDE.md prime).
- **Copilote** : un champ qui attend une lettre de recommandation, un statement of purpose, une
  déclaration de recherche ou une lettre de référence revient TOUJOURS à la personne, comme tâche, jamais
  rempli (ni brouillon, ni profil, ni mémoire, ni modèle) — `apply/expects.py` `ACADEMIC`. Un programme qui
  se candidate par Greenhouse / Lever / Ashby / générique passe par le copilote existant.

## Conditions d'utilisation des sites (lues le 26/10)

Détail par site : `docs/recherche/CONDITIONS.md`. 62 sites : **3 interdisent l'accès automatisé** (Amgen US,
Tel Aviv University, KAUST) → **éteints** ; **30 interdisent la reprise** du contenu → `tos_restricted: true`,
programmes **réservés au propriétaire** (`owner_only`, posé par `sync`) tant que `KAIRO_TOS_RESTRICTED_PUBLIC=1`
ne les ouvre pas (règle du 21/10 de CLAUDE.md) ; 17 sans conditions trouvables (dont une page derrière un
défi, non contournée) et 12 sans interdiction → ouverts à tous. Et dans tous les cas, **le texte d'une page
n'est jamais montré à un compte** : il vit dans `research_page` (aucun droit pour `anon` / `authenticated`,
test SQL) ; un compte voit le résumé de Kairo, des faits et de courtes citations (320 caractères au plus),
avec le lien de la page.

## Relecture avant la PR (deux sous-agents, standards et spec)

Corrigé, chaque fois avec son test : pays exclus lus à l'envers (« outside Japan », « non-US ») ; date
d'ouverture prise pour la date limite (« between 1 November and 16 December ») ; âge et durée de cursus lus
comme année d'études (« 18 years old », « four-year bachelor ») ; « undergraduates; PhD not eligible » mal
combiné ; « July 6-24, 2027 » non lu ; payé / allocation décidé par le modèle seul (désormais par la phrase,
logement et voyage ne sont plus un financement) ; citations sans longueur maximale (320) ; le résumé français
faisait lire chaque programme « annonce en français » (règle de langue coupée pour eux) ; CGU restrictives
ouvertes à tous (→ propriétaire) ; registre allumé par défaut (→ éteint) ; éligibilité recalculée seulement
le lendemain (→ `rerank.py --all --stale-facts --scheduled` après chaque lecture) ; l'accueil pouvait
effacer les études ; une erreur de lecture de la page Labos disait « aucun programme » ; littéral
`research_program` répété (une constante) ; « colonne absente » trop large.

Seconde relecture (4 régressions des correctifs, chacune avec son test) : double négation des pays
(« Students from outside the EU are not eligible » réserve à l'UE ; « US citizens are not eligible » exclut ;
une phrase mêlée — « (non-US) studying at a US institution », « both inside and outside » — reste à vérifier ;
« excluding overseas campuses » n'exclut aucun pays) ; financement lu proposition par proposition (« a
stipend of CHF 1,500; travel is not covered » reste une allocation) ; date limite seulement après un mot de
clôture, seule date sans mot d'ouverture, ou fin d'un vrai intervalle de candidature (« Applications open 1
November; results 1 March » : aucune) ; « must not be enrolled in a PhD », « No PhD students » excluent le
doctorat, et un diplôme OBTENU (« must hold a bachelor's degree ») reste à vérifier.

Troisième relecture (5 bloquants, même famille : une tournure de négation inconnue inversait le sens) →
changement de règle plutôt que des listes plus longues : une condition ne se lit que si CHACUNE de ses
négations a une forme connue (exclusion du public, négation suivie du pays ou du niveau) ; leur nombre dit
le sens (deux s'annulent : « Applicants who are not EU citizens are not eligible » réserve à l'UE) ; une
négation inconnue, un mot qui élargit (« international », « including », « both ») ou une exclusion qui
ne vise qu'une aide (« not eligible for the stipend ») → « à vérifier ». Même règle pour le financement
(« will not be paid », « unable to pay a stipend », « non-paid » ; un frais n'est pas un financement), les
années (« 2 years of programming experience » n'en est pas une) et le genre « réservé / exclu » d'un
établissement. Date limite : un mot de clôture dans une proposition de candidature, la fin d'un intervalle
de candidature, ou une citation qui n'est que la date ; jamais après « notified by », « runs until »,
« letters are due », « extended » (français compris). `research_read.VERSION` passe à 2 (puis 3, puis 4) : les pages
déjà lues sont relues. Coût assumé : quelques conditions réelles passent d'« éligible » à « à vérifier » (OIST :
« or those who have graduated… » ; MIT : « non-graduating seniors ») — jamais l'inverse.

Quatrième relecture (5 bloquants : des phrases SANS négation qui n'imposent rien) → règle de veto : une
condition qui préfère, conseille, ferme, excepte ou décrit (« Preference will be given to », « closed to »,
« with the exception of », « will need a visa », « primarily aimed at », « Most participants… »,
« typically ») reste à vérifier ; un pays n'est exigé que si la phrase impose ou admet (« only », « must »,
« open to », « eligible ») ; « barred », « disqualified » excluent ; un établissement n'est exclu qu'avec
exactement une négation. Financement : une négation sur le versement, un public ou un supplément (« not paid
until », « to international students », « overtime ») et une somme seule ne disent rien ; « Salary: none »
dit non payé. Date limite : « by / until / before » seulement à six mots d'un mot de candidature
(« applicants » n'en est pas un), une date prioritaire ou anticipée n'est jamais LA date limite, une
citation « nue » ne contient qu'un mois, un jour, une heure, un fuseau. Lecture v3.

Cinquième relecture (4 bloquants, tournures réelles des pages REU / SURF / labos européens) : années au
futur (« who will be juniors or seniors in Fall 2027 », « entering their junior year ») lues comme
« rising », années achevées (« completed their sophomore or junior year ») élargies d'un an ; « may also
apply » n'est jamais le seul niveau admis ; un pays d'une énumération qu'on ne connaît pas (« EU/EFTA »
avant d'ajouter l'AELE, un groupe inconnu) rend la phrase illisible au lieu de disparaître, et les noms
anglais de tous les pays de `scoring/geo.py` sont lus ; une aide à trouver soi-même (« own funding »,
« Erasmus+ », « external scholarships ») n'est pas une allocation du programme ; « full consideration »
est une date prioritaire. Lecture v4.

Sixième relecture (1 bloquant) : le futur ne vaut que s'il porte sur la classe ou l'année elle-même
(« will be juniors », « entering their junior year », « rising »), jamais sur « will be enrolled in fall
2027 » ni avec « current » ; « New Mexico » n'est pas le Mexique.

Septième relecture (1 bloquant, régression du correctif précédent) : une classe datée par la rentrée qui
la suit (« juniors or seniors in Fall 2027 », « in the 2027-2028 academic year ») vaut « rising » quand
cette rentrée est postérieure au jour de lecture ; la rentrée en cours (« fall 2026 », « 2026/27 ») non.
Huitième relecture (1 bloquant, même famille) : toute rentrée nommée que le code ne situe pas juste après
la classe (« standing as of Fall 2027 », « by fall 2027 », « in the 2027 fall semester ») laisse l'année
« à vérifier » — la série se ferme par la règle, plus par une tournure de plus.

Gardé tel quel, assumé : le filtre « Éligibles seulement » est sur `/labos`, pas dans l'Inbox (dont le seuil
70+ cache de fait un programme non éligible : il descend, il n'est pas écarté) ; une date limite n'entre
dans Échéances qu'une fois le programme suivi (règle « dates du catalogue lues là où elles vivent ») ; la
règle du dossier académique du copilote vaut pour tous les formulaires et passe avant celle du lien ;
la page `/labos` est une vue de l'espace Programmes (et accueillera « Écrire à un labo »), pas un concept.

## Lecture réelle (CLI Claude, sans base, 9 pages)

ETH SSRF, Summer@EPFL, CERN, MIT MSRP, Caltech SURF, Weizmann, OIST, DESY, DAAD RISE : dates limites
(16/12/2026, 29/11/2026, 19/01/2027 trouvée dans la FAQ du MIT, 20/01/2027), dates de programme et
allocations exactes, citations toutes retrouvées. « EPFL students are not eligible » lu sur la FAQ de
Summer@EPFL (ajoutée en sous-page). Limite connue : le modèle ne relève pas toujours la phrase
« ouvert à tous » (ETH SSRF une fois sur deux) → le programme reste « À vérifier », jamais « Non éligible ».
Les données de la démo (`app/src/lib/mock-research.ts`) sont ces lectures réelles.

## Programmes du registre

Lecture du 26/10 par la session (sous-agents, vérifiée sur la page officielle) — indicative : Kairo
recalcule l'éligibilité de chaque compte après sa première lecture. « Étudiant EPFL français » = BA 2e-3e
année, nationalité française, inscrit en Suisse. Urgent : **MPI Computer Science 01/11/2026**,
**ETH SSRF 16/12/2026** (ouverture le 01/11), Weizmann 20/01/2027, HZDR 24/01/2027, Amgen Scholars Europe
(ETH, Pasteur, Cambridge) 01/02/2027. Summer@EPFL (29/11) est fermé aux étudiants de l'EPFL.

| Pays | Programme | Établissement | Date limite (lue le 26/10) | Étudiant EPFL français, 2e-3e année | Pourquoi | Dans Kairo | Source |
|---|---|---|---|---|---|---|---|
| BE | Research Internships for Incoming Students | KU Leuven | non publiée | **non éligible** | EPFL is not a LERU member and is not on KU Leuven's named partner list, so the tuition-free internship route is closed; the only option would be th… | collecté, ouvert à tous | https://www.kuleuven.be/global/going-abroad/incomingstudentmobility/researchinternships |
| CA | Fields Undergraduate Summer Research Program (FUSRP) | Fields Institute | non publiée | **à vérifier** | Official 2027 page states the programme welcomes students 'from around the world' with no stated nationality/university restriction, but detailed 2… | collecté, ouvert à tous | https://www2.fields.utoronto.ca/activities/26-27/FUSRP |
| CA | Globalink Research Internship (GRI) | Mitacs | 2026-09-16 | **non éligible** | Eligibility is keyed to the country of the enrolling institution (an eligible partner country), not the applicant's citizenship; EPFL is in Switzer… | collecté, ouvert à tous | https://www.mitacs.ca/en/programs/globalink/globalink-research-internship |
| CA | PSI Start Research Internship (with Undergraduate Summer School) | Perimeter Institute for Theoretical Physics | non publiée | **éligible** | No nationality or home-university restriction is stated anywhere on the official pages; the only substantive gates are intent to apply to a physics… | collecté, réservé au propriétaire (CGU) | https://perimeterinstitute.ca/undergraduate-summer-programs |
| CH | CERN Summer Student Programme (Summer Studentship) | CERN | non publiée | **à vérifier** | French nationality and non-CERN-member status are irrelevant (all nationalities welcome, separate tracks); eligible only once 6 semesters (i.e. 3rd… | collecté, réservé au propriétaire (CGU) | https://careers.cern/programmes/summer-studentship/ |
| CH | CERN openlab Summer Student Programme | CERN | non publiée | **à vérifier** | Open to all nationalities and computing-focused (matches CS/communication systems), but only eligible once 3 years of study are completed (so 3rd y… | collecté, réservé au propriétaire (CGU) | https://openlab.cern/cern-openlab-summer-student-programme/ |
| CH | Summer Research Program (School of Life Sciences) | EPFL | 2026-11-15 | **non éligible** | Restricted to Life Sciences fields (biology, biophysics, chemistry, bio-engineering, bioinformatics, quantitative biology); listed by EPFL as an 'i… | collecté, ouvert à tous | https://www.epfl.ch/schools/sv/education/summer-research-program/ |
| CH | Summer@EPFL | EPFL | 2026-11-29 | **non éligible** | Explicitly excludes EPFL's own students ('this programme is only for students from other institutions'). | collecté, ouvert à tous | https://summer.epfl.ch/ |
| CH | Laidlaw Scholars Leadership and Research Program (ajouté le 15/12) | EPFL | non lisible : la page écrit « February 20th, 2026 » (faute, programme de mai 2027) → aucune date posée | **éligible** (1re-2e année seulement) | Réservé aux étudiants EPFL de 1re ou 2e année de bachelor ; non éligible pour tout autre établissement ou une 3e année. | collecté, ouvert à tous | https://www.epfl.ch/education/bachelor/enhanced-learning-programs/laidlaw-scholars-leadership-and-research-program/ |
| CH | Summer in the Lab (ajouté le 15/12) | EPFL | non lue (candidatures 2027 à lire au scan) | **éligible** (2e-3e année) | Réservé aux étudiants EPFL de 2e ou 3e année, moyenne ≥ 5,0/6 en fin de 1re année. | collecté, ouvert à tous | https://www.epfl.ch/education/bachelor/enhanced-learning-programs/summer-in-the-lab-internship-program/ |
| CH | WISER (ajouté le 15/12, allumé le 15/12 avec `restricted_group`) | EPFL | 10/01/2027 (page) | **à vérifier** (compte EPFL 2e-3e année) · non éligible (autre école, 1re année) | « female Bachelor’s students » : condition `restricted_group`, citée et toujours « à vérifier » — Kairo ne connaît pas le genre d'un compte et n'en demande pas. Jamais cachée, jamais « éligible » à elle seule. | collecté, ouvert à tous | https://www.epfl.ch/education/bachelor/enhanced-learning-programs/wiser/ |
| CH | Amgen Scholars Program | ETH Zurich | 2027-02-01 | **éligible** | Switzerland is a Bologna Process country and the eligibility rule is institution-agnostic (any European university), so a 2nd-year EPFL bachelor st… | collecté, réservé au propriétaire (CGU) | https://ethz.ch/en/studies/non-degree-courses/summer-offers/summer-projects/amgen-scholars.html |
| CH | ETH Student Summer Research Fellowship (SSRF) | ETH Zurich | 2026-12-16 | **éligible** | French nationality and non-ETH enrolment are fine; eligible once 2 years of the CS/communication-systems bachelor are completed (so from 3rd year). | collecté, réservé au propriétaire (CGU) | https://inf.ethz.ch/studies/summer-research-fellowship/how-to-apply.html |
| CH | PSI Summer Student Programme | Paul Scherrer Institute | non publiée | **à vérifier** | As an EU/EFTA (French) national studying at a Swiss university (EPFL), the third-country restriction does not apply; eligible once 3 years of study… | collecté, réservé au propriétaire (CGU) | https://www.psi.ch/en/summerstudents/how-to-apply |
| DE | RISE Germany (Research Internships in Science and Engineering) | DAAD | non publiée | **non éligible** | Restricted to bachelor's students enrolled at North American, British or Irish universities; a French citizen enrolled at EPFL (Switzerland) is not… | collecté, ouvert à tous | https://www.daad.de/rise/de/rise-germany/ |
| DE | DESY Summer Student Programme | DESY | non publiée | **éligible** | Open worldwide (except Russia/Belarus) to undergraduate physics/related-discipline students with ≥3 years of study; a 3rd-year EPFL BSc student qua… | collecté, ouvert à tous | https://summerstudents.desy.de |
| DE | EMBL Undergraduate Internships | EMBL | non publiée | **à vérifier** | No central application, deadline or quota — a student must directly contact a Group Leader at one of EMBL's six sites and convince them to host; ou… | collecté, ouvert à tous | https://www.embl.org/about/info/undergraduates/ |
| DE | Guest Student Programme on Scientific Computing | Forschungszentrum Jülich | 2026-04-30 | **non éligible** | Explicitly targets students who have ALREADY completed their Bachelor's degree and are partway through a Master's; a current 2nd/3rd-year BSc stude… | collecté, réservé au propriétaire (CGU) | https://www.fz-juelich.de/en/ias/jsc/education/master-students/guest-student-programme |
| DE | International Summer Student Program (ISSP) at GSI-FAIR | GSI Helmholtzzentrum für Schwerionenforschung | non publiée | **éligible** | Open to last-year Bachelor's/Master's physics and engineering students 'from Europe'; EPFL (Switzerland) qualifies. | éteint : robots.txt illisible (theory.gsi.de) | https://theory.gsi.de/stud-pro/ |
| DE | HZDR Summer Student Program | Helmholtz-Zentrum Dresden-Rossendorf | 2027-01-24 | **éligible** | Open internationally to senior students (≥3 years of study) in natural/life sciences, medicine, technology; a 3rd-year EPFL student in a relevant f… | collecté, réservé au propriétaire (CGU) | https://www.hzdr.de/db/Cms?pOid=34387 |
| DE | Amgen Scholars Programme at LMU Munich | LMU Munich | 2026-02-01 | **éligible** | Switzerland participates in the Bologna Process and EPFL is a Bologna-process university; a 2nd/3rd-year bachelor's student who hasn't finished the… | collecté, ouvert à tous | https://amgenscholars.mcn.uni-muenchen.de/news/apply-in-2026/index.html |
| DE | Student Summer Internship at the Max Planck Institute for Astronomy (MPIA) | Max Planck Institute for Astronomy | non publiée | **éligible** | Open to bachelor's/master's students worldwide with ≥4 completed semesters; no nationality restriction applies to EU citizens such as a French stud… | collecté, ouvert à tous | https://www.mpia.de/en/careers/internships/summer |
| DE | Internships at the Max Planck Institutes in Computer Science | Max Planck Institute for Informatics | 2026-11-01 | **éligible** | Open worldwide to CS bachelor's students with roughly 3 years of coursework; a French EPFL CS/communication-systems student in 3rd year qualifies. | collecté, ouvert à tous | https://cis.mpg.de/internships |
| DE | CaCTüS — Computation and Cognition Tübingen Summer Internship | Max Planck Institute for Intelligent Systems | 2026-11-16 | **non éligible** | Published eligibility explicitly requires demonstrating that access to first-class higher education is personally/financially/regionally constraine… | éteint : robots.txt illisible (www.projects.tuebingen.mpg.de) | https://www.projects.tuebingen.mpg.de/ |
| DE | Robotics Institute Germany Internships (RIGI) | Max Planck Institute for Intelligent Systems | non publiée | **non éligible** | Eligibility requires 'strong reasons why your access to top-tier career development opportunities is constrained' — an EPFL student would not typic… | éteint : page rendue en JavaScript : aucun texte sans navigateur | https://is.mpg.de/internships |
| ES | BSC International Summer HPC Internship Programme | Barcelona Supercomputing Center | non publiée | **à vérifier** | Open to undergraduates of any nationality with ≥1 year completed, but REQUIRES a prior internship agreement between BSC and the student's universit… | collecté, ouvert à tous | https://bsc.es/node/52100 |
| ES | CNIO Summer Training Programme | CNIO | non publiée | **non éligible** | Restricted by field to students in their final year of a biomedicine/life-sciences degree; a CS/communication-systems EPFL student does not fit, re… | collecté, réservé au propriétaire (CGU) | https://www.cnio.es/en/education-and-career-development/career-development-programmes/undergraduate-students/ |
| ES | ELLIS Alicante Internships | ELLIS Alicante | non publiée | **à vérifier** | Open rolling call for undergraduate/MS/PhD students interested in Human-Centric AI; no published deadline or formal eligibility criteria, so admiss… | collecté, réservé au propriétaire (CGU) | https://ellisalicante.org/job/internship |
| ES | A Future in Biomedicine Programme | IRB Barcelona | non publiée | **non éligible** | Designed as a part-time programme for students enrolled at local Barcelona-area universities, running alongside their final undergraduate year; an … | collecté, réservé au propriétaire (CGU) | https://www.irbbarcelona.org/en/careers/young-scientists/future-biomedicine-2026 |
| FR | Inria Research Internships Programme | Inria | non publiée | **éligible** | Open internationally with a dedicated foreign-student grant scheme; a final-year EPFL CS bachelor student fits the 'undergraduate final year projec… | collecté, réservé au propriétaire (CGU) | https://www.inria.fr/en/interns-and-apprentices |
| FR | Amgen Scholars Program at Institut Pasteur | Institut Pasteur | 2027-02-01 | **éligible** | Switzerland is in the Bologna Process and French nationality is explicitly welcomed ('French students are eligible...'); life-science/biotech focus… | collecté, réservé au propriétaire (CGU) | https://www.pasteur.fr/en/about-us/our-missions/education/training-programs/internships-and-research-immersion/amgen-scholars-program-0 |
| GB | Undergraduate Research Opportunities Programme (UROP) Bursary Scheme | Imperial College London | non publiée | **non éligible** | Imperial's own UROP bursary scheme is explicitly closed to students of other universities. | collecté, ouvert à tous | https://www.imperial.ac.uk/students/undergraduate-research-opportunities-programme/ |
| GB | Summer Student Training Programme | The Francis Crick Institute | non publiée | **non éligible** | Explicitly restricted to students registered at a UK university, plus mandatory widening-participation eligibility criteria; a French EPFL student … | éteint : HTTP 403 au robot déclaré | https://www.crick.ac.uk/careers-and-study/students/summer-students |
| GB | IPLS Undergraduate Summer Research Studentships | UCL | 2026-03-02 | **non éligible** | Requires the applicant to be 'studying at a UK university'; an EPFL student does not meet this condition even though the scheme otherwise welcomes … | collecté, réservé au propriétaire (CGU) | https://www.ucl.ac.uk/mathematical-physical-sciences/physics-living-systems/study-training/ipls-undergraduate-summer-research-studentships-2026 |
| GB | Amgen Scholars Programme | University of Cambridge | 2027-02-01 | **éligible** | Switzerland is a Bologna Process country, so an EPFL bachelor student is eligible in principle, but must independently secure a Cambridge superviso… | collecté, réservé au propriétaire (CGU) | https://amgenscholars.bio.cam.ac.uk/about-amgen-scholars-programme |
| GB | Undergraduate Research Experience Scheme | University of Edinburgh | 2026-04-20 | **non éligible** | Requires UK 'Home fees' status and the right to work in the UK, which a French student enrolled at EPFL does not have. | collecté, réservé au propriétaire (CGU) | https://informatics.ed.ac.uk/study-with-us/our-degrees/postgraduate-research-and-cdts/discover-more-about-postgraduate-9 |
| GB | UNIQplus Research Internship Programme | University of Oxford | 2026-02-18 | **non éligible** | Requires UK ordinary residence for 3 years before starting the undergraduate degree; a French EPFL student does not qualify. | éteint : défi anti-robot (www.ox.ac.uk, HTTP 403) | https://www.ox.ac.uk/admissions/graduate/access/uniq-plus/about |
| GB | The Sanger Prize | Wellcome Sanger Institute | 2026-01-09 | **non éligible** | Restricted to students studying in low- or middle-income countries; Switzerland/EPFL does not qualify. | collecté, réservé au propriétaire (CGU) | https://www.sanger.ac.uk/about/study/the-sanger-prize/ |
| HK | Summer UG Research Program | HKUST | 2027-02-15 | **à vérifier** | Open internationally with no nationality restriction and no HKUST exchange agreement required (non-partner students apply via a home-institution en… | collecté, ouvert à tous | https://summercampus.hkust.edu.hk/hkust-summer-ug-research-program |
| HK | Summer Research Programme (SRP) | The University of Hong Kong | 2026-02-09 | **éligible** | Open internationally with no nationality restriction ('elite students around the world'); the official FAQ explicitly confirms a Year 2 undergradua… | collecté, ouvert à tous | https://gradsch.hku.hk/news_and_events/news_and_future_events/summer-research-programme-2026 |
| IL | Summer Science Research Internship | Bar-Ilan University | non publiée | **éligible** | The official page explicitly states the program 'is open to all' despite being coordinated with/for Yeshiva University; no nationality, university,… | collecté, réservé au propriétaire (CGU) | https://biuinternational.com/program/summer-science-research-internship |
| IL | Academic Internship Program | Ben-Gurion University of the Negev | non publiée | **éligible** | No nationality/year-label exclusion; a 2nd/3rd-year EPFL BSc student comfortably clears the 'at least one year of academic experience' bar. | collecté, ouvert à tous | https://www.bgu.ac.il/en/study/short-term-programs/academic-internship-program/ |
| IL | Research Experience for Undergraduates (REU) at the Einstein Institute of Mathematics | Hebrew University of Jerusalem | 2026-02-15 | **à vérifier** | Restricted to final-year undergrads. An EPFL BSc is 3 years, so a 3rd-year student counts as 'final year' (eligible) but a 2nd-year student does no… | éteint : pare-feu de huji.ac.il (page « Something went wrong », Support ID) | https://mathematics.huji.ac.il/node/3069450 |
| IL | Research Experience for Undergraduates (REU) at the Institute of Applied Physics | Hebrew University of Jerusalem | 2026-03-20 | **à vérifier** | Final-year-only, same logic as the Math REU: eligible if the EPFL applicant is in the 3rd (final) BSc year, not eligible if in 2nd year. Also major… | éteint : pare-feu de huji.ac.il (page « Something went wrong », Support ID) | https://en.aph.huji.ac.il/node/3191290 |
| IL | Summer Science Internship Program | Hebrew University of Jerusalem | 2026-04-16 | **éligible** | No nationality or year-label restriction; a 2nd/3rd-year EPFL BSc student will have far more than 28 credits. English B2 and 3.5 GPA are merit bars… | éteint : pare-feu de huji.ac.il (page « Something went wrong », Support ID) | https://overseas.huji.ac.il/academics/summer-and-short-term-programs/summer-courses/summer-internship |
| IL | Summer Research Program in Science and Engineering | Technion – Israel Institute of Technology | 2026-02-21 | **à vérifier** | 'Completed at least two years of studies' excludes a student still in year 2 but includes one in year 3 (who has finished two years) — depends on e… | collecté, réservé au propriétaire (CGU) | https://int.technion.ac.il/?p=9120 |
| IL | Summer Research Program in the Sciences | Tel Aviv University | 2026-04-01 | **à vérifier** | No nationality or year restriction stated anywhere on the official pages, and a companion TAU article explicitly says students come 'from all aroun… | éteint : conditions d'utilisation : accès automatisé interdit (https://english.tau.ac.il/node/2228, lues le 26/10/2026) — décision de Ben | https://international.tau.ac.il/node/657 |
| IL | Kupcinet-Getz International Summer Program | Weizmann Institute of Science | 2027-01-20 | **éligible** | Open worldwide, no nationality/university restriction, and a 2nd/3rd-year BSc CS student satisfies 'after completing the first year'; the GPA 3.6/4… | collecté, réservé au propriétaire (CGU) | https://info.weizmann.ac.il/kupcinet-getz-international-summer-program/ |
| JP | Science Tokyo Summer Program (STSP) | Institute of Science Tokyo | 2026-01-30 | **à vérifier** | Open only to students nominated by a Science Tokyo overseas partner institution; the fetched page doesn't list the partner institutions, so it's un… | collecté, réservé au propriétaire (CGU) | https://www.isct.ac.jp/en/news/x1qgzkrd8bu2 |
| JP | Research Internship@Keio-ST | Keio University | non publiée | **éligible** | Open to any undergraduate enrolled at a university outside Japan who secures a Keio faculty advisor first; no nationality or year restriction stated. | collecté, réservé au propriétaire (CGU) | https://www.keio.ac.jp/en/st/admissions-en/research_internship/ |
| JP | iCeMS Internship Program | Kyoto University | non publiée | **éligible** | Open to undergraduates at foreign universities with sufficient semesters remaining; no nationality restriction stated. | éteint : robots.txt illisible (www.icems.kyoto-u.ac.jp) | https://www.icems.kyoto-u.ac.jp/en/join/internship/ |
| JP | Research Internship Program | OIST | 2026-10-15 | **éligible** | Open worldwide to students in the last two years of a bachelor's degree; no nationality or academic-year exclusion for a 2nd/3rd-year EPFL student. | collecté, ouvert à tous | https://www.oist.jp/admissions/research-internship/apply-research-internship |
| JP | RIKEN CBS Summer Program | RIKEN | 2027-01-08 | **à vérifier** | Officially doesn't exclude undergraduates ('beyond high school'), but the page describes participants as 'usually' graduate students or postdocs — … | collecté, réservé au propriétaire (CGU) | https://cbs.riken.jp/en/summer/ |
| JP | International Summer Program (ISP) | The University of Osaka | 2026-01-13 | **éligible** | Open to any current undergraduate at a university outside Japan; no nationality or specific academic-year restriction stated. | collecté, ouvert à tous | https://www.sci.osaka-u.ac.jp/en/international-summer-program-isp/ |
| JP | UTokyo Research Internship Program (UTRIP) | The University of Tokyo | 2026-01-07 | **éligible** | EPFL is outside Japan (the actual target group), no nationality restriction, and a 2nd/3rd-year bachelor's student exceeds the one-year minimum. | collecté, réservé au propriétaire (CGU) | https://www.s.u-tokyo.ac.jp/en/utrip/ |
| KR | KAI-X Summer Research Internship Program | KAIST | 2026-02-15 | **à vérifier** | No nationality or specific partner-university restriction stated (unlike KAIST's other summer programme, KISS), but eligibility is limited to 'juni… | collecté, ouvert à tous | https://kai-x.kaist.ac.kr/experience-internship |
| SA | Visiting Student Research Program (VSRP) | KAUST | non publiée | **à vérifier** | Explicitly requires 3rd year or above: eligible if the applicant is in their 3rd BSc year, not eligible if still in 2nd year. English proficiency (… | éteint : conditions d'utilisation : accès automatisé interdit (https://www.kaust.edu.sa/ar/terms-of-use, lues le 26/10/2026) — décision de Ben | https://vsrp.kaust.edu.sa |
| SE | Amgen Scholars Program at Karolinska Institutet | Karolinska Institutet | 2026-02-01 | **à vérifier** | Switzerland is a Bologna-process country, but the programme requires applying in the FIRST or SECOND year of the first degree. EPFL's bachelor is 3… | collecté, ouvert à tous | https://education.ki.se/amgen-scholars-program-at-karolinska-institutet |
| SG | Research Attachments at A*STAR Research Institutes | A*STAR | non publiée | **éligible** | No nationality, home-university or academic-year restriction is stated; the page's own FAQ confirms Student Pass holders are eligible to intern. | collecté, réservé au propriétaire (CGU) | https://www.a-star.edu.sg/scholarships/home/research-projects/research-attachments-at-astar-research-institutes |
| SG | Global Connect Fellowship (GCF) | Nanyang Technological University | 2027-02-15 | **non éligible** | Explicitly restricted to final-year Bachelor's/Master's students graduating 2027/2028; a student in their 2nd or 3rd year of a 3-year EPFL BSc (sum… | collecté, réservé au propriétaire (CGU) | https://www.ntu.edu.sg/about-us/global/global-connect-fellowship |
| SG | Internship and Research Immersion in Singapore (IRIS)@NUS | National University of Singapore | 2026-08-28 | **à vérifier** | Open to students from any country/university (not NUS's own), no nationality rule, but requires a minimum 3.5/4.0 GPA and having completed at least… | éteint : page rendue en JavaScript : aucun texte sans navigateur | https://nusgs.nus.edu.sg/page/irisnus/ |
| TW | International Internship Pilot Program (IIPP) | National Science and Technology Council | non publiée | **à vérifier** | Explicitly open to Bachelor's students of any foreign nationality at foreign universities (no year-of-study or partner-university rule stated), but… | collecté, ouvert à tous | https://iipp.stpi.niar.org.tw/ |
| US | Amgen Scholars Program — U.S. Program | Amgen Foundation | 2027-02-01 | **non éligible** | US citizenship/permanent residency is an explicit, blanket requirement across all 14 US host campuses. | éteint : conditions d'utilisation : accès automatisé interdit (https://www.amgen.com/terms-of-use, lues le 26/10/2026) — décision de Ben | https://amgenscholars.com/us-program/ |
| US | Summer Undergraduate Research Fellowships (SURF) | Caltech | non publiée | **éligible** | Open to international students enrolled at any non-US university for the Caltech-campus track; an EPFL 2nd/3rd-year BSc meets the year and GPA bar. | collecté, ouvert à tous | https://sfp.caltech.edu/undergraduate-research/programs/surf |
| US | Robotics Institute Summer Scholars (RISS) | Carnegie Mellon University | 2026-01-21 | **non éligible** | International-student eligibility is explicitly limited to those already attending a US institution and CPT-eligible; EPFL enrollment does not qual… | collecté, réservé au propriétaire (CGU) | https://riss.ri.cmu.edu/ |
| US | Undergraduate Research Program (URP) | Cold Spring Harbor Laboratory | 2027-01-15 | **à vérifier** | Sophomore/junior standing fits an EPFL 2nd/3rd-year BSc, but the fetched eligibility text states no citizenship/visa policy for the general track. … | collecté, ouvert à tous | https://www.cshl.edu/education/undergraduate-research-program/ |
| US | Cornell Cardiac Undergraduate Research Experience (CURE) | Cornell University | non publiée | **non éligible** | Open to visa holders (e.g. J-1) but only if already enrolled at a US institution; EPFL enrollment does not qualify. | collecté, réservé au propriétaire (CGU) | https://www.cnf.cornell.edu/education/reu/cure-biomed-research-experience |
| US | Program for Research in Science and Engineering (PRISE) | Harvard University | 2026-02-01 | **non éligible** | Restricted to continuing Harvard College undergraduates. | éteint : HTTP 403 au robot déclaré | https://uraf.harvard.edu/prise |
| US | Research Experience for Undergraduates (REU) at Harvard SEAS | Harvard University | non publiée | **non éligible** | Explicitly NSF-funded and restricted to US citizens/permanent residents; a French EPFL student cannot apply, and the FAQ states non-US citizens/per… | collecté, ouvert à tous | https://seas.harvard.edu/office-education-outreach-community-programs/research-experience-undergraduates-reu |
| US | MIT Summer Research Program (MSRP) | MIT | non publiée | **non éligible** | MSRP explicitly requires enrollment at a US home institution; being enrolled at EPFL (Switzerland) disqualifies the student regardless of citizenship. | collecté, ouvert à tous | https://oge.mit.edu/msrp/ |
| US | Summer Undergraduate Research Fellowship (SURF) at NIST | NIST | non publiée | **non éligible** | Requires US citizenship/permanent residency and enrollment at a US college. | collecté, ouvert à tous | https://www.nist.gov/surf |
| US | Summer Undergraduate Research Fellows in Chemistry (SURF-C) | Princeton University | non publiée | **à vérifier** | Explicitly welcomes non-Princeton undergraduates majoring/planning to major in chemistry, but the fetched page states no citizenship/visa requireme… | collecté, ouvert à tous | https://chemistry.princeton.edu/undergrads/surf-c/ |
| US | Summer Undergraduate Research Fellowship (SURF) | Scripps Research | non publiée | **non éligible** | Explicitly excludes students 'studying abroad' (enrolled outside the US) unless they are US citizens or permanent residents; EPFL enrollment disqua… | collecté, réservé au propriétaire (CGU) | https://education.scripps.edu/undergraduate/summer-research/eligibility/ |
| US | Science Undergraduate Laboratory Internships (SULI) | U.S. Department of Energy | 2027-01-06 | **non éligible** | Explicit US-citizen-or-lawful-permanent-resident requirement, verified on the official eligibility page. | collecté, ouvert à tous | https://science.osti.gov/wdts/suli |
| US | Summer Undergraduate Program in Engineering Research at Berkeley (SUPERB) | UC Berkeley | non publiée | **non éligible** | Restricted to US citizens or permanent residents. | collecté, ouvert à tous | https://eecs.berkeley.edu/resources/undergrads/undergraduate-research/superb/ |
| US | Summer Student Fellowship (SSF) | Woods Hole Oceanographic Institution | non publiée | **à vérifier** | International students are explicitly welcome with J-1 visa support, but WHOI targets students entering their final undergraduate year; needs confi… | collecté, réservé au propriétaire (CGU) | https://whoi.edu/what-we-do/educate/undergraduate-programs/summer-student-fellowship/ |

## Migration

**192** (`supabase/migrations/192_research_programs.sql`, retour : `supabase/rollback/192_…_down.sql` ;
numérotée 187, puis renumérotée 192 le 26/10 à la release : 187 est `187_mcp_token_role` sur main, 185, 190 et 191 sont en prod ;
**appliquée en prod par Cowork le 02/11** (`supabase db push --include-all`, après 195 et 196 : aucun objet commun, l'ordre est sans effet — rejoué en local dans cet ordre, retour arrière compris)),
**à appliquer AVANT le déploiement de l'app** : profil (`school`, `school_country`, `citizenships`,
`study_year`, bornés par trigger), table `research_page` (workers seulement), type de job
`research_read`, `inbox_view` rejouée (corps de la 125, une ligne : le type connu). Additive ; testée sur
Postgres local (`tests/test_research_programs_db.py`, deux comptes, verrou paywall vérifié par
`test_paywall_db.py`, parité SQL/TS de l'Inbox avec le nouveau type). Sans elle : Réglages › Études dit
« pas encore disponible », le classement lit le profil sans études, `sync` échoue (étape tolérée du scan).

## Après déploiement (Cowork)

1. Le scan quotidien (`kairo-scan`, 06:00 UTC) pose les lignes au catalogue PUIS lance lui-même
   `research_programs.py sync` ; sans attendre : `cd scraper && uv run python cron.py daily`.
2. Si le scan est déjà passé sans le `sync` : `cd scraper && uv run python research_programs.py sync`
   (lit les 59 pages, ~2 min, enfile la lecture). Avant le scan, `sync` n'a rien à lire.
3. Sur le Mac (abonnement) : `uv run python research_programs.py read` (ou le LaunchAgent du worker).
4. `uv run python rerank.py --all` : rank-v6 + éligibilité de chaque compte, sans IA.

## Ce que Ben doit tester

- Réglages › Études : EPFL, Suisse, France, 2e année → « Reconnue : EPFL ».
- `/labos` : Summer@EPFL « Non éligible — Fermé aux étudiants de EPFL » ; « Éligibles seulement » ; tri.
- Fiche d'un programme : dates citées, financement, « À préparer », lien « Annonce » vers la page.
- Ajouter un programme au Wishlist → sa date limite dans Échéances et Aujourd'hui.

## Décisions pour Ben

Tranchées le 27/10 (feu vert de mise en prod) : les **30 programmes dont les CGU interdisent la reprise
restent réservés au propriétaire** ; le **barème ×0,3 / ×0,9 est gardé — défaut, modifiable**
(`scoring/feasibility.py`, une nouvelle `rank_version`, sans renotation). Restent ouvertes :

1. ~~Sites qui interdisent la reprise (30)~~ : réservés au propriétaire (décidé le 27/10 ; les ouvrir plus
   tard = `KAIRO_TOS_RESTRICTED_PUBLIC=1`, puis rouvrir les offres en base).
2. **Les 3 sites qui interdisent l'accès automatisé** (Amgen US, Tel Aviv, KAUST) : laissés éteints, ou lus
   pour toi seul (il faudrait une visibilité par programme, non écrite) ?
3. ~~Barème~~ : non éligible ×0,3, à vérifier ×0,9 — gardé le 27/10, défaut modifiable.
4. **Nationalité au profil** (liste fermée, base, jamais dans un prompt) : politique de confidentialité
   complétée (§ 2 « Études », date au 26/10) — **texte à relire**.
5. **11 pages non lisibles** par KairoBot (Oxford, Crick, Harvard PRISE, HUJI ×3, NUS, GSI, Kyoto iCeMS,
   MPI-IS ×2) : éteintes, « à vérifier à la main » — l'URL est dans `off_reason`.

## Tests et mesures

Rejoués le 27/10 après le rebase sur `main` (34 commits de plus, dont le Jury de « Mon CV », les questions
d'entretien 195 et le MCP phase 5 ; la CI GitHub ne démarre toujours pas — facturation —, donc tout est
rejoué en local) : Python 3 081 tests, base comprise (Postgres local remis à zéro, toutes les migrations de
`main` + 192), dont lecture 144, éligibilité, source/sync, classement et copilote 42, SQL 10 ; ruff. App :
tsc, eslint (un avertissement préexistant de `main`), 1 244 tests (parité Inbox SQL/TS rejouée), build de
production. MCP : `npm run verify` (typecheck, biome, 427 tests, build). Bout en bout (job « CI · Bout en
bout » rejoué avec PostgREST v16.4 local, deux comptes) : scraper 53, app 57. Captures 1440 / 390 refaites dans le nouveau design :
`docs/recherche/*.png`. Neuf relectures de la lecture par un sous-agent, la dernière à « 0 bloquant ».

Rejoués le 02/11 après le rebase sur `main` (44 commits de plus, dont 195 `interview_questions`, 196
`mail_sender_proof`, la preuve par le domaine du Courrier et le MCP phases 6-7 ; CI GitHub toujours bloquée) :
Python 3 224 tests (68 ignorés), base comprise (toutes les migrations de `main` + 192) ; ruff. App : tsc,
eslint (avertissement préexistant), 1 297 tests (parité Inbox SQL/TS), build. MCP : 505 tests — la copie de
`planLink` (`mcp/src/kairo/generated/link-plan.ts`) régénérée : `research_program` y entre, et elle était déjà
périmée sur `main` depuis #118 (`timeline.ts`). Bout en bout PostgREST : scraper 53, app 57. Ordre de la prod
rejoué (tout jusqu'à 196, puis 192, retour arrière, réapplication) : fonctions et colonnes identiques après le
retour. Captures 1440 / 390 de `/labos` et Réglages › Études : sans défilement horizontal ni erreur console.

## Seams testés (mp-tdd)

`eligibility.judge` · `research_read.validate` · `rerank.plan_eligibility` + `feasibility.rerank` ·
`research_programs.sync_pages` / `read_row` (réponses enregistrées, aucun réseau) · SQL 192 · `lib/research.ts`.

---

# Partie 2 — Écrire à un labo (branche `recherche-labos`, PR empilée sur la partie 1)

Glossaire : `CONTEXT.md` › responsable de labo, demande à un labo, publication, brouillon.

## Ce qui est livré

- **Labos › Écrire à un labo** (`/labos#ecrire`, `components/labos/lab-contacts.tsx`) : la personne ajoute
  le ou la responsable d'un labo qu'elle a trouvé (prénom, nom, labo, établissement, page https, e-mail et
  ORCID / OpenAlex facultatifs, période, langue). **Kairo ne trouve jamais un nom lui-même** et ne cherche
  jamais un chercheur par son nom ; LinkedIn n'est jamais lu.
- **Demande à un labo** = une offre PRIVÉE (`kind = lab_request`, `source = custom:lab`, la page du labo
  comme annonce) suivie au Pipeline, dans « Repéré » ; « J'ai envoyé » la passe en Candidaté. Tout ou rien :
  si la carte ne naît pas, le responsable est retiré.
- **Publications** (job `lab_contact`, worker, jamais Vercel) : OpenAlex (données CC0, API gratuite,
  `api.openalex.org/robots.txt` : `Allow: /`), par `PoliteHttp` (KairoBot, robots, 1 req/s) avec une garde
  qui n'autorise que cet hôte. Un ORCID doit désigner **un seul** auteur d'OpenAlex — constaté en réel :
  l'ORCID d'exemple est rattaché à 41 auteurs, leurs travaux se mélangeraient — sinon « ORCID ambigu, colle
  l'identifiant OpenAlex ». Types gardés : article, preprint, review, chapitre ; « remerciements aux
  relecteurs », errata, éditoriaux écartés. Les 12 plus récentes.
- **Brouillon** (même job) : e-mail court + variante LinkedIn (≤ 300 caractères) ; le modèle cite les
  publications par repères [P1]… que le **code** remplace par le titre exact, l'année et le lien ; aucun
  lien, adresse ou numéro écrit par le modèle ; aucun nombre absent des faits ou de la période
  (`apply/figures.py`) ; sinon refusé (« rejected ») et rien n'est montré. Le modèle ne lit que les
  publications choisies (1 à 3), la période et les faits du compte (école, niveau, année, lignes non
  retirées de son CV, adresses / numéros / liens effacés). **Rien ne part** : Copier l'e-mail, Ouvrir dans
  ma messagerie (`mailto:`), Copier pour LinkedIn.
- **Suivi** : « J'ai envoyé » ; relance à une date **choisie par la personne** (échéance « Relance », aucune
  cadence par défaut) ; « Ajouter au Réseau » (fiche avec ce qu'elle a saisi, aucun lien d'organisation
  deviné) ; une réponse se rattache à la demande dans Courrier **par l'adresse exacte que la personne a
  saisie, et rien d'autre** — jamais par le domaine ni le nom de l'université, qui ramèneraient tout son
  courrier universitaire (`mail_candidates.senders`, 211) ; sans adresse, aucun rattachement.
- **Garde-fous** : 8 brouillons par jour et par compte (base), cadence `rate_limit_hit` (30 lectures, 20
  brouillons / h), quota mensuel `lab_drafts_per_month` = 60 (comptes facturés, `scoring/plans.py`),
  plafonds global et par compte avant chaque appel, interrupteur `KAIRO_LAB_PUBLIC` — **fermé par
  défaut : brouillons réservés au propriétaire au départ** (« 1 » les ouvre ; miroir
  `NEXT_PUBLIC_KAIRO_LAB_PUBLIC` pour l'écran, qui ne propose alors pas le bouton), paywall (politique RESTRICTIVE sur les trois tables + déclencheur `paywall_guard` sur ce
  qu'écrivent les RPC `security definer`), routage propriétaire → abonnement, autre compte → API.

## Relecture (sous-agent, 26/10)

Première passe : 4 bloquants, corrigés avec leurs tests — un objet court qui cite deux titres longs
dépassait la base (job relancé, quota consommé, texte au journal) : longueurs vérifiées après citation,
écriture finale protégée ; un lien sur une extension inconnue (« bit.ly/x », « example.de ») passait : tout
motif de domaine est refusé ; le Courrier aurait rattaché tout le courrier de l'université (domaine et nom
de l'établissement) : adresse exacte seulement ; une période écrite en dates passait pour un numéro :
neuf chiffres au moins, dates retirées. Aussi : relances multiples, onglet relu au retour, lectures du
worker filtrées par compte, publications jamais effacées par une insertion refusée.

## Migration

**211** (`supabase/migrations/211_lab_contact.sql`, retour `supabase/rollback/211_lab_contact_down.sql`),
**après la 192 et AVANT le déploiement de l'app** : `lab_contact`, `lab_paper`, `lab_draft` (RLS
`(select auth.uid())`, paywall, droits par colonne : le compte n'écrit jamais ce qu'écrit le worker), RPC
`lab_request_papers` / `lab_request_draft` / `lab_open_job`, type de job `lab_contact` (ajouté à ceux en
place), `inbox_view` rejouée avec `lab_request`, `mail_candidates` recréée avec la colonne `senders`
(signature changée ; le worker qui lit par nom de colonne n'en souffre pas), `mail_offers_of` sans les
demandes à un labo. Retour arrière : restaure les fonctions de la 155 et de la 176 (rejoué en local). Additive, testée sur Postgres local (base remise à zéro,
toutes les migrations rejouées ; `tests/test_lab_contact_db.py`, deux comptes, paywall). Sans elle :
l'onglet dit « pas encore ouvert », le reste tourne.

## Ce que Ben doit tester

- `/labos#ecrire` : ajouter un responsable réel avec son identifiant OpenAlex → « Lire ses publications » →
  cocher 1 à 3 → « Écrire le brouillon » → relire, copier ; la carte est au Pipeline (Repéré).
- « J'ai envoyé », « Programmer » une relance (elle apparaît dans Échéances), « Ajouter au Réseau ».
- Un ORCID partagé par plusieurs auteurs → le message « ORCID ambigu ».

## Décisions pour Ben (partie 2)

Tranchées le 27/10 — **défauts, modifiables** :
1. **Plafonds** : 8 brouillons / jour (base) et 60 / mois (quota, hors offre affichée).
2. **Brouillons réservés au propriétaire au départ** : `KAIRO_LAB_PUBLIC` fermé par défaut (worker) ;
   les ouvrir à tous = `KAIRO_LAB_PUBLIC=1` sur le service ET `NEXT_PUBLIC_KAIRO_LAB_PUBLIC=1` dans Vercel.
   Publications, suivi et Réseau restent ouverts à tous.
3. **Une demande à un labo n'est pas notée par l'IA** (`personal.UNSCORED_KIND`, exclue de
   `account_score` et de `rescore.py`).

Reste à relire : la **confidentialité** (§ « Écrire à un labo » et § 4).

## Relecture du rebase sur `main` (02/11)

La 196 (preuve de l'expéditeur, en prod) n'admet que `platform`, `posting`, `known`, `official`, `name` :
l'adresse saisie pour un labo prouve par `known` (une adresse donnée par la personne ; l'étiquette d'audit
est partagée avec « domaine appliqué par la personne »), dans `proof_for`, si bien que le rejeu de la 196
(qui ne connaît que le domaine) ne prouve jamais un labo — une réponse en attente y reste. Deux défauts
antérieurs au rebase, corrigés test d'abord : une adresse de labo désigne SA demande comme un intitulé cité
(jamais partagée avec la carte d'un programme du même établissement, jamais envoyée à la découverte, qui
pouvait créer une seconde carte) ; une réponse de labo appliquée à la main n'apprend plus le domaine de
l'université aux autres cartes de l'établissement (`mail_candidates`, sous-requête des domaines).
Relecture du 08/11 (après la 200, la 202 et la 207 de main) : la découverte rattachait un accusé sans
intitulé à la seule carte de l'établissement — la demande au labo, qui passait en Candidaté — et la même
candidature la retrouvait par l'intitulé. `mail_found_settle`, `mail_same_candidature` et
`mail_firm_offers` ignorent désormais une demande à un labo (211, test
`test_une_demande_a_un_labo_ne_recoit_jamais_un_accuse_par_le_nom_de_l_etablissement`, rouge sans le
correctif).

## Tests (partie 2)

Rejoués le 27/10 après le rebase sur `recherche` à jour de `main` (la CI GitHub ne démarre toujours pas,
facturation) : Python 3 134 tests (base Postgres locale, migrations de `main` + 192 + 211 ; retour arrière de
la 211 rejoué puis réappliqué), dont `test_lab_contact.py` 27, `test_lab_worker.py` 14 (dont « brouillons
réservés au propriétaire au départ »), `test_lab_contact_db.py` 9, Courrier 4 nouveaux, demande à un labo
jamais notée (compte public et rattrapage du propriétaire) ; ruff. Témoin partagé Python / TS des
identifiants (`scraper/tests/fixtures/lab/author_refs.json`). App : tsc, eslint (un avertissement préexistant
de `main`), 1 253 tests, build. MCP : `npm run verify` (427). Bout en bout (PostgREST v16.4 local, deux
comptes) : scraper 54, app 57. Appel réel à OpenAlex par le client poli (26/10). Captures 1440 / 390 :
`docs/recherche/ecrire-labo*.png`. Relecture par un sous-agent : 4 bloquants, puis 1, puis 0.


## Condition `restricted_group` (15/12) — public réservé que le profil ne dit pas

- Nouveau genre de condition (`scoring/eligibility.CONDITION_KINDS`) : programme réservé à un public
  précis que la page nomme (genre, minorité, première génération…). Lu par `research_read.validate`
  comme les autres : la citation doit se retrouver mot pour mot dans la page, sinon elle est jetée.
- `eligibility.judge` la juge TOUJOURS « à vérifier » (note : « réservé à un public que Kairo ne
  connaît pas : à vérifier sur la page »). Elle ne rend jamais « éligible » à elle seule ; les autres
  conditions (école, année) peuvent encore rendre « non éligible ». Aucune valeur du profil n'y entre.
- `research_read.VERSION` 4 → **5** : toutes les pages se relisent une fois au prochain passage (voulu :
  le modèle voit le nouveau genre dans son prompt et son schéma).
- WISER (`epfl-wiser`) allumé. Test sur le vrai texte des pages :
  `scraper/tests/test_research_wiser_epfl.py` (fixture `wiser_epfl_eligibility.txt`). Une phrase
  avec négation (« exchange students are not eligible ») reste illisible côté lecteur : le modèle
  doit citer « Hold regular student status at EPFL ».
- App : aucun changement (la fiche lit `exigence`, `statut`, `niveau`, `citation`, `note`, jamais la
  catégorie) ; test ajouté dans `eligibility.test.mts`.
- **Filet déterministe** (`research_read.reserved_to_group`) : si la page a une phrase qui réserve le
  programme à un public (female / women only / underrepresented / first-generation, FR : étudiantes,
  « réservé aux femmes »…) et que le modèle n'a rendu aucune `restricted_group` (oubli, ou citation
  jetée), le code ajoute lui-même la condition en citant cette phrase, recopiée de la page (une
  phrase, ou sa proposition si elle dépasse `QUOTE_MAX`). Une phrase qui encourage ou accueille
  (« encourage women to apply », « women and men », « regardless of gender », « all genders ») n'est
  jamais une restriction. Un faux positif ne coûte qu'un « à vérifier » cité ; un oubli ferait voir
  « éligible » à qui ne l'est pas. Tests : `test_research_restricted_group_net.py` + fin de
  `test_research_wiser_epfl.py`. Pas de nouveau bump de `VERSION` : toujours 5, dans la même PR.
