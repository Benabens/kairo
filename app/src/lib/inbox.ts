/**
 * Logique de vue de l'Inbox — fonctions pures, sans React ni store.
 *
 * Tri, filtre d'échéance, regroupements et paliers : ce qui structure
 * ~7 000 signaux pour les rendre lisibles sans en perdre un. Le composant
 * (`components/inbox/inbox-feed.tsx`) ne fait que brancher ces fonctions.
 */
import {
  compareByScore,
  HIDDEN_TIERS,
  SCORE_TIERS,
  scoreColorVar,
  TIER_LABELS,
  tierOf,
  type TierId,
} from "./constants";
import { daysSince, daysUntil } from "./format";
import type { Opportunity } from "./types";

/* ------------------------------------------------------------------ */
/* Options (libellés FR des menus)                                    */
/* ------------------------------------------------------------------ */

export type InboxSort = "score" | "due" | "fresh";
export const SORT_OPTIONS: { id: InboxSort; label: string; hint: string }[] = [
  { id: "score", label: "Score", hint: "meilleurs signaux d'abord" },
  { id: "due", label: "Échéance", hint: "échéance connue d'abord, la plus proche en tête" },
  { id: "fresh", label: "Fraîcheur", hint: "dernier scan d'abord" },
];
export function isInboxSort(v: string): v is InboxSort {
  return SORT_OPTIONS.some((o) => o.id === v);
}

export type InboxGroup = "auto" | "company" | "location" | "none";
export const GROUP_OPTIONS: { id: InboxGroup; label: string }[] = [
  { id: "auto", label: "Selon le tri" },
  { id: "company", label: "Entreprise" },
  { id: "location", label: "Lieu" },
  { id: "none", label: "Aucun" },
];
export function isInboxGroup(v: string): v is InboxGroup {
  return GROUP_OPTIONS.some((o) => o.id === v);
}

/* ------------------------------------------------------------------ */
/* Filtre « Score » de la barre (13/10, décision de Ben : « une ligne ») */
/* ------------------------------------------------------------------ */

/** Un seuil (les paliers au-dessus), tout ce qui est noté, ou une corbeille — jamais cumulés. */
export type ScoreFilter = "90" | "80" | "70" | "60" | "all" | "dropped" | "unscored";
export const DEFAULT_SCORE_FILTER: ScoreFilter = "70";
export const SCORE_FILTER_OPTIONS: { id: ScoreFilter; label: string; chip: string }[] = [
  { id: "90", label: "90 et plus", chip: "90+" },
  { id: "80", label: "80 et plus", chip: "80+" },
  { id: "70", label: "70 et plus", chip: "70+" },
  { id: "60", label: "60 et plus", chip: "60+" },
  { id: "all", label: "Toutes les notées", chip: "toutes" },
  { id: "dropped", label: "Écartées par les règles", chip: "écartées" },
  { id: "unscored", label: "Non notées", chip: "non notées" },
];
export function isScoreFilter(v: string): v is ScoreFilter {
  return SCORE_FILTER_OPTIONS.some((o) => o.id === v);
}
/** Paliers lus pour un filtre : un seuil cumule les paliers au-dessus (`SCORE_TIERS` va du haut vers le bas). */
export function tiersOfScoreFilter(f: ScoreFilter): TierId[] {
  if (f === "dropped" || f === "unscored") return [f];
  if (f === "all") return SCORE_TIERS.map((t) => t.id);
  const min = Number(f);
  return SCORE_TIERS.filter((t) => t.min >= min).map((t) => t.id);
}
/** Ce qu'un filtre montrerait, d'après les compteurs par palier de la vue. */
export function countOfScoreFilter(f: ScoreFilter, counts: Record<TierId, number>): number {
  return tiersOfScoreFilter(f).reduce((n, id) => n + (counts[id] ?? 0), 0);
}
/**
 * Choisir un filtre de score, c'est demander à voir ces offres : ses paliers repliés s'ouvrent
 * (audit du 18/10 : « Non notées » montrait un seul groupe replié, aucune ligne). Les autres
 * replis restent ; rien à ouvrir → la même liste.
 */
export function unfoldForScoreFilter(collapsed: readonly string[], f: ScoreFilter): readonly string[] {
  const shown = new Set(tiersOfScoreFilter(f).map((id) => `tier:${id}`));
  return collapsed.some((k) => shown.has(k)) ? collapsed.filter((k) => !shown.has(k)) : collapsed;
}

/**
 * Ce que dit l'Inbox quand aucune ligne n'est à afficher. Un compte dont rien n'est encore noté
 * dans cet espace (`unread`) voit sa première lecture — même sous le filtre 70+ par défaut, qui
 * n'y est pour rien (audit du 18/10) ; seule une corbeille choisie et vide parle des filtres.
 */
export function inboxEmptyState(s: {
  loading: boolean;
  /** La corbeille (écartées, non notées) demandée est en lecture. */
  hiddenLoading: boolean;
  failed: boolean;
  filtersActive: boolean;
  /** Le filtre de score montre une corbeille (écartées ou non notées). */
  wantsHidden: boolean;
  unread: { title: string; body: string } | null;
}): { title: string; body: string; retry: boolean } {
  if (s.loading) return { title: "Chargement…", body: s.hiddenLoading ? "Les signaux écartés et non notés arrivent." : "Les signaux arrivent.", retry: false };
  if (s.failed) return { title: "Signaux non chargés.", body: "La base ne répond pas pour l'instant.", retry: true };
  if (s.unread && !s.wantsHidden) return { title: s.unread.title, body: s.unread.body, retry: false };
  if (s.filtersActive) return { title: "Rien avec ces filtres.", body: "Élargis les filtres pour revoir les signaux mis de côté.", retry: false };
  return { title: "Inbox zéro — l'horizon est dégagé.", body: "Prochain scan automatique demain matin.", retry: false };
}

export type DueFilter = "all" | "known" | "7d" | "30d" | "none";
export const DUE_OPTIONS: { id: DueFilter; label: string }[] = [
  { id: "all", label: "Toutes" },
  { id: "known", label: "Avec échéance connue" },
  { id: "7d", label: "Dans les 7 jours" },
  { id: "30d", label: "Dans les 30 jours" },
  { id: "none", label: "Sans échéance" },
];

/* ------------------------------------------------------------------ */
/* Échéance                                                           */
/* ------------------------------------------------------------------ */

export interface Due {
  /** Jours restants (0 = aujourd'hui ou événement en cours) ; null = inconnue. */
  days: number | null;
  past: boolean;
}

/**
 * Prochaine date utile d'un signal : date limite de CANDIDATURE d'abord ;
 * sinon, pour un événement (Programmes), son début — ou 0 tant qu'il est en
 * cours. Jamais déduite : sans date en base, `days` reste null.
 */
export function dueOf(
  o: Pick<Opportunity, "deadline" | "startsAt" | "endsAt">,
  nowMs: number,
): Due {
  if (o.deadline) {
    const days = daysUntil(o.deadline, nowMs);
    return { days, past: days < 0 };
  }
  if (o.startsAt) {
    const start = daysUntil(o.startsAt, nowMs);
    if (start >= 0) return { days: start, past: false };
    const end = o.endsAt ? daysUntil(o.endsAt, nowMs) : start;
    return end >= 0 ? { days: 0, past: false } : { days: end, past: true };
  }
  return { days: null, past: false };
}

export function matchesDue(
  o: Pick<Opportunity, "deadline" | "startsAt" | "endsAt">,
  filter: DueFilter,
  nowMs: number,
): boolean {
  if (filter === "all") return true;
  const { days, past } = dueOf(o, nowMs);
  switch (filter) {
    case "known":
      return days !== null;
    case "none":
      return days === null;
    case "7d":
      return days !== null && !past && days <= 7;
    case "30d":
      return days !== null && !past && days <= 30;
  }
}

/** 0 = à venir, 1 = inconnue, 2 = dépassée — l'ordre du tri par échéance. */
function dueRank(d: Due): 0 | 1 | 2 {
  if (d.days === null) return 1;
  return d.past ? 2 : 0;
}

/* ------------------------------------------------------------------ */
/* Tri                                                                */
/* ------------------------------------------------------------------ */

type Row = Pick<Opportunity, "score" | "scoreReason" | "scrapedAt" | "id" | "deadline" | "startsAt" | "endsAt">;

/**
 * Comparateur du tri choisi. « Échéance » : les dates connues d'abord (la
 * plus proche en tête), puis les signaux sans date (par score), puis les
 * échéances dépassées (la moins ancienne d'abord) — rien ne disparaît.
 */
export function compareBy(sort: InboxSort, nowMs: number): (a: Row, b: Row) => number {
  if (sort === "score") return compareByScore;
  if (sort === "fresh") {
    return (a, b) =>
      a.scrapedAt !== b.scrapedAt ? (a.scrapedAt < b.scrapedAt ? 1 : -1) : compareByScore(a, b);
  }
  return (a, b) => {
    const da = dueOf(a, nowMs);
    const db = dueOf(b, nowMs);
    const ra = dueRank(da);
    const rb = dueRank(db);
    if (ra !== rb) return ra - rb;
    if (ra === 0 && da.days !== db.days) return da.days! - db.days!;
    if (ra === 2 && da.days !== db.days) return db.days! - da.days!;
    return compareByScore(a, b);
  };
}

/* ------------------------------------------------------------------ */
/* Regroupements                                                      */
/* ------------------------------------------------------------------ */

export interface FeedGroup<T> {
  /** Clé stable (préfixée par le mode : « tier:top », « due:week », « co:… »). */
  key: string;
  label: string;
  /** Précision affichée à côté du libellé (« 80-89 », « échéance ≤ 7 j »). */
  note: string;
  /** Teinte de la pastille (paliers de score), sinon null. */
  colorVar: string | null;
  rows: T[];
}

interface GroupSpec {
  key: string;
  label: string;
  note: string;
  colorVar?: string;
}

const DUE_GROUPS: Record<string, GroupSpec> = {
  week: { key: "due:week", label: "Cette semaine", note: "échéance ≤ 7 j" },
  month: { key: "due:month", label: "Ce mois-ci", note: "échéance ≤ 30 j" },
  later: { key: "due:later", label: "Plus tard", note: "échéance connue" },
  none: { key: "due:none", label: "Sans échéance connue", note: "rolling ou non précisée" },
  past: { key: "due:past", label: "Dépassées", note: "échéance passée" },
};
const DUE_ORDER = ["due:week", "due:month", "due:later", "due:none", "due:past"];

const AGE_GROUPS: Record<string, GroupSpec> = {
  today: { key: "age:today", label: "Aujourd'hui", note: "dernier scan" },
  week: { key: "age:week", label: "Cette semaine", note: "< 7 j" },
  month: { key: "age:month", label: "Ce mois-ci", note: "< 30 j" },
  older: { key: "age:older", label: "Plus ancien", note: "≥ 30 j" },
};
const AGE_ORDER = ["age:today", "age:week", "age:month", "age:older"];

const TIER_ORDER = [...SCORE_TIERS, ...HIDDEN_TIERS].map((t) => `tier:${t.id}`);

function tierKey(id: TierId): string {
  return `tier:${id}`;
}

function tierSpec(score: number | null): GroupSpec {
  const id = tierOf(score);
  const tier = SCORE_TIERS.find((t) => t.id === id);
  const hidden = HIDDEN_TIERS.find((t) => t.id === id);
  return {
    key: tierKey(id),
    label: TIER_LABELS[id],
    note: (tier ?? hidden)?.range ?? "",
    // Pastille à la teinte du palier (couleur = information, comme le badge).
    colorVar: tier ? scoreColorVar(tier.min) : "var(--ink-4)",
  };
}

function dueSpec(o: Row, nowMs: number): GroupSpec {
  const d = dueOf(o, nowMs);
  if (d.days === null) return DUE_GROUPS.none;
  if (d.past) return DUE_GROUPS.past;
  if (d.days <= 7) return DUE_GROUPS.week;
  if (d.days <= 30) return DUE_GROUPS.month;
  return DUE_GROUPS.later;
}

function ageSpec(o: Row, nowMs: number): GroupSpec {
  const days = daysSince(o.scrapedAt, nowMs);
  if (days <= 0) return AGE_GROUPS.today;
  if (days < 7) return AGE_GROUPS.week;
  if (days < 30) return AGE_GROUPS.month;
  return AGE_GROUPS.older;
}

/** Ville seule (« Paris, France » → « Paris »), « Remote » si télétravail. */
export function cityOf(o: Pick<Opportunity, "location" | "remote">): string {
  if (o.remote) return "Remote";
  return o.location.split(",")[0].trim() || "Non précisé";
}

export type GroupMode = "tier" | "due" | "age" | "company" | "location" | "none";

/** Mode de regroupement effectif : « selon le tri » suit le tri courant. */
export function effectiveGroup(group: InboxGroup, sort: InboxSort): GroupMode {
  if (group !== "auto") return group;
  return sort === "score" ? "tier" : sort === "due" ? "due" : "age";
}

const ALL_GROUP: GroupSpec = { key: "all", label: "Tous les signaux", note: "" };

/** Groupe d'une ligne dans un mode donné : clé stable, libellé, précision, teinte. */
export function groupSpecOf(
  o: Row & Pick<Opportunity, "company" | "location" | "remote">,
  mode: GroupMode,
  nowMs: number,
): { key: string; label: string; note: string; colorVar: string | null } {
  const spec = ((): GroupSpec => {
    switch (mode) {
      case "tier":
        return tierSpec(o.score);
      case "due":
        return dueSpec(o, nowMs);
      case "age":
        return ageSpec(o, nowMs);
      case "company":
        return { key: `co:${o.company.toLowerCase()}`, label: o.company, note: "" };
      case "location": {
        const city = cityOf(o);
        return { key: `loc:${city.toLowerCase()}`, label: city, note: "" };
      }
      default:
        return ALL_GROUP;
    }
  })();
  return { key: spec.key, label: spec.label, note: spec.note, colorVar: spec.colorVar ?? null };
}

const FIXED_GROUPS: GroupSpec[] = [
  ...SCORE_TIERS.map((t) => tierSpec(t.min)),
  tierSpec(0), // écartées
  tierSpec(null), // non notées
  ...Object.values(DUE_GROUPS),
  ...Object.values(AGE_GROUPS),
  ALL_GROUP,
];

/**
 * Libellé, précision et teinte d'un groupe à partir de sa seule clé — pour une
 * vue calculée côté serveur, qui ne renvoie que la clé et l'effectif. Entreprises
 * et lieux n'ont pas de libellé fixe : celui de leur première ligne (`fallback`).
 */
export function groupMeta(key: string, fallback: string): { label: string; note: string; colorVar: string | null } {
  const spec = FIXED_GROUPS.find((g) => g.key === key);
  return spec
    ? { label: spec.label, note: spec.note, colorVar: spec.colorVar ?? null }
    : { label: fallback, note: "", colorVar: null };
}

/**
 * Découpe une liste DÉJÀ TRIÉE en groupes. Paliers, horizons et âges ont un
 * ordre fixe ; entreprises et lieux suivent l'ordre d'apparition — donc leur
 * meilleure ligne au sens du tri courant.
 */
export function groupRows<T extends Opportunity>(
  rows: T[],
  group: InboxGroup,
  sort: InboxSort,
  nowMs: number,
): FeedGroup<T>[] {
  return groupRowsByMode(rows, effectiveGroup(group, sort), nowMs);
}

/** `groupRows` quand le mode effectif est déjà connu (vue de l'Inbox calculée côté serveur). */
export function groupRowsByMode<T extends Opportunity>(rows: T[], mode: GroupMode, nowMs: number): FeedGroup<T>[] {
  if (mode === "none") {
    return rows.length ? [{ ...ALL_GROUP, colorVar: null, rows }] : [];
  }
  const groups = new Map<string, FeedGroup<T>>();
  for (const o of rows) {
    const spec = groupSpecOf(o, mode, nowMs);
    let g = groups.get(spec.key);
    if (!g) {
      g = { key: spec.key, label: spec.label, note: spec.note, colorVar: spec.colorVar, rows: [] };
      groups.set(spec.key, g);
    }
    g.rows.push(o);
  }
  const out = Array.from(groups.values());
  const order = mode === "tier" ? TIER_ORDER : mode === "due" ? DUE_ORDER : mode === "age" ? AGE_ORDER : null;
  if (order) out.sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key));
  return out;
}

/** Groupes repliés par défaut : ce qui mérite un compteur, pas la place. */
export const DEFAULT_COLLAPSED = ["tier:weak", "tier:dropped", "tier:unscored", "due:past", "age:older"];

/** Clés repliables persistées (les entreprises et lieux ne le sont pas : trop volatils). */
export function isPersistedGroupKey(key: string): boolean {
  return TIER_ORDER.includes(key) || DUE_ORDER.includes(key) || AGE_ORDER.includes(key);
}

/** Effectif de chaque palier dans une liste. */
export function countByTier(rows: Pick<Opportunity, "score">[]): Record<TierId, number> {
  const counts = Object.fromEntries(
    [...SCORE_TIERS, ...HIDDEN_TIERS].map((t) => [t.id, 0]),
  ) as Record<TierId, number>;
  for (const o of rows) counts[tierOf(o.score)]++;
  return counts;
}
