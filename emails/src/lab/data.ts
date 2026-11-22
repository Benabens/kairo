/**
 * Données du labo : de VRAIES offres du compte de Ben, lues le 22/11/2026 par le MCP Kairo
 * (`meilleures_offres` et `echeances`). Ce n'est pas un vrai envoi du jour : les aperçus le disent.
 * Le code de connexion, lui, est un code d'exemple.
 */
export const APP = "https://app.kairocareer.app";

export interface LabOffer {
  id: string; // sert au lien vers la fiche, jamais affiché
  title: string;
  company: string;
  location: string;
  type: string;
  score: number;
  reason: string; // raison brute, telle qu'en base : sert à en tirer les faits, jamais affichée
  url: string;
  deadline: string | null; // AAAA-MM-JJ
}

export const TODAY = "2026-11-22";
export const THRESHOLD = 70;

export const OFFERS: LabOffer[] = [
  {
    id: "f8eaf758-8f39-4353-9995-76ea599ad09a",
    title: "Software Engineering Intern ( Summer 2027)",
    company: "Nutanix",
    location: "Cambridge, ENG, GB",
    type: "Stage",
    score: 79,
    reason:
      "éligibilité à vérifier · Royaume-Uni : visa à obtenir · intérêt 88 — Stage Software Engineering d'été 2027 de 3 mois chez Nutanix à Cambridge (UK), rémunéré et accessible au bachelor.",
    url: "https://uk.indeed.com/viewjob?jk=f2f4d5824c1dbbc3",
    deadline: "2026-11-23",
  },
  {
    id: "be6cc0b6-a0de-47f6-aa4d-630761f9db13",
    title: "GPU Compiler Intern",
    company: "NVIDIA",
    location: "Switzerland, Zurich",
    type: "Stage",
    score: 95,
    reason:
      "Suisse : sans visa — Stage compilateur GPU chez NVIDIA à Zurich, firme prioritaire et domaine ML/systèmes très pertinent. (aussi sur LinkedIn)",
    url: "https://nvidia.wd5.myworkdayjobs.com/NVIDIAExternalCareerSite/job/Switzerland-Zurich/GPU-Compiler-Intern_JR2029779",
    deadline: null,
  },
  {
    id: "20f1d2a7-8179-40cd-89ff-1eb09f163d67",
    title: "Software Engineer Intern - Python, Summer 2027",
    company: "Akuna Capital",
    location: "Chicago, IL",
    type: "Stage",
    score: 95,
    reason:
      "États-Unis : visa à obtenir — Stage Python été 2027 chez un trader quantitatif de premier plan, parfaitement aligné avec quant trading et software.",
    url: "https://www.akunacapital.com/careers/job/8018853/?gh_jid=8018853",
    deadline: null,
  },
  {
    id: "087b19ca-2ab9-489e-a31e-f8c67ad9d4c9",
    title: "Software Engineering INTERN",
    company: "Microsoft",
    location: "Germany, Baden-Württemberg, Stuttgart",
    type: "Stage",
    score: 92,
    reason:
      "Allemagne : sans visa — Stage software engineering chez Microsoft, firme prioritaire et accessible à un étudiant de bachelor.",
    url: "https://apply.careers.microsoft.com/careers/job/1970393557076037",
    deadline: null,
  },
  {
    id: "c5aace7d-3dcb-4c09-8924-45a9e3d88d4c",
    title: "Software Engineering Intern, File Previewing & Editing (Quick Look and Preview)",
    company: "Apple",
    location: "Paris, France",
    type: "Stage",
    score: 92,
    reason:
      "France : sans visa — Stage en ingénierie logicielle chez Apple (Paris) sur les expériences de prévisualisation de fichiers : firme prioritaire, stage ouvert aux étudiants.",
    url: "https://jobs.apple.com/en-us/details/200695428/software-engineering-intern-file-previewing-editing-quick-look-and-preview",
    deadline: null,
  },
];

/** Code d'exemple (le vrai e-mail porte `{{ .Token }}` de Supabase). */
export const SAMPLE_CODE = "418207";
