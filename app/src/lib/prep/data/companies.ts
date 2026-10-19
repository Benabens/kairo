/**
 * Fiches PUBLIQUES d'entreprise, tour par tour. Chaque affirmation porte sa fiabilité et ses
 * sources (pages lues le 20/10/2026, citations mot pour mot). « official » = le site de
 * l'entreprise, ou celui d'une plateforme qui parle d'elle ; « candidates » = retours de
 * candidats (forums, avis), affichés à part, jamais comme un fait établi.
 *
 * Jamais ici : le contenu d'un test capturé par un compte (ses exercices, ses réponses, ce qu'il
 * a vu). Pas de lien vers un site qui vend de la triche ni vers une copie d'épreuve.
 * Ajouter une entreprise : `docs/entretiens/PREPARATION.md`.
 */
import type { CompanySheet, Source } from "../types";

const READ = "2026-10-20";

const official = (label: string, url: string, quote?: string): Source => ({ label, url, checkedOn: READ, kind: "official", quote });
const candidate = (label: string, url: string, quote?: string): Source => ({ label, url, checkedOn: READ, kind: "candidates", quote });

const MLP_STUDENTS = "https://www.mlp.com/careers/students/";
const QUANTNET_MLP = "https://quantnet.com/threads/millennium-quant-modeling-intern-interviews.62795/";
const WSO_MLP = "https://www.wallstreetoasis.com/company/millennium/interview";
const WSO_MLP_QR = "https://www.wallstreetoasis.com/company/millennium/interview/quantitative-researcher";
const GLASSDOOR_MLP = "https://www.glassdoor.com/Interview/Millennium-Interview-Questions-E850344.htm";
const GLASSDOOR_MLP_QR =
  "https://www.glassdoor.com.au/Interview/Millennium-Quantitative-Researcher-Intern-Interview-Questions-EI_IE850344.0,10_KO11,41.htm";

const millennium: CompanySheet = {
  key: "millennium",
  name: "Millennium",
  categoryKey: "multi-manager",
  aliases: ["Millennium", "Millennium Management", "Millennium Management LLC", "MLP"],
  summary:
    "Le site officiel annonce une présélection, des évaluations, puis des entretiens techniques et comportementaux, " +
    "sans en donner le nombre ni l'ordre.",
  period: {
    text: "Les candidatures aux stages ouvrent le 3 août ; les postes sont pourvus au fil de l'eau.",
    reliability: "official",
    sources: [official("Millennium — page Étudiants", MLP_STUDENTS, "Our applications will open on August 3, and roles will be filled on a rolling basis.")],
  },
  opensOn: "08-03",
  facts: [
    {
      text: "Deux candidatures au plus, lieux différents compris.",
      reliability: "official",
      sources: [official("Millennium — page Étudiants", MLP_STUDENTS, "individuals may only submit up to two (2) applications, including applications for different locations")],
    },
    {
      text: "Des entretiens techniques et comportementaux, après les évaluations.",
      reliability: "official",
      sources: [official("Millennium — page Étudiants", MLP_STUDENTS, "Interviews: Participate in technical and behavioral interviews.")],
    },
    {
      // Un fait d'AmplifyME sur AmplifyME : il ne dit pas sur quelle plateforme se passe le test de Millennium.
      text: "AmplifyME, éditeur de tests et de simulations pour la finance, affiche Millennium parmi ses partenaires.",
      reliability: "official",
      sources: [official("AmplifyME — page d'accueil", "https://amplifyme.com/", "WE PARTNER WITH LEADING FINANCIAL INSTITUTIONS")],
    },
    {
      text: "Un candidat de 2025 relie un test d'AmplifyME au recrutement d'une équipe (pod) de Millennium.",
      reliability: "candidates",
      sources: [candidate("QuantNet, réponse du 20/10/2025", QUANTNET_MLP, "If the OA you've received is from Amplify Me Trading\" then I believe you're interviewing for a pod.")],
    },
  ],
  rounds: [
    {
      slug: "test-en-ligne",
      title: "Test en ligne",
      kind: "online_test",
      reliability: "official",
      summary: "Des évaluations, pour être mis en relation avec les équipes qui recrutent.",
      sources: [official("Millennium — page Étudiants", MLP_STUDENTS, "Assessments: Complete evaluations to match with hiring teams.")],
      facts: [
        {
          text: "Plusieurs candidats décrivent un test de code à rendre en 24 heures (retours de 2024 et 2025).",
          reliability: "candidates",
          sources: [
            candidate("QuantNet, 18/10/2025", QUANTNET_MLP, "I completed a technical 24-hour OA"),
            candidate("Wall Street Oasis, stage QR, 28/02/2025", WSO_MLP, "First was a 24 hour coding assignment"),
            candidate("Glassdoor, stage QR, 10/05/2026", GLASSDOOR_MLP_QR, "24-hour coding assessment"),
          ],
        },
        {
          text: "Un retour d'octobre 2026 décrit 15 exercices de code, avec une IA intégrée qui ne donne pas les réponses.",
          reliability: "candidates",
          sources: [candidate("Glassdoor, Londres, 10/10/2026", GLASSDOOR_MLP, "15 coding problems with a built in AI, though the AI cannot give coding answers")],
        },
        {
          text: "Un candidat mentionne aussi un test de personnalité.",
          reliability: "candidates",
          sources: [candidate("QuantNet, 18/10/2025", QUANTNET_MLP, "the behavioral Caliper OA")],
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
        candidate("Wall Street Oasis, ingénieur logiciel, Londres, 30/03/2025", WSO_MLP, "Initial 30 minute call with recruiter talking about background, motivation, experience."),
        candidate("Wall Street Oasis, stage en ingénierie logicielle, 16/09/2025", WSO_MLP, "Received invite for HR phone screen and 2nd technical interview soon after first technical interview."),
      ],
      facts: [
        {
          text: "Environ 30 minutes.",
          reliability: "candidates",
          sources: [candidate("Wall Street Oasis, ingénieur logiciel, Londres, 30/03/2025", WSO_MLP, "Initial 30 minute call with recruiter")],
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
        candidate("QuantNet, 18/10/2025", QUANTNET_MLP, "1-on-1 live coding interview"),
        candidate(
          "Wall Street Oasis, stage QR, Londres, 28/02/2025",
          WSO_MLP,
          "2 more interviews with the team which included a pair coding assessment and an interview focused on technicals (statistics, probability etc.)",
        ),
      ],
      facts: [
        {
          text: "Probabilités et statistiques : espérance, probabilités conditionnelles, Bayes, dés, cartes.",
          reliability: "candidates",
          sources: [candidate("Wall Street Oasis, stage QR (entretiens de déc. 2024)", WSO_MLP_QR, "Mostly green book questions.")],
        },
        {
          text: "Un peu de code en direct : Python, algorithmique ou manipulation de données.",
          reliability: "candidates",
          sources: [
            candidate("QuantNet, 18/10/2025", QUANTNET_MLP, "1-on-1 live coding interview"),
            candidate("Wall Street Oasis, stage Quant Dev, 21/12/2025", WSO_MLP, "Then TI with Leetcode style qs."),
          ],
        },
        { text: "Souvent des questions sur ton test : tes choix, tes compromis.", reliability: "candidates", sources: [] },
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
        candidate("Glassdoor, stage QR, 10/05/2026", GLASSDOOR_MLP_QR, "5 rounds of technical interview"),
        candidate("Glassdoor, stage QR, New York, 15/10/2025", GLASSDOOR_MLP_QR, "After that, there are one technical round and one pm round"),
      ],
      facts: [
        { text: "ML et statistiques appliquées : régression, surapprentissage, validation, séries temporelles.", reliability: "candidates", sources: [] },
        { text: "Marché : tenue de marché, couverture, gestion d'inventaire.", reliability: "candidates", sources: [] },
        {
          text: "Un de tes projets, en profondeur.",
          reliability: "candidates",
          sources: [candidate("Wall Street Oasis, stage Quant Dev, 21/12/2025", WSO_MLP, "Final interview with deep dive into projects and motivation.")],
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
        candidate("QuantNet, réponse du 20/10/2025", QUANTNET_MLP, "I would expect 1-2 more interviews after this technical round that allows you to speak with PMs"),
        candidate("Wall Street Oasis, stage QR, 28/02/2025", WSO_MLP, "then 2 interviews with portfolio managers"),
      ],
      facts: [
        {
          text: "Du comportemental et du technique.",
          reliability: "candidates",
          sources: [candidate("Wall Street Oasis, stage QR, Londres, 28/02/2025", WSO_MLP, "2 interviews with portfolio managers who tested beahvioural and technical")],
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
    { title: "Millennium — page Étudiants (programme de stages)", url: MLP_STUDENTS, checkedOn: READ, kind: "official" },
    { title: "AmplifyME — Quantify", url: "https://amplifyme.com/quantify", note: "La plateforme de défis quantitatifs d'AmplifyME.", checkedOn: READ, kind: "official" },
    {
      title: "AmplifyME — Finance Accelerator (gratuit)",
      url: "https://amplifyme.com/for-learners/finance-accelerator-free-experience",
      note: "Simulations gratuites de deux heures, à refaire autant qu'on veut ; le volet Quant se fait sans code.",
      checkedOn: READ,
      kind: "official",
    },
  ],
  planSuggestions: [
    { text: "Deux exercices de code sur des données de marché", perWeek: 2 },
    { text: "Trois problèmes de probabilités", perWeek: 3 },
    { text: "Réexpliquer à voix haute un exercice de ton test", perWeek: 1 },
    { text: "Un exercice de statistiques ou de tenue de marché", perWeek: 1 },
  ],
};

const CITADEL_QR = "https://www.citadel.com/careers/career-perspectives/our-quantitative-research-interview-process/";

const citadel: CompanySheet = {
  key: "citadel",
  name: "Citadel",
  categoryKey: "multi-manager",
  aliases: ["Citadel", "Citadel LLC"],
  summary: "Le site officiel décrit son processus pour la recherche quantitative.",
  facts: [
    {
      text: "Recherche quantitative : quatre étapes, environ quatre à cinq semaines du début à la fin.",
      reliability: "official",
      sources: [official("Citadel — notre processus d'entretien en recherche quantitative", CITADEL_QR, "There are four steps in the process. Typically, it takes about four to five weeks from start to finish.")],
    },
  ],
  rounds: [
    {
      slug: "sur-place",
      title: "Deuxième tour, sur place",
      kind: "technical",
      reliability: "official",
      summary: "En général, trois à cinq entretiens de 60 minutes, sur place.",
      sources: [official("Citadel — processus en recherche quantitative", CITADEL_QR, "The second round is onsite, and usually consists of three to five 60-minute interviews.")],
      facts: [],
      practiceTags: ["probability", "statistics"],
    },
  ],
  resources: [{ title: "Citadel — processus d'entretien en recherche quantitative", url: CITADEL_QR, checkedOn: READ, kind: "official" }],
  planSuggestions: [],
};

const BAM_INTERNSHIPS = "https://www.bamfunds.com/careers/internships";

const balyasny: CompanySheet = {
  key: "balyasny",
  name: "Balyasny",
  categoryKey: "multi-manager",
  aliases: ["Balyasny", "Balyasny Asset Management"],
  summary: "La page des stages décrit le calendrier et les premières étapes.",
  period: {
    text: "L'essentiel du recrutement des stages d'été a lieu à l'automne et en hiver, quelques mois avant le stage.",
    reliability: "official",
    sources: [official("Balyasny — stages", BAM_INTERNSHIPS, "Most summer internship recruiting is in the fall and winter, a few months before the internship begins.")],
  },
  facts: [
    {
      text: "Chaque candidat passe ses entretiens pour une équipe précise.",
      reliability: "official",
      sources: [official("Balyasny — stages", BAM_INTERNSHIPS, "Internship candidates interview for a specific team.")],
    },
  ],
  rounds: [
    {
      slug: "telephone",
      title: "Entretien téléphonique",
      kind: "phone_screen",
      reliability: "official",
      summary: "Un premier entretien par téléphone.",
      sources: [official("Balyasny — stages", BAM_INTERNSHIPS, "we will schedule a phone interview.")],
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
      sources: [official("Balyasny — stages", BAM_INTERNSHIPS, "Additional interviews and technical assessments, if applicable, will follow.")],
      facts: [],
      practiceTags: ["probability", "statistics"],
    },
  ],
  resources: [{ title: "Balyasny — stages", url: BAM_INTERNSHIPS, checkedOn: READ, kind: "official" }],
  planSuggestions: [],
};

const JANE_TRADING = "https://www.janestreet.com/trading-interviews/";
const JANE_INTERVIEWING = "https://www.janestreet.com/join-jane-street/interviewing/";

const janeStreet: CompanySheet = {
  key: "jane-street",
  name: "Jane Street",
  categoryKey: "market-makers",
  aliases: ["Jane Street", "Jane Street Capital", "Jane Street Group"],
  summary: "Le site officiel décrit ses entretiens de trading et de recherche quantitative.",
  facts: [
    {
      text: "Les candidatures sont examinées au fil de l'eau.",
      reliability: "official",
      sources: [official("Jane Street — entretiens", JANE_INTERVIEWING, "our applications are reviewed on a rolling basis")],
    },
    {
      text: "En recherche quantitative, le processus mêle entretiens de trading et de programmation.",
      reliability: "official",
      sources: [official("Jane Street — entretiens", JANE_INTERVIEWING, "the interview process is a mix of the two")],
    },
  ],
  rounds: [
    {
      slug: "telephone",
      title: "Entretiens par téléphone",
      kind: "phone_screen",
      reliability: "official",
      summary: "Trading : des entretiens par téléphone pour commencer.",
      sources: [official("Jane Street — entretiens de trading", JANE_TRADING, "Our interview process consists of phone interviews at the start")],
      facts: [],
      practiceTags: ["probability", "market-making"],
    },
    {
      slug: "final",
      title: "Entretiens sur place (étape finale)",
      kind: "final_round",
      reliability: "official",
      summary: "Trading : des entretiens en personne pour l'étape finale.",
      sources: [official("Jane Street — entretiens de trading", JANE_TRADING, "and then in-person interviews for the final stage.")],
      facts: [],
      practiceTags: ["probability", "market-making"],
    },
  ],
  resources: [
    { title: "Jane Street — entretiens de trading", url: JANE_TRADING, checkedOn: READ, kind: "official" },
    { title: "Jane Street — entretiens", url: JANE_INTERVIEWING, checkedOn: READ, kind: "official" },
  ],
  planSuggestions: [],
};

const OPTIVER_FAQ = "https://www.optiver.com/join-us/stories/optiver-europe-recruitment-faq/";
const OPTIVER_STEPS = "https://optiver.com/working-at-optiver/career-hub/how-we-hire-at-optiver-europe-from-application-to-offer-in-5-steps";

const optiver: CompanySheet = {
  key: "optiver",
  name: "Optiver",
  categoryKey: "market-makers",
  aliases: ["Optiver"],
  summary: "Une FAQ officielle (juin 2026) et une page de 2022 décrivent le recrutement en Europe.",
  facts: [
    {
      text: "Cinq étapes avant d'entrer chez Optiver (page de 2022).",
      reliability: "official",
      sources: [official("Optiver — recruter en 5 étapes (2022)", OPTIVER_STEPS, "You'll take five steps before starting at Optiver")],
    },
  ],
  rounds: [
    {
      slug: "evaluations",
      title: "Évaluations en ligne",
      kind: "online_test",
      reliability: "official",
      summary: "Des évaluations en ligne, qu'on ne repasse qu'une fois tous les huit mois.",
      sources: [official("Optiver — FAQ du recrutement en Europe (11/06/2026)", OPTIVER_FAQ, "assessments can only be completed once every 8 months")],
      facts: [],
      practiceTags: ["probability"],
    },
    {
      slug: "entretien-comportemental",
      title: "Premier entretien, comportemental",
      kind: "behavioral",
      reliability: "official",
      summary: "Un premier entretien comportemental.",
      sources: [official("Optiver — FAQ du recrutement en Europe", OPTIVER_FAQ, "initial behavioural interview")],
      facts: [],
      practiceTags: [],
    },
    {
      slug: "journee-finale",
      title: "Journée finale",
      kind: "final_round",
      reliability: "official",
      summary: "Une journée finale d'entretiens.",
      sources: [official("Optiver — FAQ du recrutement en Europe", OPTIVER_FAQ, "final-day interview")],
      facts: [
        {
          text: "Pour le trading : une simulation de tenue de marché en groupe, face à d'autres candidats (page de 2022).",
          reliability: "official",
          sources: [official("Optiver — recruter en 5 étapes (2022)", OPTIVER_STEPS, "a group market-making simulator in which you compete with other candidates")],
        },
      ],
      practiceTags: ["market-making", "probability"],
    },
  ],
  resources: [
    { title: "Optiver — FAQ du recrutement en Europe", url: OPTIVER_FAQ, checkedOn: READ, kind: "official" },
    { title: "Optiver — recruter en 5 étapes (2022)", url: OPTIVER_STEPS, checkedOn: READ, kind: "official" },
  ],
  planSuggestions: [],
};

const IMC_EU = "https://www.imc.com/eu/careers/recruitment-process";
const IMC_US = "https://www.imc.com/us/careers/recruitment-process";

const imc: CompanySheet = {
  key: "imc",
  name: "IMC",
  categoryKey: "market-makers",
  aliases: ["IMC", "IMC Trading", "IMC Financial Markets"],
  summary: "Le site officiel décrit un recrutement en cinq étapes.",
  facts: [
    {
      text: "Cinq étapes : candidature, évaluations (en ligne), premier tour, tour final, offre.",
      reliability: "official",
      sources: [official("IMC — processus de recrutement (Europe)", IMC_EU, "Our five-step recruitment process is simple, streamlined, and to the point.")],
    },
    {
      text: "Aux États-Unis, les stages sont réservés aux étudiants en avant-dernière année.",
      reliability: "official",
      sources: [official("IMC — processus de recrutement (États-Unis)", IMC_US, "all our internship positions are limited to students in their penultimate year of studies")],
    },
  ],
  rounds: [
    {
      slug: "evaluations",
      title: "Évaluations en ligne",
      kind: "online_test",
      reliability: "official",
      summary: "Des évaluations, en ligne.",
      sources: [official("IMC — processus de recrutement (Europe)", IMC_EU, "(Online) assessments")],
      facts: [],
      practiceTags: ["probability"],
    },
    {
      slug: "premier-tour",
      title: "Premier tour",
      kind: "technical",
      reliability: "official",
      summary: "Un premier tour d'entretiens.",
      sources: [official("IMC — processus de recrutement (Europe)", IMC_EU)],
      facts: [],
      practiceTags: ["probability", "market-making"],
    },
    {
      slug: "tour-final",
      title: "Tour final",
      kind: "final_round",
      reliability: "official",
      summary: "Un tour final, avant l'offre.",
      sources: [official("IMC — processus de recrutement (Europe)", IMC_EU)],
      facts: [],
      practiceTags: ["market-making"],
    },
  ],
  resources: [
    { title: "IMC — processus de recrutement (Europe)", url: IMC_EU, checkedOn: READ, kind: "official" },
    { title: "IMC — processus de recrutement (États-Unis)", url: IMC_US, checkedOn: READ, kind: "official" },
  ],
  planSuggestions: [],
};

export const COMPANIES: CompanySheet[] = [millennium, citadel, balyasny, janeStreet, optiver, imc];
