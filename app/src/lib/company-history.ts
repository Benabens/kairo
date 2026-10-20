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
import type { Application, ApplicationEvent } from "./types";

/* ------------------------------------------------------------------ */
/* Entrées                                                             */
/* ------------------------------------------------------------------ */

/** Une candidature du compte, avec ce qu'il faut de son offre. */
export interface HistoryEntry {
  opportunityId: string;
  company: string;
  title: string;
  application: Application;
  events: readonly ApplicationEvent[];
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
}

/* ------------------------------------------------------------------ */
/* Construction                                                        */
/* ------------------------------------------------------------------ */

/** Ordre des étapes franchies après l'envoi : l'étape atteinte est la plus haute. */
const REACH: Partial<Record<Step, number>> = {
  sent: 1, followed_up: 2, replied: 3, oa: 4, phone_screen: 5, tech_interview: 6, final_round: 7, offer: 8,
};
const OUTCOMES: readonly Step[] = ["rejected", "ghosted", "offer"];

const day = (iso: string | null | undefined): string | null => (typeof iso === "string" && iso.length >= 10 ? iso.slice(0, 10) : null);
const latest = (days: (string | null)[]): string | null => days.reduce<string | null>((a, b) => (b && (!a || b > a) ? b : a), null);
const earliest = (days: (string | null)[]): string | null => days.reduce<string | null>((a, b) => (b && (!a || b < a) ? b : a), null);

function pastOf(entry: HistoryEntry): PastApplication | null {
  const { application: app } = entry;
  const events = [...entry.events];
  const step = currentStepOf(app, events);
  const stepsSeen = events.map((e) => e.step).filter(isStep);
  const reachedRank = Math.max(0, ...[step, ...stepsSeen].map((s) => REACH[s] ?? 0));
  const outcome = (OUTCOMES as Step[]).includes(step) ? (step as Outcome) : null;
  const sent = reachedRank > 0 || outcome !== null || Boolean(app.appliedAt || app.submittedAt);
  // Une offre ignorée dans l'Inbox n'est pas une candidature.
  if (step === "ignored" && !sent) return null;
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
    sent,
    active: sent && outcome === null,
    step,
    reached,
    interviews: events.filter((e) => e.step === "tech_interview").length,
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
 */
export function standingOf(
  company: string | null | undefined,
  opportunityId: string | null,
  index: HistoryIndex,
  rule?: PostingRule | null,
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
  return { history, others, sent, active: sent.filter((p) => p.active), ended, rule: effective, reapplyOn };
}

/* ------------------------------------------------------------------ */
/* Ce qui se dit                                                       */
/* ------------------------------------------------------------------ */

const MONTH = new Intl.DateTimeFormat("fr-FR", { month: "long", timeZone: "UTC" });
const MONTH_YEAR = new Intl.DateTimeFormat("fr-FR", { month: "long", year: "numeric", timeZone: "UTC" });
const SHORT = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", timeZone: "UTC" });
const at = (d: string): Date => new Date(`${d}T12:00:00Z`);
const daysBetween = (from: string, to: string): number => Math.round((at(to).getTime() - at(from).getTime()) / DAY_MS);

/** Fin de phrase : un mois abrégé (« oct. ») porte déjà son point. */
const end = (text: string): string => (text.endsWith(".") ? text : `${text}.`);

/** « 12 mars » */
export function shortDay(d: string): string {
  return SHORT.format(at(d));
}

/** « en mars », ou « en mars 2026 » quand c'est loin (plus de dix mois). */
function inMonth(d: string, today: string): string {
  return `en ${(daysBetween(d, today) > 300 ? MONTH_YEAR : MONTH).format(at(d))}`;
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
  if (p.reached === "tech_interview") return `${head} ${p.interviews > 1 ? `après ${p.interviews} entretiens techniques` : "après l'entretien technique"}`;
  return `${head} ${REACH_PHRASE[p.reached] ?? `après « ${STEP_LABELS[p.reached]} »`}`;
}

/** Une ligne de l'historique : « Quant Trader · envoyée le 13 oct. », « … · refus après le test en ligne, le 20 mars ». */
export function pastLine(p: PastApplication): string {
  if (!p.sent) return `${p.title} · ${STEP_LABELS[p.step].toLowerCase()}`;
  if (p.outcome === "offer") return `${p.title} · offre${p.endedOn ? ` le ${shortDay(p.endedOn)}` : ""}`;
  if (p.outcome) return `${p.title} · ${blockLabel(p).toLowerCase()}${p.endedOn ? `, le ${shortDay(p.endedOn)}` : ""}`;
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

export type MarkTone = "active" | "past" | "wait" | "ready";

export interface OfferMark {
  /** La marque, courte (une ligne d'une liste dense). */
  text: string;
  tone: MarkTone;
  /** Le détail, en phrases (survol, lecteur d'écran). */
  detail: string;
}

/**
 * La marque d'une offre : ce que ses AUTRES candidatures dans l'entreprise disent. null : aucune
 * n'est partie (la Wishlist et les dossiers en préparation ne se disent pas ici).
 */
export function offerMark(s: OfferStanding, today: string): OfferMark | null {
  if (s.sent.length === 0) return null;
  const lines = s.sent.slice(0, 3).map(pastLine);
  const more = s.sent.length > 3 ? ` (et ${s.sent.length - 3} autre${s.sent.length > 4 ? "s" : ""})` : "";
  const when = reapplyLine(s, today);
  const ruleText = s.rule ? ruleLine(s.rule) : null;
  const detail = [end(`Chez ${s.history.name} : ${lines.join(" ; ")}${more}`), when, ruleText].filter(Boolean).join(" ");
  if (s.active.length > 0) {
    const n = s.active.length;
    return { text: n > 1 ? `${n} candidatures en cours` : "Candidature en cours", tone: "active", detail };
  }
  const last = s.ended[0];
  const on = last.endedOn ?? last.lastOn;
  const head =
    last.outcome === "offer" ? `Offre reçue${on ? ` ${inMonth(on, today)}` : ""}`
    : last.outcome === "ghosted" ? "Sans nouvelles"
    : `Refus${on ? ` ${inMonth(on, today)}` : ""}`;
  if (s.reapplyOn && s.reapplyOn > today) return { text: `${head} · repostuler ${within(today, s.reapplyOn)}`, tone: "wait", detail };
  if (s.reapplyOn) return { text: `${head} · tu peux repostuler`, tone: "ready", detail };
  if (s.rule?.from === "season") return { text: `${head} · une candidature par saison`, tone: "past", detail };
  return { text: last.outcome === "offer" ? head : `Déjà postulé · ${head.charAt(0).toLowerCase()}${head.slice(1)}`, tone: "past", detail };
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

/** Les faits qui précèdent la question : la règle, la dernière candidature terminée, le jour où repostuler. */
function tooEarlyFacts(s: OfferStanding, today: string): string | null {
  const last = s.ended[0];
  if (!last || !s.rule) return null;
  const name = s.history.name;
  const lastLine = end(`Ta dernière candidature : ${lastFact(last)}`);
  if (s.reapplyOn) {
    if (s.reapplyOn <= today) return null;
    return `Trop tôt pour repostuler chez ${name} ? ${source(s.rule)} ${lastLine} ${end(`Repostuler possible à partir du ${shortDay(s.reapplyOn)}`)}`;
  }
  return s.rule.from === "season" ? `${name} limite les candidatures par saison. ${source(s.rule)} ${lastLine}` : null;
}

/** Ce que la file « À envoyer » dit d'une ligne retenue pour un délai pas écoulé. */
export function tooEarlyLine(s: OfferStanding): string {
  return s.reapplyOn ? `repostuler chez ${s.history.name} possible le ${shortDay(s.reapplyOn)} : confirme depuis la fiche` : `${s.history.name} limite les candidatures par saison : confirme depuis la fiche`;
}

/** Ce que la file dit d'une double candidature (elle reste dans le lot). */
export function doubleLine(s: OfferStanding): string | null {
  const n = s.active.length;
  if (n === 0) return null;
  return n > 1 ? `${n} candidatures en cours chez ${s.history.name}` : `candidature en cours chez ${s.history.name}`;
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
