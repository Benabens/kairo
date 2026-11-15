/**
 * Libellés FR — miroir de `app/src/lib/constants.ts` (KIND_LABELS, APPLICATION_STATUS_LABELS).
 * Purement présentation (aucune logique de score/classement) : si l'app ajoute un kind ou un
 * statut, le reporter ici.
 */

export const KIND_VALUES = [
  "internship",
  "job",
  "scholarship",
  "hackathon",
  "excellence_program",
  "api_credits",
  "conference",
  "research_program",
  "lab_request",
] as const;
export type KindValue = (typeof KIND_VALUES)[number];

export const KIND_LABELS: Record<KindValue, string> = {
  internship: "Stage",
  job: "Emploi",
  scholarship: "Bourse",
  hackathon: "Hackathon",
  excellence_program: "Programme d'excellence",
  api_credits: "Crédits API",
  conference: "Conférence",
  research_program: "Programme de recherche",
  lab_request: "Demande à un labo",
};

/** Alias FR/EN tolérés en entrée du filtre `type` — normalisés (minuscules, sans accents). */
const KIND_ALIASES: Record<string, KindValue> = {
  stage: "internship",
  stages: "internship",
  internship: "internship",
  emploi: "job",
  job: "job",
  jobs: "job",
  bourse: "scholarship",
  scholarship: "scholarship",
  hackathon: "hackathon",
  "programme d'excellence": "excellence_program",
  programme: "excellence_program",
  excellence_program: "excellence_program",
  "credits api": "api_credits",
  "crédits api": "api_credits",
  api_credits: "api_credits",
  conference: "conference",
  conférence: "conference",
  "programme de recherche": "research_program",
  recherche: "research_program",
  research_program: "research_program",
  "demande a un labo": "lab_request",
  labo: "lab_request",
  lab_request: "lab_request",
};

function fold(s: string): string {
  return s
    .normalize("NFD")
    .replace(/\p{M}+/gu, "")
    .trim()
    .toLowerCase();
}

/** Résout un type d'offre saisi en langage naturel (« stage », « Stage », « internship »…). */
export function resolveKind(input: string): KindValue | null {
  return KIND_ALIASES[fold(input)] ?? null;
}

export const APPLICATION_STATUS_LABELS: Record<string, string> = {
  saved: "Repéré",
  applied: "Candidaté",
  followed_up: "Relancé",
  replied: "Réponse",
  interview: "Entretien",
  offer: "Offre",
  rejected: "Refusé",
  ghosted: "Sans nouvelles",
  ignored: "Ignoré",
};

export type Reponse = "oui" | "non" | "en_attente";

/** « Dernière réponse » résumée en oui/non/en attente — jamais un verdict inventé : juste le statut kanban. */
export function reponseOf(status: string): Reponse {
  if (status === "offer") return "oui";
  if (status === "rejected" || status === "ghosted") return "non";
  return "en_attente";
}

export const ELIGIBILITY_LABELS: Record<string, string> = {
  ok: "Rien ne bloque",
  a_risque: "À risque",
  hors_cible: "Hors cible",
};
