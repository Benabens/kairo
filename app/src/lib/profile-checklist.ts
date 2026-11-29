/**
 * « Ton profil » sur Aujourd'hui, à la première arrivée après l'accueil : ce qui est renseigné et
 * ce qui a été passé, chaque ligne menant à l'endroit de Réglages où le reprendre (comme le
 * « Profile Strength » de Simplify, sans pourcentage ni jauge). Pur : les faits viennent du store
 * (profil, entreprises cibles) et de trois lectures serveur (CV, Gmail, Claude).
 */
import { MCP_PAGE_URL_FR } from "./mcp/page";
import { HEADLINE_MIN } from "./onboarding";
import type { Profile } from "./types";

export interface ChecklistFacts {
  profile: Profile;
  targets: number;
  /** null : on ne sait pas (lecture échouée) — la ligne n'est pas montrée plutôt que fausse. */
  cv: boolean | null;
  /** null : Gmail n'est pas proposé sur cette instance, ou sa lecture a échoué. */
  gmail: boolean | null;
  claude: boolean | null;
}

export interface ChecklistItem {
  key: "cv" | "parcours" | "cherche" | "quand" | "ou" | "entreprises" | "gmail" | "claude";
  label: string;
  done: boolean;
  href: string;
}

/** L'état de la liste dans ce navigateur (« open » après l'accueil, « hidden » une fois masquée). */
export const CHECKLIST_KEY = "kairo:profil-liste";
/** Le paramètre que la fin de l'accueil pose sur « / » pour ouvrir la liste. */
export const CHECKLIST_PARAM = "bienvenue";

export function checklistItems(f: ChecklistFacts): ChecklistItem[] {
  const p = f.profile;
  const items: (ChecklistItem | null)[] = [
    f.cv === null ? null : { key: "cv", label: "Ton CV", done: f.cv, href: "/reglages#documents" },
    { key: "parcours", label: "Niveau et langues", done: p.studyLevel !== null && p.languages.length > 0, href: "/reglages#ou-travailler" },
    {
      key: "cherche",
      label: "Ce que tu cherches",
      done: p.headline.trim().length >= HEADLINE_MIN || p.keywords.length > 0,
      href: "/reglages#ce-que-tu-cherches",
    },
    { key: "quand", label: "Début et durée", done: p.earliestStart !== null || p.maxFullTimeMonths !== null, href: "/reglages#ou-travailler" },
    {
      key: "ou",
      label: "Où travailler",
      done: p.worldwide || p.locations.length > 0 || p.workCountries.length > 0 || p.visaCountries.length > 0,
      href: "/reglages#ou-travailler",
    },
    { key: "entreprises", label: "Entreprises cibles", done: f.targets > 0, href: "/reglages#set-cibles" },
    f.gmail === null ? null : { key: "gmail", label: "Gmail", done: f.gmail, href: "/reglages#courrier" },
    f.claude === null ? null : { key: "claude", label: "Claude", done: f.claude, href: f.claude ? "/reglages#applications" : MCP_PAGE_URL_FR },
  ];
  return items.filter((i): i is ChecklistItem => i !== null);
}

/** « 5 sur 8 renseignés » : le seul chiffre, et il compte de vraies lignes. */
export function checklistSummary(items: readonly ChecklistItem[]): string {
  const done = items.filter((i) => i.done).length;
  return `${done} sur ${items.length} renseigné${done > 1 ? "s" : ""}`;
}
