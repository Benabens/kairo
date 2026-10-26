/**
 * Leviers connus, à ajouter en un clic (page Leviers) — liste CURÉE à la main, la même pour tous
 * les comptes. Une ligne = un levier réel, sa page officielle, et ce que cette page en dit
 * (relue le jour noté dans `checked`). AUCUNE date : un round, une inscription, une finale
 * changent chaque année ; la personne les note elle-même dans son levier, d'après la page.
 *
 * Ajouter une ligne : une clé stable (minuscules, chiffres, tirets : elle va en base, une fois
 * par compte), le nom, le type, l'adresse https de la page officielle, une phrase tirée de cette
 * page, le jour où elle a été lue. Écartée le 26/10/2026 : Codeforces (page officielle illisible
 * par le relecteur, rien n'est affirmé sans l'avoir lue).
 */
import type { LevierDraft, LevierKind } from "./levier";

export interface LevierSuggestion {
  key: string;
  title: string;
  kind: LevierKind;
  url: string;
  /** Ce que dit la page officielle, en une phrase. */
  about: string;
  /** Le jour où la page a été relue (AAAA-MM-JJ). */
  checked: string;
}

export const LEVIER_SUGGESTIONS: readonly LevierSuggestion[] = [
  {
    key: "imc-prosperity",
    title: "IMC Prosperity",
    kind: "competition",
    url: "https://prosperity.imc.com/",
    about: "Simulation de trading en équipe organisée par IMC : stratégies algorithmiques et manuelles, en plusieurs rounds. Pensée pour les étudiants, ouverte à tous.",
    checked: "2026-10-26",
  },
  {
    key: "jane-street-puzzles",
    title: "Puzzles de Jane Street",
    kind: "competition",
    url: "https://www.janestreet.com/puzzles/",
    about: "Un puzzle de logique ou de nombres publié tous les un ou deux mois ; on soumet sa solution sur la page.",
    checked: "2026-10-26",
  },
  {
    key: "kaggle",
    title: "Compétitions Kaggle",
    kind: "competition",
    url: "https://www.kaggle.com/competitions",
    about: "Les compétitions et hackathons d'IA de Kaggle.",
    checked: "2026-10-26",
  },
  {
    key: "icpc",
    title: "ICPC",
    kind: "competition",
    url: "https://icpc.global/",
    about: "Le concours international de programmation entre universités (International Collegiate Programming Contest).",
    checked: "2026-10-26",
  },
  {
    key: "project-euler",
    title: "Project Euler",
    kind: "test_prep",
    url: "https://projecteuler.net/",
    about: "Une suite de problèmes de mathématiques et de programmation, où l'intuition mathématique ne suffit pas.",
    checked: "2026-10-26",
  },
  {
    key: "zetamac",
    title: "Zetamac (calcul mental)",
    kind: "test_prep",
    url: "https://arithmetic.zetamac.com/",
    about: "Deux minutes pour résoudre le plus d'opérations possible : calcul mental chronométré, plages et durée réglables.",
    checked: "2026-10-26",
  },
  {
    key: "figgie",
    title: "Figgie",
    kind: "test_prep",
    url: "https://www.figgie.com/",
    about: "Le jeu rapide de Jane Street qui simule des marchés et du trading.",
    checked: "2026-10-26",
  },
];

/** Le levier d'une suggestion : son nom, sa page officielle, pas commencé, sans échéance. */
export function draftFromSuggestion(s: LevierSuggestion): LevierDraft {
  return {
    kind: s.kind,
    title: s.title,
    status: "todo",
    nextDay: null,
    nextWhat: null,
    opportunityId: null,
    interviewId: null,
    link: s.url,
    note: null,
    forCompanies: [],
    forApplications: [],
    suggestion: s.key,
  };
}

/** Les suggestions pas encore ajoutées par le compte (une suggestion ajoutée ne revient pas). */
export function openSuggestions(added: readonly { suggestion: string | null }[]): LevierSuggestion[] {
  const taken = new Set(added.map((l) => l.suggestion).filter(Boolean));
  return LEVIER_SUGGESTIONS.filter((s) => !taken.has(s.key));
}
