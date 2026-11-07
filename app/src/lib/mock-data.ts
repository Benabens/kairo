/**
 * Données mock du Career CRM (étape 1 du build — UX first, pas de backend).
 *
 * ⚠️ Fixture uniquement. Toute l'app lit les données via `lib/data.ts`, jamais
 * directement ce fichier. Le jour où l'on branche Supabase (SPEC.md §8, étape 3),
 * on ne touche qu'à `data.ts` — ce fichier disparaît.
 *
 * Les dates sont dérivées d'une base FIXE (pas de `Date.now()`) pour rester
 * déterministes : même rendu côté serveur et client, zéro mismatch d'hydratation.
 * "Aujourd'hui" = 2026-07-13 (cohérent avec le contexte projet).
 */
import type {
  Activity,
  Application,
  ApplicationEvent,
  LlmJob,
  Opportunity,
  Profile,
  ScrapeRun,
  OfferContact,
  LinkableOrganization,
} from "./types";
import { NO_APPLY } from "./types";
import type { Eligibility } from "./eligibility";
import type { OfferExpiry } from "./offer-health";
import { KIND_TO_SPACE } from "./constants";

/* ------------------------------------------------------------------ */
/* Helpers dates (déterministes)                                      */
/* ------------------------------------------------------------------ */

const BASE_DATE = "2026-07-13";
const BASE_MS = Date.parse(`${BASE_DATE}T12:00:00Z`);
const DAY_MS = 86_400_000;

/**
 * "Maintenant" de référence pour tout le formatage relatif ("il y a 3 j").
 * Fixe tant qu'on est sur les mocks → rendu 100 % déterministe (SSR = client).
 * Le jour où Supabase arrive, `data.ts` exposera l'horloge réelle.
 */
export const MOCK_NOW_MS = BASE_MS;

/** ISO date (YYYY-MM-DD) à `offsetDays` de la base (négatif = passé). */
export function isoDate(offsetDays: number): string {
  return new Date(BASE_MS + offsetDays * DAY_MS).toISOString().slice(0, 10);
}

/** ISO datetime à `offsetDays` de la base, heure fixe. */
export function isoDateTime(offsetDays: number, hour = 7, minute = 30): string {
  const d = new Date(BASE_MS + offsetDays * DAY_MS);
  d.setUTCHours(hour, minute, 0, 0);
  return d.toISOString();
}


/**
 * Horodatage du dernier passage de l'utilisateur (pour "Nouveau depuis...").
 * Fixé à -6 j (midi) : les opportunités scrapées ≤ 5 j sont "nouvelles",
 * ce qui donne quelques nouveautés dans chaque espace.
 */
export const LAST_VISIT_AT = isoDateTime(-6, 12, 0);

/* ------------------------------------------------------------------ */
/* Opportunités brutes (sortie du "scraper" — ici générées)           */
/* ------------------------------------------------------------------ */

type RawOpportunity = Pick<
  Opportunity,
  | "kind"
  | "title"
  | "company"
  | "companyDomain"
  | "location"
  | "remote"
  | "url"
  | "description"
  | "salaryMin"
  | "salaryMax"
  | "currency"
  | "source"
  | "score"
  | "scoreReason"
> & {
  postedDaysAgo: number;
  deadlineInDays: number | null;
};

const RAW: RawOpportunity[] = [
  // ---- Stages (internship) : op-001 .. op-012 -------------------------------
  {
    kind: "internship",
    title: "LLM Research Intern",
    company: "Mistral AI",
    companyDomain: "mistral.ai",
    location: "Paris, France",
    remote: false,
    url: "https://jobs.mistral.ai/careers/llm-research-intern-2026",
    description:
      "Join our pre-training team to work on scaling laws, tokenization and efficient attention for the next generation of open-weight LLMs. You will run large-scale experiments in PyTorch and contribute to models used by millions.",
    salaryMin: 1900,
    salaryMax: 2300,
    currency: "EUR",
    source: "welcometothejungle",
    postedDaysAgo: 3,
    deadlineInDays: 6,
    score: 96,
    scoreReason:
      "Stage LLM/PyTorch au cœur du profil, à Paris, dans le labo IA le plus recherché — deadline courte à surveiller.",
  },
  {
    kind: "internship",
    title: "Open-Source Machine Learning Intern (Transformers)",
    company: "Hugging Face",
    companyDomain: "huggingface.co",
    location: "Remote (Europe)",
    remote: true,
    url: "https://apply.workable.com/huggingface/j/ml-intern-transformers",
    description:
      "Contribute to the transformers and datasets libraries used by the entire ML community. You will implement new model architectures, optimize inference and write documentation read by thousands of developers.",
    salaryMin: 2000,
    salaryMax: 2500,
    currency: "EUR",
    source: "linkedin",
    postedDaysAgo: 8,
    deadlineInDays: 21,
    score: 93,
    scoreReason:
      "Full remote Europe, stack NLP/PyTorch open-source idéale pour le profil, forte visibilité portfolio.",
  },
  {
    kind: "internship",
    title: "Generative AI / Diffusion Models Intern",
    company: "Photoroom",
    companyDomain: "photoroom.com",
    location: "Paris, France",
    remote: false,
    url: "https://www.photoroom.com/careers/generative-ai-intern",
    description:
      "Work on diffusion and image-editing models powering a product used by 100M+ users. You will train and fine-tune generative models and ship them into a real-time creative pipeline.",
    salaryMin: 1600,
    salaryMax: 2000,
    currency: "EUR",
    source: "welcometothejungle",
    postedDaysAgo: 12,
    deadlineInDays: 18,
    score: 87,
    scoreReason:
      "Startup IA parisienne à fort impact technique, ML appliqué aligné, un peu plus vision que NLP pur.",
  },
  {
    kind: "internship",
    title: "Research Engineering Intern",
    company: "Google DeepMind",
    companyDomain: "deepmind.com",
    location: "London, United Kingdom",
    remote: false,
    url: "https://deepmind.com/careers/jobs/research-engineering-intern-2026",
    description:
      "Collaborate with research scientists on foundation models, reinforcement learning and evaluation. You will design experiments, build infrastructure in JAX/PyTorch and co-author publications.",
    salaryMin: 3200,
    salaryMax: 3800,
    currency: "GBP",
    source: "linkedin",
    postedDaysAgo: 15,
    deadlineInDays: 9,
    score: 91,
    scoreReason:
      "Grand labo de recherche visé par le profil, très bien rémunéré, mais Londres et processus ultra-sélectif.",
  },
  {
    kind: "internship",
    title: "AI Research Intern (FAIR)",
    company: "Meta",
    companyDomain: "meta.com",
    location: "Paris, France",
    remote: false,
    url: "https://www.metacareers.com/jobs/fair-ai-research-intern-paris",
    description:
      "Join FAIR Paris to advance research in NLP and multimodal learning. You will prototype novel architectures, run large-scale training and contribute to open research releases.",
    salaryMin: 2200,
    salaryMax: 2600,
    currency: "EUR",
    source: "linkedin",
    postedDaysAgo: 6,
    deadlineInDays: 4,
    score: 90,
    scoreReason:
      "FAIR Paris coche recherche NLP + grand labo + localisation idéale, deadline très proche.",
  },
  {
    kind: "internship",
    title: "Deep Learning Research Intern",
    company: "NVIDIA",
    companyDomain: "nvidia.com",
    location: "Berlin, Germany",
    remote: false,
    url: "https://nvidia.wd5.myworkdayjobs.com/careers/deep-learning-intern-berlin",
    description:
      "Work with the applied deep learning research team on model optimization, quantization and CUDA-accelerated training. Strong PyTorch and GPU programming skills expected.",
    salaryMin: 1900,
    salaryMax: 2300,
    currency: "EUR",
    source: "glassdoor",
    postedDaysAgo: 20,
    deadlineInDays: 30,
    score: 83,
    scoreReason:
      "ML système/PyTorch pertinent et bien situé en Europe, mais orientation GPU/optimisation plus que LLM pur.",
  },
  {
    kind: "internship",
    title: "NLP Research Intern",
    company: "Cohere",
    companyDomain: "cohere.com",
    location: "London, United Kingdom",
    remote: false,
    url: "https://jobs.lever.co/cohere/nlp-research-intern-london",
    description:
      "Help build enterprise-grade LLMs focused on retrieval, tool-use and multilingual understanding. You will run experiments, evaluate models and ship improvements to production APIs.",
    salaryMin: 2900,
    salaryMax: 3400,
    currency: "GBP",
    source: "linkedin",
    postedDaysAgo: 10,
    deadlineInDays: 14,
    score: 86,
    scoreReason:
      "Stage NLP/LLM très aligné et bien payé, Londres accessible mais hors zone Paris préférée.",
  },
  {
    kind: "internship",
    title: "Machine Learning Intern (Recommendations)",
    company: "Booking.com",
    companyDomain: "booking.com",
    location: "Amsterdam, Netherlands",
    remote: false,
    url: "https://careers.booking.com/jobs/machine-learning-intern-amsterdam",
    description:
      "Join the ranking and personalization team to improve recommendations at massive scale. You will build ML models in Python and run online A/B experiments impacting millions of travelers.",
    salaryMin: 2100,
    salaryMax: 2500,
    currency: "EUR",
    source: "indeed",
    postedDaysAgo: 24,
    deadlineInDays: null,
    score: 76,
    scoreReason:
      "ML appliqué à grande échelle et Python, mais reco/ranking moins proche des LLM/NLP recherchés.",
  },
  {
    kind: "internship",
    title: "Software Engineer Intern (Full-Stack)",
    company: "Datadog",
    companyDomain: "datadoghq.com",
    location: "Paris, France",
    remote: false,
    url: "https://careers.datadoghq.com/detail/software-engineer-intern-paris",
    description:
      "Build features across the observability platform using TypeScript, React and Python. You will ship to production, work with real-time data pipelines and collaborate with senior engineers.",
    salaryMin: 1700,
    salaryMax: 2100,
    currency: "EUR",
    source: "welcometothejungle",
    postedDaysAgo: 5,
    deadlineInDays: 20,
    score: 78,
    scoreReason:
      "Stack full-stack TypeScript/React/Python parfaitement alignée et à Paris, moins de composante ML.",
  },
  {
    kind: "internship",
    title: "Full-Stack Engineer Intern",
    company: "Alan",
    companyDomain: "alan.com",
    location: "Paris, France",
    remote: false,
    url: "https://alan.com/careers/full-stack-engineer-intern",
    description:
      "Work end-to-end on the health insurance product with React, TypeScript and Python. You will own features from design to production in a remote-friendly, autonomy-driven culture.",
    salaryMin: 1400,
    salaryMax: 1800,
    currency: "EUR",
    source: "welcometothejungle",
    postedDaysAgo: 18,
    deadlineInDays: 7,
    score: 72,
    scoreReason:
      "Full-stack React/TS/Python à Paris qui colle à la piste dev, mais scale-up produit sans dimension IA.",
  },
  {
    kind: "internship",
    title: "Software Engineer Intern",
    company: "Stripe",
    companyDomain: "stripe.com",
    location: "San Francisco, USA",
    remote: false,
    url: "https://stripe.com/jobs/listing/software-engineer-intern/sf-2026",
    description:
      "Build reliable payments infrastructure used by millions of businesses. You will write production code in Ruby, TypeScript and Go, and tackle large-scale distributed systems problems.",
    salaryMin: 8000,
    salaryMax: 9500,
    currency: "USD",
    source: "glassdoor",
    postedDaysAgo: 30,
    deadlineInDays: 3,
    score: 68,
    scoreReason:
      "Ingénierie de haut niveau et rémunération US excellente, mais visa/relocation SF et pas de ML.",
  },
  {
    kind: "internship",
    title: "Frontend Engineer Intern",
    company: "Figma",
    companyDomain: "figma.com",
    location: "New York, USA",
    remote: false,
    url: "https://www.figma.com/careers/frontend-engineer-intern-nyc",
    description:
      "Craft performant, delightful UI for a product loved by designers worldwide using React and TypeScript. You will work on rendering, real-time collaboration and complex canvas interactions.",
    salaryMin: 7800,
    salaryMax: 9000,
    currency: "USD",
    source: "indeed",
    postedDaysAgo: 27,
    deadlineInDays: 12,
    score: 64,
    scoreReason:
      "React/TypeScript de très bon niveau, mais focus frontend pur, localisation NYC et zéro ML.",
  },

  // ---- Jobs (job) : op-013 .. op-021 ---------------------------------------
  {
    kind: "job",
    title: "New Grad Software Engineer",
    company: "Datadog",
    companyDomain: "datadoghq.com",
    location: "Paris, France",
    remote: false,
    url: "https://careers.datadoghq.com/detail/new-grad-software-engineer-paris/6412839",
    description:
      "Join our Paris engineering team to build large-scale observability systems in Go, Python and React. New graduates work alongside senior engineers on real production services from day one.",
    salaryMin: 48000,
    salaryMax: 58000,
    currency: "EUR",
    source: "linkedin",
    postedDaysAgo: 5,
    deadlineInDays: null,
    score: 87,
    scoreReason:
      "Poste new-grad full-stack Go/Python/React basé à Paris, très aligné, mais orientation infra/observabilité plus que ML/LLM.",
  },
  {
    kind: "job",
    title: "Junior Machine Learning Engineer",
    company: "Anthropic",
    companyDomain: "anthropic.com",
    location: "London, United Kingdom",
    remote: false,
    url: "https://www.anthropic.com/careers/junior-ml-engineer-london-7a2f",
    description:
      "Work on training and evaluation pipelines for frontier LLMs. We are looking for early-career engineers strong in Python and PyTorch who care deeply about safe, reliable AI systems.",
    salaryMin: 75000,
    salaryMax: 95000,
    currency: "GBP",
    source: "linkedin",
    postedDaysAgo: 3,
    deadlineInDays: 6,
    score: 95,
    scoreReason:
      "Labo LLM de référence avec stack Python/PyTorch parfaitement alignée sur le profil ML, Londres accessible mais deadline courte.",
  },
  {
    kind: "job",
    title: "Full-Stack Engineer",
    company: "Contentsquare",
    companyDomain: "contentsquare.com",
    location: "Paris, France",
    remote: false,
    url: "https://careers.contentsquare.com/jobs/full-stack-engineer-paris-4821",
    description:
      "Nous recrutons un ingénieur full-stack pour construire notre plateforme d'analytics d'expérience digitale en TypeScript, React et Node.js. Environnement produit rapide au cœur de Paris.",
    salaryMin: 45000,
    salaryMax: 55000,
    currency: "EUR",
    source: "indeed",
    postedDaysAgo: 8,
    deadlineInDays: 12,
    score: 81,
    scoreReason:
      "Full-stack TypeScript/React à Paris parfait pour la localisation, mais peu de composante ML/LLM recherchée.",
  },
  {
    kind: "job",
    title: "Data Scientist",
    company: "Spotify",
    companyDomain: "spotify.com",
    location: "London, United Kingdom",
    remote: false,
    url: "https://www.lifeatspotify.com/jobs/data-scientist-personalization-london",
    description:
      "Join the Personalization team to design experiments and predictive models that shape music recommendations for millions of listeners. Strong Python and applied statistics skills expected.",
    salaryMin: 55000,
    salaryMax: 70000,
    currency: "GBP",
    source: "glassdoor",
    postedDaysAgo: 15,
    deadlineInDays: null,
    score: 73,
    scoreReason:
      "Data science produit intéressante mais profil plus analytics/expérimentation que ML deep, et poste à Londres.",
  },
  {
    kind: "job",
    title: "Applied Scientist, New Grad",
    company: "OpenAI",
    companyDomain: "openai.com",
    location: "San Francisco, CA, USA",
    remote: false,
    url: "https://openai.com/careers/applied-scientist-new-grad-2026",
    description:
      "Contribute to research that turns frontier models into products. We seek new graduates with a strong ML foundation, PyTorch experience and a track record of shipping technical projects.",
    salaryMin: 180000,
    salaryMax: 245000,
    currency: "USD",
    source: "linkedin",
    postedDaysAgo: 2,
    deadlineInDays: 4,
    score: 92,
    scoreReason:
      "Labo LLM au sommet avec stack ML/PyTorch idéale, mais base US (visa) et process très sélectif avec deadline très proche.",
  },
  {
    kind: "job",
    title: "Frontend Engineer",
    company: "Sorare",
    companyDomain: "sorare.com",
    location: "Paris, France",
    remote: false,
    url: "https://www.sorare.com/careers/frontend-engineer-9d31",
    description:
      "Build immersive fantasy-sports web experiences in React and TypeScript for a global user base. You will own features end-to-end with a strong focus on UI performance and polish.",
    salaryMin: 45000,
    salaryMax: 55000,
    currency: "EUR",
    source: "linkedin",
    postedDaysAgo: 10,
    deadlineInDays: 20,
    score: 66,
    scoreReason:
      "React/TypeScript à Paris coche la localisation, mais poste purement frontend sans ML et impact technique plus limité.",
  },
  {
    kind: "job",
    title: "New Grad Software Engineer",
    company: "Stripe",
    companyDomain: "stripe.com",
    location: "Dublin, Ireland",
    remote: false,
    url: "https://stripe.com/jobs/listing/new-grad-software-engineer-dublin/6209481",
    description:
      "Help build the economic infrastructure for the internet. New grads join a team shipping payments APIs and internal tooling in Ruby, Go and TypeScript with heavy mentorship.",
    salaryMin: 60000,
    salaryMax: 75000,
    currency: "EUR",
    source: "indeed",
    postedDaysAgo: 6,
    deadlineInDays: 9,
    score: 78,
    scoreReason:
      "Ingénierie de très haut niveau et poste full-stack solide, mais Dublin et faible dimension ML/LLM.",
  },
  {
    kind: "job",
    title: "Junior ML Engineer",
    company: "Databricks",
    companyDomain: "databricks.com",
    location: "Remote, EU",
    remote: true,
    url: "https://www.databricks.com/company/careers/junior-ml-engineer-remote-eu-3517",
    description:
      "Build and scale ML infrastructure on the Lakehouse platform. We want engineers fluent in Python and PyTorch who enjoy taking models from notebook to production for enterprise customers.",
    salaryMin: 55000,
    salaryMax: 70000,
    currency: "EUR",
    source: "glassdoor",
    postedDaysAgo: 1,
    deadlineInDays: 3,
    score: 89,
    scoreReason:
      "ML/data platform en Python/PyTorch et poste remote EU très compatible avec Paris, deadline serrée à surveiller.",
  },
  {
    kind: "job",
    title: "Full-Stack Engineer",
    company: "Ramp",
    companyDomain: "ramp.com",
    location: "New York, NY, USA",
    remote: false,
    url: "https://ramp.com/careers/full-stack-engineer-nyc-8842",
    description:
      "Ship finance-automation products used by thousands of companies. Work across a TypeScript, React and Python stack with a small, high-velocity team and direct product ownership.",
    salaryMin: 150000,
    salaryMax: 185000,
    currency: "USD",
    source: "linkedin",
    postedDaysAgo: 18,
    deadlineInDays: null,
    score: 70,
    scoreReason:
      "Startup fintech full-stack TypeScript/Python attractive, mais base US (visa) et composante ML quasi absente.",
  },

  // ---- Programmes & Divers : op-022 .. op-040 ------------------------------
  {
    kind: "excellence_program",
    title: "Anthropic Fellows Program — AI Safety Research",
    company: "Anthropic",
    companyDomain: "anthropic.com",
    location: "Remote (US / UK)",
    remote: true,
    url: "https://www.anthropic.com/fellows-program",
    description:
      "A six-month, fully-funded fellowship pairing early-career researchers and engineers with Anthropic mentors to work on frontier AI safety. Open to strong programmers with Python and ML experience looking to transition into empirical alignment research.",
    salaryMin: null,
    salaryMax: null,
    currency: null,
    source: "custom:manual",
    postedDaysAgo: 4,
    deadlineInDays: 6,
    score: 93,
    scoreReason:
      "Recherche LLM/safety et stack Python/PyTorch parfaitement alignées avec ton profil, remote possible ; seul bémol la deadline très courte.",
  },
  {
    kind: "excellence_program",
    title: "OpenAI Residency",
    company: "OpenAI",
    companyDomain: "openai.com",
    location: "San Francisco, CA, USA",
    remote: false,
    url: "https://openai.com/careers/residency/",
    description:
      "A six-month paid program designed to help exceptional researchers and engineers from adjacent fields transition into a career in AI. Residents work alongside OpenAI teams on real research problems in deep learning and LLMs.",
    salaryMin: null,
    salaryMax: null,
    currency: null,
    source: "custom:manual",
    postedDaysAgo: 12,
    deadlineInDays: 21,
    score: 84,
    scoreReason:
      "Passerelle idéale vers la recherche LLM pour un profil ingénieur, mais poste en présentiel à San Francisco (visa) qui complique pour un étudiant basé à Paris.",
  },
  {
    kind: "excellence_program",
    title: "Entrepreneur First — Cohorte Paris (Deep Tech)",
    company: "Entrepreneur First",
    companyDomain: "joinef.com",
    location: "Paris, France",
    remote: false,
    url: "https://www.joinef.com/apply/paris",
    description:
      "Programme de création de startup qui finance des individus techniques avant même qu'ils aient une idée ou un cofondateur. Idéal pour les ingénieurs ML souhaitant lancer une deep tech, avec du capital d'amorçage à la clé.",
    salaryMin: null,
    salaryMax: null,
    currency: null,
    source: "custom:manual",
    postedDaysAgo: 8,
    deadlineInDays: 9,
    score: 74,
    scoreReason:
      "Écosystème startup IA et localisation Paris qui collent au profil, mais orientation entrepreneuriale plutôt que stage ou recherche technique pure.",
  },
  {
    kind: "excellence_program",
    title: "Google DeepMind Scholarship — Master's in AI/ML",
    company: "Google DeepMind",
    companyDomain: "deepmind.com",
    location: "London, UK / Europe",
    remote: false,
    url: "https://deepmind.google/about/scholarships/",
    description:
      "Bourse couvrant les frais de scolarité et de vie pour des étudiants de master en IA issus de groupes sous-représentés, avec mentorat par des chercheurs DeepMind. Candidats attendus avec un solide bagage en machine learning et programmation.",
    salaryMin: null,
    salaryMax: null,
    currency: null,
    source: "custom:manual",
    postedDaysAgo: 18,
    deadlineInDays: 30,
    score: 80,
    scoreReason:
      "Grand labo de recherche IA et mentorat de haut niveau très alignés, mais bourse ciblant surtout les groupes sous-représentés et localisée au UK.",
  },
  {
    kind: "scholarship",
    title: "Bourse d'Excellence Eiffel — Master IA",
    company: "Campus France",
    companyDomain: "campusfrance.org",
    location: "France",
    remote: false,
    url: "https://www.campusfrance.org/fr/eiffel-programme-excellence-bourse",
    description:
      "Bourse du Ministère de l'Europe et des Affaires étrangères destinée à attirer les meilleurs étudiants étrangers dans les masters français, notamment en sciences et IA. Couvre allocation mensuelle, transport et couverture sociale.",
    salaryMin: null,
    salaryMax: null,
    currency: null,
    source: "custom:campusfrance",
    postedDaysAgo: 25,
    deadlineInDays: 5,
    score: 48,
    scoreReason:
      "Programme prestigieux en IA mais réservé aux étudiants étrangers candidatant vers la France, peu pertinent pour un M2 déjà basé à Paris.",
  },
  {
    kind: "scholarship",
    title: "ELLIS PhD & Master Program — European AI Network",
    company: "ELLIS",
    companyDomain: "ellis.eu",
    location: "Europe (multi-sites)",
    remote: false,
    url: "https://ellis.eu/phd-postdoc",
    description:
      "Programme doctoral et de recherche paneuropéen mettant en relation des étudiants avec deux superviseurs dans les meilleurs labos d'IA d'Europe. Recherche des candidats brillants en machine learning, deep learning et NLP.",
    salaryMin: null,
    salaryMax: null,
    currency: null,
    source: "custom:ellis",
    postedDaysAgo: 10,
    deadlineInDays: 7,
    score: 87,
    scoreReason:
      "Réseau des meilleurs labos d'IA européens et thématiques ML/NLP en plein dans ta cible ; deadline proche à surveiller.",
  },
  {
    kind: "scholarship",
    title: "DAAD Research Grant — AI & Machine Learning (Germany)",
    company: "DAAD",
    companyDomain: "daad.de",
    location: "Germany",
    remote: false,
    url: "https://www.daad.de/en/study-and-research-in-germany/scholarships/",
    description:
      "Bourse de recherche finançant des séjours dans les universités et instituts allemands (Max Planck, TU Munich) pour des projets en intelligence artificielle. Allocation mensuelle, assurance et frais de voyage inclus.",
    salaryMin: null,
    salaryMax: null,
    currency: null,
    source: "custom:manual",
    postedDaysAgo: 15,
    deadlineInDays: null,
    score: 63,
    scoreReason:
      "Accès à d'excellents labos de recherche allemands en IA et ouvert à l'Europe, mais orientation recherche académique plus que stage industriel ou full-stack.",
  },
  {
    kind: "hackathon",
    title: "Mistral AI Fine-Tuning Hackathon",
    company: "Mistral AI",
    companyDomain: "mistral.ai",
    location: "Paris, France",
    remote: false,
    url: "https://mistral-ai-hackathon.devpost.com/",
    description:
      "48h pour construire une application autour des modèles Mistral et de leur API de fine-tuning. Mentors des équipes recherche sur place, prix en crédits API et accès aux dernières weights ouvertes.",
    salaryMin: null,
    salaryMax: null,
    currency: null,
    source: "custom:devpost",
    postedDaysAgo: 6,
    deadlineInDays: 5,
    score: 93,
    scoreReason:
      "Hackathon LLM d'une startup IA parisienne, parfaitement aligné sur le profil ML/NLP et la localisation, mais deadline d'inscription très courte.",
  },
  {
    kind: "hackathon",
    title: "Anthropic Claude Builder Hackathon",
    company: "Anthropic",
    companyDomain: "anthropic.com",
    location: "San Francisco, CA, USA",
    remote: true,
    url: "https://claude-builder-hackathon.devpost.com/",
    description:
      "Build an autonomous agent or developer tool on top of the Claude API over one weekend. Remote participation supported worldwide, with prizes in API credits and a fast-track interview for standout teams.",
    salaryMin: null,
    salaryMax: null,
    currency: null,
    source: "custom:devpost",
    postedDaysAgo: 3,
    deadlineInDays: 8,
    score: 88,
    scoreReason:
      "Sujet agents LLM et participation remote très adaptés au profil, seule ombre : fuseau US et forte compétition internationale.",
  },
  {
    kind: "hackathon",
    title: "MLH x AWS Generative AI Hackathon",
    company: "Major League Hacking",
    companyDomain: "mlh.io",
    location: "Online",
    remote: true,
    url: "https://mlh.io/events/aws-genai-hackathon-2026",
    description:
      "Événement 100% en ligne pour prototyper une app d'IA générative avec Bedrock et un stack full-stack au choix. Crédits cloud offerts et badges MLH à la clé pour enrichir un portfolio.",
    salaryMin: null,
    salaryMax: null,
    currency: null,
    source: "custom:mlh",
    postedDaysAgo: 12,
    deadlineInDays: 3,
    score: 72,
    scoreReason:
      "Format remote et thème IA générative pertinents pour le portfolio, mais orientation cloud AWS moins pointue que ML/NLP et inscription qui ferme dans 3 jours.",
  },
  {
    kind: "hackathon",
    title: "ETHGlobal London 2026",
    company: "ETHGlobal",
    companyDomain: "ethglobal.com",
    location: "London, UK",
    remote: false,
    url: "https://ethglobal.com/events/london2026",
    description:
      "Le plus grand hackathon web3 d'Europe, avec cette année des tracks dédiés aux agents IA on-chain et à l'infra LLM décentralisée. Voyage partiellement remboursé pour les hackers sélectionnés.",
    salaryMin: null,
    salaryMax: null,
    currency: null,
    source: "custom:devpost",
    postedDaysAgo: 21,
    deadlineInDays: 16,
    score: 52,
    scoreReason:
      "Focalisation web3/blockchain assez éloignée du cœur ML du profil, sauvée en partie par les tracks agents IA et le networking à Londres.",
  },
  {
    kind: "conference",
    title: "NeurIPS 2026 — Student Registration",
    company: "NeurIPS",
    companyDomain: "neurips.cc",
    location: "San Diego, CA, USA",
    remote: false,
    url: "https://neurips.cc/Conferences/2026/Register",
    description:
      "La conférence de référence en machine learning et deep learning, idéale pour rencontrer les grands labos de recherche et suivre les workshops LLM/NLP. Tarif étudiant réduit et volontariat possible pour financer la place.",
    salaryMin: null,
    salaryMax: null,
    currency: null,
    source: "confs.tech",
    postedDaysAgo: 30,
    deadlineInDays: 24,
    score: 85,
    scoreReason:
      "Conférence ML majeure parfaite pour approcher les grands labos, mais coût et déplacement aux US pèsent pour un étudiant basé à Paris.",
  },
  {
    kind: "conference",
    title: "PyData Paris 2026",
    company: "PyData Paris",
    companyDomain: "pydata.org",
    location: "Paris, France",
    remote: false,
    url: "https://pydata.org/paris2026/",
    description:
      "Deux jours de talks et tutoriels sur l'écosystème Python data/ML (PyTorch, LLM en production, MLOps) au cœur de Paris. Tarif early-bird étudiant et sessions de networking avec les startups IA locales.",
    salaryMin: null,
    salaryMax: null,
    currency: null,
    source: "confs.tech",
    postedDaysAgo: 8,
    deadlineInDays: 6,
    score: 82,
    scoreReason:
      "Stack Python/PyTorch et écosystème startups IA parisiennes très alignés et accessibles localement, à saisir vite car l'early-bird ferme dans 6 jours.",
  },
  {
    kind: "api_credits",
    title: "Researcher Access Program — Crédits API",
    company: "OpenAI",
    companyDomain: "openai.com",
    location: "Remote / Worldwide",
    remote: true,
    url: "https://openai.com/form/researcher-access-program/",
    description:
      "Programme d'accès subventionné à l'API OpenAI pour chercheurs et étudiants : jusqu'à 1 000 $ de crédits pour explorer l'alignement, l'évaluation et les capacités des modèles. Idéal pour prototyper des projets NLP.",
    salaryMin: null,
    salaryMax: null,
    currency: null,
    source: "custom:manual",
    postedDaysAgo: 12,
    deadlineInDays: null,
    score: 84,
    scoreReason:
      "Crédits API très utiles pour projets perso LLM/NLP et portfolio orienté recherche, accès rolling sans deadline.",
  },
  {
    kind: "api_credits",
    title: "Claude for Startups — Crédits API & accès prioritaire",
    company: "Anthropic",
    companyDomain: "anthropic.com",
    location: "Remote / Europe",
    remote: true,
    url: "https://www.anthropic.com/startups",
    description:
      "Anthropic offre des crédits API Claude aux jeunes projets sélectionnés, avec accès prioritaire aux modèles et au support technique. Parfait pour construire et démontrer des applications agentiques.",
    salaryMin: null,
    salaryMax: null,
    currency: null,
    source: "custom:watcher",
    postedDaysAgo: 4,
    deadlineInDays: 21,
    score: 82,
    scoreReason:
      "Crédits Claude parfaits pour un projet portfolio agentique/LLM, mais programme plutôt calibré pour startups constituées.",
  },
  {
    kind: "api_credits",
    title: "AWS Activate — Crédits cloud pour early-stage",
    company: "Amazon Web Services",
    companyDomain: "aws.amazon.com",
    location: "Remote / Worldwide",
    remote: true,
    url: "https://aws.amazon.com/activate/",
    description:
      "AWS Activate propose jusqu'à 100 000 $ de crédits cloud aux projets early-stage pour héberger, entraîner et déployer des modèles sur instances GPU (SageMaker, Bedrock).",
    salaryMin: null,
    salaryMax: null,
    currency: null,
    source: "custom:manual",
    postedDaysAgo: 27,
    deadlineInDays: null,
    score: 66,
    scoreReason:
      "Crédits GPU/cloud utiles pour entraîner des modèles perso, mais orienté startups incorporées plus que projet étudiant solo.",
  },
  {
    kind: "api_credits",
    title: "Google for Startups Cloud Program — Crédits GCP & Vertex AI",
    company: "Google for Startups",
    companyDomain: "google.com",
    location: "Remote / Europe",
    remote: true,
    url: "https://cloud.google.com/startup",
    description:
      "Programme offrant jusqu'à 200 000 $ de crédits Google Cloud sur deux ans, avec accès à Vertex AI, Gemini et aux TPU pour les projets IA en phase d'amorçage.",
    salaryMin: null,
    salaryMax: null,
    currency: null,
    source: "custom:watcher",
    postedDaysAgo: 18,
    deadlineInDays: 14,
    score: 64,
    scoreReason:
      "Crédits Vertex AI/TPU intéressants pour un gros projet ML de portfolio, mais éligibilité orientée startups et deadline à surveiller.",
  },
  {
    kind: "api_credits",
    title: "NVIDIA Inception — Programme startups IA",
    company: "NVIDIA",
    companyDomain: "nvidia.com",
    location: "Remote / Worldwide",
    remote: true,
    url: "https://www.nvidia.com/en-us/startups/",
    description:
      "NVIDIA Inception : programme gratuit pour projets IA offrant crédits cloud GPU, cours du Deep Learning Institute et accès préférentiel au hardware et aux frameworks (CUDA, NeMo).",
    salaryMin: null,
    salaryMax: null,
    currency: null,
    source: "custom:manual",
    postedDaysAgo: 33,
    deadlineInDays: null,
    score: 71,
    scoreReason:
      "GPU et formations DLI très utiles pour monter en compétence PyTorch et alimenter le portfolio ML, adhésion rolling.",
  },
  {
    kind: "api_credits",
    title: "Hugging Face Community Grants — Heures GPU pour Spaces",
    company: "Hugging Face",
    companyDomain: "huggingface.co",
    location: "Remote / Worldwide",
    remote: true,
    url: "https://huggingface.co/community-grants",
    description:
      "Hugging Face attribue des community grants (ZeroGPU, heures A100) aux Spaces open-source à fort impact. Candidature légère pour héberger gratuitement une démo ML publique.",
    salaryMin: null,
    salaryMax: null,
    currency: null,
    source: "custom:watcher",
    postedDaysAgo: 6,
    deadlineInDays: 5,
    score: 88,
    scoreReason:
      "Idéal pour héberger une démo ML/NLP de portfolio gratuitement avec candidature légère, mais deadline courte à ne pas rater.",
  },
  // ---- Textes d'annonce tels que la base les garde : op-041 .. op-042 -------
  // op-041 : reprise Indeed, Markdown de JobSpy (échappements « \- », gras collé, puces « * »),
  // annonce retirée (MOCK_OFFER_EXPIRIES). Texte de l'annonce réelle, coquille « H ave » comprise.
  {
    kind: "job",
    title: "2027 | EMEA | Paris | The Core Quantitative Strats | Seasonal/Off Cycle Internship",
    company: "Goldman Sachs",
    companyDomain: "goldmansachs.com",
    location: "Paris, Île-de-France, France",
    remote: false,
    url: "https://fr.indeed.com/viewjob?jk=demo-goldman-core-strats",
    description: [
      "**About the program**Our Off\\-Cycle Internship Program offers internships of varying length based on program/university for undergraduate students. You will be fully immersed in our day\\-to\\-day activities.",
      "",
      "",
      "As a participant, you will:",
      "",
      "",
      "* Receive training designed to help you succeed",
      "* H ave the opportunity to work on real responsibilities alongside fellow interns and our people",
      "",
      "**Submitting Your Application*** Each applicant has the opportunity to apply to up to 4 separate business / location combinations in any given recruiting year. Any additional application will be auto withdrawn. In order to apply to an additional opportunity, you must withdraw a current application that has not been turned down.",
      "* A single applicant should not create multiple email addresses to apply to additional opportunities",
      "",
      "  ",
      "**About the division**",
      "",
      "Our quantitative strategists are at the cutting edge of our business, solving real\\-world problems through a variety of analytical methods. As a member of our team, you will use your advanced training in mathematics, programming and logical thinking to construct quantitative models that drive our success in global financial markets.",
      "",
      "### **Basic Qualifications**",
      "",
      "* Currently pursuing a Bachelor's, Master's or PhD in a quantitative field (mathematics, physics, engineering, computer science)",
      "* Strong programming skills in Python, C\\+\\+ or Java",
      "* Fluency in English; *French is a plus*",
      "",
      "Goldman Sachs is an equal employment/affirmative action employer \\- see [our policy](https://www.goldmansachs.com/careers/footer/disability-statement.html).",
    ].join("\n"),
    salaryMin: null,
    salaryMax: null,
    currency: null,
    source: "indeed",
    postedDaysAgo: 41,
    deadlineInDays: null,
    score: 43,
    scoreReason:
      "Stage quant à Paris dans une banque cible, mais calibré pour les étudiants en fin de cursus ; sans date de début compatible.",
  },
  // op-042 : page carrière Greenhouse, HTML de l'API (titres, gras, listes, entités).
  {
    kind: "internship",
    title: "Software Engineering Intern, Payments Infrastructure (Summer 2027)",
    company: "Stripe",
    companyDomain: "stripe.com",
    location: "Dublin, Ireland",
    remote: false,
    url: "https://stripe.com/jobs/listing/software-engineering-intern-payments/demo",
    description:
      "<h2>Who we are</h2> <h3>About Stripe</h3> <p>Stripe is a financial infrastructure platform for businesses. Millions of companies&nbsp;&mdash; from the world&rsquo;s largest enterprises to the most ambitious startups &mdash; use Stripe to accept payments.</p>" +
      "<h3>What you&rsquo;ll do</h3><ul><li>Design, build and ship <strong>production code</strong> on the systems that move money</li><li>Work with a mentor and a team of engineers on a scoped project</li><li>Present your work at the end of the internship</li></ul>" +
      "<h3>Who you are</h3><p>We&rsquo;re looking for someone who meets the minimum requirements to be considered for the role.</p><ol><li>Pursuing a degree in <em>computer science</em> or a related field</li><li>Graduating in 2028 or later</li></ol>" +
      "<p><a href=\"https://stripe.com/jobs/university\">Learn more about university recruiting</a>.</p><script>alert('jamais exécuté')</script>",
    salaryMin: null,
    salaryMax: null,
    currency: null,
    source: "ats:greenhouse:stripe",
    postedDaysAgo: 4,
    deadlineInDays: 18,
    score: 84,
    scoreReason:
      "Stage d'ingénierie logicielle dans une équipe infra paiements, ouvert aux diplômés 2028 : colle au profil et au calendrier.",
  },
  // ---- Historique par entreprise (page Entreprises, 21/10) : op-043 .. op-045 ----------
  // Amazon : refus en mars après un test HackerRank (op-043), le même stage revient dans l'Inbox
  // (op-044) ; une candidature en cours chez AWS, alias explicite d'Amazon (op-045).
  {
    kind: "internship",
    title: "Software Development Engineer Intern (m/f/d) – 2026",
    company: "Amazon",
    companyDomain: null,
    location: "Luxembourg",
    remote: false,
    url: "https://www.linkedin.com/jobs/view/4100000041",
    description: "Summer 2026 internship in the Luxembourg development centre: build and ship services used across Amazon retail.",
    salaryMin: null,
    salaryMax: null,
    currency: null,
    source: "linkedin",
    postedDaysAgo: 140,
    deadlineInDays: null,
    score: 82,
    scoreReason: "Stage SWE dans une grande entreprise tech, en Europe ; niveau bachelor accepté.",
  },
  {
    kind: "internship",
    title: "Software Development Engineer Intern 2027",
    company: "Amazon",
    companyDomain: null,
    location: "Luxembourg",
    remote: false,
    url: "https://www.linkedin.com/jobs/view/4100000042",
    description: "Summer 2027 internship in the Luxembourg development centre: build and ship services used across Amazon retail.",
    salaryMin: null,
    salaryMax: null,
    currency: null,
    source: "linkedin",
    postedDaysAgo: 2,
    deadlineInDays: 40,
    score: 84,
    scoreReason: "Le même stage SWE que l'an dernier, saison 2027 ; Europe, niveau bachelor accepté.",
  },
  {
    kind: "internship",
    title: "Cloud Support Associate Intern",
    company: "Amazon Web Services (AWS)",
    companyDomain: null,
    location: "Dublin, Ireland",
    remote: false,
    url: "https://www.linkedin.com/jobs/view/4100000043",
    description: "Help AWS customers design and troubleshoot cloud architectures.",
    salaryMin: null,
    salaryMax: null,
    currency: null,
    source: "linkedin",
    postedDaysAgo: 30,
    deadlineInDays: null,
    score: 71,
    scoreReason: "Stage cloud chez AWS, moins central pour le profil mais en Europe.",
  },
];

/** Offres de démonstration dont l'annonce est retirée (migration 125, `offers_health.py`). */
export const MOCK_OFFER_EXPIRIES: Record<string, OfferExpiry> = {
  "op-041": { at: isoDateTime(-2, 6, 0), reason: "aggregator_age", evidence: null },
};

/** Transforme les enregistrements bruts en `Opportunity[]` typés et datés. */
export const MOCK_OPPORTUNITIES: Opportunity[] = RAW.map((raw, index) => {
  const id = `op-${String(index + 1).padStart(3, "0")}`;
  const { postedDaysAgo, deadlineInDays, ...rest } = raw;
  return {
    ...rest,
    id,
    space: KIND_TO_SPACE[raw.kind],
    postedAt: isoDate(-postedDaysAgo),
    deadline: deadlineInDays === null ? null : isoDate(deadlineInDays),
    // Fixtures : aucune fenêtre d'événement (le type RAW est un Pick, rien à déclarer).
    startsAt: null,
    endsAt: null,
    scrapedAt: isoDateTime(-Math.min(postedDaysAgo, 34)),
  };
});

/* ------------------------------------------------------------------ */
/* Candidatures (kanban) — sous-ensemble "activé" des opportunités    */
/* ------------------------------------------------------------------ */

type RawApplication = Omit<Application, "id"> & { opportunityId: string };

const RAW_APPLICATIONS: RawApplication[] = [
  // --- Stages -------------------------------------------------------------
  {
    opportunityId: "op-001", // Mistral — la pépite, en entretien
    status: "interview",
    appliedAt: isoDate(-9),
    lastContactAt: isoDate(-2),
    nextAction: "Préparer l'entretien technique (scaling laws, attention)",
    nextActionDate: isoDate(2),
    notes: "Contact chaleureux avec la recruteuse. Relire les papers pré-training.",
    ...NO_APPLY,
  },
  {
    opportunityId: "op-002", // Hugging Face — relance en retard
    status: "applied",
    appliedAt: isoDate(-6),
    lastContactAt: isoDate(-6),
    nextAction: "Relancer le recruteur",
    nextActionDate: isoDate(-1), // dépassé → badge rouge
    notes: null,
    ...NO_APPLY,
  },
  {
    opportunityId: "op-004", // DeepMind — relancé
    status: "followed_up",
    appliedAt: isoDate(-11),
    lastContactAt: isoDate(-3),
    nextAction: "En attente de réponse post-relance",
    nextActionDate: isoDate(5),
    notes: "Process réputé long, ne pas surrelancer.",
    ...NO_APPLY,
  },
  {
    opportunityId: "op-007", // Cohere — a répondu
    status: "replied",
    appliedAt: isoDate(-8),
    lastContactAt: isoDate(-1),
    nextAction: "Répondre au mail du recruteur",
    nextActionDate: isoDate(1),
    notes: null,
    ...NO_APPLY,
  },
  {
    opportunityId: "op-010", // Alan — juste repéré
    status: "saved",
    appliedAt: null,
    lastContactAt: null,
    nextAction: null,
    nextActionDate: null,
    notes: null,
    ...NO_APPLY,
  },
  {
    opportunityId: "op-008", // Booking — refusé
    status: "rejected",
    appliedAt: isoDate(-20),
    lastContactAt: isoDate(-6),
    nextAction: null,
    nextActionDate: null,
    notes: "Refus après screening RH. Profil trop orienté LLM pour l'équipe reco.",
    ...NO_APPLY,
  },
  {
    opportunityId: "op-011", // Stripe SF — ghosté
    status: "ghosted",
    appliedAt: isoDate(-25),
    lastContactAt: isoDate(-25),
    nextAction: null,
    nextActionDate: null,
    notes: null,
    ...NO_APPLY,
  },

  // --- Jobs ---------------------------------------------------------------
  {
    opportunityId: "op-014", // Anthropic Junior ML — repéré
    status: "saved",
    appliedAt: null,
    lastContactAt: null,
    nextAction: null,
    nextActionDate: null,
    notes: "Top priorité. Soigner la lettre de motivation.",
    ...NO_APPLY,
  },
  {
    opportunityId: "op-013", // Datadog New Grad — candidaté
    status: "applied",
    appliedAt: isoDate(-4),
    lastContactAt: isoDate(-4),
    nextAction: "Suivre la candidature",
    nextActionDate: isoDate(3),
    notes: null,
    ...NO_APPLY,
  },
  {
    opportunityId: "op-017", // OpenAI Applied Scientist — candidaté
    status: "applied",
    appliedAt: isoDate(-1),
    lastContactAt: isoDate(-1),
    nextAction: null,
    nextActionDate: null,
    notes: "Candidature envoyée juste avant la deadline.",
    ...NO_APPLY,
  },
  {
    opportunityId: "op-019", // Stripe Dublin — entretien
    status: "interview",
    appliedAt: isoDate(-5),
    lastContactAt: isoDate(-1),
    nextAction: "Call technique avec l'équipe payments",
    nextActionDate: isoDate(3),
    notes: null,
    ...NO_APPLY,
  },
  {
    opportunityId: "op-016", // Spotify — offre 🎉
    status: "offer",
    appliedAt: isoDate(-14),
    lastContactAt: isoDate(-2),
    nextAction: "Répondre à l'offre avant la date limite",
    nextActionDate: isoDate(6),
    notes: "Offre reçue. Négocier le package / date de début.",
    ...NO_APPLY,
  },
  {
    opportunityId: "op-021", // Ramp — ghosté
    status: "ghosted",
    appliedAt: isoDate(-16),
    lastContactAt: isoDate(-16),
    nextAction: null,
    nextActionDate: null,
    notes: null,
    ...NO_APPLY,
  },

  // --- Programmes & Divers ------------------------------------------------
  {
    opportunityId: "op-022", // Anthropic Fellows — repéré
    status: "saved",
    appliedAt: null,
    lastContactAt: null,
    nextAction: null,
    nextActionDate: null,
    notes: null,
    ...NO_APPLY,
  },
  {
    opportunityId: "op-024", // Entrepreneur First — repéré
    status: "saved",
    appliedAt: null,
    lastContactAt: null,
    nextAction: null,
    nextActionDate: null,
    notes: null,
    ...NO_APPLY,
  },
  {
    opportunityId: "op-029", // Mistral Hackathon — repéré / inscrit
    status: "saved",
    appliedAt: null,
    lastContactAt: null,
    nextAction: "S'inscrire avant la clôture",
    nextActionDate: isoDate(5),
    notes: null,
    ...NO_APPLY,
  },
  {
    opportunityId: "op-023", // OpenAI Residency — candidaté
    status: "applied",
    appliedAt: isoDate(-9),
    lastContactAt: isoDate(-9),
    nextAction: null,
    nextActionDate: null,
    notes: null,
    ...NO_APPLY,
  },
  {
    opportunityId: "op-027", // ELLIS — candidaté
    status: "applied",
    appliedAt: isoDate(-7),
    lastContactAt: isoDate(-7),
    nextAction: "Envoyer les lettres de recommandation",
    nextActionDate: isoDate(4),
    notes: null,
    ...NO_APPLY,
  },
  {
    opportunityId: "op-040", // Hugging Face Grants — a répondu
    status: "replied",
    appliedAt: isoDate(-4),
    lastContactAt: isoDate(-1),
    nextAction: "Fournir le lien du Space de démo",
    nextActionDate: isoDate(2),
    notes: null,
    ...NO_APPLY,
  },
  {
    opportunityId: "op-035", // OpenAI credits — crédits accordés
    status: "offer",
    appliedAt: isoDate(-10),
    lastContactAt: isoDate(-3),
    nextAction: null,
    nextActionDate: null,
    notes: "Crédits accordés (1 000 $). À utiliser sur le projet NLP.",
    ...NO_APPLY,
  },
  {
    opportunityId: "op-043", // Amazon — refusé en mars après le test HackerRank
    status: "rejected",
    appliedAt: isoDate(-150),
    lastContactAt: isoDate(-123),
    nextAction: null,
    nextActionDate: null,
    notes: null,
    ...NO_APPLY,
  },
  {
    opportunityId: "op-045", // AWS — en cours (alias explicite d'Amazon dans le Réseau)
    status: "applied",
    appliedAt: isoDate(-20),
    lastContactAt: isoDate(-20),
    nextAction: null,
    nextActionDate: null,
    notes: null,
    ...NO_APPLY,
  },
  {
    opportunityId: "op-025", // Eiffel — ignoré (hors périmètre)
    status: "ignored",
    appliedAt: null,
    lastContactAt: null,
    nextAction: null,
    nextActionDate: null,
    notes: null,
    ...NO_APPLY,
  },
];

export const MOCK_APPLICATIONS: Application[] = RAW_APPLICATIONS.map((raw) => ({
  ...raw,
  id: `app-${raw.opportunityId}`,
}));

/* ------------------------------------------------------------------ */
/* Étapes datées (timeline des candidatures) : l'agenda d'Aujourd'hui  */
/* ------------------------------------------------------------------ */

export const MOCK_EVENTS: ApplicationEvent[] = [
  {
    id: "ev-amazon-refus",
    applicationId: "app-op-043", // Amazon — refus après le test en ligne
    step: "rejected",
    occurredAt: isoDateTime(-123, 9, 0),
    dueAt: null,
    note: "Score du test en dessous du seuil",
    link: null,
    source: "manual",
    createdAt: isoDateTime(-123, 9, 5),
  },
  {
    id: "ev-001",
    applicationId: "app-op-001", // Mistral — entretien technique dans 2 jours
    step: "tech_interview",
    occurredAt: isoDateTime(2, 13, 0),
    dueAt: null,
    note: "45 min, scaling laws et attention",
    link: null,
    source: "manual",
    createdAt: isoDateTime(-2, 14, 30),
  },
  {
    id: "ev-002",
    applicationId: "app-op-019", // Stripe Dublin — test en ligne à rendre demain
    step: "oa",
    occurredAt: isoDateTime(-1, 10, 0),
    dueAt: isoDate(1),
    note: "HackerRank, 90 min",
    link: null,
    source: "manual",
    createdAt: isoDateTime(-1, 10, 5),
  },
];

/* ------------------------------------------------------------------ */
/* Timeline d'activité (vue détail)                                   */
/* ------------------------------------------------------------------ */

export const MOCK_ACTIVITIES: Activity[] = [
  // Mistral (op-001) — parcours complet jusqu'à l'entretien
  {
    id: "act-001",
    applicationId: "app-op-001",
    type: "status_change",
    content: "Repéré depuis le feed (score 96).",
    createdAt: isoDateTime(-10, 9, 12),
  },
  {
    id: "act-002",
    applicationId: "app-op-001",
    type: "status_change",
    content: "Candidature envoyée → Candidaté.",
    createdAt: isoDateTime(-9, 10, 3),
  },
  {
    id: "act-003",
    applicationId: "app-op-001",
    type: "email_sent",
    content: "Email de motivation envoyé à l'équipe recruitment.",
    createdAt: isoDateTime(-9, 10, 5),
  },
  {
    id: "act-004",
    applicationId: "app-op-001",
    type: "reply",
    content: "Réponse de la recruteuse : proposition d'un créneau d'entretien technique.",
    createdAt: isoDateTime(-2, 14, 22),
  },
  {
    id: "act-005",
    applicationId: "app-op-001",
    type: "status_change",
    content: "Passé en Entretien.",
    createdAt: isoDateTime(-2, 14, 25),
  },
  {
    id: "act-006",
    applicationId: "app-op-001",
    type: "note",
    content:
      "Préparer : scaling laws, attention efficiente, tokenization. Relire le blog technique Mistral.",
    createdAt: isoDateTime(-1, 18, 40),
  },

  // Spotify (op-016) — jusqu'à l'offre
  {
    id: "act-007",
    applicationId: "app-op-016",
    type: "status_change",
    content: "Candidature envoyée → Candidaté.",
    createdAt: isoDateTime(-14, 9, 0),
  },
  {
    id: "act-008",
    applicationId: "app-op-016",
    type: "reply",
    content: "Retour positif des RH après le screening.",
    createdAt: isoDateTime(-4, 11, 30),
  },
  {
    id: "act-009",
    applicationId: "app-op-016",
    type: "status_change",
    content: "Offre reçue 🎉 → Offre.",
    createdAt: isoDateTime(-2, 16, 10),
  },
];

/* ------------------------------------------------------------------ */
/* Runs du scraper (réglages)                                         */
/* ------------------------------------------------------------------ */

export const MOCK_SCRAPE_RUNS: ScrapeRun[] = [
  {
    id: "run-001",
    startedAt: isoDateTime(0, 6, 0),
    finishedAt: isoDateTime(0, 6, 8),
    trigger: "manual",
    newCount: 6,
    scoredCount: 52,
    alertsSent: 2,
    errors: [],
    // Démonstration du garde-fou de couverture (`lib/coverage.ts`).
    coverage: {
      checkedAt: isoDateTime(0, 6, 8),
      staleDays: 3,
      gaps: [
        {
          firm: "Akuna Capital",
          kind: "stale",
          reason: "source non lue avec succès depuis plus de 3 jours — HTTP 404",
          direct: 0,
          copies: 1,
          lastOkAt: isoDateTime(-5, 6, 9),
        },
        {
          firm: "Citadel",
          kind: "uncovered",
          reason: "ses conditions d'utilisation interdisent « spider, crawl, or scrape » ; ses pages d'annonce servent un défi anti-robot — à suivre à la main (Pipeline › ajouter une offre)",
          direct: 0,
          copies: 2,
          lastOkAt: null,
        },
      ],
    },
  },
  {
    id: "run-002",
    startedAt: isoDateTime(-1, 6, 0),
    finishedAt: isoDateTime(-1, 6, 11),
    trigger: "cron",
    newCount: 11,
    scoredCount: 140,
    alertsSent: 3,
    errors: [],
    coverage: null,
  },
  {
    id: "run-003",
    startedAt: isoDateTime(-2, 6, 0),
    finishedAt: isoDateTime(-2, 6, 9),
    trigger: "cron",
    newCount: 8,
    scoredCount: 96,
    alertsSent: 1,
    errors: ["glassdoor: rate limited (429), source ignorée ce run"],
    coverage: null,
  },
  {
    id: "run-004",
    startedAt: isoDateTime(-3, 6, 0),
    finishedAt: isoDateTime(-3, 6, 12),
    trigger: "cron",
    newCount: 14,
    scoredCount: 130,
    alertsSent: 4,
    errors: [],
    coverage: null,
  },
];

/* ------------------------------------------------------------------ */
/* File llm_job (réglages) — un rescore en cours après un changement    */
/* de profil, un job d'exigences terminé.                              */
/* ------------------------------------------------------------------ */

/** Éligibilité de démonstration (fiche) : les trois verdicts, sur un signal ou une carte suivie. */
export const MOCK_ELIGIBILITY: Record<string, Eligibility> = {
  "op-001": {
    verdict: "ok",
    checkedAt: isoDate(-2),
    gaps: [
      { requirement: "Niveau d'études : Bachelor minimum", status: "acquis", level: "ok", quote: "You are currently pursuing a Bachelor's or Master's degree in computer science or a related field.", note: "toi : Bachelor" },
      { requirement: "Inscription universitaire pendant le stage", status: "acquis", level: "ok", quote: "Internship agreement with your university required.", note: "inscrit en continu" },
    ],
  },
  "op-003": {
    verdict: "a_risque",
    checkedAt: isoDate(-1),
    gaps: [
      { requirement: "Niveau d'études : Master minimum", status: "manquant", level: "a_risque", quote: "Currently enrolled in a Master's programme or equivalent experience.", note: "toi : Bachelor" },
      { requirement: "Stage de 6 mois à temps plein", status: "partiel", level: "a_risque", quote: "This is a 6-month full-time internship starting in February.", note: "début février avant ta disponibilité de juillet" },
      { requirement: "Inscription universitaire pendant le stage", status: "acquis", level: "ok", quote: "A tripartite internship agreement is mandatory.", note: "inscrit en continu" },
    ],
  },
  "op-005": {
    verdict: "hors_cible",
    checkedAt: isoDate(-3),
    gaps: [
      { requirement: "Niveau d'études : Doctorat minimum", status: "manquant", level: "hors_cible", quote: "You must be enrolled in a PhD programme in machine learning.", note: "toi : Bachelor" },
      { requirement: "Droit au travail exigé sans sponsoring aux États-Unis", status: "manquant", level: "a_risque", quote: "Candidates must be authorized to work in the United States; visa sponsorship is not available.", note: "pas de droit au travail déclaré" },
    ],
  },
};

export const MOCK_LLM_JOBS: LlmJob[] = [
  // Recalcul du classement après un changement de pays : sans IA, terminé en quelques secondes.
  {
    id: "job-000",
    kind: "rerank",
    backend: "none",
    status: "done",
    attempts: 1,
    createdAt: isoDateTime(0, 9, 12),
    startedAt: isoDateTime(0, 9, 12),
    finishedAt: isoDateTime(0, 9, 12),
    runAfter: null,
    lastError: null,
    estimated: null,
    reason: "profile_changed",
    progress: null,
    usage: null,
  },
  {
    id: "job-001",
    kind: "rescore",
    backend: "claude-cli",
    status: "running",
    attempts: 1,
    createdAt: isoDateTime(0, 8, 31),
    startedAt: isoDateTime(0, 8, 32),
    finishedAt: null,
    runAfter: null,
    lastError: null,
    estimated: 1245,
    reason: "profile_changed",
    progress: { planned: 1245, scored: 612, remaining: 633, passes: 2 },
    usage: { calls: 62, inputTokens: 803_000, outputTokens: 9_400, costUsd: 0.85, model: "claude-haiku-4-5", billed: false },
  },
  {
    id: "job-002",
    kind: "requirements",
    backend: "claude-cli",
    status: "done",
    attempts: 1,
    createdAt: isoDateTime(-1, 8, 30),
    startedAt: isoDateTime(-1, 8, 31),
    finishedAt: isoDateTime(-1, 8, 40),
    runAfter: null,
    lastError: null,
    estimated: null,
    reason: "nightly",
    progress: { planned: 40, scored: 40, remaining: 0, passes: 1 },
    usage: { calls: 8, inputTokens: 96_000, outputTokens: 12_000, costUsd: 0.16, model: "claude-haiku-4-5", billed: false },
  },
];

/* ------------------------------------------------------------------ */
/* Profil de scoring (réglages)                                       */
/* ------------------------------------------------------------------ */

export const MOCK_PROFILE: Profile = {
  headline: "M2 Computer Science — recherche stage puis CDI en ML / LLM / NLP ou full-stack.",
  keywords: [
    "machine learning",
    "LLM",
    "NLP",
    "PyTorch",
    "Python",
    "TypeScript",
    "React",
    "full-stack",
    "recherche",
  ],
  excludeKeywords: ["sales", "PHP", "manager", "alternance"],
  locations: ["Paris", "Île-de-France", "Remote", "London", "Europe"],
  alertThreshold: 85,
  alertEmail: true,
  studyLevel: "msc",
  earliestStart: null,
  maxFullTimeMonths: null,
  workCountries: ["EU", "CH"],
  visaCountries: ["GB"],
  worldwide: false,
  languages: ["fr", "en"],
  onboarded: true,
  studies: { school: "EPFL", schoolCountry: "CH", citizenships: ["FR"], studyYear: 2 },
};

/**
 * « Ton réseau ici » en mode fixtures (sans Supabase) : un réseau chez Anthropic pour
 * exercer le bloc « Ton réseau ici » ; les autres entreprises n'ont rien.
 */
export const MOCK_LINKABLE_ORGANIZATIONS: LinkableOrganization[] = [
  { id: "org-anthropic", name: "Anthropic", kind: "entreprise", contactCount: 2 },
  { id: "org-epfl", name: "EPFL", kind: "école", contactCount: 0 },
];

export const MOCK_OFFER_CONTACTS: Record<string, OfferContact[]> = {
  anthropic: [
    {
      personId: "lea-perrin",
      slug: "lea-perrin",
      name: "Léa Perrin",
      organizationId: "org-anthropic",
      organizationName: "Anthropic",
      relationKind: "current",
      startDate: "2025-09-01",
      endDate: null,
      evidence: null,
      role: "Research Engineer",
      isPrimary: true,
      metAt: "Forum EPFL",
      metOn: "2026-03-12",
      metContext: "stand Anthropic, discussion interprétabilité",
      lastContactAt: "2026-09-02",
      lastInteractionAt: "2026-09-02",
      lastInteractionTitle: "Relance LinkedIn",
    },
    {
      personId: "recruteur-anthropic",
      slug: "recruteur-anthropic",
      name: "Recruteur Anthropic du forum",
      organizationId: "org-anthropic",
      organizationName: "Anthropic",
      relationKind: "current",
      startDate: null,
      endDate: null,
      evidence: null,
      role: null,
      isPrimary: false,
      metAt: null,
      metOn: null,
      metContext: null,
      lastContactAt: null,
      lastInteractionAt: null,
      lastInteractionTitle: null,
    },
  ],
};

/**
 * Fixtures de la page d'administration « Candidater : réussite par plateforme » (sans
 * Supabase seulement) : la forme exacte de ce que rend `apply_platform_stats` (migration 093).
 */
export const MOCK_APPLY_STATS: Record<string, unknown>[] = [
  { channel: "copilot", step: "fill", platform: "greenhouse", outcome: "sent", reason: null, n: 6, prepared: 6 },
  { channel: "copilot", step: "fill", platform: "greenhouse", outcome: "ready", reason: null, n: 2, prepared: 2 },
  { channel: "copilot", step: "fill", platform: "greenhouse", outcome: "blocked", reason: "login_required", n: 1, prepared: 0 },
  { channel: "copilot", step: "fill", platform: "greenhouse", outcome: "abandoned", reason: null, n: 1, prepared: 1 },
  { channel: "copilot", step: "fill", platform: "lever", outcome: "sent", reason: null, n: 2, prepared: 2 },
  { channel: "copilot", step: "fill", platform: "lever", outcome: "blocked", reason: "no_form", n: 1, prepared: 0 },
  { channel: "copilot", step: "fill", platform: "generic", outcome: "ready", reason: null, n: 1, prepared: 1 },
  { channel: "copilot", step: "fill", platform: "linkedin", outcome: "pending", reason: "queued", n: 2, prepared: 0 },
  { channel: "cloud", step: "plan", platform: "greenhouse", outcome: "ready", reason: null, n: 5, prepared: 5 },
  { channel: "cloud", step: "dry_run", platform: "greenhouse", outcome: "ready", reason: null, n: 3, prepared: 3 },
  { channel: "cloud", step: "dry_run", platform: "greenhouse", outcome: "blocked", reason: "captcha", n: 2, prepared: 0 },
  { channel: "cloud", step: "send", platform: "greenhouse", outcome: "blocked", reason: "send_closed", n: 1, prepared: 0 },
];

/* ------------------------------------------------------------------ */
/* Courrier (migrations 155-156) : le journal en démonstration          */
/* ------------------------------------------------------------------ */

const mailRow = (over: Record<string, unknown>) => ({
  channel: "gmail",
  subject: null,
  quote: null,
  application_id: null,
  candidates: [],
  step: null,
  step_day: null,
  step_at: null,
  due_day: null,
  due_at: null,
  duration_min: null,
  platform: null,
  link: null,
  decided_by: null,
  why: null,
  event_id: null,
  application: null,
  found_company: null,
  found_title: null,
  created_application: null,
  ...over,
});

/** Lignes brutes, comme la base les rend (lues par `parseMailRows`). Domaines et adresses fictifs. */
export const MOCK_MAIL_ROWS: Record<string, unknown>[] = [
  mailRow({
    id: "00000000-0000-4000-8000-000000000001",
    received_at: isoDateTime(-1, 9, 12),
    sender_domain: "hackerrank.com",
    subject: "Stripe — Online Assessment",
    reading: "assessment",
    quote: "Please complete the HackerRank assessment within 3 days",
    application_id: "app-op-019",
    candidates: ["app-op-019"],
    step: "oa",
    due_day: isoDate(1),
    duration_min: 90,
    platform: "HackerRank",
    link: "https://www.hackerrank.com/tests/demo",
    fate: "applied",
    decided_by: "kairo",
    application: { opportunity_id: "op-019" },
  }),
  mailRow({
    id: "00000000-0000-4000-8000-000000000002",
    received_at: isoDateTime(0, 8, 40),
    sender_domain: "ellis.eu",
    subject: "Your ELLIS application",
    reading: "rejection",
    quote: "Unfortunately, we are unable to offer you a place this year",
    application_id: "app-op-027",
    candidates: ["app-op-027"],
    step: "rejected",
    fate: "pending",
    why: "sender",
    application: { opportunity_id: "op-027" },
  }),
  mailRow({
    id: "00000000-0000-4000-8000-000000000003",
    received_at: isoDateTime(0, 7, 5),
    sender_domain: "greenhouse-mail.io",
    subject: "Next steps for your application",
    reading: "interview",
    quote: "We would like to schedule a first interview with you",
    candidates: ["app-op-023", "app-op-027"],
    step: "replied",
    fate: "pending",
    why: "ambiguous",
  }),
  mailRow({
    id: "00000000-0000-4000-8000-000000000004",
    received_at: isoDateTime(-3, 18, 0),
    sender_domain: "greenhouse.io",
    subject: "Thank you for applying",
    reading: "other",
    application_id: "app-op-023",
    candidates: ["app-op-023"],
    fate: "noted",
    application: { opportunity_id: "op-023" },
  }),
  // Candidatures trouvées (176) : une créée seule, deux qui attendent la personne.
  mailRow({
    id: "00000000-0000-4000-8000-000000000005",
    received_at: isoDateTime(-4, 10, 2),
    sender_domain: "greenhouse-mail.io",
    subject: "Thank you for applying to Datadog",
    reading: "ack",
    quote: "We have received your application for New Grad Software Engineer",
    application_id: "app-op-013",
    candidates: ["app-op-013"],
    step: "sent",
    fate: "applied",
    decided_by: "kairo",
    found_company: "Datadog",
    found_title: "New Grad Software Engineer",
    created_application: "app-op-013",
    application: { opportunity_id: "op-013" },
  }),
  mailRow({
    id: "00000000-0000-4000-8000-000000000006",
    received_at: isoDateTime(-2, 16, 30),
    sender_domain: "nordlyscapital.com",
    subject: "Your application to Nordlys Capital",
    reading: "ack",
    quote: "Thank you for your application to the Quant Research Intern role",
    step: "sent",
    fate: "pending",
    why: "domain",
    found_company: "Nordlys Capital",
    found_title: "Quant Research Intern",
  }),
  mailRow({
    id: "00000000-0000-4000-8000-000000000007",
    received_at: isoDateTime(-1, 11, 15),
    sender_domain: "ashbyhq.com",
    subject: "Fjell Partners — next steps",
    reading: "interview",
    quote: "We would love to set up a first call with our team",
    step: "phone_screen",
    in_process: true,
    fate: "pending",
    why: "no_title",
    found_company: "Fjell Partners",
  }),
  mailRow({
    id: "00000000-0000-4000-8000-000000000008",
    received_at: isoDateTime(-1, 9, 40),
    sender_domain: "greenhouse-mail.io",
    subject: "Thank you for applying to Datadog",
    reading: "ack",
    quote: "We have received your application for Data Engineer Intern",
    candidates: ["app-op-013"],
    step: "sent",
    fate: "pending",
    why: "other_post",
    found_company: "Datadog",
    found_title: "Data Engineer Intern",
  }),
  // Réessai (200) : un e-mail que Kairo reprend encore seul, un autre qui attend la personne
  // après ses 5 essais, une candidature créée sans intitulé écrit (« à confirmer »).
  mailRow({
    id: "00000000-0000-4000-8000-000000000009",
    received_at: isoDateTime(-1, 15, 5),
    sender_domain: "careers.nordlys.example",
    subject: "Nordlys Capital: Complete Your Technical Assessment",
    reading: "assessment",
    quote: "For the next step of your application, please complete our online technical challenge.",
    candidates: ["app-op-013"],
    step: "oa",
    fate: "pending",
    why: "domain",
    tries: 1,
    next_try_at: isoDateTime(0, 18, 0),
  }),
  mailRow({
    id: "00000000-0000-4000-8000-000000000010",
    received_at: isoDateTime(-6, 10, 20),
    sender_domain: "greenhouse-mail.io",
    subject: "Your application for Quant Intern at Fjell Partners",
    reading: "rejection",
    quote: "We have decided not to move forward with your application",
    candidates: ["app-op-013", "app-op-001"],
    step: "rejected",
    fate: "pending",
    why: "ambiguous",
    tries: 5,
    next_try_at: null,
  }),
  mailRow({
    id: "00000000-0000-4000-8000-000000000011",
    received_at: isoDateTime(-2, 1, 7),
    sender_domain: "hackerrankforwork.com",
    subject: "Your HackerRank Nordlys - EMEA SEP - 2027 Invitation",
    reading: "assessment",
    quote: "Test Invite Email",
    application_id: "app-op-013",
    candidates: ["app-op-013"],
    step: "oa",
    platform: "HackerRank",
    in_process: true,
    fate: "applied",
    decided_by: "kairo",
    found_company: "Nordlys",
    found_title: "EMEA SEP 2027",
    created_application: "app-op-013",
    title_guess: true,
  }),
];

export const MOCK_MAIL_SOURCES: Record<string, unknown>[] = [
  { channel: "gmail", seen_at: isoDateTime(0, 7, 18), cursor_at: isoDateTime(0, 8, 40), error: null },
];

/* ------------------------------------------------------------------ */
/* Historique par entreprise (page Entreprises, 21/10)                 */
/* ------------------------------------------------------------------ */

/** Démo : Amazon et AWS sont la même organisation dans le Réseau (alias explicite). */
export const MOCK_ALIAS_GROUPS: string[][] = [["amazon", "amazon web services aws", "aws"]];
export const MOCK_ORGANIZATION_NAMES: string[][] = [["Amazon", "Amazon Web Services (AWS)", "AWS"]];
/** Démo : le test HackerRank d'Amazon, noté dans Entretiens et rattaché à sa candidature. */
export const MOCK_AMAZON_TEST = {
  id: "7d1f2a10-0000-4000-8000-0000000000a1", applicationId: "app-op-043", company: "Amazon", role: "SDE Intern", title: null,
  kind: "online_test", heldOn: isoDate(-140), platform: "HackerRank", outcome: "rejected",
};
