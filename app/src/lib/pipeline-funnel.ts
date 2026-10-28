/**
 * Le Pipeline en entonnoir (choix de Ben du 28/10/2026, labo « suivi », option C) — module PUR.
 *
 * Le kanban disait « mille cartes dans une colonne » (Candidaté 55 : 18 écrans de cartes). Six
 * tuiles d'étape — les cinq colonnes du kanban et « Refusés et sans nouvelles » — puis, dessous, la
 * liste de l'étape choisie : les lignes du tableau d'Entreprises (`company-book.ts`, mêmes règles,
 * même vocabulaire) de l'espace courant dont la candidature est à cette étape. La page Entreprises
 * reste la vue de toute une vie de candidatures ; le Pipeline y mène par l'historique de chaque
 * entreprise. Aucune règle propre ici sur la note, les délais ou les issues.
 */
import { filterBook, type BookGroup } from "./company-book";
import { KANBAN_ARCHIVED_STATUSES, KANBAN_COLUMNS } from "./constants";
import type { Urgency } from "./timeline";
import type { ApplicationStatus, Space } from "./types";

/** Une étape : une colonne du kanban (son statut), ou les candidatures closes. */
export type FunnelStepId = ApplicationStatus | "closed";

export interface FunnelStep {
  id: FunnelStepId;
  label: string;
  colorVar: string;
  statuses: ApplicationStatus[];
}

export const CLOSED_LABEL = "Refusés et sans nouvelles";

/** Les six étapes, dans l'ordre de l'entonnoir. */
export const FUNNEL_STEPS: readonly FunnelStep[] = [
  ...KANBAN_COLUMNS.map((c) => ({ id: c.status, label: c.label, colorVar: c.colorVar, statuses: c.statuses })),
  { id: "closed", label: CLOSED_LABEL, colorVar: "var(--st-archived)", statuses: KANBAN_ARCHIVED_STATUSES },
];

/** L'étape montrée quand l'adresse n'en demande aucune : les candidatures envoyées. */
export const DEFAULT_STEP: FunnelStepId = "applied";

/** L'étape d'un statut (« Relancé » est dans Candidaté, « Ignorée » dans les closes). */
export function stepOf(status: ApplicationStatus): FunnelStep | undefined {
  return FUNNEL_STEPS.find((s) => s.statuses.includes(status));
}

/** `?col=` : une étape connue, sinon rien (l'adresse vient d'un lien, elle n'est jamais crue). */
export function parseStep(value: unknown): FunnelStepId | null {
  return FUNNEL_STEPS.find((s) => s.id === value)?.id ?? null;
}

/** Une étape où la candidature est en cours (pas close) : elle a une limite d'en-cours, on y ajoute. */
export function isOpenStep(id: FunnelStepId): id is ApplicationStatus {
  return id !== "closed";
}

/** Les étapes en cours voisines, pour [ et ] au clavier (jamais vers les closes). */
export function neighbourStep(id: FunnelStepId, delta: -1 | 1): ApplicationStatus | null {
  if (!isOpenStep(id)) return null;
  const open = FUNNEL_STEPS.filter((s) => isOpenStep(s.id));
  const next = open[open.findIndex((s) => s.id === id) + delta];
  return next && isOpenStep(next.id) ? next.id : null;
}

/** Combien de candidatures à chaque étape. */
export function funnelCounts(statuses: readonly ApplicationStatus[]): Record<FunnelStepId, number> {
  const counts = Object.fromEntries(FUNNEL_STEPS.map((s) => [s.id, 0])) as Record<FunnelStepId, number>;
  for (const status of statuses) {
    const step = stepOf(status);
    if (step) counts[step.id] += 1;
  }
  return counts;
}

/** Les étapes où il se passe quelque chose avec l'employeur : ce que compte la barre latérale. */
export const MOVING_STEPS: readonly ApplicationStatus[] = ["replied", "interview", "offer"];

/** Combien de candidatures en cours (Réponse, Entretien, Offre) — pas le tas des envoyées. */
export function inProgressCount(statuses: readonly ApplicationStatus[]): number {
  return statuses.filter((s) => MOVING_STEPS.includes(s)).length;
}

/** Ce qu'une tuile sait d'une candidature de son étape : l'urgence de sa prochaine action. */
export interface TileItem {
  urgency: Urgency | null;
}

export interface TileNote {
  text: string;
  /** La couleur dit l'urgence, et le texte la dit aussi. */
  tone: "danger" | "warn" | "";
}

const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;

/** La ligne sous le compte d'une tuile : ce que l'étape demande, en retard d'abord. */
export function tileNote(id: FunnelStepId, items: readonly TileItem[]): TileNote {
  if (id === "closed") return { text: items.length ? "gardés pour l'historique" : "aucun pour l'instant", tone: "" };
  if (items.length === 0) return { text: id === "saved" ? "rien à envoyer" : "aucune pour l'instant", tone: "" };
  const late = items.filter((i) => i.urgency === "overdue").length;
  const today = items.filter((i) => i.urgency === "today").length;
  if (id === "saved") {
    return late + today > 0 ? { text: `${plural(late + today, "dossier", "dossiers")} à finir`, tone: late ? "danger" : "warn" } : { text: "à envoyer", tone: "" };
  }
  if (late > 0) return { text: id === "applied" ? plural(late, "relance en retard", "relances en retard") : `${plural(late, "action", "actions")} en retard`, tone: "danger" };
  if (today > 0) return { text: `${plural(today, "action", "actions")} pour aujourd'hui`, tone: "warn" };
  const rest: Record<ApplicationStatus, string> = {
    saved: "à envoyer", applied: "en attente de réponse", followed_up: "en attente de réponse", replied: "à traiter",
    interview: "à préparer", offer: "à décider", rejected: "", ghosted: "", ignored: "",
  };
  return { text: rest[id], tone: "" };
}

export interface StepQuery {
  space: Space;
  step: FunnelStepId;
  /** Le champ « Filtrer » : non vide, il cherche dans TOUTES les étapes de l'espace. */
  query: string;
  /** Le statut actuel de la candidature d'une offre (le store) ; inconnu : la ligne n'est pas du Pipeline. */
  statusOf: (opportunityId: string) => ApplicationStatus | undefined;
}

/**
 * La liste sous l'entonnoir : les lignes de candidature (pas les entretiens notés sans candidature,
 * qui vivent dans Entreprises) de l'espace, à l'étape choisie — ou, avec un filtre, à toutes les
 * étapes. Chaque entreprise garde sa synthèse (combien, dernière issue, repostuler) : c'est son
 * historique, pas celui de l'étape.
 */
export function stepBook(book: readonly BookGroup[], q: StepQuery): BookGroup[] {
  const searching = q.query.trim() !== "";
  const inSpace = book.flatMap((g) => {
    const rows = g.rows.filter((r) => {
      if (r.from !== "application" || r.space !== q.space) return false;
      const status = r.opportunityId ? q.statusOf(r.opportunityId) : undefined;
      if (!status) return false;
      return searching ? Boolean(stepOf(status)) : stepOf(status)?.id === q.step;
    });
    return rows.length ? [{ ...g, rows }] : [];
  });
  return searching ? filterBook(inSpace, q.query) : inSpace;
}
