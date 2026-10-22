/**
 * La page Entreprises (demande de Ben du 21/10/2026) — module PUR : « une grande page qui recense
 * chaque entreprise à laquelle j'ai postulé : le logo, quand j'ai postulé, jusqu'où c'est allé
 * […] comme un grand tableau Excel […] mais surtout Ctrl+F pour voir direct ».
 *
 * Une ligne par candidature envoyée (la Wishlist sur demande), groupée par entreprise, et pour
 * chaque entreprise sa ligne de synthèse : combien, la dernière issue, le délai qui compte, la date
 * à partir de laquelle repostuler, « en process ». Tout vient de l'historique par entreprise
 * (`company-history.ts` : mêmes clés, mêmes alias explicites, mêmes délais) — aucune règle propre
 * ici, et AUCUN effet sur la note. Un entretien noté dans la page Entretiens sans candidature dans
 * Kairo a sa ligne dans son entreprise (Ben a des processus d'avant Kairo).
 *
 * Vocabulaire : CONTEXT.md (entreprise, historique, étape atteinte, blocage, délai et date de
 * recandidature, en process).
 */
import { blockLabel, keysOf, REACH, standingOf, STEP_OF_INTERVIEW, waitWords, type CompanyHistory, type HistoryIndex, type InterviewTrace, type PastApplication, type ReapplyRule } from "./company-history";
import { employerDomain } from "./company-logo";
import { processOf, type CompanyProcess } from "./company-process";
import { KIND_TAG_LABELS } from "./constants";
import { KIND_LABELS, OUTCOME_LABELS, type InterviewKind, type Outcome as InterviewOutcome } from "./interviews/model";
import type { OfferExpiry } from "./offer-health";
import { orgNameKey } from "./reseau/capture";
import { foldText } from "./search";
import { STEP_LABELS } from "./timeline";
import type { Kind, Opportunity, Space } from "./types";

/* ------------------------------------------------------------------ */
/* Modèle                                                              */
/* ------------------------------------------------------------------ */

/** Ce qu'il faut d'une offre suivie pour sa ligne. */
export type BookOffer = Pick<Opportunity, "id" | "space" | "kind" | "url" | "source" | "location">;

export interface BookSources {
  /** L'historique par entreprise du compte (le store). */
  index: HistoryIndex;
  offers: Readonly<Record<string, BookOffer>>;
  /** Les entretiens du compte (142) : ceux sans candidature dans Kairo ont leur ligne. */
  interviews?: readonly InterviewTrace[];
  processes?: readonly CompanyProcess[];
  /** Les noms de chaque organisation du Réseau, son nom d'abord, puis ses alias (en clair). */
  names?: readonly (readonly string[])[];
  /** Offres dont l'annonce est retirée (125). */
  expiries?: Readonly<Record<string, OfferExpiry>>;
}

export interface BookOptions {
  /** Aussi la Wishlist et les dossiers en préparation (pas encore partis). */
  wishlist?: boolean;
}

export type BookOutcome = "pending" | "rejected" | "ghosted" | "offer" | "wishlist";

/** Une ligne du tableau : une candidature, ou un entretien noté sans candidature dans Kairo. Dates : AAAA-MM-JJ. */
export interface BookRow {
  id: string;
  from: "application" | "interview";
  opportunityId: string | null;
  interviewId: string | null;
  /** Le nom de l'entreprise tel que l'écrit l'offre (ou l'entretien). */
  company: string;
  title: string;
  kind: Kind | null;
  space: Space | null;
  location: string | null;
  url: string | null;
  sentOn: string | null;
  /** L'étape atteinte, en mots (« Test en ligne · HackerRank », « 2 entretiens techniques »). */
  reached: string;
  reachedRank: number;
  outcome: BookOutcome;
  outcomeLabel: string;
  /** La date de l'issue (refus, offre, ou dernière trace d'un « sans nouvelles »). */
  endedOn: string | null;
  refusedOn: string | null;
  /** Où ça a bloqué (« Refus après le test HackerRank ») ; null : pas de refus ni de silence. */
  blocked: string | null;
  /** La raison notée sur l'étape « Refus ». */
  refusalNote: string | null;
  /** L'annonce est retirée (125). */
  expired: boolean;
}

export interface BookGroup {
  /** La première clé de l'entreprise (nom normalisé) : l'identifiant du groupe. */
  key: string;
  keys: string[];
  name: string;
  /** Ses autres noms, en clair : ceux de son organisation du Réseau et des offres. */
  aliases: string[];
  /** Le domaine prouvé de son site (logo) ; null : la tuile d'initiales. */
  domain: string | null;
  /** De la plus récente à la plus ancienne. */
  rows: BookRow[];
  /** Candidatures parties chez l'employeur, dont en cours. */
  sent: number;
  active: number;
  /** La plus récente partie (ou la plus récente tout court). */
  last: BookRow | null;
  /** La dernière issue : la plus récente candidature close (refus, sans nouvelles, offre). */
  lastEnded: BookRow | null;
  rule: ReapplyRule | null;
  /** Le délai, court : « 6 mois · noté par toi », « 90 jours · annonce », « Une par saison · annonce ». */
  ruleShort: string | null;
  reapplyOn: string | null;
  process: CompanyProcess | null;
}

/* ------------------------------------------------------------------ */
/* Construction                                                        */
/* ------------------------------------------------------------------ */

/** L'étape atteinte d'une candidature, en mots. */
function reachedWords(p: PastApplication): string {
  if (!p.sent || !p.reached) return STEP_LABELS[p.step];
  if (p.reached === "oa") return p.testPlatform ? `Test en ligne · ${p.testPlatform}` : "Test en ligne";
  if (p.reached === "tech_interview") return p.interviews > 1 ? `${p.interviews} entretiens techniques` : p.interviews === 1 ? "Entretien technique" : "Entretien";
  return STEP_LABELS[p.reached];
}

const OUTCOME_WORDS: Record<BookOutcome, string> = {
  pending: "En attente", rejected: "Refus", ghosted: "Sans nouvelles", offer: "Offre", wishlist: "Wishlist",
};

function applicationRow(p: PastApplication, offer: BookOffer | undefined, expiry: OfferExpiry | undefined): BookRow {
  const outcome: BookOutcome = !p.sent ? "wishlist" : p.outcome ?? "pending";
  const expired = Boolean(expiry) && outcome === "pending";
  return {
    id: p.applicationId,
    from: "application",
    opportunityId: p.opportunityId,
    interviewId: null,
    company: p.company,
    title: p.title,
    kind: offer?.kind ?? null,
    space: offer?.space ?? null,
    location: offer?.location?.trim() || null,
    url: offer?.url ?? null,
    sentOn: p.sentOn,
    reached: reachedWords(p),
    reachedRank: p.reached ? REACH[p.reached] ?? 0 : 0,
    outcome,
    outcomeLabel: !p.sent ? STEP_LABELS[p.step] : expired ? "En attente · annonce retirée" : OUTCOME_WORDS[outcome],
    endedOn: p.endedOn,
    refusedOn: p.outcome === "rejected" ? p.endedOn : null,
    blocked: p.outcome === "rejected" || p.outcome === "ghosted" ? blockLabel(p) : null,
    refusalNote: p.refusalNote,
    expired,
  };
}

/** « le test HackerRank », « l'appel de présélection », « le dernier tour », « l'entretien ». */
function afterWhat(t: InterviewTrace): string {
  if (t.kind === "online_test") return t.platform?.trim() ? `le test ${t.platform.trim()}` : "le test en ligne";
  if (t.kind === "phone_screen") return "l'appel de présélection";
  if (t.kind === "final_round") return "le dernier tour";
  return "l'entretien";
}

function interviewRow(t: InterviewTrace): BookRow {
  const outcome: BookOutcome = t.outcome === "rejected" ? "rejected" : t.outcome === "no_news" ? "ghosted" : "pending";
  const kindLabel = KIND_LABELS[t.kind as InterviewKind] ?? "Entretien";
  const platform = t.platform?.trim();
  return {
    id: `entretien:${t.id}`,
    from: "interview",
    opportunityId: null,
    interviewId: t.id,
    company: t.company.trim(),
    title: t.role?.trim() || t.title?.trim() || kindLabel,
    kind: null,
    space: null,
    location: null,
    url: null,
    sentOn: null,
    reached: platform ? `${kindLabel} · ${platform}` : kindLabel,
    reachedRank: STEP_OF_INTERVIEW[t.kind] ? REACH[STEP_OF_INTERVIEW[t.kind]] ?? 0 : 0,
    outcome,
    outcomeLabel: outcome === "pending" ? OUTCOME_LABELS[t.outcome as InterviewOutcome] ?? OUTCOME_WORDS.pending : OUTCOME_WORDS[outcome],
    endedOn: outcome === "pending" ? null : t.heldOn,
    refusedOn: outcome === "rejected" ? t.heldOn : null,
    blocked: outcome === "rejected" ? `Refus après ${afterWhat(t)}` : outcome === "ghosted" ? `Sans nouvelles après ${afterWhat(t)}` : null,
    refusalNote: null,
    expired: false,
  };
}

/** Le délai, court, pour une cellule. */
export function ruleShortOf(rule: ReapplyRule | null): string | null {
  if (!rule) return null;
  if (rule.from === "person") return rule.months === 0 ? "Aucun · noté par toi" : `${rule.months} mois · noté par toi`;
  if (rule.from === "posting") return `${waitWords(rule.wait)} · annonce`;
  return "Une par saison · annonce";
}

/** La date d'une ligne pour l'ordre de récence : l'issue, l'envoi. */
const recency = (r: BookRow): string => r.endedOn ?? r.sentOn ?? "";
const byRecency = (a: BookRow, b: BookRow): number => recency(b).localeCompare(recency(a)) || a.title.localeCompare(b.title, "fr");

/** Les noms en clair d'une entreprise : ceux de son organisation du Réseau, puis ceux de ses lignes ; un nom par clé. */
function namesOf(keys: readonly string[], rows: readonly BookRow[], names: readonly (readonly string[])[]): string[] {
  const org = names.find((list) => list.some((n) => keys.includes(orgNameKey(n)))) ?? [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const name of [...org, ...rows.map((r) => r.company)]) {
    const clean = name.trim().replace(/\s+/g, " ");
    const key = orgNameKey(clean);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
  }
  return out;
}

/** Le tableau : une entreprise par groupe, de A à Z ; ses lignes de la plus récente à la plus ancienne. */
export function buildBook(src: BookSources, opts: BookOptions): BookGroup[] {
  const groups = new Map<string, { keys: string[]; history: CompanyHistory | null; rows: BookRow[] }>();
  const known = new Set<string>();
  for (const history of new Set(src.index.byKey.values())) {
    const rows = history.applications
      .filter((p) => p.sent || opts.wishlist)
      .map((p) => applicationRow(p, src.offers[p.opportunityId], src.expiries?.[p.opportunityId]));
    for (const p of history.applications) known.add(p.applicationId);
    groups.set(history.keys[0], { keys: history.keys, history, rows });
  }
  for (const t of src.interviews ?? []) {
    if (t.applicationId && known.has(t.applicationId)) continue; // déjà dit par sa candidature
    const keys = keysOf(t.company, src.index.groups);
    if (keys.length === 0) continue;
    const history = src.index.byKey.get(keys[0]) ?? null;
    const id = history?.keys[0] ?? keys[0];
    const group = groups.get(id) ?? { keys: history?.keys ?? keys, history, rows: [] };
    group.rows.push(interviewRow(t));
    groups.set(id, group);
  }
  const out: BookGroup[] = [];
  for (const [key, g] of groups) {
    if (g.rows.length === 0) continue;
    g.rows.sort(byRecency);
    const standing = g.history ? standingOf(g.history.name, null, src.index) : null;
    const names = namesOf(g.keys, g.rows, src.names ?? []);
    const name = names[0] ?? g.history?.name ?? g.rows[0].company;
    const sentRows = g.rows.filter((r) => r.outcome !== "wishlist");
    const domain = g.history?.applications.map((p) => src.offers[p.opportunityId]).map((o) => employerDomain(o?.url, o?.source)).find(Boolean) ?? null;
    out.push({
      key,
      keys: [...g.keys],
      name,
      aliases: names.filter((n) => n !== name),
      domain,
      rows: g.rows,
      sent: sentRows.filter((r) => r.from === "application").length,
      active: sentRows.filter((r) => r.from === "application" && r.outcome === "pending").length,
      last: sentRows[0] ?? g.rows[0] ?? null,
      lastEnded: g.rows.find((r) => r.outcome === "rejected" || r.outcome === "ghosted" || r.outcome === "offer") ?? null,
      rule: standing?.rule ?? null,
      ruleShort: ruleShortOf(standing?.rule ?? null),
      reapplyOn: standing?.reapplyOn ?? null,
      process: processOf(name, src.processes ?? []) ?? g.keys.map((k) => (src.processes ?? []).find((p) => p.keys.includes(k))).find(Boolean) ?? null,
    });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name, "fr", { sensitivity: "base" }));
}

/* ------------------------------------------------------------------ */
/* Filtrer, trier                                                      */
/* ------------------------------------------------------------------ */

/** Ce qu'une ligne donne à lire au filtre (sans casse ni accents). */
function rowText(r: BookRow): string {
  return foldText([r.title, r.location, r.reached, r.outcomeLabel, r.blocked, r.refusalNote, r.kind ? KIND_TAG_LABELS[r.kind] : null].filter(Boolean).join(" "));
}

/** Les mots d'un filtre, comme le texte qu'ils cherchent : sans casse ni accents (« Société » trouve « societe »). */
function filterWords(query: string): string[] {
  return foldText(query).split(/\s+/).filter(Boolean).slice(0, 8);
}

/**
 * Le champ « Filtrer » : chaque mot doit se lire dans l'entreprise (son nom, ses autres noms) ou
 * dans la ligne (poste, lieu, étape, issue, blocage). Le nom d'une entreprise garde donc toutes ses
 * lignes ; un mot du poste ne garde que les siennes. Vide : tout.
 */
export function filterBook(groups: readonly BookGroup[], query: string): BookGroup[] {
  const words = filterWords(query);
  if (words.length === 0) return [...groups];
  return groups.flatMap((g) => {
    const company = foldText([g.name, ...g.aliases].join(" "));
    const rows = g.rows.filter((r) => {
      const text = `${company} ${rowText(r)}`;
      return words.every((w) => text.includes(w));
    });
    return rows.length ? [{ ...g, rows }] : [];
  });
}

/**
 * L'entreprise d'une offre, exactement : son nom normalisé et les alias explicites de son
 * organisation du Réseau (`keysOf`) — jamais une sous-chaîne (« Meta » n'est pas Metaculus).
 * C'est le lien « Voir dans Entreprises » d'une offre.
 */
export function onlyCompany(groups: readonly BookGroup[], company: string, aliasGroups: HistoryIndex["groups"]): BookGroup[] {
  const keys = new Set(keysOf(company, aliasGroups));
  return groups.filter((g) => g.keys.some((k) => keys.has(k)));
}

export type BookColumn = "company" | "title" | "sentOn" | "reached" | "outcome" | "refusedOn" | "blocked" | "reapplyOn";
export interface BookSort {
  by: BookColumn;
  dir: "asc" | "desc";
}
export const DEFAULT_SORT: BookSort = { by: "company", dir: "asc" };

const OUTCOME_ORDER: Record<BookOutcome, number> = { pending: 1, rejected: 2, ghosted: 3, offer: 4, wishlist: 5 };

/** La valeur d'une ligne pour une colonne ; null : vide (toujours à la fin). */
function valueOf(g: BookGroup, r: BookRow, by: BookColumn): string | number | null {
  switch (by) {
    case "company": return g.name;
    case "title": return r.title;
    case "sentOn": return r.sentOn;
    case "reached": return r.reachedRank || null;
    case "outcome": return OUTCOME_ORDER[r.outcome];
    case "refusedOn": return r.refusedOn;
    case "blocked": return r.blocked;
    case "reapplyOn": return g.reapplyOn;
  }
}

function compare(a: string | number | null, b: string | number | null, dir: 1 | -1): number {
  if (a === null || a === "") return b === null || b === "" ? 0 : 1;
  if (b === null || b === "") return -1;
  const c = typeof a === "number" && typeof b === "number" ? a - b : String(a).localeCompare(String(b), "fr", { sensitivity: "base", numeric: true });
  return c * dir;
}

/**
 * Trier par une colonne : les lignes dans leur entreprise, puis les entreprises par leur première
 * ligne (à égalité, par nom). Par entreprise : les entreprises par nom, leurs lignes de la plus
 * récente à la plus ancienne. Une cellule vide va toujours à la fin.
 */
export function sortBook(groups: readonly BookGroup[], sort: BookSort): BookGroup[] {
  const dir = sort.dir === "asc" ? 1 : -1;
  const byName = (a: BookGroup, b: BookGroup) => a.name.localeCompare(b.name, "fr", { sensitivity: "base" });
  if (sort.by === "company") {
    return groups.map((g) => ({ ...g, rows: [...g.rows].sort(byRecency) })).sort((a, b) => byName(a, b) * dir);
  }
  const sorted = groups.map((g) => ({ ...g, rows: [...g.rows].sort((a, b) => compare(valueOf(g, a, sort.by), valueOf(g, b, sort.by), dir) || byRecency(a, b)) }));
  return sorted.sort((a, b) => compare(valueOf(a, a.rows[0], sort.by), valueOf(b, b.rows[0], sort.by), dir) || byName(a, b));
}

/** Les lignes à plat (sans regroupement), dans l'ordre du tri demandé sur toutes les lignes. */
export function flatBook(groups: readonly BookGroup[], sort: BookSort): { group: BookGroup; row: BookRow }[] {
  const dir = sort.dir === "asc" ? 1 : -1;
  const all = groups.flatMap((group) => group.rows.map((row) => ({ group, row })));
  return all.sort((a, b) =>
    compare(valueOf(a.group, a.row, sort.by), valueOf(b.group, b.row, sort.by), dir)
    || (sort.by === "company" ? byRecency(a.row, b.row) : 0)
    || a.group.name.localeCompare(b.group.name, "fr", { sensitivity: "base" })
    || byRecency(a.row, b.row),
  );
}

/* ------------------------------------------------------------------ */
/* Export CSV                                                          */
/* ------------------------------------------------------------------ */

const CSV_HEAD = [
  "Entreprise", "Autres noms", "Poste", "Type", "Lieu", "Envoyée le", "Étape atteinte", "Issue", "Refus le", "Où ça a bloqué",
  "Délai de recandidature", "Repostuler dès le", "En process depuis", "Annonce", "Trace",
];

/**
 * Une cellule : entre guillemets si elle porte un séparateur, un guillemet ou un retour ; une
 * cellule qui commencerait une formule (=, +, -, @) est précédée d'une apostrophe — un intitulé
 * d'annonce n'est jamais exécuté par le tableur.
 */
function cell(value: string | null | undefined): string {
  let v = (value ?? "").replace(/\r\n?/g, "\n");
  if (/^[=+\-@\t]/.test(v)) v = `'${v}`;
  return /[;"\n]/.test(v) || v !== v.trim() ? `"${v.replace(/"/g, '""')}"` : v;
}

/** L'export : une ligne par candidature (et par entretien sans candidature), dates AAAA-MM-JJ, séparateur « ; ». */
export function bookCsv(groups: readonly BookGroup[]): string {
  const lines = [CSV_HEAD.map(cell).join(";")];
  for (const g of groups) {
    for (const r of g.rows) {
      lines.push(
        [
          g.name, g.aliases.join(" · "), r.title, r.kind ? KIND_TAG_LABELS[r.kind] : "", r.location, r.sentOn, r.reached, r.outcomeLabel,
          r.refusedOn, r.blocked, g.ruleShort, g.reapplyOn, g.process?.since ?? "", r.url, r.from === "interview" ? "Entretiens" : "Kairo",
        ].map(cell).join(";"),
      );
    }
  }
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}

/** La page Entreprises filtrée sur une entreprise (lien depuis une offre, ⌘K). */
export function entreprisesHref(company: string): string {
  return `/entreprises?entreprise=${encodeURIComponent(company.trim())}`;
}
