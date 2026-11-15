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
      "research_program",
      "lab_request",
    ],
  },
];

export const SPACE_IDS: Space[] = SPACES.map((s) => s.id);
export const DEFAULT_SPACE: Space = "stages";

/**
 * Espace choisi : gardé dans localStorage ET dans un cookie du même nom, pour
 * que le serveur rende tout de suite les lignes du bon espace (pas de saut).
 */
export const SPACE_STORAGE_KEY = "kairo-space";

export function isSpace(value: string): value is Space {
  return (SPACE_IDS as string[]).includes(value);
}

/** kind -> espace parent. */
/** Le nom d'un espace (« Stages », « Jobs », « Programmes »). */
export const SPACE_LABELS = Object.fromEntries(SPACES.map((s) => [s.id, s.label])) as Record<Space, string>;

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
  research_program: "Programme de recherche",
  lab_request: "Demande à un labo",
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
  ghosted: "Sans nouvelles",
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

/* ------------------------------------------------------------------ */
/* Score provisoire (repli heuristique du scraper)                     */
/* ------------------------------------------------------------------ */

/**
 * Préfixe posé par le scraper (`scoring/llm.py`, `HEURISTIC_PREFIX`) sur la
 * raison d'un score de REPLI : calculé sur le titre et la société quand le
 * LLM était indisponible, jamais sur l'annonce. L'UI le dit partout (badge
 * pointillé, fiche) et ne le laisse pas passer devant une vraie évaluation à
 * score égal. Le rattrapage (`rescore.py`) le remplace par une vraie note.
 */
export const HEURISTIC_PREFIX = "[heuristique]";

/** Score présent mais provisoire : repli heuristique en attente du LLM. */
export function isProvisionalScore(o: Pick<Opportunity, "score" | "scoreReason">): boolean {
  return o.score !== null && o.scoreReason.startsWith(HEURISTIC_PREFIX);
}

/** Raison lisible : sans le marqueur technique (le badge « provisoire » le porte). */
export function scoreReasonText(reason: string): string {
  const clean = reason.startsWith(HEURISTIC_PREFIX) ? reason.slice(HEURISTIC_PREFIX.length).trim() : reason;
  // Anciennes notes anglaises restent en base jusqu'à leur prochaine lecture. Ne pas les
  // exposer telles quelles : l'information fiable est la note, la raison sera régénérée.
  const englishWords = clean.match(/\b(?:strong|good|excellent|relevant|fit|role|skills?|candidate|internship|requires?|matches?|degree|seeking)\b/gi) ?? [];
  return englishWords.length >= 2 ? "Raison détaillée en cours de mise à jour en français." : clean;
}

/**
 * Tri de référence des listes d'opportunités : score décroissant, les non
 * scorées (null) EN DERNIER — jamais en tête d'inbox —, à score égal la vraie
 * évaluation LLM AVANT un score provisoire (repli heuristique), puis la plus
 * fraîchement scrapée d'abord, id en départage stable.
 */
export function compareByScore(
  a: Pick<Opportunity, "score" | "scoreReason" | "scrapedAt" | "id">,
  b: Pick<Opportunity, "score" | "scoreReason" | "scrapedAt" | "id">,
): number {
  if (a.score !== b.score) {
    if (a.score === null) return 1;
    if (b.score === null) return -1;
    return b.score - a.score;
  }
  const pa = isProvisionalScore(a);
  const pb = isProvisionalScore(b);
  if (pa !== pb) return pa ? 1 : -1;
  if (a.scrapedAt !== b.scrapedAt) return a.scrapedAt < b.scrapedAt ? 1 : -1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/* ------------------------------------------------------------------ */
/* Paliers de score (structure de l'Inbox)                            */
/* ------------------------------------------------------------------ */

/**
 * Paliers lisibles de l'Inbox, avec compteurs : la distribution réelle est
 * très étalée (~4 % à 90+, la moitié entre 70 et 89), et une liste à plat
 * masquait cette structure. Les bornes sont celles que Ben lit naturellement
 * (dizaines), distinctes des seuils de couleur du badge (`scoreColorVar`).
 */
export interface ScoreTier {
  id: TierId;
  label: string;
  /** Intervalle affiché (« 80-89 »). */
  range: string;
  min: number;
  max: number;
}

export type TierId = "top" | "great" | "good" | "fair" | "weak" | "dropped" | "unscored";

export const SCORE_TIERS: ScoreTier[] = [
  { id: "top", label: "Excellent", range: "90+", min: 90, max: 100 },
  { id: "great", label: "Très bon", range: "80-89", min: 80, max: 89 },
  { id: "good", label: "Bon", range: "70-79", min: 70, max: 79 },
  { id: "fair", label: "Moyen", range: "60-69", min: 60, max: 69 },
  { id: "weak", label: "Faible", range: "1-59", min: 1, max: 59 },
];

/**
 * Paliers hors « pertinents » : écartées par les règles (0) et pas encore
 * scorées (null). Hors du snapshot initial, chargées à la demande.
 */
export const HIDDEN_TIERS: { id: TierId; label: string; range: string }[] = [
  { id: "dropped", label: "Écartées par les règles", range: "0" },
  { id: "unscored", label: "Non notées", range: "—" },
];

export const TIER_LABELS: Record<TierId, string> = Object.fromEntries(
  [...SCORE_TIERS, ...HIDDEN_TIERS].map((t) => [t.id, t.label]),
) as Record<TierId, string>;

export function tierOf(score: number | null): TierId {
  if (score === null) return "unscored";
  if (score <= 0) return "dropped";
  return SCORE_TIERS.find((t) => score >= t.min)?.id ?? "weak";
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
  research_program: "Recherche",
  lab_request: "Labo",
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
      eightfold: "Eightfold",
      oracle: "Oracle Recruiting",
      janestreet: "Jane Street",
      jibe: "iCIMS",
      avature: "Avature",
      talnet: "tal.net",
      amazon: "Amazon",
      deshaw: "D. E. Shaw",
      gresearch: "G-Research",
      socgen: "Société Générale",
      google: "Google Careers",
      apple: "Apple",
      talentsoft: "Talentsoft",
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
      research: "Page officielle",
    };
    return CUSTOM[rest] ?? rest;
  }
  return source;
}
