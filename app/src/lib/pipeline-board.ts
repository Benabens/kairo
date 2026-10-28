/**
 * Réglages du Pipeline du compte — purs (ni React, ni store), testés seuls : les limites
 * d'en-cours par étape et l'état d'une limite (elle prévient, elle ne bloque rien).
 *
 * Les réglages vivent dans `pipeline_pref.prefs` (migration 120), un objet JSON par
 * compte. `parsePipelinePrefs` est la seule lecture : tout ce qui n'a pas la bonne
 * forme est écarté, jamais deviné. Les colonnes repliées et les couloirs datent du
 * kanban (remplacé par l'entonnoir le 28/10/2026, `pipeline-funnel.ts`) : leur forme est
 * encore lue et réécrite telle quelle, plus rien ne s'en sert.
 */
import { HIDDEN_TIERS, KANBAN_COLUMNS, SCORE_TIERS, SPACES } from "./constants";
import type { ApplicationStatus } from "./types";

export type LaneMode = "none" | "space" | "priority";

/** Les couloirs du kanban (lus pour garder la forme des réglages). */
export const LANE_MODES: { id: LaneMode; label: string }[] = [
  { id: "none", label: "Aucun" },
  { id: "space", label: "Par espace" },
  { id: "priority", label: "Par priorité" },
];

export interface PipelinePrefs {
  /**
   * Limite d'en-cours par colonne. Clé absente : la valeur par défaut de la colonne
   * (`DEFAULT_WIP_LIMITS`, aucune pour la plupart) ; `null` : aucune, choisi par la personne.
   */
  limits: Partial<Record<ApplicationStatus, number | null>>;
  /** Colonnes repliées en étiquette (kanban, gardé tel quel). */
  collapsed: ApplicationStatus[];
  lanes: LaneMode;
  /** Couloirs ouverts ou fermés à la main (kanban, gardé tel quel). */
  laneOpen: Record<string, boolean>;
}

export const DEFAULT_PIPELINE_PREFS: PipelinePrefs = { limits: {}, collapsed: [], lanes: "none", laneOpen: {} };

/**
 * Limites posées d'office : seulement là où c'est la personne qui fait avancer la carte
 * (répondre, préparer un entretien). Wishlist, Candidaté et Offre n'en ont pas tant
 * qu'elle n'en pose pas.
 */
export const DEFAULT_WIP_LIMITS: Partial<Record<ApplicationStatus, number>> = { replied: 5, interview: 4 };
export const WIP_LIMIT_MAX = 99;

const COLUMN_IDS: ApplicationStatus[] = KANBAN_COLUMNS.map((c) => c.status);

export function isColumn(value: unknown): value is ApplicationStatus {
  return typeof value === "string" && (COLUMN_IDS as string[]).includes(value);
}

/** Les couloirs qui existent : un par espace, un par palier de note. */
const SPACE_LANES = SPACES.map((s) => ({ id: `space:${s.id}`, label: s.label, hint: null as string | null }));
const TIER_LANES = [...SCORE_TIERS, ...HIDDEN_TIERS].map((t) => ({ id: `tier:${t.id}`, label: t.label, hint: t.range as string | null }));
const LANE_IDS = new Set([...SPACE_LANES, ...TIER_LANES].map((l) => l.id));

function isLimit(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= WIP_LIMIT_MAX;
}

export function parsePipelinePrefs(raw: unknown): PipelinePrefs {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return DEFAULT_PIPELINE_PREFS;
  const r = raw as Record<string, unknown>;
  const limits: PipelinePrefs["limits"] = {};
  if (typeof r.limits === "object" && r.limits !== null && !Array.isArray(r.limits)) {
    for (const [column, limit] of Object.entries(r.limits)) {
      if (isColumn(column) && (limit === null || isLimit(limit))) limits[column] = limit;
    }
  }
  const collapsed = Array.isArray(r.collapsed) ? COLUMN_IDS.filter((c) => (r.collapsed as unknown[]).includes(c)) : [];
  const lanes = LANE_MODES.some((m) => m.id === r.lanes) ? (r.lanes as LaneMode) : "none";
  const laneOpen: Record<string, boolean> = {};
  if (typeof r.laneOpen === "object" && r.laneOpen !== null && !Array.isArray(r.laneOpen)) {
    for (const [lane, open] of Object.entries(r.laneOpen)) {
      if (LANE_IDS.has(lane) && typeof open === "boolean") laneOpen[lane] = open;
    }
  }
  return { limits, collapsed, lanes, laneOpen };
}

/** La limite d'une étape : celle de la personne, sinon celle par défaut, sinon aucune. */
export function limitOf(prefs: PipelinePrefs, column: ApplicationStatus): number | null {
  if (column in prefs.limits) return prefs.limits[column] ?? null;
  return DEFAULT_WIP_LIMITS[column] ?? null;
}

/** Pose une limite, ou la retire (`null`) : dans les deux cas le choix est gardé. */
export function withLimit(prefs: PipelinePrefs, column: ApplicationStatus, limit: number | null): PipelinePrefs {
  if (limit !== null && !isLimit(limit)) return prefs;
  return { ...prefs, limits: { ...prefs.limits, [column]: limit } };
}

export type WipState = "none" | "under" | "reached" | "over";

/** Une limite prévient, elle n'empêche rien : atteinte ou dépassée, le compte de l'étape passe en ambre. */
export function wipState(count: number, limit: number | null): WipState {
  if (limit === null) return "none";
  return count < limit ? "under" : count === limit ? "reached" : "over";
}
