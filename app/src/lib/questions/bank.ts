/**
 * Entretiens › Questions — la banque, pur : assembler les questions (exercices + entretiens +
 * état + compétences), compter par compétence / type d'épreuve / entreprise / état, filtrer,
 * chercher, ranger, et tirer une série d'entraînement (à revoir d'abord). Aucune lecture ici.
 */
import { isKind, KIND_LABELS, type InterviewKind } from "../interviews/model";
import { canPractice, hasCode } from "../interviews/practice";
import { orgNameKey } from "../reseau/capture";
import { foldText } from "../search";
import {
  DEFAULT_STATUS,
  isReviewStatus,
  REVIEW_LABELS,
  REVIEW_STATUSES,
  type BankFilter,
  type BankSort,
  type InterviewRef,
  type Question,
  type QuestionSource,
  type QuestionTag,
  type Review,
  type ReviewStatus,
  type TagRow,
} from "./model";
import { isTagKey, proposeTags, tagLabel } from "./tags";
import { lastPassages, type ReviewRow } from "../training/items";
import { isSpace, itemState, SPACE_LABELS, type Level } from "../training/plan";
import { spaceOf } from "../training/space";

export interface BankInput {
  exercises: QuestionSource[];
  interviews: InterviewRef[];
  reviews: Review[];
  tagRows: TagRow[];
  /** Nombre de réponses gardées par question. */
  answerCounts: Record<string, number>;
  /** Les passages de l'entraînement (221) et le jour du moteur (Lausanne). */
  passages?: readonly ReviewRow[];
  today?: string;
}

/** L'état affiché d'une question passée dans l'entraînement : celui du moteur, plus celui posé à la main. */
const STATUS_OF_LEVEL: Record<Level, ReviewStatus> = { new: "to_review", weak: "to_review", learning: "learning", mastered: "mastered" };

function defaultReview(exerciseId: string): Review {
  return { exerciseId, status: DEFAULT_STATUS, reviewedAt: null, reviewCount: 0, modelAnswer: null, notes: null };
}

/** Les compétences d'UNE question : propositions des règles, moins celles retirées, plus celles posées. */
export function tagsOf(
  q: QuestionSource,
  interview: InterviewRef,
  rows: readonly TagRow[],
): { tags: QuestionTag[]; removed: QuestionTag[] } {
  const proposals = proposeTags({ ...q, language: interview.language, kind: interview.kind });
  const mine = new Map(rows.map((r) => [r.tag, r]));
  const tags: QuestionTag[] = [];
  const removed: QuestionTag[] = [];
  for (const p of proposals) {
    const row = mine.get(p.key);
    const tag: QuestionTag = { key: p.key, label: tagLabel(p.key), origin: row?.mode === "added" ? "person" : "rule", reason: p.reason };
    (row?.mode === "removed" ? removed : tags).push(tag);
  }
  // Celles que la personne a posées elle-même, après les propositions, dans l'ordre alphabétique.
  const own = rows
    .filter((r) => r.mode === "added" && !proposals.some((p) => p.key === r.tag))
    .map((r): QuestionTag => ({ key: r.tag, label: tagLabel(r.tag, r.label), origin: "person", reason: null }))
    .sort((a, b) => a.label.localeCompare(b.label, "fr"));
  return { tags: [...tags, ...own], removed };
}

/** La banque : chaque exercice de chaque entretien du compte, du plus récent au plus ancien. */
export function buildBank(input: BankInput): Question[] {
  const interviews = new Map(input.interviews.map((i) => [i.id, i]));
  const reviews = new Map(input.reviews.map((r) => [r.exerciseId, r]));
  const rowsOf = new Map<string, TagRow[]>();
  for (const r of input.tagRows) rowsOf.set(r.exerciseId, [...(rowsOf.get(r.exerciseId) ?? []), r]);
  const passed = lastPassages(input.passages ?? []);
  const today = input.today ?? new Date().toISOString().slice(0, 10);
  const perInterview = new Map<string, QuestionSource[]>();
  for (const e of input.exercises) perInterview.set(e.interviewId, [...(perInterview.get(e.interviewId) ?? []), e]);

  const out: Question[] = [];
  for (const [interviewId, list] of perInterview) {
    const interview = interviews.get(interviewId);
    if (!interview) continue;
    const ordered = [...list].sort((a, b) => a.position - b.position || a.title.localeCompare(b.title));
    ordered.forEach((e, i) => {
      const { tags, removed } = tagsOf(e, interview, rowsOf.get(e.id) ?? []);
      const space = e.space && isSpace(e.space) ? e.space : spaceOf({ ...e, kind: interview.kind });
      const last = passed.get(e.id) ?? null;
      const state = last ? itemState({ key: e.id, space, source: "mine", companies: [], skills: [], seenOn: null, last }, today) : null;
      const review = reviews.get(e.id) ?? defaultReview(e.id);
      out.push({
        ...e,
        space,
        spaceBy: e.spaceBy === "person" ? "person" : "rule",
        training:
          last && state
            ? { level: state.level, due: state.due, dueOn: last.dueOn, lastOn: last.on, lastGrade: last.grade, count: last.count }
            : null,
        interview,
        rank: i + 1,
        of: ordered.length,
        // Passée dans l'entraînement : son état est celui du moteur (une question à revoir revient « À revoir »).
        review:
          last && state
            ? { ...review, status: state.due ? "to_review" : STATUS_OF_LEVEL[state.level], reviewedAt: `${last.on}T12:00:00Z`, reviewCount: last.count }
            : review,
        tags,
        removed,
        answerCount: input.answerCounts[e.id] ?? 0,
      });
    });
  }
  return sortBank(out, "recent");
}

const STATUS_RANK: Record<ReviewStatus, number> = { to_review: 0, learning: 1, mastered: 2 };

function byRecent(a: Question, b: Question): number {
  return b.interview.heldOn.localeCompare(a.interview.heldOn) || a.interview.company.localeCompare(b.interview.company) || a.rank - b.rank;
}

/**
 * « review » : à revoir, puis en cours, puis maîtrisées ; sinon l'épreuve la plus récente d'abord
 * (« topic » range ensuite par groupes, `topicGroups`).
 */
export function sortBank(list: readonly Question[], sort: BankSort): Question[] {
  const copy = [...list];
  if (sort === "review") return copy.sort((a, b) => STATUS_RANK[a.review.status] - STATUS_RANK[b.review.status] || byRecent(a, b));
  return copy.sort(byRecent);
}

export interface TopicGroup {
  key: string;
  label: string;
  /** Une compétence du profil candidat. */
  mine: boolean;
  questions: Question[];
}

/**
 * La liste rangée par topic : chaque question UNE fois, sous sa compétence principale — celle
 * du filtre s'il y en a un, sinon la première de son profil, sinon sa première ; les topics du
 * profil d'abord, puis les plus fournis ; « Sans compétence » à la fin.
 */
export function topicGroups(list: readonly Question[], profile: ReadonlySet<string>, filterTag: string | null): TopicGroup[] {
  const groups = new Map<string, TopicGroup>();
  for (const q of list) {
    const main = filterTag && q.tags.some((t) => t.key === filterTag)
      ? q.tags.find((t) => t.key === filterTag)
      : q.tags.find((t) => profile.has(t.key)) ?? q.tags[0];
    const key = main?.key ?? UNTAGGED;
    const group = groups.get(key) ?? { key, label: main?.label ?? "Sans compétence", mine: profile.has(key), questions: [] };
    group.questions.push(q);
    groups.set(key, group);
  }
  return [...groups.values()].sort(
    (a, b) =>
      Number(a.key === UNTAGGED) - Number(b.key === UNTAGGED) ||
      Number(b.mine) - Number(a.mine) ||
      b.questions.length - a.questions.length ||
      a.label.localeCompare(b.label, "fr"),
  );
}

/** Même entreprise : nom normalisé comme partout dans Kairo (`orgNameKey`), jamais par ressemblance. */
export function sameCompany(a: string, b: string): boolean {
  return orgNameKey(a) === orgNameKey(b);
}

function haystack(q: Question): string {
  return foldText([q.title, q.statement, q.summary, q.format, q.interview.company, q.interview.title, ...q.tags.map((t) => t.label)].filter(Boolean).join("\n"));
}

/** Chaque mot de la recherche doit se trouver dans la question (titre, consigne, entreprise, compétences…). */
export function matchesSearch(q: Question, text: string): boolean {
  const words = foldText(text).split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const hay = haystack(q);
  return words.every((w) => hay.includes(w));
}

export function applyFilter(list: readonly Question[], f: BankFilter): Question[] {
  return list.filter(
    (q) =>
      (!f.space || q.space === f.space) &&
      (!f.tag || (f.tag === UNTAGGED ? q.tags.length === 0 : q.tags.some((t) => t.key === f.tag))) &&
      (!f.kind || q.interview.kind === f.kind) &&
      (!f.company || sameCompany(q.interview.company, f.company)) &&
      (!f.status || q.review.status === f.status) &&
      (!f.interview || q.interview.id === f.interview) &&
      matchesSearch(q, f.q),
  );
}

/** La compétence « sans compétence » : les questions qu'aucune règle ni la personne n'a classées. */
export const UNTAGGED = "sans-competence";

export interface Facet<K extends string = string> {
  key: K;
  label: string;
  count: number;
}

export interface Facets {
  total: number;
  status: Facet<ReviewStatus>[];
  /** Les compétences du profil candidat d'abord (« ton profil »), puis les autres, par nombre. */
  mine: Facet[];
  others: Facet[];
  untagged: number;
  kinds: Facet<InterviewKind>[];
  companies: Facet[];
}

export function facets(list: readonly Question[], profile: ReadonlyMap<string, string>): Facets {
  const tags = new Map<string, Facet>();
  const kinds = new Map<InterviewKind, number>();
  const companies = new Map<string, Facet>();
  const status = new Map<ReviewStatus, number>();
  let untagged = 0;
  const primary = new Map(topicGroups(list, new Set(profile.keys()), null).map((g) => [g.key, g.questions.length]));
  for (const q of list) {
    status.set(q.review.status, (status.get(q.review.status) ?? 0) + 1);
    kinds.set(q.interview.kind, (kinds.get(q.interview.kind) ?? 0) + 1);
    const ck = orgNameKey(q.interview.company);
    const c = companies.get(ck);
    companies.set(ck, { key: q.interview.company, label: q.interview.company, count: (c?.count ?? 0) + 1 });
    if (q.tags.length === 0) untagged++;
    for (const t of q.tags) tags.set(t.key, { key: t.key, label: t.label, count: (tags.get(t.key)?.count ?? 0) + 1 });
  }
  const byCount = (a: Facet, b: Facet) => b.count - a.count || a.label.localeCompare(b.label);
  const allTags = [...tags.values()].sort(byCount);
  // Une compétence du profil apparaît même sans question : la banque dit aussi ce qui manque.
  const withPrimaryCount = (t: Facet): Facet => ({ ...t, count: primary.get(t.key) ?? 0 });
  const mine = [...profile].map(([k, label]) => withPrimaryCount(tags.get(k) ?? { key: k, label, count: 0 })).sort(byCount);
  return {
    total: list.length,
    status: REVIEW_STATUSES.map((s) => ({ key: s, label: REVIEW_LABELS[s], count: status.get(s) ?? 0 })),
    mine,
    others: allTags.filter((t) => !profile.has(t.key)).map(withPrimaryCount).sort(byCount),
    untagged,
    kinds: [...kinds].map(([key, count]) => ({ key, label: KIND_LABELS[key], count })).sort(byCount),
    companies: [...companies.values()].sort(byCount),
  };
}

/**
 * Une série d'entraînement : les questions à revoir d'abord, puis en cours, puis maîtrisées ;
 * dans chaque état, jamais révisée avant révisée, puis la révision la plus ancienne d'abord.
 */
export function practiceSeries(list: readonly Question[], size: number): Question[] {
  const ordered = [...list].sort(
    (a, b) =>
      STATUS_RANK[a.review.status] - STATUS_RANK[b.review.status] ||
      (a.review.reviewedAt ? 1 : 0) - (b.review.reviewedAt ? 1 : 0) ||
      (a.review.reviewedAt ?? "").localeCompare(b.review.reviewedAt ?? "") ||
      byRecent(a, b),
  );
  return ordered.slice(0, Math.max(1, size));
}

/** La question avant / après celle-ci dans la liste montrée (j / k dans la fiche). */
export function neighbours(list: readonly Question[], id: string): { prev: Question | null; next: Question | null } {
  const at = list.findIndex((q) => q.id === id);
  if (at < 0) return { prev: null, next: null };
  return { prev: list[at - 1] ?? null, next: list[at + 1] ?? null };
}

/** Une question de code se retravaille dans « S'entraîner » (Python) ; une question orale, en révélant la réponse. */
export function isCodeQuestion(q: Pick<Question, "starterCode" | "signature" | "tests" | "interview">): boolean {
  return canPractice(q.interview.language) && hasCode(q);
}

/** Taille d'une série d'entraînement quand l'adresse ne dit rien (`?n=`). */
export const SERIES_SIZE = 10;

// --- L'adresse : le filtre et le tri tiennent dans la requête (?competence=sql&type=technical…).

type Params = Record<string, string | string[] | undefined> | URLSearchParams;

function param(p: Params, key: string): string | null {
  const v = p instanceof URLSearchParams ? p.get(key) : p[key];
  const s = Array.isArray(v) ? v[0] : v;
  return typeof s === "string" && s.trim() ? s.trim().slice(0, 200) : null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SORT_OF: Record<string, BankSort> = { recentes: "recent", revoir: "review" };

export function parseFilter(p: Params): { filter: BankFilter; sort: BankSort } {
  const tag = param(p, "competence");
  const kind = param(p, "type");
  const status = param(p, "etat");
  const interview = param(p, "entretien");
  const space = param(p, "espace");
  return {
    filter: {
      space: isSpace(space) ? space : null,
      tag: tag && (isTagKey(tag) || tag === UNTAGGED) ? tag : null,
      kind: isKind(kind) ? kind : null,
      company: param(p, "entreprise"),
      status: isReviewStatus(status) ? status : null,
      interview: interview && UUID.test(interview) ? interview.toLowerCase() : null,
      q: param(p, "q") ?? "",
    },
    sort: SORT_OF[param(p, "tri") ?? ""] ?? "topic",
  };
}

export function filterQuery(f: BankFilter, sort: BankSort = "topic"): string {
  const p = new URLSearchParams();
  if (f.space) p.set("espace", f.space);
  if (f.tag) p.set("competence", f.tag);
  if (f.kind) p.set("type", f.kind);
  if (f.company) p.set("entreprise", f.company);
  if (f.status) p.set("etat", f.status);
  if (f.interview) p.set("entretien", f.interview);
  if (f.q.trim()) p.set("q", f.q.trim());
  if (sort === "recent") p.set("tri", "recentes");
  if (sort === "review") p.set("tri", "revoir");
  const s = p.toString();
  return s ? `?${s}` : "";
}

export function isFiltered(f: BankFilter): boolean {
  return Boolean(f.tag || f.kind || f.company || f.status || f.interview || f.q.trim());
}

/** Un mot pour la série : « SQL », « Entretien technique », « Infosys », « À revoir »… */
export function filterTitle(f: BankFilter, labelOf: (key: string) => string): string | null {
  if (f.tag) return f.tag === UNTAGGED ? "Sans compétence" : labelOf(f.tag);
  if (f.kind) return KIND_LABELS[f.kind];
  if (f.company) return f.company;
  if (f.space) return SPACE_LABELS[f.space];
  return null;
}

/** La liste qui montre ce filtre : la page de son espace, sinon toutes les questions. */
export function listHref(f: BankFilter, sort: BankSort = "topic"): string {
  return `/entrainement/${f.space ?? "questions"}${filterQuery({ ...f, space: null }, sort)}`;
}
