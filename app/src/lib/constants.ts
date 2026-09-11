/**
 * Métadonnées de présentation (labels FR, ordres, regroupements).
 * Pas de logique de données ici — juste la nomenclature partagée par l'UI.
 */
import type { ApplicationStatus, Kind, Opportunity, Space } from "./types";

/* ------------------------------------------------------------------ */
/* Espaces                                                            */
/* ------------------------------------------------------------------ */

export interface SpaceMeta {
  id: Space;
  label: string;
  /** Kinds regroupés dans cet espace. */
  kinds: Kind[];
}

/** Ordre d'affichage du switch d'espace. `stages` = priorité n°1 (UX.md). */
export const SPACES: SpaceMeta[] = [
  { id: "stages", label: "Stages", kinds: ["internship"] },
  { id: "jobs", label: "Jobs", kinds: ["job"] },
  {
    id: "programmes",
    label: "Programmes",
    kinds: [
      "scholarship",
      "excellence_program",
      "hackathon",
      "conference",
      "api_credits",
    ],
  },
];

export const SPACE_IDS: Space[] = SPACES.map((s) => s.id);
export const DEFAULT_SPACE: Space = "stages";

export function isSpace(value: string): value is Space {
  return (SPACE_IDS as string[]).includes(value);
}

/** kind -> espace parent. */
export const KIND_TO_SPACE: Record<Kind, Space> = SPACES.reduce(
  (acc, space) => {
    for (const kind of space.kinds) acc[kind] = space.id;
    return acc;
  },
  {} as Record<Kind, Space>,
);

export const KIND_LABELS: Record<Kind, string> = {
  internship: "Stage",
  job: "Emploi",
  scholarship: "Bourse",
  hackathon: "Hackathon",
  excellence_program: "Programme d'excellence",
  api_credits: "Crédits API",
  conference: "Conférence",
};

/* ------------------------------------------------------------------ */
/* Pages                                                              */
/* ------------------------------------------------------------------ */

export interface PageMeta {
  slug: string;
  label: string;
}

/** Pages internes à un espace (le détail est un panneau, pas dans la nav). */
export const PAGES: PageMeta[] = [
  { slug: "inbox", label: "Inbox" },
  { slug: "suivi", label: "Suivi" },
  { slug: "reglages", label: "Réglages" },
];

/* ------------------------------------------------------------------ */
/* Kanban / statuts                                                   */
/* ------------------------------------------------------------------ */

export const APPLICATION_STATUS_LABELS: Record<ApplicationStatus, string> = {
  saved: "Wishlist",
  applied: "Candidaté",
  followed_up: "Relancé",
  replied: "Réponse",
  interview: "Entretien",
  offer: "Offre",
  rejected: "Refusé",
  ghosted: "Ghosté",
  ignored: "Ignoré",
};

/**
 * Colonnes du kanban (5, cf. maquette validée). `followed_up` n'est pas une
 * colonne : une relance reste visuellement dans "Candidaté" (tag "Relancé"
 * sur la carte), déplacer la carte change le statut vers celui de la colonne.
 */
export interface KanbanColumn {
  /** Statut appliqué quand on dépose une carte dans la colonne. */
  status: ApplicationStatus;
  label: string;
  /** Statuts regroupés visuellement dans cette colonne. */
  statuses: ApplicationStatus[];
  /** Variable CSS de la teinte (dot de colonne, barre de carte). */
  colorVar: string;
}

export const KANBAN_COLUMNS: KanbanColumn[] = [
  {
    status: "saved",
    label: "Wishlist",
    statuses: ["saved"],
    colorVar: "var(--st-wishlist)",
  },
  {
    status: "applied",
    label: "Candidaté",
    statuses: ["applied", "followed_up"],
    colorVar: "var(--st-applied)",
  },
  {
    status: "replied",
    label: "Réponse",
    statuses: ["replied"],
    colorVar: "var(--st-response)",
  },
  {
    status: "interview",
    label: "Entretien",
    statuses: ["interview"],
    colorVar: "var(--st-interview)",
  },
  {
    status: "offer",
    label: "Offre",
    statuses: ["offer"],
    colorVar: "var(--st-offer)",
  },
];

/** Colonnes visibles du kanban, dans l'ordre (statuts regroupés inclus). */
export const KANBAN_ACTIVE_STATUSES: ApplicationStatus[] =
  KANBAN_COLUMNS.flatMap((c) => c.statuses);

/** Statuts "archivés" — repliés en bas du kanban (UX.md §2). */
export const KANBAN_ARCHIVED_STATUSES: ApplicationStatus[] = [
  "rejected",
  "ghosted",
  "ignored",
];

/* ------------------------------------------------------------------ */
/* Score (couleur = information, UX.md)                               */
/* ------------------------------------------------------------------ */

export type ScoreBucket = "low" | "mid" | "high" | "top";

/** Palier de score pour la couleur du badge. Affinage visuel plus tard. */
export function scoreBucket(score: number | null): ScoreBucket {
  if (score !== null && score >= 90) return "top";
  if (score !== null && score >= 75) return "high";
  if (score !== null && score >= 55) return "mid";
  return "low";
}

/** Variable CSS de la teinte d'un palier de score (noms tokens Kairo V3). */
export function scoreColorVar(score: number | null): string {
  if (score !== null && score >= 90) return "var(--score-hi)";
  if (score !== null && score >= 75) return "var(--score-mid)";
  if (score !== null && score >= 55) return "var(--score-low)";
  return "var(--score-min)";
}

/**
 * Tri de référence des listes d'opportunités : score décroissant, les non
 * scorées (null) EN DERNIER — jamais en tête d'inbox —, à score égal la plus
 * fraîchement scrapée d'abord, id en départage stable.
 */
export function compareByScore(
  a: Pick<Opportunity, "score" | "scrapedAt" | "id">,
  b: Pick<Opportunity, "score" | "scrapedAt" | "id">,
): number {
  if (a.score !== b.score) {
    if (a.score === null) return 1;
    if (b.score === null) return -1;
    return b.score - a.score;
  }
  if (a.scrapedAt !== b.scrapedAt) return a.scrapedAt < b.scrapedAt ? 1 : -1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/**
 * Une offre « pertinente » a un score strictement positif : ni écartée par les
 * règles (0), ni en attente de scoring (null). C'est la vue par défaut de
 * l'Inbox ; les compteurs (badge de la sidebar, Aujourd'hui) s'y alignent.
 */
export function isRelevant(score: number | null): boolean {
  return score !== null && score > 0;
}

/** Libellés courts des kinds pour les tags denses (cartes, feed). */
export const KIND_TAG_LABELS: Record<Kind, string> = {
  internship: "Stage",
  job: "Emploi",
  scholarship: "Bourse",
  hackathon: "Hackathon",
  excellence_program: "Programme",
  api_credits: "Crédits API",
  conference: "Conf",
};

/** Libellés lisibles des sources de scraping. */
export function sourceLabel(source: string): string {
  const KNOWN: Record<string, string> = {
    linkedin: "LinkedIn",
    indeed: "Indeed",
    glassdoor: "Glassdoor",
    welcometothejungle: "Welcome to the Jungle",
    "confs.tech": "confs.tech",
  };
  if (KNOWN[source]) return KNOWN[source];
  if (source.startsWith("ats:")) {
    // 'ats:<fournisseur>:<slug société>' — la société est déjà affichée à
    // côté : on nomme le fournisseur d'ATS, ce qui regroupe aussi le filtre
    // Source (« Greenhouse » plutôt que 40 entrées « ats:greenhouse:… »).
    const provider = source.split(":")[1] ?? "";
    const ATS: Record<string, string> = {
      greenhouse: "Greenhouse",
      ashby: "Ashby",
      lever: "Lever",
      smartrecruiters: "SmartRecruiters",
      workday: "Workday",
    };
    return ATS[provider] ?? (provider ? provider[0].toUpperCase() + provider.slice(1) : source);
  }
  if (source.startsWith("custom:")) {
    const rest = source.slice("custom:".length);
    const CUSTOM: Record<string, string> = {
      manual: "Ajout manuel",
      mlh: "MLH",
      devpost: "Devpost",
      watcher: "Page watcher",
      ellis: "ELLIS",
      campusfrance: "Campus France",
    };
    return CUSTOM[rest] ?? rest;
  }
  return source;
}
