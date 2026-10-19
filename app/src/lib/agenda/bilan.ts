/**
 * Lecture du bilan (glossaire CONTEXT.md) — module pur. Le worker rend ce que le modèle a CITÉ
 * du bilan collé (`scraper/agenda_extract.py`) ; ce module en tire les propositions que la
 * personne valide avant que rien ne soit écrit :
 *
 *   · chaque élément porte sa citation, retrouvée dans le texte — sinon il est écarté (et
 *     compté) ; un champ cité absent du texte est vidé, jamais gardé ;
 *   · les dates sont calculées ICI (`when.ts`), dans le fuseau du compte : le modèle ne fait que
 *     citer « Mardi 20/10 » ou « ~11h50 » ; ce qui ne se lit pas reste sans date et le dit ;
 *   · une entreprise se rattache à une candidature par son nom normalisé ou un alias EXPLICITE
 *     de son organisation dans le Réseau, jamais par ressemblance ; deux candidatures possibles :
 *     la personne choisit ;
 *   · « Fait » coche l'échéance ouverte qui correspond ; « En attente de réponse » passe une
 *     candidature du Wishlist à Envoyée ; « Refus » la passe à Refus ; sans candidature, Kairo
 *     propose de l'ajouter au Pipeline (non coché).
 * Une ligne avec quelque chose à vérifier n'est jamais cochée d'office.
 */
import { APPLICATION_STATUS_LABELS, KANBAN_ARCHIVED_STATUSES } from "../constants";
import { orgNameKey } from "../reseau/capture";
import type { ApplicationStatus } from "../types";
import { DEFAULT_TIMING, ECHEANCE_KINDS, KIND_LABEL, type Echeance, type EcheanceDraft, type EcheanceKind } from "./echeance";
import { readPlanDay, readWhen } from "./when";

export type BilanStatus = "a_venir" | "fait" | "en_attente" | "refus";
const STATUSES: BilanStatus[] = ["a_venir", "fait", "en_attente", "refus"];

/** Un élément tel que le worker le rend : des citations du bilan, mot pour mot. */
export interface ReadItem {
  status: BilanStatus;
  kind: EcheanceKind | null;
  title: string | null;
  company: string | null;
  quote: string;
  date: string | null;
  time: string | null;
  duration: string | null;
  plan: string | null;
  advice: string | null;
  platform: string | null;
  language: string | null;
  link: string | null;
}

/** Une candidature du compte, telle que la lecture la voit. */
export interface AppRef {
  applicationId: string;
  opportunityId: string;
  company: string;
  title: string;
  status: ApplicationStatus;
}

export interface BilanContext {
  /** Aujourd'hui (AAAA-MM-JJ) dans le fuseau du compte. */
  today: string;
  timeZone: string;
  applications: AppRef[];
  /** Alias explicites du Réseau : une liste de clés (`orgNameKey`) par organisation. */
  aliasGroups: string[][];
  echeances: Echeance[];
}

export type BilanAction =
  | { type: "create"; draft: EcheanceDraft }
  | { type: "update"; id: string; draft: EcheanceDraft }
  | { type: "done"; id: string }
  | { type: "step"; step: "sent" | "rejected" }
  | { type: "add"; status: "applied" | "rejected" }
  | { type: "none"; why: string };

export interface BilanLine {
  id: string;
  status: BilanStatus;
  /** La citation, retrouvée dans le bilan. */
  quote: string;
  company: string | null;
  /** Les candidatures de cette entreprise (nom ou alias explicite). */
  candidates: AppRef[];
  /** La candidature visée ; null quand il n'y en a pas, ou que la personne doit choisir. */
  applicationId: string | null;
  action: BilanAction;
  /** Ce que la personne doit vérifier (date illisible, jour incohérent, choix à faire). */
  issues: string[];
  /** Coché d'office : seulement une écriture sûre, sans rien à vérifier. */
  checked: boolean;
}

export interface BilanReading {
  lines: BilanLine[];
  /** Éléments écartés : citation introuvable, ou forme illisible. */
  dropped: number;
}

/* ------------------------------------------------------------------ */
/* Citations                                                           */
/* ------------------------------------------------------------------ */

/** Ce qui ne compte pas pour retrouver une citation : casse, accents, tirets, apostrophes, espaces. */
function fold(s: string): string {
  return s
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[‐-―−]/g, "-")
    .replace(/[‘’ʼ]/g, "'")
    .replace(/[  \s]+/g, " ")
    .trim();
}

function str(v: unknown): string | null {
  return typeof v === "string" && v.trim() ? v.trim() : null;
}

/** La lecture du worker, tolérante : un élément mal formé est compté, pas lu. */
export function parseReading(raw: unknown): { items: ReadItem[]; malformed: number } {
  const list = raw && typeof raw === "object" && Array.isArray((raw as { items?: unknown }).items) ? (raw as { items: unknown[] }).items : null;
  if (!list) return { items: [], malformed: 0 };
  const items: ReadItem[] = [];
  let malformed = 0;
  for (const r of list) {
    const o = (r ?? {}) as Record<string, unknown>;
    const status = str(o.status);
    const quote = str(o.quote);
    if (!status || !(STATUSES as string[]).includes(status) || !quote) {
      malformed += 1;
      continue;
    }
    const kind = str(o.kind);
    items.push({
      status: status as BilanStatus,
      kind: kind && (ECHEANCE_KINDS as string[]).includes(kind) ? (kind as EcheanceKind) : null,
      title: str(o.title),
      company: str(o.company),
      quote,
      date: str(o.date),
      time: str(o.time),
      duration: str(o.duration),
      plan: str(o.plan),
      advice: str(o.advice),
      platform: str(o.platform),
      language: str(o.language),
      link: str(o.link),
    });
  }
  return { items, malformed };
}

/* ------------------------------------------------------------------ */
/* Rattachement                                                        */
/* ------------------------------------------------------------------ */

/** Les clés d'une entreprise : son nom normalisé, et les alias explicites de son organisation. */
export function companyKeys(name: string, aliasGroups: string[][]): Set<string> {
  const key = orgNameKey(name);
  const keys = new Set(key ? [key] : []);
  for (const group of aliasGroups) if (group.includes(key)) for (const k of group) keys.add(k);
  return keys;
}

const archived = (s: ApplicationStatus) => KANBAN_ARCHIVED_STATUSES.includes(s);

function sameCompany(a: string | null, keys: Set<string>): boolean {
  return !!a && keys.has(orgNameKey(a));
}

/* ------------------------------------------------------------------ */
/* Lecture                                                             */
/* ------------------------------------------------------------------ */

function sameThing(e: Echeance, it: { kind: EcheanceKind | null; keys: Set<string>; title: string; platform: string | null }): boolean {
  if (it.kind && e.kind !== it.kind) return false;
  if (it.keys.size ? !sameCompany(e.company, it.keys) : !!e.company || fold(e.title) !== fold(it.title)) return false;
  return !(e.platform && it.platform && fold(e.platform) !== fold(it.platform));
}

/** Parmi plusieurs semblables, celle du même jour si elle est seule. */
function pick(found: Echeance[], day: string | null): Echeance | null {
  if (found.length === 1) return found[0];
  const sameDay = day ? found.filter((e) => e.dueDay === day) : [];
  return sameDay.length === 1 ? sameDay[0] : null;
}

const UNCHANGED: (keyof EcheanceDraft)[] = ["precision", "dueDay", "dueAt", "durationMin", "planDay", "note", "link", "language", "timing"];

export function readBilan(text: string, raw: unknown, ctx: BilanContext): BilanReading {
  const { items, malformed } = parseReading(raw);
  const haystack = fold(text);
  const found = (s: string | null): string | null => (s && haystack.includes(fold(s)) ? s : null);
  const open = ctx.echeances.filter((e) => !e.doneAt);
  const lines: BilanLine[] = [];
  let dropped = malformed;

  items.forEach((it, i) => {
    if (!found(it.quote)) {
      dropped += 1;
      return;
    }
    const issues: string[] = [];
    const company = found(it.company);
    const keys = company ? companyKeys(company, ctx.aliasGroups) : new Set<string>();
    const candidates = company ? ctx.applications.filter((a) => keys.has(orgNameKey(a.company))) : [];
    const live = candidates.filter((a) => !archived(a.status));
    const target = live.length === 1 ? live[0] : live.length === 0 && candidates.length === 1 ? candidates[0] : null;
    if (live.length > 1) issues.push(`${live.length} candidatures chez ${company} : choisis laquelle`);
    const platform = found(it.platform);
    const base = { id: `l${i}`, status: it.status, quote: it.quote, company, candidates, applicationId: target?.applicationId ?? null };
    const line = (action: BilanAction, extra: string[] = []): BilanLine => {
      const all = [...issues, ...extra];
      const writes = action.type !== "none" && action.type !== "add";
      return { ...base, action, issues: all, checked: writes && all.length === 0 && (action.type !== "step" || base.applicationId !== null) };
    };

    if (it.status === "a_venir") {
      const date = found(it.date);
      if (it.date && !date) issues.push(`date citée absente du bilan : « ${it.date} »`);
      const time = found(it.time);
      const when = readWhen({ date, time, duration: found(it.duration) }, ctx.today, ctx.timeZone);
      issues.push(...when.issues);
      const plan = found(it.plan);
      let planDay = readPlanDay(plan, ctx.today);
      if (planDay && when.day && planDay > when.day) {
        issues.push(`jour prévu (« ${plan} ») après la date limite`);
        planDay = null;
      }
      const kind = it.kind ?? "autre";
      const title = found(it.title) ?? `${KIND_LABEL[kind]}${platform ? ` ${platform}` : ""}`;
      const draft: EcheanceDraft = {
        kind,
        title,
        // Rattachée : le nom tel que la candidature l'écrit (« orbis » collé → « Orbis »).
        company: target?.company ?? company,
        applicationId: base.applicationId,
        timing: time && /\bavant\b|\blimite\b|\bdeadline\b/.test(fold(time)) ? "before" : DEFAULT_TIMING[kind],
        precision: when.precision,
        dueDay: when.day,
        dueAt: when.at,
        durationMin: when.durationMin,
        planDay,
        platform,
        language: found(it.language),
        link: found(it.link) && /^https?:\/\/\S+$/i.test(it.link ?? "") ? it.link : null,
        note: found(it.advice),
        source: "paste",
        sourceKey: null,
        quote: it.quote,
      };
      const same = pick(open.filter((e) => sameThing(e, { kind, keys, title, platform })), draft.dueDay);
      if (!same) return void lines.push(line({ type: "create", draft }));
      const before = { ...same } as unknown as Record<string, unknown>;
      const after = draft as unknown as Record<string, unknown>;
      const changed = UNCHANGED.some((k) => (before[k] ?? null) !== (after[k] ?? null));
      if (!changed) return void lines.push(line({ type: "none", why: "Déjà dans tes échéances." }));
      return void lines.push(line({ type: "update", id: same.id, draft: { ...draft, applicationId: draft.applicationId ?? same.applicationId } }));
    }

    if (it.status === "fait") {
      const title = found(it.title) ?? "";
      const when = readWhen({ date: found(it.date) }, ctx.today, ctx.timeZone);
      const same = pick(open.filter((e) => sameThing(e, { kind: it.kind, keys, title, platform })), when.day);
      return void lines.push(same ? line({ type: "done", id: same.id }) : line({ type: "none", why: "Pas dans tes échéances : rien à cocher." }));
    }

    // En attente de réponse, Refus : la candidature.
    const step = it.status === "refus" ? "rejected" : "sent";
    if (candidates.length === 0) {
      return void lines.push(line({ type: "add", status: step === "rejected" ? "rejected" : "applied" }, [`Pas de candidature chez ${company ?? it.quote} dans Kairo.`]));
    }
    if (!target) return void lines.push(line({ type: "step", step }));
    if (step === "rejected") {
      return void lines.push(target.status === "rejected" ? line({ type: "none", why: "Déjà en Refus dans le Pipeline." }) : line({ type: "step", step }));
    }
    if (target.status === "saved") return void lines.push(line({ type: "step", step }));
    return void lines.push(line({ type: "none", why: `Déjà « ${APPLICATION_STATUS_LABELS[target.status]} » dans le Pipeline.` }));
  });

  return { lines, dropped };
}
