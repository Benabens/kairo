// Généré par `npm run sync:prep` depuis app/src/lib/prep/data/ (catalogue public, migration 143). Ne pas éditer.
import type { PrepCatalogue } from "../prep.js";

export const PREP_CATALOGUE: PrepCatalogue = {
  categories: [
    {
      key: "multi-manager",
      name: "Fonds multi-gérants",
      definition: "Des fonds où de nombreuses équipes de gestion investissent chacune avec son propre capital et son propre risque.",
      members: [
        {
          key: "millennium",
          name: "Millennium",
          aliases: [],
        },
        {
          key: "citadel",
          name: "Citadel",
          aliases: [],
        },
        {
          key: "point72",
          name: "Point72",
          aliases: ["Point72 Asset Management"],
        },
        {
          key: "balyasny",
          name: "Balyasny",
          aliases: [],
        },
      ],
      practiceTags: ["pandas-market", "probability", "statistics"],
      planSuggestions: [
        {
          text: "Deux exercices de code sur des données de marché",
          perWeek: 2,
        },
        {
          text: "Trois problèmes de probabilités",
          perWeek: 3,
        },
        {
          text: "Un exercice de statistiques",
          perWeek: 1,
        },
      ],
    },
    {
      key: "market-makers",
      name: "Teneurs de marché",
      definition: "Des sociétés de trading qui proposent en permanence des prix d'achat et de vente, pour leur propre compte.",
      members: [
        {
          key: "optiver",
          name: "Optiver",
          aliases: [],
        },
        {
          key: "imc",
          name: "IMC",
          aliases: [],
        },
        {
          key: "jane-street",
          name: "Jane Street",
          aliases: [],
        },
        {
          key: "flow-traders",
          name: "Flow Traders",
          aliases: [],
        },
      ],
      practiceTags: ["probability", "market-making"],
      planSuggestions: [
        {
          text: "Trois problèmes de probabilités",
          perWeek: 3,
        },
        {
          text: "Un exercice de tenue de marché",
          perWeek: 1,
        },
        {
          text: "Calcul mental chronométré, dix minutes",
          perWeek: 3,
        },
      ],
    },
    {
      key: "big-tech",
      name: "Grandes entreprises tech",
      definition: "Les grands groupes du numérique, qui recrutent des stagiaires en ingénierie logicielle à grande échelle.",
      members: [
        {
          key: "google",
          name: "Google",
          aliases: ["Alphabet"],
        },
        {
          key: "meta",
          name: "Meta",
          aliases: ["Meta Platforms"],
        },
        {
          key: "apple",
          name: "Apple",
          aliases: [],
        },
        {
          key: "microsoft",
          name: "Microsoft",
          aliases: [],
        },
        {
          key: "amazon",
          name: "Amazon",
          aliases: [],
        },
      ],
      practiceTags: [],
      planSuggestions: [
        {
          text: "Deux problèmes d'algorithmique",
          perWeek: 2,
        },
      ],
    },
    {
      key: "banks",
      name: "Banques",
      definition: "Les banques d'investissement et de financement.",
      members: [
        {
          key: "goldman-sachs",
          name: "Goldman Sachs",
          aliases: [],
        },
        {
          key: "jp-morgan",
          name: "J.P. Morgan",
          aliases: ["JPMorgan", "JPMorgan Chase"],
        },
        {
          key: "morgan-stanley",
          name: "Morgan Stanley",
          aliases: [],
        },
        {
          key: "bnp-paribas",
          name: "BNP Paribas",
          aliases: [],
        },
        {
          key: "societe-generale",
          name: "Société Générale",
          aliases: [],
        },
      ],
      practiceTags: [],
      planSuggestions: [
        {
          text: "Un cas de marché lu et résumé",
          perWeek: 1,
        },
      ],
    },
  ],
  companies: [
    {
      key: "millennium",
      name: "Millennium",
      categoryKey: "multi-manager",
      aliases: ["Millennium", "Millennium Management", "Millennium Management LLC", "MLP"],
      summary:
        "Le site officiel annonce une présélection, des évaluations, puis des entretiens techniques et comportementaux, sans en donner le nombre ni l'ordre.",
      period: {
        text: "Les candidatures aux stages ouvrent le 3 août ; les postes sont pourvus au fil de l'eau.",
        reliability: "official",
        sources: [
          {
            label: "Millennium — page Étudiants",
            url: "https://www.mlp.com/careers/students/",
            checkedOn: "2026-10-20",
            kind: "official",
            quote: "Our applications will open on August 3, and roles will be filled on a rolling basis.",
          },
        ],
      },
      opensOn: "08-03",
      facts: [
        {
          text: "Deux candidatures au plus, lieux différents compris.",
          reliability: "official",
          sources: [
            {
              label: "Millennium — page Étudiants",
              url: "https://www.mlp.com/careers/students/",
              checkedOn: "2026-10-20",
              kind: "official",
              quote: "individuals may only submit up to two (2) applications, including applications for different locations",
            },
          ],
        },
        {
          text: "Des entretiens techniques et comportementaux, après les évaluations.",
          reliability: "official",
          sources: [
            {
              label: "Millennium — page Étudiants",
              url: "https://www.mlp.com/careers/students/",
              checkedOn: "2026-10-20",
              kind: "official",
              quote: "Interviews: Participate in technical and behavioral interviews.",
            },
          ],
        },
        {
          text: "AmplifyME, éditeur de tests et de simulations pour la finance, affiche Millennium parmi ses partenaires.",
          reliability: "official",
          sources: [
            {
              label: "AmplifyME — page d'accueil",
              url: "https://amplifyme.com/",
              checkedOn: "2026-10-20",
              kind: "official",
              quote: "WE PARTNER WITH LEADING FINANCIAL INSTITUTIONS",
            },
          ],
        },
        {
          text: "Un candidat de 2025 relie un test d'AmplifyME au recrutement d'une équipe (pod) de Millennium.",
          reliability: "candidates",
          sources: [
            {
              label: "QuantNet, réponse du 20/10/2025",
              url: "https://quantnet.com/threads/millennium-quant-modeling-intern-interviews.62795/",
              checkedOn: "2026-10-20",
              kind: "candidates",
              quote: "If the OA you've received is from Amplify Me Trading\" then I believe you're interviewing for a pod.",
            },
          ],
        },
      ],
      rounds: [
        {
          slug: "test-en-ligne",
          title: "Test en ligne",
          kind: "online_test",
          reliability: "official",
          summary: "Des évaluations, pour être mis en relation avec les équipes qui recrutent.",
          sources: [
            {
              label: "Millennium — page Étudiants",
              url: "https://www.mlp.com/careers/students/",
              checkedOn: "2026-10-20",
              kind: "official",
              quote: "Assessments: Complete evaluations to match with hiring teams.",
            },
          ],
          facts: [
            {
              text: "Plusieurs candidats décrivent un test de code à rendre en 24 heures (retours de 2024 et 2025).",
              reliability: "candidates",
              sources: [
                {
                  label: "QuantNet, 18/10/2025",
                  url: "https://quantnet.com/threads/millennium-quant-modeling-intern-interviews.62795/",
                  checkedOn: "2026-10-20",
                  kind: "candidates",
                  quote: "I completed a technical 24-hour OA",
                },
                {
                  label: "Wall Street Oasis, stage QR, 28/02/2025",
                  url: "https://www.wallstreetoasis.com/company/millennium/interview",
                  checkedOn: "2026-10-20",
                  kind: "candidates",
                  quote: "First was a 24 hour coding assignment",
                },
                {
                  label: "Glassdoor, stage QR, 10/05/2026",
                  url: "https://www.glassdoor.com.au/Interview/Millennium-Quantitative-Researcher-Intern-Interview-Questions-EI_IE850344.0,10_KO11,41.htm",
                  checkedOn: "2026-10-20",
                  kind: "candidates",
                  quote: "24-hour coding assessment",
                },
              ],
            },
            {
              text: "Un retour d'octobre 2026 décrit 15 exercices de code, avec une IA intégrée qui ne donne pas les réponses.",
              reliability: "candidates",
              sources: [
                {
                  label: "Glassdoor, Londres, 10/10/2026",
                  url: "https://www.glassdoor.com/Interview/Millennium-Interview-Questions-E850344.htm",
                  checkedOn: "2026-10-20",
                  kind: "candidates",
                  quote: "15 coding problems with a built in AI, though the AI cannot give coding answers",
                },
              ],
            },
            {
              text: "Un candidat mentionne aussi un test de personnalité.",
              reliability: "candidates",
              sources: [
                {
                  label: "QuantNet, 18/10/2025",
                  url: "https://quantnet.com/threads/millennium-quant-modeling-intern-interviews.62795/",
                  checkedOn: "2026-10-20",
                  kind: "candidates",
                  quote: "the behavioral Caliper OA",
                },
              ],
            },
          ],
          practiceTags: ["pandas-market"],
        },
        {
          slug: "appel-rh",
          title: "Appel RH",
          kind: "phone_screen",
          reliability: "candidates",
          optional: true,
          summary: "Parfois, un appel avec un recruteur : ton parcours, ta motivation, ton expérience. Pas technique.",
          sources: [
            {
              label: "Wall Street Oasis, ingénieur logiciel, Londres, 30/03/2025",
              url: "https://www.wallstreetoasis.com/company/millennium/interview",
              checkedOn: "2026-10-20",
              kind: "candidates",
              quote: "Initial 30 minute call with recruiter talking about background, motivation, experience.",
            },
            {
              label: "Wall Street Oasis, stage en ingénierie logicielle, 16/09/2025",
              url: "https://www.wallstreetoasis.com/company/millennium/interview",
              checkedOn: "2026-10-20",
              kind: "candidates",
              quote: "Received invite for HR phone screen and 2nd technical interview soon after first technical interview.",
            },
          ],
          facts: [
            {
              text: "Environ 30 minutes.",
              reliability: "candidates",
              sources: [
                {
                  label: "Wall Street Oasis, ingénieur logiciel, Londres, 30/03/2025",
                  url: "https://www.wallstreetoasis.com/company/millennium/interview",
                  checkedOn: "2026-10-20",
                  kind: "candidates",
                  quote: "Initial 30 minute call with recruiter",
                },
              ],
            },
          ],
          practiceTags: [],
        },
        {
          slug: "technique-1",
          title: "Premier entretien technique",
          kind: "technical",
          reliability: "candidates",
          summary: "En tête-à-tête avec l'équipe : probabilités, statistiques, un peu de code en direct.",
          sources: [
            {
              label: "QuantNet, 18/10/2025",
              url: "https://quantnet.com/threads/millennium-quant-modeling-intern-interviews.62795/",
              checkedOn: "2026-10-20",
              kind: "candidates",
              quote: "1-on-1 live coding interview",
            },
            {
              label: "Wall Street Oasis, stage QR, Londres, 28/02/2025",
              url: "https://www.wallstreetoasis.com/company/millennium/interview",
              checkedOn: "2026-10-20",
              kind: "candidates",
              quote:
                "2 more interviews with the team which included a pair coding assessment and an interview focused on technicals (statistics, probability etc.)",
            },
          ],
          facts: [
            {
              text: "Probabilités et statistiques : espérance, probabilités conditionnelles, Bayes, dés, cartes.",
              reliability: "candidates",
              sources: [
                {
                  label: "Wall Street Oasis, stage QR (entretiens de déc. 2024)",
                  url: "https://www.wallstreetoasis.com/company/millennium/interview/quantitative-researcher",
                  checkedOn: "2026-10-20",
                  kind: "candidates",
                  quote: "Mostly green book questions.",
                },
              ],
            },
            {
              text: "Un peu de code en direct : Python, algorithmique ou manipulation de données.",
              reliability: "candidates",
              sources: [
                {
                  label: "QuantNet, 18/10/2025",
                  url: "https://quantnet.com/threads/millennium-quant-modeling-intern-interviews.62795/",
                  checkedOn: "2026-10-20",
                  kind: "candidates",
                  quote: "1-on-1 live coding interview",
                },
                {
                  label: "Wall Street Oasis, stage Quant Dev, 21/12/2025",
                  url: "https://www.wallstreetoasis.com/company/millennium/interview",
                  checkedOn: "2026-10-20",
                  kind: "candidates",
                  quote: "Then TI with Leetcode style qs.",
                },
              ],
            },
            {
              text: "Souvent des questions sur ton test : tes choix, tes compromis.",
              reliability: "candidates",
              sources: [],
            },
          ],
          practiceTags: ["probability", "statistics"],
          explainOwnTest: true,
        },
        {
          slug: "technique-2",
          title: "Deuxième entretien technique",
          kind: "technical",
          reliability: "candidates",
          optional: true,
          summary: "Un autre tour technique, plus poussé.",
          sources: [
            {
              label: "Glassdoor, stage QR, 10/05/2026",
              url: "https://www.glassdoor.com.au/Interview/Millennium-Quantitative-Researcher-Intern-Interview-Questions-EI_IE850344.0,10_KO11,41.htm",
              checkedOn: "2026-10-20",
              kind: "candidates",
              quote: "5 rounds of technical interview",
            },
            {
              label: "Glassdoor, stage QR, New York, 15/10/2025",
              url: "https://www.glassdoor.com.au/Interview/Millennium-Quantitative-Researcher-Intern-Interview-Questions-EI_IE850344.0,10_KO11,41.htm",
              checkedOn: "2026-10-20",
              kind: "candidates",
              quote: "After that, there are one technical round and one pm round",
            },
          ],
          facts: [
            {
              text: "ML et statistiques appliquées : régression, surapprentissage, validation, séries temporelles.",
              reliability: "candidates",
              sources: [],
            },
            {
              text: "Marché : tenue de marché, couverture, gestion d'inventaire.",
              reliability: "candidates",
              sources: [],
            },
            {
              text: "Un de tes projets, en profondeur.",
              reliability: "candidates",
              sources: [
                {
                  label: "Wall Street Oasis, stage Quant Dev, 21/12/2025",
                  url: "https://www.wallstreetoasis.com/company/millennium/interview",
                  checkedOn: "2026-10-20",
                  kind: "candidates",
                  quote: "Final interview with deep dive into projects and motivation.",
                },
              ],
            },
          ],
          practiceTags: ["statistics", "market-making"],
          explainOwnTest: true,
        },
        {
          slug: "tour-final",
          title: "Tour final, avec les gérants",
          kind: "final_round",
          reliability: "candidates",
          summary: "Un ou deux entretiens de plus, avec des gérants (PM).",
          sources: [
            {
              label: "QuantNet, réponse du 20/10/2025",
              url: "https://quantnet.com/threads/millennium-quant-modeling-intern-interviews.62795/",
              checkedOn: "2026-10-20",
              kind: "candidates",
              quote: "I would expect 1-2 more interviews after this technical round that allows you to speak with PMs",
            },
            {
              label: "Wall Street Oasis, stage QR, 28/02/2025",
              url: "https://www.wallstreetoasis.com/company/millennium/interview",
              checkedOn: "2026-10-20",
              kind: "candidates",
              quote: "then 2 interviews with portfolio managers",
            },
          ],
          facts: [
            {
              text: "Du comportemental et du technique.",
              reliability: "candidates",
              sources: [
                {
                  label: "Wall Street Oasis, stage QR, Londres, 28/02/2025",
                  url: "https://www.wallstreetoasis.com/company/millennium/interview",
                  checkedOn: "2026-10-20",
                  kind: "candidates",
                  quote: "2 interviews with portfolio managers who tested beahvioural and technical",
                },
              ],
            },
          ],
          practiceTags: ["statistics"],
        },
        {
          slug: "offre",
          title: "Offre",
          kind: "other",
          reliability: "candidates",
          final: true,
          summary: "L'issue du processus.",
          sources: [],
          facts: [],
          practiceTags: [],
        },
      ],
      resources: [
        {
          title: "Millennium — page Étudiants (programme de stages)",
          url: "https://www.mlp.com/careers/students/",
          checkedOn: "2026-10-20",
          kind: "official",
        },
        {
          title: "AmplifyME — Quantify",
          url: "https://amplifyme.com/quantify",
          note: "La plateforme de défis quantitatifs d'AmplifyME.",
          checkedOn: "2026-10-20",
          kind: "official",
        },
        {
          title: "AmplifyME — Finance Accelerator (gratuit)",
          url: "https://amplifyme.com/for-learners/finance-accelerator-free-experience",
          note: "Simulations gratuites de deux heures, à refaire autant qu'on veut ; le volet Quant se fait sans code.",
          checkedOn: "2026-10-20",
          kind: "official",
        },
      ],
      planSuggestions: [
        {
          text: "Deux exercices de code sur des données de marché",
          perWeek: 2,
        },
        {
          text: "Trois problèmes de probabilités",
          perWeek: 3,
        },
        {
          text: "Réexpliquer à voix haute un exercice de ton test",
          perWeek: 1,
        },
        {
          text: "Un exercice de statistiques ou de tenue de marché",
          perWeek: 1,
        },
      ],
    },
    {
      key: "citadel",
      name: "Citadel",
      categoryKey: "multi-manager",
      aliases: ["Citadel", "Citadel LLC"],
      summary: "Le site officiel décrit son processus pour la recherche quantitative.",
      facts: [
        {
          text: "Recherche quantitative : quatre étapes, environ quatre à cinq semaines du début à la fin.",
          reliability: "official",
          sources: [
            {
              label: "Citadel — notre processus d'entretien en recherche quantitative",
              url: "https://www.citadel.com/careers/career-perspectives/our-quantitative-research-interview-process/",
              checkedOn: "2026-10-20",
              kind: "official",
              quote: "There are four steps in the process. Typically, it takes about four to five weeks from start to finish.",
            },
          ],
        },
      ],
      rounds: [
        {
          slug: "sur-place",
          title: "Deuxième tour, sur place",
          kind: "technical",
          reliability: "official",
          summary: "En général, trois à cinq entretiens de 60 minutes, sur place.",
          sources: [
            {
              label: "Citadel — processus en recherche quantitative",
              url: "https://www.citadel.com/careers/career-perspectives/our-quantitative-research-interview-process/",
              checkedOn: "2026-10-20",
              kind: "official",
              quote: "The second round is onsite, and usually consists of three to five 60-minute interviews.",
            },
          ],
          facts: [],
          practiceTags: ["probability", "statistics"],
        },
      ],
      resources: [
        {
          title: "Citadel — processus d'entretien en recherche quantitative",
          url: "https://www.citadel.com/careers/career-perspectives/our-quantitative-research-interview-process/",
          checkedOn: "2026-10-20",
          kind: "official",
        },
      ],
      planSuggestions: [],
    },
    {
      key: "balyasny",
      name: "Balyasny",
      categoryKey: "multi-manager",
      aliases: ["Balyasny", "Balyasny Asset Management"],
      summary: "La page des stages décrit le calendrier et les premières étapes.",
      period: {
        text: "L'essentiel du recrutement des stages d'été a lieu à l'automne et en hiver, quelques mois avant le stage.",
        reliability: "official",
        sources: [
          {
            label: "Balyasny — stages",
            url: "https://www.bamfunds.com/careers/internships",
            checkedOn: "2026-10-20",
            kind: "official",
            quote: "Most summer internship recruiting is in the fall and winter, a few months before the internship begins.",
          },
        ],
      },
      facts: [
        {
          text: "Chaque candidat passe ses entretiens pour une équipe précise.",
          reliability: "official",
          sources: [
            {
              label: "Balyasny — stages",
              url: "https://www.bamfunds.com/careers/internships",
              checkedOn: "2026-10-20",
              kind: "official",
              quote: "Internship candidates interview for a specific team.",
            },
          ],
        },
      ],
      rounds: [
        {
          slug: "telephone",
          title: "Entretien téléphonique",
          kind: "phone_screen",
          reliability: "official",
          summary: "Un premier entretien par téléphone.",
          sources: [
            {
              label: "Balyasny — stages",
              url: "https://www.bamfunds.com/careers/internships",
              checkedOn: "2026-10-20",
              kind: "official",
              quote: "we will schedule a phone interview.",
            },
          ],
          facts: [],
          practiceTags: [],
        },
        {
          slug: "entretiens-et-evaluations",
          title: "Entretiens et évaluations techniques",
          kind: "technical",
          reliability: "official",
          optional: true,
          summary: "D'autres entretiens, et des évaluations techniques selon le poste.",
          sources: [
            {
              label: "Balyasny — stages",
              url: "https://www.bamfunds.com/careers/internships",
              checkedOn: "2026-10-20",
              kind: "official",
              quote: "Additional interviews and technical assessments, if applicable, will follow.",
            },
          ],
          facts: [],
          practiceTags: ["probability", "statistics"],
        },
      ],
      resources: [
        {
          title: "Balyasny — stages",
          url: "https://www.bamfunds.com/careers/internships",
          checkedOn: "2026-10-20",
          kind: "official",
        },
      ],
      planSuggestions: [],
    },
    {
      key: "jane-street",
      name: "Jane Street",
      categoryKey: "market-makers",
      aliases: ["Jane Street", "Jane Street Capital", "Jane Street Group"],
      summary: "Le site officiel décrit ses entretiens de trading et de recherche quantitative.",
      facts: [
        {
          text: "Les candidatures sont examinées au fil de l'eau.",
          reliability: "official",
          sources: [
            {
              label: "Jane Street — entretiens",
              url: "https://www.janestreet.com/join-jane-street/interviewing/",
              checkedOn: "2026-10-20",
              kind: "official",
              quote: "our applications are reviewed on a rolling basis",
            },
          ],
        },
        {
          text: "En recherche quantitative, le processus mêle entretiens de trading et de programmation.",
          reliability: "official",
          sources: [
            {
              label: "Jane Street — entretiens",
              url: "https://www.janestreet.com/join-jane-street/interviewing/",
              checkedOn: "2026-10-20",
              kind: "official",
              quote: "the interview process is a mix of the two",
            },
          ],
        },
      ],
      rounds: [
        {
          slug: "telephone",
          title: "Entretiens par téléphone",
          kind: "phone_screen",
          reliability: "official",
          summary: "Trading : des entretiens par téléphone pour commencer.",
          sources: [
            {
              label: "Jane Street — entretiens de trading",
              url: "https://www.janestreet.com/trading-interviews/",
              checkedOn: "2026-10-20",
              kind: "official",
              quote: "Our interview process consists of phone interviews at the start",
            },
          ],
          facts: [],
          practiceTags: ["probability", "market-making"],
        },
        {
          slug: "final",
          title: "Entretiens sur place (étape finale)",
          kind: "final_round",
          reliability: "official",
          summary: "Trading : des entretiens en personne pour l'étape finale.",
          sources: [
            {
              label: "Jane Street — entretiens de trading",
              url: "https://www.janestreet.com/trading-interviews/",
              checkedOn: "2026-10-20",
              kind: "official",
              quote: "and then in-person interviews for the final stage.",
            },
          ],
          facts: [],
          practiceTags: ["probability", "market-making"],
        },
      ],
      resources: [
        {
          title: "Jane Street — entretiens de trading",
          url: "https://www.janestreet.com/trading-interviews/",
          checkedOn: "2026-10-20",
          kind: "official",
        },
        {
          title: "Jane Street — entretiens",
          url: "https://www.janestreet.com/join-jane-street/interviewing/",
          checkedOn: "2026-10-20",
          kind: "official",
        },
      ],
      planSuggestions: [],
    },
    {
      key: "optiver",
      name: "Optiver",
      categoryKey: "market-makers",
      aliases: ["Optiver"],
      summary: "Une FAQ officielle (juin 2026) et une page de 2022 décrivent le recrutement en Europe.",
      facts: [
        {
          text: "Cinq étapes avant d'entrer chez Optiver (page de 2022).",
          reliability: "official",
          sources: [
            {
              label: "Optiver — recruter en 5 étapes (2022)",
              url: "https://optiver.com/working-at-optiver/career-hub/how-we-hire-at-optiver-europe-from-application-to-offer-in-5-steps",
              checkedOn: "2026-10-20",
              kind: "official",
              quote: "You'll take five steps before starting at Optiver",
            },
          ],
        },
      ],
      rounds: [
        {
          slug: "evaluations",
          title: "Évaluations en ligne",
          kind: "online_test",
          reliability: "official",
          summary: "Des évaluations en ligne, qu'on ne repasse qu'une fois tous les huit mois.",
          sources: [
            {
              label: "Optiver — FAQ du recrutement en Europe (11/06/2026)",
              url: "https://www.optiver.com/join-us/stories/optiver-europe-recruitment-faq/",
              checkedOn: "2026-10-20",
              kind: "official",
              quote: "assessments can only be completed once every 8 months",
            },
          ],
          facts: [],
          practiceTags: ["probability"],
        },
        {
          slug: "entretien-comportemental",
          title: "Premier entretien, comportemental",
          kind: "behavioral",
          reliability: "official",
          summary: "Un premier entretien comportemental.",
          sources: [
            {
              label: "Optiver — FAQ du recrutement en Europe",
              url: "https://www.optiver.com/join-us/stories/optiver-europe-recruitment-faq/",
              checkedOn: "2026-10-20",
              kind: "official",
              quote: "initial behavioural interview",
            },
          ],
          facts: [],
          practiceTags: [],
        },
        {
          slug: "journee-finale",
          title: "Journée finale",
          kind: "final_round",
          reliability: "official",
          summary: "Une journée finale d'entretiens.",
          sources: [
            {
              label: "Optiver — FAQ du recrutement en Europe",
              url: "https://www.optiver.com/join-us/stories/optiver-europe-recruitment-faq/",
              checkedOn: "2026-10-20",
              kind: "official",
              quote: "final-day interview",
            },
          ],
          facts: [
            {
              text: "Pour le trading : une simulation de tenue de marché en groupe, face à d'autres candidats (page de 2022).",
              reliability: "official",
              sources: [
                {
                  label: "Optiver — recruter en 5 étapes (2022)",
                  url: "https://optiver.com/working-at-optiver/career-hub/how-we-hire-at-optiver-europe-from-application-to-offer-in-5-steps",
                  checkedOn: "2026-10-20",
                  kind: "official",
                  quote: "a group market-making simulator in which you compete with other candidates",
                },
              ],
            },
          ],
          practiceTags: ["market-making", "probability"],
        },
      ],
      resources: [
        {
          title: "Optiver — FAQ du recrutement en Europe",
          url: "https://www.optiver.com/join-us/stories/optiver-europe-recruitment-faq/",
          checkedOn: "2026-10-20",
          kind: "official",
        },
        {
          title: "Optiver — recruter en 5 étapes (2022)",
          url: "https://optiver.com/working-at-optiver/career-hub/how-we-hire-at-optiver-europe-from-application-to-offer-in-5-steps",
          checkedOn: "2026-10-20",
          kind: "official",
        },
      ],
      planSuggestions: [],
    },
    {
      key: "imc",
      name: "IMC",
      categoryKey: "market-makers",
      aliases: ["IMC", "IMC Trading", "IMC Financial Markets"],
      summary: "Le site officiel décrit un recrutement en cinq étapes.",
      facts: [
        {
          text: "Cinq étapes : candidature, évaluations (en ligne), premier tour, tour final, offre.",
          reliability: "official",
          sources: [
            {
              label: "IMC — processus de recrutement (Europe)",
              url: "https://www.imc.com/eu/careers/recruitment-process",
              checkedOn: "2026-10-20",
              kind: "official",
              quote: "Our five-step recruitment process is simple, streamlined, and to the point.",
            },
          ],
        },
        {
          text: "Aux États-Unis, les stages sont réservés aux étudiants en avant-dernière année.",
          reliability: "official",
          sources: [
            {
              label: "IMC — processus de recrutement (États-Unis)",
              url: "https://www.imc.com/us/careers/recruitment-process",
              checkedOn: "2026-10-20",
              kind: "official",
              quote: "all our internship positions are limited to students in their penultimate year of studies",
            },
          ],
        },
      ],
      rounds: [
        {
          slug: "evaluations",
          title: "Évaluations en ligne",
          kind: "online_test",
          reliability: "official",
          summary: "Des évaluations, en ligne.",
          sources: [
            {
              label: "IMC — processus de recrutement (Europe)",
              url: "https://www.imc.com/eu/careers/recruitment-process",
              checkedOn: "2026-10-20",
              kind: "official",
              quote: "(Online) assessments",
            },
          ],
          facts: [],
          practiceTags: ["probability"],
        },
        {
          slug: "premier-tour",
          title: "Premier tour",
          kind: "technical",
          reliability: "official",
          summary: "Un premier tour d'entretiens.",
          sources: [
            {
              label: "IMC — processus de recrutement (Europe)",
              url: "https://www.imc.com/eu/careers/recruitment-process",
              checkedOn: "2026-10-20",
              kind: "official",
            },
          ],
          facts: [],
          practiceTags: ["probability", "market-making"],
        },
        {
          slug: "tour-final",
          title: "Tour final",
          kind: "final_round",
          reliability: "official",
          summary: "Un tour final, avant l'offre.",
          sources: [
            {
              label: "IMC — processus de recrutement (Europe)",
              url: "https://www.imc.com/eu/careers/recruitment-process",
              checkedOn: "2026-10-20",
              kind: "official",
            },
          ],
          facts: [],
          practiceTags: ["market-making"],
        },
      ],
      resources: [
        {
          title: "IMC — processus de recrutement (Europe)",
          url: "https://www.imc.com/eu/careers/recruitment-process",
          checkedOn: "2026-10-20",
          kind: "official",
        },
        {
          title: "IMC — processus de recrutement (États-Unis)",
          url: "https://www.imc.com/us/careers/recruitment-process",
          checkedOn: "2026-10-20",
          kind: "official",
        },
      ],
      planSuggestions: [],
    },
  ],
  exercises: [
    {
      key: "minute-bars",
      title: "Barres d'une minute",
      difficulty: "medium",
      tags: ["pandas-market"],
      summary: "Agréger des transactions en barres d'une minute (ouverture, plus haut, plus bas, clôture, volume).",
      statement:
        "trades contient une transaction par ligne : timestamp (date et heure), price (prix) et quantity (quantité).\n\nÉcris minute_bars(trades) qui rend une barre par minute où il y a eu au moins une transaction, indexée par le début de la minute, avec les colonnes open, high, low, close et volume (somme des quantités).",
      rules: [
        "Les transactions arrivent dans le désordre : l'ordre du temps fait foi.",
        "Une minute sans transaction n'a pas de barre (rien n'est rempli).",
        "open et close sont le premier et le dernier prix de la minute, dans l'ordre du temps.",
        "Pas de boucle Python sur les lignes.",
      ],
      signature: "minute_bars(trades: pd.DataFrame) -> pd.DataFrame",
      imports: ["import numpy as np", "import pandas as pd"],
      exampleTests:
        'import pandas as pd\n\n\ndef test_une_minute():\n    trades = pd.DataFrame({\n        "timestamp": pd.to_datetime(["2026-01-05 09:00:10", "2026-01-05 09:00:50", "2026-01-05 09:00:30"]),\n        "price": [100.0, 101.0, 102.0],\n        "quantity": [5, 1, 2],\n    })\n    bars = minute_bars(trades)\n    assert list(bars.columns) == ["open", "high", "low", "close", "volume"]\n    row = bars.iloc[0]\n    assert (row["open"], row["high"], row["low"], row["close"], row["volume"]) == (100.0, 102.0, 100.0, 101.0, 8)\n\n\ndef test_minute_sans_transaction():\n    trades = pd.DataFrame({\n        "timestamp": pd.to_datetime(["2026-01-05 09:00:10", "2026-01-05 09:02:00"]),\n        "price": [100.0, 99.0],\n        "quantity": [1, 1],\n    })\n    assert len(minute_bars(trades)) == 2\n',
      timeLimitMinutes: 20,
    },
    {
      key: "rolling-vwap",
      title: "Prix moyen pondéré glissant, par actif",
      difficulty: "medium",
      tags: ["pandas-market"],
      summary: "Le prix moyen pondéré par les quantités des dernières transactions, actif par actif.",
      statement:
        "trades a les colonnes asset, timestamp, price et quantity.\n\nÉcris rolling_vwap(trades, window) qui rend, pour chaque transaction, le prix moyen pondéré par les quantités des window dernières transactions DU MÊME actif (elle comprise), dans l'ordre du temps. La série rendue a le même index que trades.",
      rules: [
        "Tant qu'un actif a moins de window transactions, la moyenne porte sur celles qui existent.",
        "Les actifs ne se mélangent jamais.",
        "L'ordre des lignes de trades n'est pas forcément celui du temps.",
      ],
      signature: "rolling_vwap(trades: pd.DataFrame, window: int) -> pd.Series",
      imports: ["import numpy as np", "import pandas as pd"],
      exampleTests:
        'import pandas as pd\n\n\ndef test_deux_actifs():\n    trades = pd.DataFrame({\n        "asset": ["A", "B", "A", "A"],\n        "timestamp": pd.to_datetime(["2026-01-05 09:00", "2026-01-05 09:01", "2026-01-05 09:02", "2026-01-05 09:03"]),\n        "price": [10.0, 50.0, 20.0, 30.0],\n        "quantity": [1, 2, 3, 1],\n    })\n    assert rolling_vwap(trades, window=2).round(4).tolist() == [10.0, 50.0, 17.5, 22.5]\n',
      timeLimitMinutes: 20,
    },
    {
      key: "book-imbalance",
      title: "Déséquilibre du carnet",
      difficulty: "medium",
      tags: ["pandas-market"],
      summary: "Mesurer, actif par actif, la part des cotations nettement déséquilibrées.",
      statement:
        "quotes a les colonnes asset, bid_size et ask_size (une ligne par cotation). Le déséquilibre d'une cotation vaut (bid_size − ask_size) / (bid_size + ask_size).\n\nÉcris imbalance_share(quotes, threshold) qui rend, pour chaque actif, la part de ses cotations dont le déséquilibre dépasse strictement threshold en valeur absolue, arrondie à 4 décimales, dans un dict {actif: part}.",
      rules: [
        "Une cotation où bid_size + ask_size vaut 0 n'a pas de déséquilibre : elle ne compte ni au numérateur ni au dénominateur.",
        "Un actif dont aucune cotation n'a de déséquilibre vaut 0.0.",
        "Vectorisé : pas de boucle sur les lignes.",
      ],
      signature: "imbalance_share(quotes: pd.DataFrame, threshold: float) -> dict",
      imports: ["import numpy as np", "import pandas as pd"],
      exampleTests:
        'import pandas as pd\n\n\ndef test_parts():\n    quotes = pd.DataFrame({\n        "asset": ["A", "A", "A", "B", "B"],\n        "bid_size": [9, 5, 0, 1, 0],\n        "ask_size": [1, 5, 0, 1, 0],\n    })\n    assert imbalance_share(quotes, 0.5) == {"A": 0.5, "B": 0.0}\n',
      timeLimitMinutes: 20,
    },
    {
      key: "max-drawdown",
      title: "Perte maximale depuis un sommet",
      difficulty: "medium",
      tags: ["pandas-market"],
      summary: "Trouver la plus forte baisse d'un portefeuille, avec la date du sommet et celle du creux.",
      statement:
        "equity est une série des valeurs d'un portefeuille, indexée par date, dans l'ordre. À une date, la perte depuis un sommet vaut valeur / plus haut atteint jusque-là − 1.\n\nÉcris max_drawdown(equity) qui rend (perte, sommet, creux) : la perte la plus forte (un nombre ≤ 0 arrondi à 4 décimales), la date du sommet qui la précède et la date où elle est atteinte.",
      rules: ["Une série qui ne baisse jamais rend (0.0, première date, première date).", "En cas d'égalité, la première date l'emporte."],
      signature: "max_drawdown(equity: pd.Series) -> tuple",
      imports: ["import numpy as np", "import pandas as pd"],
      exampleTests:
        'import pandas as pd\n\n\ndef test_creux():\n    equity = pd.Series([100.0, 120.0, 90.0, 130.0, 117.0], index=pd.date_range("2026-01-01", periods=5))\n    perte, sommet, creux = max_drawdown(equity)\n    assert perte == -0.25\n    assert (sommet, creux) == (pd.Timestamp("2026-01-02"), pd.Timestamp("2026-01-03"))\n',
      timeLimitMinutes: 15,
    },
    {
      key: "average-cost-pnl",
      title: "Résultat réalisé au coût moyen",
      difficulty: "hard",
      tags: ["market-making"],
      summary: "Suivre une position et son prix moyen à travers des exécutions, et en tirer le résultat réalisé.",
      statement:
        "fills a les colonnes side (« buy » ou « sell »), price et quantity (> 0), dans l'ordre d'exécution. La position démarre à 0.\n\nAu coût moyen : un échange qui agrandit la position (achat d'une position longue, vente d'une courte) recalcule son prix moyen ; un échange qui la réduit réalise quantité réduite × (prix − prix moyen) pour une position longue, et quantité réduite × (prix moyen − prix) pour une courte.\n\nÉcris realized_pnl(fills) qui rend le résultat réalisé total, arrondi à 2 décimales.",
      rules: [
        "Un échange peut traverser zéro : il ferme la position, puis ouvre l'autre sens avec le reste, au prix de l'échange.",
        "Le résultat latent de la position finale ne compte pas.",
      ],
      signature: "realized_pnl(fills: pd.DataFrame) -> float",
      imports: ["import numpy as np", "import pandas as pd"],
      exampleTests:
        'import pandas as pd\n\n\ndef test_aller_retour():\n    fills = pd.DataFrame({"side": ["buy", "buy", "sell"], "price": [100.0, 110.0, 120.0], "quantity": [1, 1, 2]})\n    assert realized_pnl(fills) == 30.0\n\n\ndef test_traverse_zero():\n    fills = pd.DataFrame({"side": ["buy", "sell", "buy"], "price": [100.0, 105.0, 101.0], "quantity": [2, 3, 1]})\n    assert realized_pnl(fills) == 14.0\n',
      timeLimitMinutes: 25,
    },
    {
      key: "inventory-skew",
      title: "Cotation décalée par l'inventaire",
      difficulty: "medium",
      tags: ["market-making"],
      summary: "Déplacer ses deux prix selon l'inventaire, et cesser de coter le côté qui l'aggraverait.",
      statement:
        "Un teneur de marché cote autour d'un prix de référence mid, avec un demi-écart half_spread. Plus il est long, plus il baisse ses deux prix pour attirer les acheteurs (et inversement).\n\nÉcris quotes(mid, half_spread, inventory, max_inventory, skew) qui rend (bid, ask) avec : centre = mid − skew × half_spread × inventory / max_inventory, bid = centre − half_spread, ask = centre + half_spread. Quand |inventory| ≥ max_inventory, le côté qui agrandirait encore l'inventaire n'est plus coté (None). Prix arrondis à 4 décimales.",
      rules: ["Trop long : plus de bid. Trop court : plus d'ask.", "max_inventory est strictement positif."],
      signature: "quotes(mid: float, half_spread: float, inventory: int, max_inventory: int, skew: float) -> tuple",
      imports: [],
      exampleTests:
        "def test_neutre():\n    assert quotes(100.0, 0.5, 0, 10, 1.0) == (99.5, 100.5)\n\n\ndef test_long():\n    assert quotes(100.0, 0.5, 5, 10, 1.0) == (99.25, 100.25)\n\n\ndef test_trop_long():\n    assert quotes(100.0, 0.5, 10, 10, 1.0) == (None, 100.0)\n",
      timeLimitMinutes: 15,
    },
    {
      key: "at-least-one-six",
      title: "Au moins un six",
      difficulty: "easy",
      tags: ["probability"],
      summary: "La probabilité exacte d'obtenir au moins un six en lançant n dés.",
      statement:
        "On lance n dés équilibrés à six faces. Écris p_at_least_one_six(n) qui rend la probabilité exacte d'obtenir au moins un six.",
      rules: ["Résultat exact : une Fraction, jamais un nombre à virgule.", "n vaut au moins 1."],
      signature: "p_at_least_one_six(n: int) -> Fraction",
      imports: ["from fractions import Fraction"],
      exampleTests:
        "from fractions import Fraction\n\n\ndef test_un_de():\n    assert p_at_least_one_six(1) == Fraction(1, 6)\n\n\ndef test_quatre_des():\n    assert p_at_least_one_six(4) == Fraction(671, 1296)\n",
      timeLimitMinutes: 10,
    },
    {
      key: "bayes-positive-test",
      title: "Test positif : malade ou pas ?",
      difficulty: "easy",
      tags: ["probability"],
      summary: "La probabilité d'être malade sachant qu'un test est positif (formule de Bayes).",
      statement:
        "Une maladie touche une proportion prevalence de la population. Un test la détecte avec une sensibilité sensitivity (probabilité d'un résultat positif chez un malade) et une spécificité specificity (probabilité d'un résultat négatif chez une personne saine).\n\nÉcris p_sick_given_positive(prevalence, sensitivity, specificity) qui rend la probabilité d'être malade sachant que le test est positif.",
      rules: ["Les trois paramètres sont dans [0, 1].", "Si aucun résultat positif n'est possible, rendre 0.0."],
      signature: "p_sick_given_positive(prevalence: float, sensitivity: float, specificity: float) -> float",
      imports: [],
      exampleTests:
        "import math\n\n\ndef test_maladie_rare():\n    assert math.isclose(p_sick_given_positive(0.01, 0.99, 0.95), 1 / 6)\n\n\ndef test_jamais_positif():\n    assert p_sick_given_positive(0.0, 0.9, 1.0) == 0.0\n",
      timeLimitMinutes: 10,
    },
    {
      key: "expected-max-two-dice",
      title: "Le plus grand de deux dés",
      difficulty: "easy",
      tags: ["probability"],
      summary: "L'espérance exacte du maximum de deux dés.",
      statement:
        "On lance deux dés équilibrés à faces faces chacun, numérotées de 1 à faces. Écris expected_max(faces) qui rend l'espérance exacte du plus grand des deux résultats.",
      rules: ["Résultat exact : une Fraction.", "Cherche P(max ≤ k) avant P(max = k)."],
      signature: "expected_max(faces: int) -> Fraction",
      imports: ["from fractions import Fraction"],
      exampleTests:
        "from fractions import Fraction\n\n\ndef test_pieces():\n    assert expected_max(2) == Fraction(7, 4)\n\n\ndef test_des_classiques():\n    assert expected_max(6) == Fraction(161, 36)\n",
      timeLimitMinutes: 10,
    },
    {
      key: "three-heads-run",
      title: "Trois piles d'affilée",
      difficulty: "hard",
      tags: ["probability"],
      summary: "La probabilité de voir au moins trois piles consécutifs en n lancers.",
      statement:
        "On lance n fois une pièce équilibrée. Écris p_three_heads_run(n) qui rend la probabilité exacte d'obtenir au moins une fois trois piles consécutifs.",
      rules: [
        "n peut valoir 0 : la probabilité est nulle.",
        "Résultat exact : une Fraction.",
        "Pense par états : combien de piles d'affilée à la fin de la suite ?",
      ],
      signature: "p_three_heads_run(n: int) -> Fraction",
      imports: ["from fractions import Fraction"],
      exampleTests:
        "from fractions import Fraction\n\n\ndef test_trop_court():\n    assert p_three_heads_run(2) == 0\n\n\ndef test_trois_et_quatre():\n    assert p_three_heads_run(3) == Fraction(1, 8)\n    assert p_three_heads_run(4) == Fraction(3, 16)\n",
      timeLimitMinutes: 20,
    },
    {
      key: "least-squares-line",
      title: "Régression linéaire à la main",
      difficulty: "medium",
      tags: ["statistics"],
      summary: "Ajuster une droite par les moindres carrés, et dire à quel point elle explique les données.",
      statement:
        "Écris fit_line(x, y) qui ajuste y ≈ a + b·x par les moindres carrés ordinaires, sans scikit-learn ni np.polyfit, et rend (a, b, r2) arrondis à 4 décimales, r2 étant le coefficient de détermination.",
      rules: [
        "x et y sont des tableaux numpy de même longueur (au moins deux points).",
        "Si x est constant, la pente n'existe pas : lever ValueError.",
      ],
      signature: "fit_line(x: np.ndarray, y: np.ndarray) -> tuple",
      imports: ["import numpy as np"],
      exampleTests:
        'import numpy as np\n\n\ndef test_droite_exacte():\n    x = np.array([0.0, 1.0, 2.0, 3.0])\n    assert fit_line(x, 1.0 + 2.0 * x) == (1.0, 2.0, 1.0)\n\n\ndef test_x_constant():\n    try:\n        fit_line(np.array([1.0, 1.0]), np.array([2.0, 3.0]))\n    except ValueError:\n        return\n    assert False, "ValueError attendue"\n',
      timeLimitMinutes: 15,
    },
    {
      key: "walk-forward",
      title: "Valider sans regarder le futur",
      difficulty: "medium",
      tags: ["statistics"],
      summary: "Découper une série temporelle en plis d'entraînement et de test qui ne trichent pas.",
      statement:
        "Pour valider un modèle sur une série temporelle de n observations, on la découpe en plis à fenêtre croissante : le pli k s'entraîne sur les observations [0, train_start + k × step) et se teste sur les step suivantes.\n\nÉcris walk_forward(n, train_start, step) qui rend la liste des plis, chacun un couple (indices d'entraînement, indices de test) en listes d'entiers, tant que le pli de test tient en entier dans la série.",
      rules: ["Jamais un indice de test avant un indice d'entraînement.", "Un pli de test incomplet en fin de série est abandonné."],
      signature: "walk_forward(n: int, train_start: int, step: int) -> list",
      imports: [],
      exampleTests:
        "def test_plis():\n    assert walk_forward(7, 3, 2) == [([0, 1, 2], [3, 4]), ([0, 1, 2, 3, 4], [5, 6])]\n\n\ndef test_rien_qui_tienne():\n    assert walk_forward(4, 3, 2) == []\n",
      timeLimitMinutes: 15,
    },
  ],
};
