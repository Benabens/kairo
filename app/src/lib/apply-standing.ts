/**
 * La file « prochaines offres à candidater » (décisions de Ben du 04/11/2026) — module PUR, la
 * RÉFÉRENCE de `inbox_standing` (migration 199) : la base doit rendre exactement ce que rend
 * `applyStandingOf` sur les mêmes lignes (test différentiel `apply-standing-sql.test.mts`).
 *
 * Pour chaque offre, trois choses, jamais un masque :
 *  - `appliedCompany` : combien de candidatures du compte sont PARTIES dans la même firme, la
 *    dernière date et la dernière étape. Firme = nom normalisé + alias EXPLICITES (catalogue
 *    `company_alias` et Réseau du compte, réunis par `kairo_company_groups`) — jamais une
 *    ressemblance ;
 *  - `flag` : « interdit », « limite atteinte N/N » ou « attendre jusqu'au … », seulement avec
 *    une règle sourcée et vérifiée (`company_apply_policy`), selon le statut (refus, test passé)
 *    et la date (délai écoulé : plus rien). Le délai noté par la personne (150) prime pour elle
 *    sur les délais de la firme. Sans règle : null — l'offre est candidatable ;
 *  - `apply` : l'adresse directe du formulaire (jamais un agrégateur quand une copie directe est
 *    connue), la plateforme, et « compte requis » (un badge, jamais un filtre).
 *
 * AUCUN effet sur la note. Vocabulaire et mots à l'écran : `inboxMarkOf` (plus bas).
 */
import { accountRequired, aggregatorOf, platformOfOffer } from "./ats";
import { addWait, numericDay, postKey, waitWords } from "./company-history";
import { isOfficialUrl } from "./official-form";
import { orgNameKey } from "./reseau/capture";

/* ------------------------------------------------------------------ */
/* Ce que la base rend (et ce que la référence calcule)                */
/* ------------------------------------------------------------------ */

export type FlagKind = "forbidden" | "limit" | "wait";

export interface AppliedCompany {
  count: number;
  /** Date d'envoi de la dernière candidature (sinon sa dernière trace), AAAA-MM-JJ. */
  lastOn: string | null;
  /** Son étape (`application.current_step`, sinon la colonne du Pipeline). */
  lastStep: string;
  lastTitle: string;
}

export interface ApplyFlag {
  kind: FlagKind;
  /** Candidatures comptées par le plafond (limit seulement). */
  count: number | null;
  max: number | null;
  /** Jour où le délai est écoulé (wait seulement). */
  until: string | null;
  /** Le délai noté par la personne, en mois (source « person »). */
  months: number | null;
  /** La phrase source (ou la note de la personne) ; l'adresse de la page qui la porte. */
  quote: string | null;
  url: string | null;
  source: "posting" | "careers" | "person";
}

export interface ApplyTarget {
  url: string | null;
  via: "direct" | "catalogue" | null;
  platform: string | null;
  accountRequired: boolean;
}

export interface ApplyStanding {
  appliedCompany: AppliedCompany | null;
  flag: ApplyFlag | null;
  apply: ApplyTarget;
  /** Faits vérifiés : classement déterministe et formulaire réellement relevé. */
  badges?: { visaRequired: boolean; videoRequired: boolean };
}

/* ------------------------------------------------------------------ */
/* Entrées (les lignes telles que la base les tient)                   */
/* ------------------------------------------------------------------ */

export interface StandingOffer {
  id: string;
  company: string | null;
  title: string | null;
  url: string | null;
  source: string | null;
  duplicate_of: string | null;
  apply_limit_quote: string | null;
  reapply_quote: string | null;
  rank_flags?: string[] | null;
}

/** Une ligne du catalogue liée à l'offre par `duplicate_of` (sa ligne gardée, ou une copie). */
export interface StandingCopy {
  id: string;
  url: string | null;
  source: string | null;
  duplicate_of: string | null;
  scraped_at: string;
}

/** Même annonce à travers sa ligne gardée et sa copie directe/agrégateur (miroir de `kairo_same_posting`). */
export function samePosting(a: Pick<StandingCopy, "id" | "duplicate_of">, b: Pick<StandingCopy, "id" | "duplicate_of">): boolean {
  return (a.duplicate_of ?? a.id) === (b.duplicate_of ?? b.id);
}

export interface StandingApplication {
  id: string;
  opportunity_id: string;
  status: string;
  current_step: string | null;
  apply_status: string | null;
  applied_at: string | null;
  submitted_at: string | null;
  last_contact_at: string | null;
  updated_at: string;
  /** De son offre. */
  company: string | null;
  title: string | null;
  apply_limit_quote: string | null;
  reapply_quote: string | null;
  dossier?: unknown;
}

export interface StandingEvent {
  application_id: string;
  step: string;
  occurred_at: string;
}

export interface StandingPolicy {
  id: string;
  firm_key: string;
  rule: "limit" | "after_application" | "after_rejection" | "after_test";
  max_applications: number | null;
  period: string | null;
  cooldown: string | null;
  reapply_on: string | null;
  scope: "firm" | "post" | "family";
  source_quote: string;
  source_url: string;
  source_kind: "posting" | "careers";
}

export interface StandingReapply {
  match_key: string;
  months: number;
  note: string | null;
  updated_at: string;
}

export interface StandingSources {
  offers: readonly StandingOffer[];
  copies: readonly StandingCopy[];
  applications: readonly StandingApplication[];
  events: readonly StandingEvent[];
  /** `kairo_company_groups()` : clé → clé du groupe (les clés seules n'y sont pas). */
  groups: readonly { match_key: string; group_key: string }[];
  /** Règles VÉRIFIÉES (la RLS ne montre que celles-là). */
  policies: readonly StandingPolicy[];
  reapplies: readonly StandingReapply[];
  today: string;
}

/* ------------------------------------------------------------------ */
/* Règles                                                              */
/* ------------------------------------------------------------------ */

/** Les étapes d'une candidature partie (comme `inbox_standing`) : envoyée, suivie, ou terminée. */
const SENT_STEPS = new Set(["sent", "followed_up", "replied", "oa", "oa_done", "phone_screen", "tech_interview", "final_round", "offer", "rejected", "ghosted"]);
const TEST_DONE_STEPS = new Set(["oa_done", "phone_screen", "tech_interview", "final_round", "offer"]);
const TEST_EVENT_STEPS = new Set(["oa_done", "phone_screen", "tech_interview", "final_round"]);
const ENDED_STEPS = new Set(["rejected", "ghosted", "offer"]);
const LEGACY_STEP: Record<string, string> = {
  applied: "sent", followed_up: "followed_up", replied: "replied", interview: "tech_interview",
  offer: "offer", rejected: "rejected", ghosted: "ghosted", ignored: "ignored",
};

const day = (v: string | null | undefined): string | null => (typeof v === "string" && v.length >= 10 ? v.slice(0, 10) : null);
const maxDay = (...days: (string | null)[]): string | null => days.reduce<string | null>((a, b) => (b && (!a || b > a) ? b : a), null);
const minDay = (...days: (string | null)[]): string | null => days.reduce<string | null>((a, b) => (b && (!a || b < a) ? b : a), null);

/** Le jour `wait` avant `today` (`kairo_window_start`) : `cycle` = 12 mois ; null : pas de fenêtre. */
export function windowStart(today: string, period: string | null): string | null {
  if (period === null) return null;
  const m = /^P(\d{1,3})([DWMY])$/.exec(period === "cycle" ? "P12M" : period);
  if (!m) return null;
  const n = Number(m[1]);
  const [y, mo, d] = today.split("-").map(Number);
  if (m[2] === "D" || m[2] === "W") {
    return new Date(Date.UTC(y, mo - 1, d) - n * (m[2] === "W" ? 7 : 1) * 86_400_000).toISOString().slice(0, 10);
  }
  const months = m[2] === "Y" ? n * 12 : n;
  const target = new Date(Date.UTC(y, mo - 1 - months, 1));
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  return new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth(), Math.min(d, last))).toISOString().slice(0, 10);
}

/** 12 mois avant un jour (`reapply_on - interval '12 months'`). */
const yearBefore = (d: string): string => windowStart(d, "P12M")!;

interface SentApp {
  id: string;
  opportunityId: string;
  step: string;
  gk: string;
  pk: string;
  title: string;
  limitQuote: string | null;
  reapplyQuote: string | null;
  sentOn: string | null;
  rejectedOn: string | null;
  testOn: string | null;
  lastOn: string | null;
  updatedAt: string;
}

/** `organization_match_key` du nom, puis son groupe (catalogue ∪ Réseau du compte). */
function groupKeyOf(name: string | null | undefined, groups: ReadonlyMap<string, string>): string {
  const key = orgNameKey(name ?? "");
  return groups.get(key) ?? key;
}

function applyTarget(o: StandingOffer, copies: readonly StandingCopy[]): ApplyTarget {
  let target: { url: string; source: string | null; via: "direct" | "catalogue" } | null = null;
  const own = (o.url ?? "").trim();
  if (own !== "" && aggregatorOf(own) === null) target = { url: own, source: o.source, via: "direct" };
  else {
    const kept = o.duplicate_of ? copies.find((c) => c.id === o.duplicate_of && isOfficialUrl(c.url)) : undefined;
    const copy = kept
      ? kept
      : copies
          .filter((c) => c.duplicate_of === o.id && isOfficialUrl(c.url))
          .sort((a, b) => Number((b.source ?? "").startsWith("ats:")) - Number((a.source ?? "").startsWith("ats:")) || b.scraped_at.localeCompare(a.scraped_at) || a.id.localeCompare(b.id))[0];
    if (copy) target = { url: (copy.url ?? "").trim(), source: copy.source, via: "catalogue" };
  }
  const platform = platformOfOffer({ source: target?.source ?? o.source, url: target?.url ?? o.url });
  return { url: target?.url ?? null, via: target?.via ?? null, platform, accountRequired: accountRequired(platform) };
}

const SEVERITY: Record<FlagKind, number> = { forbidden: 0, limit: 1, wait: 2 };

/** `order by x asc nulls last` — chaînes comparées par code (dates AAAA-MM-JJ, phrases). */
function ascNullsLast(a: string | null, b: string | null): number {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return a < b ? -1 : 1;
}

/** `order by x desc nulls last`. */
function descNullsLast(a: string | null, b: string | null): number {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return a > b ? -1 : 1;
}

/** Le calcul par offre — exactement `inbox_standing(ids, today)` (migration 199). */
export function applyStandingOf(src: StandingSources): Record<string, ApplyStanding> {
  const { today } = src;
  const groups = new Map(src.groups.map((g) => [g.match_key, g.group_key]));
  const eventsOf = new Map<string, StandingEvent[]>();
  for (const e of src.events) eventsOf.set(e.application_id, [...(eventsOf.get(e.application_id) ?? []), e]);

  const sent: SentApp[] = [];
  for (const a of src.applications) {
    const step = a.current_step && a.current_step !== "" ? a.current_step : (LEGACY_STEP[a.status] ?? "wishlist");
    const isSent = SENT_STEPS.has(step) || a.apply_status === "submitted" || a.applied_at !== null || a.submitted_at !== null;
    const gk = groupKeyOf(a.company, groups);
    if (!isSent || gk === "") continue;
    const ev = eventsOf.get(a.id) ?? [];
    const evDay = (pred: (s: string) => boolean, pick: typeof maxDay) => pick(...ev.filter((e) => pred(e.step)).map((e) => day(e.occurred_at)));
    const sentEv = evDay((s) => s === "sent", minDay);
    const rejectedEv = evDay((s) => s === "rejected", maxDay);
    const testEv = evDay((s) => TEST_EVENT_STEPS.has(s), maxDay);
    const lastEv = maxDay(...ev.map((e) => day(e.occurred_at)));
    const hadOa = ev.some((e) => e.step === "oa");
    const testDone = TEST_DONE_STEPS.has(step) || testEv !== null || (step === "rejected" && hadOa);
    sent.push({
      id: a.id,
      opportunityId: a.opportunity_id,
      step,
      gk,
      pk: postKey(a.title),
      title: a.title ?? "",
      limitQuote: a.apply_limit_quote,
      reapplyQuote: a.reapply_quote,
      sentOn: minDay(day(a.applied_at), day(a.submitted_at), sentEv),
      rejectedOn: step === "rejected" ? (rejectedEv ?? day(a.last_contact_at)) : null,
      testOn: testDone ? (testEv ?? day(a.last_contact_at) ?? lastEv) : null,
      lastOn: maxDay(day(a.applied_at), day(a.submitted_at), day(a.last_contact_at), lastEv),
      updatedAt: a.updated_at,
    });
  }

  // Le délai noté par la personne, par groupe : le plus récemment mis à jour.
  const person = new Map<string, StandingReapply>();
  for (const r of [...src.reapplies].sort((a, b) => b.updated_at.localeCompare(a.updated_at))) {
    const gk = groups.get(r.match_key) ?? r.match_key;
    if (!person.has(gk)) person.set(gk, r);
  }
  const policies = src.policies.map((p) => ({ ...p, gk: groups.get(p.firm_key) ?? p.firm_key }));

  const out: Record<string, ApplyStanding> = {};
  for (const o of src.offers) {
    const gk = groupKeyOf(o.company, groups);
    const pk = postKey(o.title);
    const others = sent.filter((s) => s.gk === gk && s.opportunityId !== o.id);
    const carries = (quote: string, a: string | null, b: string | null) => quote === a || quote === b;

    type Candidate = { kind: FlagKind; count: number | null; max: number | null; until: string | null; months: number | null; quote: string | null; url: string | null; source: ApplyFlag["source"] };
    const candidates: Candidate[] = [];
    for (const p of policies) {
      if (p.gk !== gk) continue;
      if (p.scope === "family" && !carries(p.source_quote, o.apply_limit_quote, o.reapply_quote)) continue;
      if (p.rule !== "limit" && person.has(gk)) continue;
      const inScope = others.filter(
        (s) => p.scope === "firm" || (p.scope === "post" && pk !== "" && s.pk === pk) || (p.scope === "family" && carries(p.source_quote, s.limitQuote, s.reapplyQuote)),
      );
      const since = windowStart(today, p.period);
      const n = inScope.filter((s) => p.rule === "limit" && (p.period === null || ((s.sentOn ?? s.lastOn) !== null && (s.sentOn ?? s.lastOn)! > since!))).length;
      const untils = inScope.map((s) => {
        if (p.rule === "after_application") return s.sentOn && p.cooldown ? addWait(s.sentOn, p.cooldown) : null;
        if (p.rule === "after_rejection" && p.cooldown) return s.rejectedOn ? addWait(s.rejectedOn, p.cooldown) : null;
        if (p.rule === "after_rejection" && p.reapply_on) {
          return s.rejectedOn && s.rejectedOn < p.reapply_on && s.rejectedOn >= yearBefore(p.reapply_on) ? p.reapply_on : null;
        }
        if (p.rule === "after_test") return s.testOn && p.cooldown ? addWait(s.testOn, p.cooldown) : null;
        return null;
      });
      const until = maxDay(...untils);
      const cycle = windowStart(today, "cycle")!;
      const blocked = p.rule === "after_rejection" && !p.cooldown && !p.reapply_on && inScope.some((s) => s.rejectedOn !== null && s.rejectedOn > cycle);
      const kind: FlagKind | null = blocked ? "forbidden" : p.rule === "limit" && n >= (p.max_applications ?? Infinity) ? "limit" : p.rule !== "limit" && until !== null && until > today ? "wait" : null;
      if (!kind) continue;
      candidates.push({
        kind,
        count: p.rule === "limit" ? n : null,
        max: p.max_applications,
        until: !blocked && p.rule !== "limit" ? until : null,
        months: null,
        quote: p.source_quote,
        url: p.source_url,
        source: p.source_kind,
      });
    }
    const mine = person.get(gk);
    if (mine && mine.months > 0) {
      const ended = others.filter((s) => ENDED_STEPS.has(s.step));
      const last = maxDay(...ended.map((s) => s.lastOn));
      const until = ended.length > 0 && last ? addWait(last, `P${mine.months}M`) : null;
      if (until && until > today) candidates.push({ kind: "wait", count: null, max: null, until, months: mine.months, quote: mine.note, url: null, source: "person" });
    }
    // Le plus grave d'abord, puis le délai le plus long, puis la phrase (ordre des octets, `collate "C"`).
    candidates.sort((a, b) => SEVERITY[a.kind] - SEVERITY[b.kind] || descNullsLast(a.until, b.until) || ascNullsLast(a.quote, b.quote) || ascNullsLast(a.url, b.url));
    const best = candidates[0] ?? null;

    const ordered = [...others].sort((a, b) => descNullsLast(a.sentOn ?? a.lastOn, b.sentOn ?? b.lastOn) || descNullsLast(a.updatedAt, b.updatedAt) || ascNullsLast(a.id, b.id));
    const top = ordered[0];
    out[o.id] = {
      appliedCompany: top ? { count: others.length, lastOn: top.sentOn ?? top.lastOn, lastStep: top.step, lastTitle: top.title } : null,
      flag: best,
      apply: applyTarget(o, src.copies),
      badges: {
        visaRequired: o.rank_flags?.includes("geo:visa") ?? false,
        videoRequired: src.applications.some((a) => {
          if (a.opportunity_id !== o.id || !a.dossier || typeof a.dossier !== "object") return false;
          const fields = (a.dossier as { fields?: unknown }).fields;
          return Array.isArray(fields) && fields.some((f) => {
            if (!f || typeof f !== "object" || (f as { required?: unknown }).required !== true) return false;
            return (f as { expects?: unknown }).expects === "video";
          });
        }),
      },
    };
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Ce que la base rend, lu par l'app                                   */
/* ------------------------------------------------------------------ */

const str = (v: unknown): string | null => (typeof v === "string" && v.trim() !== "" ? v : null);
const int = (v: unknown): number | null => (typeof v === "number" && Number.isInteger(v) ? v : null);
const FLAG_KINDS = new Set<FlagKind>(["forbidden", "limit", "wait"]);
const SOURCES = new Set<ApplyFlag["source"]>(["posting", "careers", "person"]);

/** Une valeur de `standing` (inbox_view, inbox_queue) ; null : illisible. Un drapeau sans phrase ni délai noté est jeté. */
export function parseApplyStanding(raw: unknown): ApplyStanding | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const ac = r.appliedCompany as Record<string, unknown> | null | undefined;
  const fl = r.flag as Record<string, unknown> | null | undefined;
  const ap = (r.apply ?? {}) as Record<string, unknown>;
  const kind = str(fl?.kind) as FlagKind | null;
  const source = str(fl?.source) as ApplyFlag["source"] | null;
  const flag: ApplyFlag | null =
    fl && kind && FLAG_KINDS.has(kind) && source && SOURCES.has(source) && (str(fl.quote) || source === "person")
      ? { kind, count: int(fl.count), max: int(fl.max), until: str(fl.until), months: int(fl.months), quote: str(fl.quote), url: str(fl.url), source }
      : null;
  const via = str(ap.via);
  return {
    appliedCompany: ac && int(ac.count) ? { count: int(ac.count)!, lastOn: str(ac.lastOn), lastStep: str(ac.lastStep) ?? "sent", lastTitle: str(ac.lastTitle) ?? "" } : null,
    flag,
    apply: {
      url: str(ap.url),
      via: via === "direct" || via === "catalogue" ? via : null,
      platform: str(ap.platform),
      accountRequired: ap.accountRequired === true,
    },
    badges: {
      visaRequired: (r.badges as Record<string, unknown> | undefined)?.visaRequired === true,
      videoRequired: (r.badges as Record<string, unknown> | undefined)?.videoRequired === true,
    },
  };
}

/** `standing` d'une vue : id → valeur lue. */
export function parseStandingMap(raw: unknown): Record<string, ApplyStanding> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Record<string, ApplyStanding> = {};
  for (const [id, value] of Object.entries(raw as Record<string, unknown>)) {
    const parsed = parseApplyStanding(value);
    if (parsed) out[id] = parsed;
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Les mots                                                            */
/* ------------------------------------------------------------------ */

/** L'étape de la dernière candidature, en mots courts : « test en attente », « refus ». */
export const STEP_WORDS: Record<string, string> = {
  sent: "envoyée",
  followed_up: "relancée",
  replied: "réponse reçue",
  oa: "test en attente",
  oa_done: "test passé",
  phone_screen: "appel de présélection",
  tech_interview: "entretien",
  final_round: "dernier tour",
  offer: "offre reçue",
  rejected: "refus",
  ghosted: "sans nouvelles",
};

export interface InboxMark {
  /** « Déjà candidaté chez JPMorgan (1, 14/10, test en attente) » ; null : aucune candidature partie. */
  applied: string | null;
  /** Le drapeau, court : « Limite atteinte 1/1 », « Interdit cette saison », « Attendre jusqu'au 12/03 ». */
  flag: { tone: "red" | "wait"; text: string; detail: string } | null;
  /** « Compte requis (Workday) » — un badge, jamais un filtre. */
  account: string | null;
  visa: string | null;
  video: string | null;
}

const PLATFORM_NAMES: Record<string, string> = {
  amazon: "Amazon", workday: "Workday", oracle: "Oracle", eightfold: "Eightfold", icims: "iCIMS", taleo: "Taleo",
};

/** Les mots de la file pour une offre : la marque, le drapeau (avec sa phrase), le badge. */
export function inboxMarkOf(s: ApplyStanding, company: string, today: string): InboxMark {
  const firm = company.trim().replace(/\s+/g, " ") || "cette firme";
  const a = s.appliedCompany;
  const applied = a
    ? `Déjà candidaté chez ${firm} (${[String(a.count), a.lastOn ? numericDay(a.lastOn, today) : null, STEP_WORDS[a.lastStep] ?? null].filter(Boolean).join(", ")})`
    : null;
  let flag: InboxMark["flag"] = null;
  const f = s.flag;
  if (f) {
    const from = f.source === "person" ? "Délai noté par toi" : f.source === "careers" ? "Page de la firme" : "Annonce de la firme";
    const quote = f.quote?.trim().replace(/^[.·•]\s+/, "") ?? null;
    const said = quote ? ` : « ${quote} »` : f.months ? ` : ${waitWords(`P${f.months}M`)} entre deux candidatures` : "";
    const detail = `${from}${said}`;
    if (f.kind === "limit") flag = { tone: "red", text: `Limite atteinte ${f.count ?? f.max}/${f.max}`, detail };
    else if (f.kind === "forbidden") flag = { tone: "red", text: "Interdit cette saison", detail };
    else if (f.until) flag = { tone: "wait", text: `Attendre jusqu'au ${numericDay(f.until, today)}`, detail };
  }
  const account = s.apply.accountRequired ? `Compte requis${s.apply.platform && PLATFORM_NAMES[s.apply.platform] ? ` (${PLATFORM_NAMES[s.apply.platform]})` : ""}` : null;
  return {
    applied, flag, account,
    visa: s.badges?.visaRequired ? "Visa à obtenir" : null,
    video: s.badges?.videoRequired ? "Vidéo requise" : null,
  };
}
