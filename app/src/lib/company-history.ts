/**
 * L'historique par entreprise (idée de Ben, 16 et 20/10/2026) — module PUR, une règle pour
 * l'Inbox, Aujourd'hui, la fiche, la file « À envoyer » et le serveur du copilote.
 *
 * « Déjà postulé chez cette boîte ? » : sur chaque offre, ce que le compte a déjà envoyé dans
 * l'entreprise, jusqu'où c'est allé, où ça a bloqué, et quand il peut retenter. Deux intérêts :
 * ne pas postuler deux fois en même temps au même endroit, ne pas refaire la même erreur.
 * AUCUN effet sur la note ni le classement : ce module ne fait que lire et dire.
 *
 * Vocabulaire : CONTEXT.md. Une entreprise se reconnaît par son nom normalisé (la clé du
 * Réseau, `orgNameKey` = `reseau.organization_match_key`) et par les alias EXPLICITES que le
 * compte a posés dans son Réseau (`company_alias_groups`, migration 150) — jamais par
 * ressemblance. Le délai de recandidature vient de la personne (`company_reapply`, 150), sinon
 * d'une annonce, avec sa phrase citée (`opportunity.reapply_wait`, 151) ; jamais deviné.
 */
import { orgNameKey } from "./reseau/capture";
import { currentStepOf, isStep, STEP_LABELS, type Step } from "./timeline";
import type { Application, ApplicationEvent, Kind } from "./types";

/* ------------------------------------------------------------------ */
/* Entrées                                                             */
/* ------------------------------------------------------------------ */

/**
 * Un entretien ou un test noté dans la page Entretiens (142), tel que l'historique le lit : son
 * type, sa date, sa plateforme, son résultat. Rattaché à une candidature du compte, ou pas.
 */
export interface InterviewTrace {
  id: string;
  applicationId: string | null;
  company: string;
  role: string | null;
  title: string | null;
  kind: string;
  heldOn: string;
  platform: string | null;
  outcome: string;
}

/** Une candidature du compte, avec ce qu'il faut de son offre. */
export interface HistoryEntry {
  opportunityId: string;
  company: string;
  title: string;
  application: Application;
  events: readonly ApplicationEvent[];
  /** Ses entretiens notés dans la page Entretiens : ils disent jusqu'où elle est allée. */
  interviews?: readonly InterviewTrace[];
}

/** Ce qu'une annonce énonce (151) : un délai en durée ISO 8601, ou, sans délai, une règle de saison. */
export interface PostingRule {
  wait: string | null;
  quote: string;
}

/** Le délai que la personne a noté sur une entreprise (150) ; 0 mois : aucun délai. */
export interface CompanyReapply {
  id: string;
  company: string;
  months: number;
  note: string | null;
  /** Les clés qui désignent l'entreprise : son nom, et les alias de son organisation du Réseau. */
  keys: string[];
}

export interface HistorySources {
  entries: readonly HistoryEntry[];
  /** Les organisations du Réseau qui portent plusieurs noms (clés normalisées). */
  aliasGroups?: readonly (readonly string[])[];
  reapplies?: readonly CompanyReapply[];
  /** Offre → ce que son annonce énonce. */
  postingRules?: Readonly<Record<string, PostingRule>>;
}

const WAIT_FORMAT = /^P\d{1,3}[DWMY]$/;

/** Ce que la base rend d'une annonce (151) ; null : rien de prouvé (citation absente, délai mal formé). */
export function parsePostingRule(wait: unknown, quote: unknown): PostingRule | null {
  if (typeof quote !== "string" || !quote.trim()) return null;
  if (wait === null || wait === undefined) return { wait: null, quote: quote.trim() };
  return typeof wait === "string" && WAIT_FORMAT.test(wait) ? { wait, quote: quote.trim() } : null;
}

/** `company_reapply_list` (150). */
export function parseCompanyReapplies(raw: unknown): CompanyReapply[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((r) => {
    const row = (r ?? {}) as Record<string, unknown>;
    if (typeof row.id !== "string" || typeof row.company !== "string" || !Number.isInteger(row.months)) return [];
    const months = row.months as number;
    if (months < 0 || months > 36) return [];
    const keys = Array.isArray(row.keys) ? row.keys.filter((k): k is string => typeof k === "string" && k !== "") : [];
    const note = typeof row.note === "string" && row.note.trim() ? row.note.trim() : null;
    return [{ id: row.id, company: row.company, months, note, keys: keys.length ? keys : [orgNameKey(row.company)] }];
  });
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Les entretiens lus dans la table `interview` (142) ; une ligne illisible est laissée de côté. */
export function parseInterviewTraces(raw: unknown): InterviewTrace[] {
  if (!Array.isArray(raw)) return [];
  const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
  return raw.flatMap((r) => {
    const row = (r ?? {}) as Record<string, unknown>;
    const id = str(row.id);
    const company = str(row.company);
    const heldOn = str(row.held_on)?.slice(0, 10) ?? null;
    if (!id || !company || !heldOn || !DAY.test(heldOn)) return [];
    return [{
      id, applicationId: str(row.application_id), company, role: str(row.role), title: str(row.title),
      kind: str(row.kind) ?? "other", heldOn, platform: str(row.platform), outcome: str(row.outcome) ?? "pending",
    }];
  });
}

/** `company_alias_groups` (150) : les clés de chaque organisation à plusieurs noms. */
export function parseAliasGroups(raw: unknown): string[][] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((r) => {
    const keys = (r as { keys?: unknown } | null)?.keys;
    const clean = Array.isArray(keys) ? keys.filter((k): k is string => typeof k === "string" && k !== "") : [];
    return clean.length > 1 ? [clean] : [];
  });
}

/* ------------------------------------------------------------------ */
/* Modèle                                                              */
/* ------------------------------------------------------------------ */

export type Outcome = "rejected" | "ghosted" | "offer";

/** Une candidature vue de l'historique. Dates : AAAA-MM-JJ. */
export interface PastApplication {
  opportunityId: string;
  applicationId: string;
  title: string;
  company: string;
  /** L'intitulé comparable (`postKey`) : de quoi reconnaître le même poste. */
  postKey: string;
  /** Partie chez l'employeur (étape « Envoyée » ou au-delà, ou une issue). */
  sent: boolean;
  /** Envoyée et sans issue. */
  active: boolean;
  /** Étape courante (celle du Pipeline). */
  step: Step;
  /** Étape la plus avancée franchie après l'envoi ; null : pas envoyée. */
  reached: Step | null;
  /** Entretiens techniques passés. */
  interviews: number;
  /** La plateforme du dernier test en ligne noté dans Entretiens (« HackerRank ») ; null : inconnue. */
  testPlatform: string | null;
  outcome: Outcome | null;
  sentOn: string | null;
  /** Dernière trace datée (étape, envoi, contact). */
  lastOn: string | null;
  /** Date de l'issue, quand elle est connue. */
  endedOn: string | null;
  /** Note de l'étape « Refus », si la personne l'a saisie. */
  refusalNote: string | null;
  notes: string | null;
}

export interface CompanyHistory {
  /** Les clés qui désignent l'entreprise (nom normalisé + alias explicites), triées. */
  keys: string[];
  /** Le nom à montrer : celui de la candidature la plus récente. */
  name: string;
  /** De la plus récente à la plus ancienne. */
  applications: PastApplication[];
  /** Ce que les annonces de ses candidatures énoncent. */
  postingRules: PostingRule[];
  personRule: CompanyReapply | null;
}

export interface HistoryIndex {
  /** Chaque clé de l'entreprise mène au même historique. */
  byKey: ReadonlyMap<string, CompanyHistory>;
  /** Clé → toutes les clés de son organisation du Réseau. */
  groups: ReadonlyMap<string, readonly string[]>;
  reapplies: readonly CompanyReapply[];
}

/** Le délai qui compte : noté par la personne, lu dans une annonce, ou une règle de saison (sans date). */
export type ReapplyRule =
  | { from: "person"; months: number; note: string | null }
  | { from: "posting"; wait: string; quote: string }
  | { from: "season"; quote: string };

/** L'historique vu d'une offre : ses AUTRES candidatures dans l'entreprise, et quand retenter. */
export interface OfferStanding {
  history: CompanyHistory;
  /** Le nom à dire : celui de l'offre regardée (« Amazon »), sinon celui de l'historique. */
  name: string;
  /** Les candidatures de l'entreprise, sans celle de cette offre. */
  others: PastApplication[];
  /** Parmi elles, les envoyées (la plus récente d'abord). */
  sent: PastApplication[];
  /** Les envoyées sans issue : une double candidature se dit, elle ne se retient pas. */
  active: PastApplication[];
  /** Les envoyées terminées (refus, sans nouvelles, offre), la plus récente d'abord : le délai part d'elles. */
  ended: PastApplication[];
  rule: ReapplyRule | null;
  /** Jour où le délai est écoulé (délai connu et une candidature terminée) ; sinon null. */
  reapplyOn: string | null;
  /** Parmi les envoyées, celles au MÊME poste que l'offre (la plus récente d'abord) ; vide sans l'offre. */
  same: PastApplication[];
  /** Le nom du poste de l'offre dans une phrase : « stage », « poste », « programme ». */
  noun: string;
}

/* ------------------------------------------------------------------ */
/* Construction                                                        */
/* ------------------------------------------------------------------ */

/** Ordre des étapes franchies après l'envoi : l'étape atteinte est la plus haute. */
export const REACH: Partial<Record<Step, number>> = {
  // « Test en ligne passé » est au rang du test (déclaré après lui : l'étape atteinte se dit « oa »).
  sent: 1, followed_up: 2, replied: 3, oa: 4, oa_done: 4, phone_screen: 5, tech_interview: 6, final_round: 7, offer: 8,
};
const OUTCOMES: readonly Step[] = ["rejected", "ghosted", "offer"];
/**
 * L'étape qu'un entretien noté dans Entretiens prouve franchie (`interview.kind`, 142). Un entretien
 * comportemental ou une étude de cas sont au rang d'un entretien, sans être « techniques ».
 */
export const STEP_OF_INTERVIEW: Record<string, Step> = {
  online_test: "oa", phone_screen: "phone_screen", technical: "tech_interview", behavioral: "tech_interview", case_study: "tech_interview", final_round: "final_round",
};

const day = (iso: string | null | undefined): string | null => (typeof iso === "string" && iso.length >= 10 ? iso.slice(0, 10) : null);
const latest = (days: (string | null)[]): string | null => days.reduce<string | null>((a, b) => (b && (!a || b > a) ? b : a), null);
const earliest = (days: (string | null)[]): string | null => days.reduce<string | null>((a, b) => (b && (!a || b < a) ? b : a), null);

function pastOf(entry: HistoryEntry): PastApplication | null {
  const { application: app } = entry;
  const events = [...entry.events];
  const step = currentStepOf(app, events);
  const stepsSeen = events.map((e) => e.step).filter(isStep);
  const traces = entry.interviews ?? [];
  const tracedSteps = traces.flatMap((t) => (STEP_OF_INTERVIEW[t.kind] ? [STEP_OF_INTERVIEW[t.kind]] : []));
  const stepRank = Math.max(0, ...[step, ...stepsSeen].map((s) => REACH[s] ?? 0));
  const outcome = (OUTCOMES as Step[]).includes(step) ? (step as Outcome) : null;
  // « Envoyée » ne se lit que dans la candidature (même règle que le serveur du copilote) : un
  // entretien noté dans Entretiens ne fait jamais partir une carte de la Wishlist.
  const sent = stepRank > 0 || outcome !== null || Boolean(app.appliedAt || app.submittedAt);
  // Une offre ignorée dans l'Inbox n'est pas une candidature.
  if (step === "ignored" && !sent) return null;
  // Jusqu'où elle est allée : ses étapes, et ses entretiens notés — seulement pour une candidature partie.
  const reachedRank = Math.max(stepRank, ...tracedSteps.map((s) => REACH[s] ?? 0));
  const reached = sent ? ((Object.entries(REACH).find(([, r]) => r === Math.max(1, reachedRank))?.[0] as Step | undefined) ?? "sent") : null;
  const dayOf = (s: Step) => latest(events.filter((e) => e.step === s).map((e) => day(e.occurredAt)));
  // L'issue datée par son étape, sinon par le dernier contact (posé quand la carte change de colonne) —
  // jamais par la dernière modification de la carte : une note écrite en octobre ne déplace pas un refus de mars.
  const endedOn = outcome ? dayOf(outcome) ?? day(app.lastContactAt) : null;
  const refusal = events.filter((e) => e.step === "rejected").sort((a, b) => b.occurredAt.localeCompare(a.occurredAt))[0];
  return {
    opportunityId: entry.opportunityId,
    applicationId: app.id,
    title: entry.title,
    company: entry.company.trim(),
    postKey: postKey(entry.title),
    sent,
    active: sent && outcome === null,
    step,
    reached,
    // Un entretien peut être à la fois une étape et une fiche d'Entretiens : le plus grand des deux comptes,
    // jamais leur somme ; seuls les entretiens techniques comptent (un comportemental n'en est pas un).
    interviews: Math.max(events.filter((e) => e.step === "tech_interview").length, traces.filter((t) => t.kind === "technical").length),
    testPlatform: [...traces].filter((t) => t.kind === "online_test" && t.platform?.trim()).sort((a, b) => b.heldOn.localeCompare(a.heldOn))[0]?.platform?.trim() ?? null,
    outcome,
    sentOn: sent ? earliest([...events.filter((e) => e.step === "sent").map((e) => day(e.occurredAt)), day(app.appliedAt), day(app.submittedAt)]) : null,
    lastOn: latest([...events.map((e) => day(e.occurredAt)), day(app.appliedAt), day(app.submittedAt), day(app.lastContactAt), endedOn]),
    endedOn,
    refusalNote: refusal?.note?.trim() || null,
    notes: app.notes?.trim() || null,
  };
}

/** La plus récente d'abord : dernière trace, puis envoi. */
const byRecency = (a: PastApplication, b: PastApplication): number =>
  (b.lastOn ?? "").localeCompare(a.lastOn ?? "") || (b.sentOn ?? "").localeCompare(a.sentOn ?? "") || a.title.localeCompare(b.title);

function groupIndex(aliasGroups: readonly (readonly string[])[]): Map<string, string[]> {
  const groups = new Map<string, string[]>();
  for (const raw of aliasGroups) {
    const keys = [...new Set(raw.filter((k) => typeof k === "string" && k !== ""))].sort();
    if (keys.length < 2) continue;
    // Une clé ne pointe que vers une organisation (unicité en base) : la première gagne.
    for (const k of keys) if (!groups.has(k)) groups.set(k, keys);
  }
  return groups;
}

/** Les clés qui désignent ce nom d'entreprise : son nom normalisé, et les alias de son organisation. */
export function keysOf(company: string | null | undefined, groups: ReadonlyMap<string, readonly string[]>): string[] {
  const key = company ? orgNameKey(company) : "";
  if (!key) return [];
  return [...(groups.get(key) ?? [key])];
}

export function buildHistoryIndex(src: HistorySources): HistoryIndex {
  const groups = groupIndex(src.aliasGroups ?? []);
  const byKey = new Map<string, CompanyHistory>();
  for (const entry of src.entries) {
    const past = pastOf(entry);
    if (!past) continue;
    const keys = keysOf(entry.company, groups);
    if (keys.length === 0) continue;
    let history = byKey.get(keys[0]);
    if (!history) {
      history = { keys, name: past.company, applications: [], postingRules: [], personRule: null };
      for (const k of keys) byKey.set(k, history);
    }
    history.applications.push(past);
    const rule = src.postingRules?.[entry.opportunityId];
    if (rule?.quote?.trim()) history.postingRules.push(rule);
  }
  const reapplies = src.reapplies ?? [];
  for (const history of new Set(byKey.values())) {
    history.applications.sort(byRecency);
    history.name = history.applications[0]?.company ?? history.name;
    history.personRule = reapplies.find((r) => r.keys.some((k) => history.keys.includes(k))) ?? null;
  }
  return { byKey, groups, reapplies };
}

/* ------------------------------------------------------------------ */
/* Le même poste                                                       */
/* ------------------------------------------------------------------ */

/** La mention de genre d'un intitulé (« (m/f/d) », « H/F », « all genders ») — celle de `dedupe.title_key`. */
const GENDER = /\(?\b(?:[hfmwdxn](?:\/[hfmwdxn]){1,2}|all genders?)\b\)?/giu;
const YEAR = /^(?:19|20)\d\d$/;

/**
 * L'intitulé comparable d'un poste : celui du catalogue (`scraper/dedupe.py`, `title_key` : sans
 * casse, accents, ponctuation ni mention de genre), l'année en moins — le stage d'été 2027 est le
 * même stage que celui de 2026, c'est la date du refus qui dit s'il est loin. Égalité seulement,
 * jamais ressemblance : « Software Engineer Intern, London » n'est pas celui de Paris. La même
 * annonce vue sur deux sources a le même intitulé (`cluster_key` l'exige) ; la même adresse est la
 * même offre, déjà écartée (l'historique vu d'une offre ne parle que des AUTRES).
 */
export function postKey(title: string | null | undefined): string {
  return orgNameKey((title ?? "").replace(GENDER, " "))
    .split(" ")
    .filter((w) => w !== "" && !YEAR.test(w))
    .join(" ");
}

/** L'offre regardée : son intitulé, pour reconnaître le même poste ; son type, pour le nommer. */
export interface OfferPost {
  title: string;
  kind?: Kind | null;
}

/** Une candidature au même poste que l'offre : même intitulé comparable. */
function isSamePost(p: PastApplication, post: OfferPost): boolean {
  const key = postKey(post.title);
  return key !== "" && p.postKey === key;
}

const NOUN: Partial<Record<Kind, string>> = { internship: "stage", job: "poste", scholarship: "programme", excellence_program: "programme", research_program: "programme", lab_request: "demande" };

/** Le nom du poste dans une phrase : « stage », « poste » (par défaut), « programme ». */
function nounOf(post: OfferPost | null | undefined): string {
  return (post?.kind && NOUN[post.kind]) ?? "poste";
}

export function historyOf(company: string | null | undefined, index: HistoryIndex): CompanyHistory | null {
  const key = company ? orgNameKey(company) : "";
  return key ? index.byKey.get(key) ?? null : null;
}

/* ------------------------------------------------------------------ */
/* Délai de recandidature                                              */
/* ------------------------------------------------------------------ */

const WAIT = /^P(\d{1,3})([DWMY])$/;
const DAY_MS = 86_400_000;
const APPROX_DAYS: Record<string, number> = { D: 1, W: 7, M: 30.44, Y: 365.25 };

/** Un délai en jours, à peu près (pour comparer deux délais) ; null : mal formé. */
function waitDays(wait: string): number | null {
  const m = WAIT.exec(wait);
  return m ? Number(m[1]) * APPROX_DAYS[m[2]] : null;
}

/** Le jour où le délai est écoulé ; les mois et années sont calendaires (fin de mois tenue). */
export function addWait(from: string, wait: string): string | null {
  const m = WAIT.exec(wait);
  if (!m) return null;
  const n = Number(m[1]);
  const [y, mo, d] = from.slice(0, 10).split("-").map(Number);
  if (m[2] === "D" || m[2] === "W") {
    return new Date(Date.UTC(y, mo - 1, d) + n * (m[2] === "W" ? 7 : 1) * DAY_MS).toISOString().slice(0, 10);
  }
  const months = m[2] === "Y" ? n * 12 : n;
  const target = new Date(Date.UTC(y, mo - 1 + months, 1));
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  return new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth(), Math.min(d, last))).toISOString().slice(0, 10);
}

/** Ce que disent les annonces de l'entreprise (et celle de l'offre ouverte) : le plus long délai, sinon une règle de saison. */
export function postingRuleOf(history: CompanyHistory, extra?: PostingRule | null): Exclude<ReapplyRule, { from: "person" }> | null {
  const rules = [...history.postingRules, ...(extra?.quote?.trim() ? [extra] : [])];
  let best: { days: number; rule: PostingRule } | null = null;
  for (const rule of rules) {
    const days = rule.wait ? waitDays(rule.wait) : null;
    if (days !== null && (!best || days > best.days)) best = { days, rule };
  }
  if (best) return { from: "posting", wait: best.rule.wait!, quote: best.rule.quote };
  const season = rules.find((r) => r.wait === null);
  return season ? { from: "season", quote: season.quote } : null;
}

/** Le délai qui compte : celui de la personne ; sinon celui des annonces. */
function ruleOf(history: CompanyHistory, extra: PostingRule | null | undefined): ReapplyRule | null {
  if (history.personRule) return { from: "person", months: history.personRule.months, note: history.personRule.note };
  return postingRuleOf(history, extra);
}

/**
 * L'historique vu d'une offre (`opportunityId` ; null : l'entreprise seule) : ses autres
 * candidatures dans l'entreprise, le délai qui compte, et le jour où il est écoulé — compté depuis
 * la dernière trace datée de la dernière candidature TERMINÉE (le refus, s'il est daté : le plus
 * prudent). Une candidature encore en cours ne fait partir aucun délai : c'est une double
 * candidature, elle se dit. `rule` : ce que l'annonce de l'offre ouverte énonce, quand on le sait.
 * `post` : l'intitulé et le type de l'offre, pour reconnaître le même poste (`same`).
 */
export function standingOf(
  company: string | null | undefined,
  opportunityId: string | null,
  index: HistoryIndex,
  rule?: PostingRule | null,
  post?: OfferPost | null,
): OfferStanding | null {
  const history = historyOf(company, index);
  if (!history) return null;
  const others = history.applications.filter((p) => p.opportunityId !== opportunityId);
  const sent = others.filter((p) => p.sent);
  const ended = sent.filter((p) => !p.active);
  const effective = ruleOf(history, rule);
  const last = latest(ended.map((p) => p.lastOn));
  let reapplyOn: string | null = null;
  if (last && effective?.from === "person") reapplyOn = effective.months === 0 ? last : addWait(last, `P${effective.months}M`);
  else if (last && effective?.from === "posting") reapplyOn = addWait(last, effective.wait);
  const same = post ? sent.filter((p) => isSamePost(p, post)) : [];
  const name = company?.trim().replace(/\s+/g, " ") || history.name;
  return { history, name, others, sent, active: sent.filter((p) => p.active), ended, rule: effective, reapplyOn, same, noun: nounOf(post) };
}

/* ------------------------------------------------------------------ */
/* Ce qui se dit                                                       */
/* ------------------------------------------------------------------ */

const SHORT = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", timeZone: "UTC" });
const at = (d: string): Date => new Date(`${d}T12:00:00Z`);
const daysBetween = (from: string, to: string): number => Math.round((at(to).getTime() - at(from).getTime()) / DAY_MS);

/** « Refus après le test HackerRank » → « refus après le test HackerRank » : la casse des noms propres reste. */
const lowerFirst = (text: string): string => text.charAt(0).toLowerCase() + text.slice(1);

/** Fin de phrase : un mois abrégé (« oct. ») porte déjà son point. */
const end = (text: string): string => (text.endsWith(".") ? text : `${text}.`);

/** « 12 mars » */
export function shortDay(d: string): string {
  return SHORT.format(at(d));
}

/** « 12/03 » cette année-ci ; « 12/03/2025 », « 12/03/2027 » une autre année — jamais deux « 12/03 » qui se confondent. */
export function numericDay(d: string, today: string): string {
  const [y, m, day] = d.slice(0, 10).split("-");
  return y === today.slice(0, 4) ? `${day}/${m}` : `${day}/${m}/${y}`;
}

const TITLE_MAX = 28;

/** Un intitulé assez court pour une marque : coupé au dernier mot qui tient, avec « … ». Le détail le dit en entier. */
function shortTitle(title: string): string {
  const t = title.trim().replace(/\s+/g, " ");
  if (t.length <= TITLE_MAX) return t;
  const cut = t.slice(0, TITLE_MAX + 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > 8 ? cut.slice(0, space) : t.slice(0, TITLE_MAX)).replace(/[\s,;:·–-]+$/u, "")}…`;
}

/** « dans 11 j », « dans 2 mois » */
function within(from: string, to: string): string {
  const n = daysBetween(from, to);
  if (n < 31) return `dans ${n} j`;
  const months = Math.round(n / 30.44);
  return `dans ${months} mois`;
}

const REACH_PHRASE: Partial<Record<Step, string>> = {
  oa: "après le test en ligne",
  phone_screen: "après l'appel de présélection",
  final_round: "après le dernier tour",
  offer: "après l'offre",
};

/** Où une candidature s'est arrêtée : « Refus après le test en ligne », « Refus sur dossier ». */
export function blockLabel(p: PastApplication): string {
  const head = p.outcome === "ghosted" ? "Sans nouvelles" : "Refus";
  if (!p.reached || (REACH[p.reached] ?? 0) <= REACH.replied!) return `${head} ${p.outcome === "ghosted" ? "après l'envoi" : "sur dossier"}`;
  if (p.reached === "tech_interview") return `${head} ${p.interviews > 1 ? `après ${p.interviews} entretiens techniques` : p.interviews === 1 ? "après l'entretien technique" : "après l'entretien"}`;
  if (p.reached === "oa" && p.testPlatform) return `${head} après le test ${p.testPlatform}`;
  return `${head} ${REACH_PHRASE[p.reached] ?? `après « ${STEP_LABELS[p.reached]} »`}`;
}

/** Une ligne de l'historique : « Quant Trader · envoyée le 13 oct. », « … · refus après le test en ligne, le 20 mars ». */
export function pastLine(p: PastApplication): string {
  if (!p.sent) return `${p.title} · ${STEP_LABELS[p.step].toLowerCase()}`;
  if (p.outcome === "offer") return `${p.title} · offre${p.endedOn ? ` le ${shortDay(p.endedOn)}` : ""}`;
  if (p.outcome) return `${p.title} · ${lowerFirst(blockLabel(p))}${p.endedOn ? `, le ${shortDay(p.endedOn)}` : ""}`;
  const where = p.reached && p.reached !== "sent" ? ` · ${STEP_LABELS[p.reached].toLowerCase()}` : "";
  return `${p.title} · envoyée${p.sentOn ? ` le ${shortDay(p.sentOn)}` : ""}${where}`;
}

/** L'état d'une candidature dans le panneau : « Wishlist », « En cours · test en ligne », « Refus après le test en ligne ». */
export function pastStatus(p: PastApplication): string {
  if (!p.sent) return STEP_LABELS[p.step];
  if (p.outcome === "offer") return "Offre reçue";
  if (p.outcome) return blockLabel(p);
  return p.reached && p.reached !== "sent" ? `En cours · ${STEP_LABELS[p.reached].toLowerCase()}` : "En cours";
}

/** Ses dates : « envoyée le 1 févr. · refus le 20 mars » ; vide quand aucune n'est connue. */
export function pastDates(p: PastApplication): string {
  const parts: string[] = [];
  if (p.sentOn) parts.push(`envoyée le ${shortDay(p.sentOn)}`);
  if (p.outcome && p.endedOn) parts.push(`${p.outcome === "offer" ? "offre" : p.outcome === "ghosted" ? "dernière trace" : "refus"} le ${shortDay(p.endedOn)}`);
  else if (p.active && p.lastOn && p.lastOn !== p.sentOn) parts.push(`dernière étape le ${shortDay(p.lastOn)}`);
  const text = parts.join(" · ");
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : "";
}

/** Le délai en mots : « 8 mois », « 90 jours », « 4 semaines », « 1 an ». */
export function waitWords(wait: string): string {
  const m = WAIT.exec(wait);
  if (!m) return wait;
  const n = Number(m[1]);
  const unit = { D: n > 1 ? "jours" : "jour", W: n > 1 ? "semaines" : "semaine", M: "mois", Y: n > 1 ? "ans" : "an" }[m[2]];
  return `${n} ${unit}`;
}

/** D'où vient le délai, en une phrase : « 8 mois, d'après l'annonce : « … » », « 6 mois, noté par toi ». */
export function ruleLine(rule: ReapplyRule): string {
  if (rule.from === "person") return rule.months === 0 ? "Aucun délai, noté par toi." : `${rule.months} mois entre deux candidatures, noté par toi.`;
  if (rule.from === "posting") return `${waitWords(rule.wait)} entre deux candidatures, d'après une annonce : « ${rule.quote} »`;
  return `Une candidature par saison, d'après une annonce : « ${rule.quote} »`;
}

/** Quand retenter, en une phrase ; null : on ne le sait pas. */
export function reapplyLine(s: OfferStanding, today: string): string | null {
  if (!s.reapplyOn) return null;
  return s.reapplyOn <= today ? end(`Tu peux repostuler depuis le ${shortDay(s.reapplyOn)}`) : `Repostuler possible à partir du ${shortDay(s.reapplyOn)} (${within(today, s.reapplyOn)}).`;
}

/** `same` : le même poste qu'une candidature déjà partie — dit plus fort (jamais en rouge : aucun effet sur la note). */
export type MarkTone = "active" | "past" | "wait" | "ready" | "same";

export interface OfferMark {
  /** La marque, courte (une ligne d'une liste dense). */
  text: string;
  tone: MarkTone;
  /** Le détail, en phrases (survol, lecteur d'écran). */
  detail: string;
}

/**
 * La marque d'une offre : ce que ses AUTRES candidatures dans l'entreprise disent, avec la dernière
 * issue et sa date en clair (« Refus le 12/03 pour SDE Intern · repostuler dès le 12/09 »). Le même
 * poste qu'une candidature déjà partie passe devant tout et se dit plus fort (« Même stage que le
 * refus du 12/03 »). null : aucune n'est partie (la Wishlist et les dossiers en préparation ne se
 * disent pas ici).
 */
export function offerMark(s: OfferStanding, today: string): OfferMark | null {
  if (s.sent.length === 0) return null;
  const lines = s.sent.slice(0, 3).map(pastLine);
  const more = s.sent.length > 3 ? ` (et ${s.sent.length - 3} autre${s.sent.length > 4 ? "s" : ""})` : "";
  const when = reapplyLine(s, today);
  const ruleText = s.rule ? ruleLine(s.rule) : null;
  const same = s.same[0];
  const detail = [same ? sameSentence(s, same) : null, end(`Chez ${s.name} : ${lines.join(" ; ")}${more}`), when, ruleText].filter(Boolean).join(" ");
  const tail = s.reapplyOn && s.reapplyOn > today ? ` · repostuler dès le ${numericDay(s.reapplyOn, today)}` : "";
  if (same) return { text: `${sameHead(s, same, today)}${same.active ? "" : tail}`, tone: "same", detail };
  if (s.active.length > 0) {
    const n = s.active.length;
    // La dernière issue se dit aussi : « Candidature en cours · refus le 12/03 ».
    const last = s.ended[0];
    const issue = last ? ` · ${lowerFirst(issueWords(last, today))}` : "";
    return { text: n > 1 ? `${n} candidatures en cours${issue}` : last ? `Candidature en cours${issue}` : `Candidature en cours pour ${shortTitle(s.active[0].title)}`, tone: "active", detail };
  }
  const last = s.ended[0];
  const head = endedHead(last, today);
  if (s.reapplyOn && s.reapplyOn > today) return { text: `${head}${tail}`, tone: "wait", detail };
  if (s.reapplyOn) return { text: `${head} · tu peux repostuler`, tone: "ready", detail };
  if (s.rule?.from === "season") return { text: `${head} · une candidature par saison`, tone: "past", detail };
  return { text: head, tone: "past", detail };
}

/** La dernière issue, sans le poste : « Refus le 12/03 », « Offre reçue le 10/06 », « Sans nouvelles depuis le 01/02 ». */
function issueWords(p: PastApplication, today: string): string {
  const on = p.endedOn ?? p.lastOn;
  if (p.outcome === "ghosted") return `Sans nouvelles${p.sentOn ? ` depuis le ${numericDay(p.sentOn, today)}` : ""}`;
  const date = on ? ` le ${numericDay(on, today)}` : "";
  return p.outcome === "offer" ? `Offre reçue${date}` : `Refus${date}`;
}

/** « Refus le 12/03 pour SDE Intern », « Postulé le 01/02 pour SDE Intern · sans nouvelles », « Offre reçue le 10/06 pour … ». */
function endedHead(p: PastApplication, today: string): string {
  const title = shortTitle(p.title);
  if (p.outcome === "ghosted") return `Postulé${p.sentOn ? ` le ${numericDay(p.sentOn, today)}` : ""} pour ${title} · sans nouvelles`;
  const on = p.endedOn ?? p.lastOn;
  const date = on ? ` le ${numericDay(on, today)}` : "";
  return p.outcome === "offer" ? `Offre reçue${date} pour ${title}` : `Refus${date} pour ${title}`;
}

/** La marque du même poste : « Même stage que le refus du 12/03 », « Déjà postulé à ce même stage le 03/10 ». */
function sameHead(s: OfferStanding, p: PastApplication, today: string): string {
  const on = p.endedOn ?? p.lastOn;
  if (p.active) return `Déjà postulé à ce même ${s.noun}${p.sentOn ? ` le ${numericDay(p.sentOn, today)}` : ""}`;
  if (p.outcome === "rejected") return on ? `Même ${s.noun} que le refus du ${numericDay(on, today)}` : `Même ${s.noun}, déjà refusé`;
  if (p.outcome === "offer") return `Même ${s.noun} : offre reçue${on ? ` le ${numericDay(on, today)}` : ""}`;
  return `Même ${s.noun}, postulé${p.sentOn ? ` le ${numericDay(p.sentOn, today)}` : ""} · sans nouvelles`;
}

/** La première phrase du détail : « Même stage que ta candidature refusée le 12 mars. » */
function sameSentence(s: OfferStanding, p: PastApplication): string {
  const on = p.endedOn ?? p.lastOn;
  const state =
    p.active ? `envoyée${p.sentOn ? ` le ${shortDay(p.sentOn)}` : ""}, toujours en cours`
    : p.outcome === "rejected" ? `refusée${on ? ` le ${shortDay(on)}` : ""}`
    : p.outcome === "offer" ? `qui a reçu une offre${on ? ` le ${shortDay(on)}` : ""}`
    : `restée sans nouvelles${p.sentOn ? ` (envoyée le ${shortDay(p.sentOn)})` : ""}`;
  return end(`Même ${s.noun} que ta candidature ${state}`);
}

/** « refus le 1 oct. », « envoyée le 3 oct. » — la dernière candidature, pour une question. */
function lastFact(p: PastApplication): string {
  if (p.outcome === "rejected") return `refus${p.endedOn ? ` le ${shortDay(p.endedOn)}` : ""}`;
  if (p.outcome === "ghosted") return `sans nouvelles${p.endedOn ? ` depuis le ${shortDay(p.endedOn)}` : ""}`;
  if (p.outcome === "offer") return `offre${p.endedOn ? ` le ${shortDay(p.endedOn)}` : ""}`;
  return `envoyée${p.sentOn ? ` le ${shortDay(p.sentOn)}` : ""}`;
}

function source(rule: ReapplyRule): string {
  return rule.from === "person"
    ? rule.months === 0 ? "Tu as noté qu'elle n'impose aucun délai." : `Tu as noté ${rule.months} mois entre deux candidatures.`
    : `Son annonce dit : « ${rule.quote} »`;
}

/**
 * La question avant que le copilote prépare une candidature : le délai n'est pas écoulé, ou
 * l'entreprise limite les candidatures par saison et une est déjà partie. null : rien à demander.
 * Une question, jamais un refus définitif : la personne juge (« for this position » ou toute
 * l'entreprise, OA passé ou non — Kairo ne le sait pas).
 */
export function reapplyQuestion(s: OfferStanding, today: string): string | null {
  const facts = tooEarlyFacts(s, today);
  return facts ? `${facts} Préparer quand même ?` : null;
}

/** Le refus du serveur sans confirmation (409 `reapply_too_early`) : les mêmes faits, en consigne. */
export function reapplyRefusal(s: OfferStanding, today: string): string | null {
  const facts = tooEarlyFacts(s, today);
  return facts ? `${facts} Confirme pour préparer quand même.` : null;
}

/**
 * Les faits qui précèdent la question : le même poste déjà tenté (le fait d'abord, même sans délai
 * connu), puis la règle, la dernière candidature terminée et le jour où repostuler.
 */
function tooEarlyFacts(s: OfferStanding, today: string): string | null {
  const name = s.name;
  // Le même poste qu'un REFUS : la question, même sans délai connu. Encore en cours, c'est une
  // double candidature — la marque le dit, rien n'est retenu (règle du 20/10).
  const same = s.same.find((p) => p.outcome === "rejected");
  const sameFact = same ? `Tu as déjà postulé à ce même ${s.noun} chez ${name} : ${end(lastFact(same))}` : null;
  const last = s.ended[0];
  if (!last || !s.rule) return sameFact;
  const lastLine = end(`Ta dernière candidature : ${lastFact(last)}`);
  if (s.reapplyOn) {
    if (s.reapplyOn <= today) return sameFact;
    const when = end(`Repostuler possible à partir du ${shortDay(s.reapplyOn)}`);
    return sameFact ? `${sameFact} ${source(s.rule)} ${when}` : `Trop tôt pour repostuler chez ${name} ? ${source(s.rule)} ${lastLine} ${when}`;
  }
  if (s.rule.from !== "season") return sameFact;
  return sameFact ? `${sameFact} ${name} limite les candidatures par saison. ${source(s.rule)}` : `${name} limite les candidatures par saison. ${source(s.rule)} ${lastLine}`;
}

/** Ce que la file « À envoyer » dit d'une ligne retenue (même poste refusé, délai pas écoulé, règle de saison). */
export function tooEarlyLine(s: OfferStanding): string {
  const same = s.same.find((p) => p.outcome === "rejected");
  if (same) {
    const on = same.endedOn ?? same.lastOn;
    return `même ${s.noun} que le refus${on ? ` du ${shortDay(on)}` : ""} chez ${s.name} : confirme depuis la fiche`;
  }
  const last = s.ended[0];
  const fact = last ? `${lastFact(last)} chez ${s.name} · ` : "";
  return s.reapplyOn
    ? `${fact}repostuler${fact ? "" : ` chez ${s.name}`} possible le ${shortDay(s.reapplyOn)} : confirme depuis la fiche`
    : `${fact}${s.name} limite les candidatures par saison : confirme depuis la fiche`;
}

/** Ce que la file dit d'une double candidature (elle reste dans le lot). */
export function doubleLine(s: OfferStanding): string | null {
  const n = s.active.length;
  if (n === 0) return null;
  const last = s.ended[0];
  const fact = last ? ` · ${lastFact(last)}` : "";
  return `${n > 1 ? `${n} candidatures en cours` : "candidature en cours"} chez ${s.name}${fact}`;
}

/**
 * Le plafond de candidatures de l'entreprise (« a maximum of 2 applications », migration 111),
 * dit dans l'historique : le plus strict lu dans une de ses annonces, et ce qui est déjà parti.
 * `caps` : les offres de l'entreprise (ses candidatures, et l'offre ouverte) → plafond, avec sa
 * phrase. null : aucune de ses annonces n'en énonce.
 */
export function capLine(history: CompanyHistory, caps: Readonly<Record<string, { max: number; quote: string }>>): string | null {
  let best: { max: number; quote: string } | null = null;
  for (const cap of Object.values(caps)) {
    if (Number.isInteger(cap.max) && cap.max >= 1 && cap.quote.trim() && (!best || cap.max < best.max)) best = cap;
  }
  if (!best) return null;
  const sent = history.applications.filter((p) => p.sent).length;
  const s = best.max > 1 ? "s" : "";
  return `${history.name} accepte ${best.max} candidature${s} au plus (son annonce : « ${best.quote.trim()} ») : ${sent === 0 ? "tu n'en as envoyé aucune" : `tu en as envoyé ${sent}`}.`;
}

/* ------------------------------------------------------------------ */
/* Repostuler                                                          */
/* ------------------------------------------------------------------ */

export interface RepostulerCompany {
  history: CompanyHistory;
  /** Le refus le plus récent. */
  refusal: PastApplication;
  reapplyOn: string;
  rule: ReapplyRule;
}

/**
 * Les entreprises de la liste « Repostuler » : la dernière candidature terminée est un refus,
 * aucune n'est en cours, et le délai CONNU est écoulé — la date de recandidature la plus ancienne
 * d'abord. Sans délai connu : pas proposée (« refus il y a deux jours » n'est pas une invitation).
 * Une règle de saison non plus. Une entreprise qui a fait une offre depuis n'y est pas.
 */
export function repostulerCompanies(index: HistoryIndex, today: string): RepostulerCompany[] {
  const out: RepostulerCompany[] = [];
  for (const history of new Set(index.byKey.values())) {
    const s = standingOf(history.name, null, index);
    if (!s || s.active.length > 0 || !s.reapplyOn || s.reapplyOn > today || !s.rule) continue;
    const refusal = s.ended[0];
    if (refusal?.outcome !== "rejected") continue;
    out.push({ history, refusal, reapplyOn: s.reapplyOn, rule: s.rule });
  }
  return out.sort((a, b) => a.reapplyOn.localeCompare(b.reapplyOn) || a.history.name.localeCompare(b.history.name));
}
