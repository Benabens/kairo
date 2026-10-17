/**
 * Règles du tableau du Pipeline — pures (ni React, ni store), testées seules :
 * les réglages du compte (limites d'en-cours, colonnes repliées, couloirs), l'état
 * d'une limite, la découpe en couloirs et le rang où une carte déposée arrive.
 *
 * Les réglages vivent dans `pipeline_pref.prefs` (migration 120), un objet JSON par
 * compte. `parsePipelinePrefs` est la seule lecture : tout ce qui n'a pas la bonne
 * forme est écarté, jamais deviné.
 */
import { HIDDEN_TIERS, KANBAN_COLUMNS, SCORE_TIERS, SPACES, tierOf } from "./constants";
import type { ApplicationStatus, Space } from "./types";

export type LaneMode = "none" | "space" | "priority";

/** Le choix proposé dans l'en-tête du Pipeline, dans cet ordre. */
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
  /** Colonnes repliées en étiquette. */
  collapsed: ApplicationStatus[];
  lanes: LaneMode;
  /** Couloirs ouverts ou fermés à la main. Absent : la règle (`FEW_CARDS`). */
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

/** Un couloir de deux cartes ou moins s'ouvre replié (sauf le couloir d'ancrage). */
export const FEW_CARDS = 2;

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

/** La limite d'une colonne : celle de la personne, sinon celle par défaut, sinon aucune. */
export function limitOf(prefs: PipelinePrefs, column: ApplicationStatus): number | null {
  if (column in prefs.limits) return prefs.limits[column] ?? null;
  return DEFAULT_WIP_LIMITS[column] ?? null;
}

/** Pose une limite, ou la retire (`null`) : dans les deux cas le choix est gardé. */
export function withLimit(prefs: PipelinePrefs, column: ApplicationStatus, limit: number | null): PipelinePrefs {
  if (limit !== null && !isLimit(limit)) return prefs;
  return { ...prefs, limits: { ...prefs.limits, [column]: limit } };
}

export function withCollapsed(prefs: PipelinePrefs, column: ApplicationStatus, collapsed: boolean): PipelinePrefs {
  const set = new Set(prefs.collapsed);
  if (collapsed) set.add(column);
  else set.delete(column);
  return { ...prefs, collapsed: COLUMN_IDS.filter((c) => set.has(c)) };
}

export function withLaneOpen(prefs: PipelinePrefs, lane: string, open: boolean): PipelinePrefs {
  return { ...prefs, laneOpen: { ...prefs.laneOpen, [lane]: open } };
}

export type WipState = "none" | "under" | "reached" | "over";

/** Une limite prévient, elle n'empêche rien : atteinte ou dépassée, l'en-tête passe en ambre. */
export function wipState(count: number, limit: number | null): WipState {
  if (limit === null) return "none";
  return count < limit ? "under" : count === limit ? "reached" : "over";
}

export interface Lane<T> {
  /** `all` (pas de couloirs), `space:<espace>` ou `tier:<palier>`. */
  id: string;
  label: string;
  /** Précision du libellé (la tranche de notes d'un palier). */
  hint: string | null;
  cards: T[];
  open: boolean;
}

interface LaneCard {
  space: Space;
  score: number | null;
}


export function laneIdOf(mode: LaneMode, card: LaneCard): string {
  if (mode === "space") return `space:${card.space}`;
  if (mode === "priority") return `tier:${tierOf(card.score)}`;
  return "all";
}

/**
 * Découpe des cartes (déjà dans l'ordre du tableau) en couloirs. Un couloir sans carte
 * n'est pas montré. Ouvert par défaut s'il a plus de `FEW_CARDS` cartes ou s'il est le
 * couloir d'ancrage — l'espace courant, sinon le plus fourni ; par priorité, le premier —
 * pour qu'activer les couloirs ne replie jamais tout le tableau.
 */
export function buildLanes<T extends LaneCard>(
  mode: LaneMode,
  cards: T[],
  current: Space,
  laneOpen: Record<string, boolean> = {},
): Lane<T>[] {
  if (mode === "none") return [{ id: "all", label: "", hint: null, cards, open: true }];
  const lanes = (mode === "space" ? SPACE_LANES : TIER_LANES)
    .map((l) => ({ ...l, cards: cards.filter((c) => laneIdOf(mode, c) === l.id) }))
    .filter((l) => l.cards.length > 0);
  const biggest = lanes.reduce<(typeof lanes)[number] | null>((best, l) => (best && best.cards.length >= l.cards.length ? best : l), null);
  const anchor =
    mode === "space" ? (lanes.find((l) => l.id === `space:${current}`) ?? biggest)?.id : lanes[0]?.id;
  return lanes.map((l) => ({ ...l, open: laneOpen[l.id] ?? (l.cards.length > FEW_CARDS || l.id === anchor) }));
}

/**
 * Rang où une carte arrive dans une cellule (colonne × couloir) : les cartes n'ont pas
 * d'ordre à la main, le tableau les range toujours de la même façon — l'emplacement de
 * dépose s'ouvre donc là, une fois, où que soit le pointeur dans la colonne.
 * `order` : toutes les cartes du tableau, dans son ordre ; `cell` : celles de la cellule.
 */
export function landingIndex(order: readonly string[], cell: readonly string[], id: string): number {
  const rank = order.indexOf(id);
  if (rank < 0) return cell.length;
  const before = new Set(order.slice(0, rank));
  return cell.filter((c) => before.has(c)).length;
}
