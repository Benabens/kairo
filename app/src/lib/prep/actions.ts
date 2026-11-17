"use server";

/**
 * Préparation — actions serveur, sous la session du compte (RLS, migration 143). Le catalogue
 * public est lu dans le dépôt (`catalog.ts`), jamais écrit ici ; tout ce qui s'écrit est privé.
 * Entrées relues ici ; échecs rendus, jamais levés. Sans Supabase : la démonstration.
 * Rien n'appelle un modèle d'IA, rien ne journalise un contenu.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { serverSupabase } from "../server-supabase";
import { readInterviews } from "../interviews/db";
import { demoInterviews, demoInterview } from "../interviews/demo";
import { parseAttemptInput } from "../interviews/input";
import type { Attempt } from "../interviews/model";
import { companyByKey, exerciseByKey, resolveCompany, roundByKey } from "./catalog";
import * as db from "./db";
import * as demo from "./demo";

export type Result<T> = { ok: true; value: T } | { ok: false; error: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isId = (v: unknown): v is string => typeof v === "string" && UUID.test(v);
const isDay = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));
const INVALID = "Cette fiche n'existe plus. Recharge la page.";

async function settle<T>(op: () => Promise<T>): Promise<Result<T>> {
  try {
    return { ok: true, value: await op() };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

/** Une chose à travailler saisie : un texte (1 à 200 caractères), un rythme de 1 à 14 par semaine ou aucun. */
function cleanItem(text: unknown, perWeek: unknown): { text: string; perWeek: number | null } | null {
  const t = typeof text === "string" ? text.replace(/\s+/g, " ").trim().slice(0, 200) : "";
  if (!t) return null;
  const n = perWeek === null || perWeek === undefined || perWeek === "" ? null : Number(perWeek);
  if (n !== null && !(Number.isInteger(n) && n >= 1 && n <= 14)) return null;
  return { text: t, perWeek: n };
}

/** Les identifiants des entretiens du compte chez cette entreprise (rapprochés par le catalogue). */
async function interviewsAt(sb: SupabaseClient, companyKey: string): Promise<string[] | null> {
  const list = await readInterviews(sb);
  if (!list.available) return null;
  return list.value.filter((i) => resolveCompany(i.company)?.key === companyKey).map((i) => i.id);
}

export interface CompanyPrep {
  plan: db.Plan | null;
  work: db.MyCompanyWork;
  /** Mes exercices inventés par l'IA de Kairo sur le modèle des miens (privés). */
  variants: db.Variant[];
  /** Faux : la 143 n'est pas encore appliquée (le catalogue public s'affiche quand même). */
  available: boolean;
  /** Mes ajouts privés à la fiche (221, écrits depuis Claude par `noter_preparation`). */
  entries: PrepEntry[];
}

/** Un ajout privé à une fiche de préparation : jamais le catalogue public de Kairo. */
export interface PrepEntry {
  id: string;
  roundSlug: string;
  roundTitle: string;
  kind: string;
  summary: string;
  reliability: "official" | "candidates";
  sourceUrl: string | null;
  sourceLabel: string | null;
  quote: string | null;
  checkedOn: string | null;
  origin: "app" | "mcp";
  updatedAt: string;
}

const ENTRY_COLS = "id,round_slug,round_title,kind,summary,reliability,source_url,source_label,quote,checked_on,origin,updated_at";

async function readEntries(sb: NonNullable<Awaited<ReturnType<typeof serverSupabase>>>, companyKey: string): Promise<PrepEntry[]> {
  const { data, error } = await sb.from("prep_entry").select(ENTRY_COLS).eq("company_key", companyKey).order("created_at").limit(100);
  if (error) return []; // base sans la 221 : rien d'ajouté
  const str = (v: unknown) => (typeof v === "string" && v ? v : null);
  return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
    id: String(r.id),
    roundSlug: String(r.round_slug),
    roundTitle: String(r.round_title),
    kind: String(r.kind),
    summary: String(r.summary),
    reliability: r.reliability === "official" ? "official" : "candidates",
    sourceUrl: str(r.source_url),
    sourceLabel: str(r.source_label),
    quote: str(r.quote),
    checkedOn: str(r.checked_on)?.slice(0, 10) ?? null,
    origin: r.origin === "mcp" ? "mcp" : "app",
    updatedAt: String(r.updated_at ?? ""),
  }));
}

export async function fetchCompanyPrep(companyKey: string): Promise<CompanyPrep> {
  const empty: CompanyPrep = { plan: null, work: { interviews: [], exercises: [] }, variants: [], available: false, entries: [] };
  if (!companyByKey(companyKey)) return empty;
  const sb = await serverSupabase();
  if (!sb) {
    const mine = demoInterviews().filter((i) => resolveCompany(i.company)?.key === companyKey);
    const exercises = mine.flatMap((i) => demoInterview(i.id)?.exercises ?? []);
    return {
      available: true,
      entries: [],
      plan: demo.demoPlan(companyKey),
      variants: demo.demoVariants(exercises.map((e) => e.id)),
      work: {
        interviews: mine.map((i) => ({
          id: i.id,
          heldOn: i.heldOn,
          kind: i.kind,
          title: i.title,
          role: i.role,
          outcome: i.outcome,
          prepRoundKey: demo.demoRound(i.id),
          platform: i.platform,
          language: i.language,
          durationMinutes: i.durationMinutes,
          takeaways: i.takeaways,
        })),
        exercises: mine.flatMap((i) => {
          const record = demoInterview(i.id);
          return (record?.exercises ?? []).map((e) => ({
            id: e.id,
            interviewId: e.interviewId,
            title: e.title,
            difficulty: e.difficulty,
            oralPrompt: e.oralPrompt,
            readyAt: demo.demoReady(e.id),
            answers: (record?.answers ?? []).filter((a) => a.exerciseId === e.id).length,
          }));
        }),
      },
    };
  }
  try {
    const [plan, ids, entries] = await Promise.all([db.readPlan(sb, companyKey), interviewsAt(sb, companyKey), readEntries(sb, companyKey)]);
    const work = ids ? await db.readWork(sb, ids) : ({ available: false } as const);
    if (!plan.available || !work.available) return { ...empty, entries };
    const variants = await db.readVariants(sb, work.value.exercises.map((e) => e.id));
    return { available: true, plan: plan.value, work: work.value, variants: variants.available ? variants.value : [], entries };
  } catch {
    return empty;
  }
}

export async function createPlanAction(companyKey: string, remindOn: string | null, items: { text: string; perWeek: number | null }[]): Promise<Result<db.Plan | null>> {
  if (!companyByKey(companyKey)) return { ok: false, error: INVALID };
  const clean = items.slice(0, 12).flatMap((i) => {
    const c = cleanItem(i.text, i.perWeek);
    return c ? [c] : [];
  });
  const reminder = isDay(remindOn) ? remindOn : null;
  const sb = await serverSupabase();
  if (!sb) {
    demo.demoCreatePlan(companyKey, reminder, clean);
    return { ok: true, value: demo.demoPlan(companyKey) };
  }
  return settle(async () => {
    await db.createPlan(sb, companyKey, reminder, clean);
    const read = await db.readPlan(sb, companyKey);
    return read.available ? read.value : null;
  });
}

export async function setReminderAction(planId: string, remindOn: string | null): Promise<Result<null>> {
  if (!isId(planId) || (remindOn !== null && !isDay(remindOn))) return { ok: false, error: INVALID };
  const sb = await serverSupabase();
  if (!sb) return { ok: true, value: (demo.demoSetReminder(planId, remindOn), null) };
  return settle(async () => (await db.setReminder(sb, planId, remindOn), null));
}

export async function deletePlanAction(planId: string): Promise<Result<null>> {
  if (!isId(planId)) return { ok: false, error: INVALID };
  const sb = await serverSupabase();
  if (!sb) return { ok: true, value: (demo.demoDeletePlan(planId), null) };
  return settle(async () => (await db.deletePlan(sb, planId), null));
}

export async function addItemAction(planId: string, text: string, perWeek: number | null, position: number): Promise<Result<null>> {
  const item = cleanItem(text, perWeek);
  if (!isId(planId)) return { ok: false, error: INVALID };
  if (!item) return { ok: false, error: "Écris ce que tu veux travailler (un rythme de 1 à 14 fois par semaine, ou aucun)." };
  const at = Number.isInteger(position) && position >= 0 && position <= 999 ? position : 0;
  const sb = await serverSupabase();
  if (!sb) return { ok: true, value: (demo.demoAddItem(planId, item.text, item.perWeek, at), null) };
  return settle(async () => (await db.addItem(sb, planId, item.text, item.perWeek, at), null));
}

export async function deleteItemAction(itemId: string): Promise<Result<null>> {
  if (!isId(itemId)) return { ok: false, error: INVALID };
  const sb = await serverSupabase();
  if (!sb) return { ok: true, value: (demo.demoDeleteItem(itemId), null) };
  return settle(async () => (await db.deleteItem(sb, itemId), null));
}

export async function addSessionAction(itemId: string, doneOn: string): Promise<Result<db.PlanSession>> {
  if (!isId(itemId) || !isDay(doneOn)) return { ok: false, error: INVALID };
  const sb = await serverSupabase();
  if (!sb) {
    const s = demo.demoAddSession(itemId, doneOn);
    return s ? { ok: true, value: s } : { ok: false, error: INVALID };
  }
  return settle(() => db.addSession(sb, itemId, doneOn));
}

export async function deleteSessionAction(sessionId: string): Promise<Result<null>> {
  if (!isId(sessionId)) return { ok: false, error: INVALID };
  const sb = await serverSupabase();
  if (!sb) return { ok: true, value: (demo.demoDeleteSession(sessionId), null) };
  return settle(async () => (await db.deleteSession(sb, sessionId), null));
}

/** Rattacher un entretien au tour du catalogue qu'il a passé (ou le détacher). */
export async function linkRoundAction(interviewId: string, roundKey: string | null): Promise<Result<null>> {
  if (!isId(interviewId) || (roundKey !== null && !roundByKey(roundKey))) return { ok: false, error: INVALID };
  const sb = await serverSupabase();
  if (!sb) return { ok: true, value: (demo.demoSetRound(interviewId, roundKey), null) };
  return settle(async () => (await db.setInterviewRound(sb, interviewId, roundKey), null));
}

export async function fetchInterviewRound(interviewId: string): Promise<string | null> {
  if (!isId(interviewId)) return null;
  const sb = await serverSupabase();
  if (!sb) return demo.demoRound(interviewId);
  return db.readInterviewRound(sb, interviewId);
}

export async function setReadyAction(exerciseId: string, ready: boolean): Promise<Result<null>> {
  if (!isId(exerciseId)) return { ok: false, error: INVALID };
  const sb = await serverSupabase();
  if (!sb) return { ok: true, value: (demo.demoSetReady(exerciseId, ready), null) };
  return settle(async () => (await db.setExerciseReady(sb, exerciseId, ready), null));
}

/** Les rappels du compte (« À faire » d'Aujourd'hui) : entreprise, nom affiché, date. */
export async function fetchPrepReminders(): Promise<{ companyKey: string; name: string; remindOn: string }[]> {
  const sb = await serverSupabase();
  const rows = sb ? await db.readReminders(sb) : demo.demoReminders();
  return rows.flatMap((r) => {
    const company = companyByKey(r.companyKey);
    return company ? [{ ...r, name: company.name }] : [];
  });
}

/* --------------- S'entraîner sur un exercice inventé (catalogue ou variante) --------------- */

const VARIANT_KEY = /^v-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;

/**
 * La clé est-elle un exercice inventé que ce compte peut jouer : un exercice du catalogue public,
 * ou une de SES variantes (la RLS ne montre que les siennes) ?
 */
async function playable(sb: SupabaseClient | null, key: string): Promise<boolean> {
  if (exerciseByKey(key)) return true;
  const id = VARIANT_KEY.exec(key)?.[1];
  if (!id) return false;
  if (!sb) return demo.demoVariant(id) !== null;
  const read = await db.readVariant(sb, id).catch(() => ({ available: false }) as const);
  return read.available && read.value !== null;
}

type Practice = { available: boolean; tests: string | null; attempts: Attempt[] };
const NO_PRACTICE: Practice = { available: false, tests: null, attempts: [] };

async function practiceOf(sb: SupabaseClient | null, key: string): Promise<Practice> {
  if (!sb) return { available: true, tests: demo.demoTests(key), attempts: demo.demoAttempts(key) };
  try {
    const read = await db.readInventedPractice(sb, key);
    return read.available ? { available: true, ...read.value } : NO_PRACTICE;
  } catch {
    return NO_PRACTICE;
  }
}

export async function fetchInventedPractice(exerciseKey: string): Promise<Practice> {
  if (!exerciseByKey(exerciseKey)) return NO_PRACTICE;
  return practiceOf(await serverSupabase(), exerciseKey);
}

/** Une de mes variantes, et mes tests et essais dessus. `variant: null` : elle n'est pas à moi, ou plus là. */
export async function fetchVariantPractice(variantId: string): Promise<Practice & { variant: db.VariantRecord | null }> {
  if (!isId(variantId)) return { ...NO_PRACTICE, variant: null };
  const sb = await serverSupabase();
  if (!sb) {
    const variant = demo.demoVariant(variantId);
    return { ...(variant ? await practiceOf(null, db.variantKey(variantId)) : NO_PRACTICE), variant };
  }
  try {
    const read = await db.readVariant(sb, variantId);
    if (!read.available || !read.value) return { ...NO_PRACTICE, variant: null };
    return { ...(await practiceOf(sb, db.variantKey(variantId))), variant: read.value };
  } catch {
    return { ...NO_PRACTICE, variant: null };
  }
}

export async function saveInventedTestsAction(exerciseKey: string, tests: unknown): Promise<Result<null>> {
  const sb = await serverSupabase();
  if (!(await playable(sb, exerciseKey))) return { ok: false, error: INVALID };
  const clean = typeof tests === "string" && tests.trim() ? tests.slice(0, 50000) : null;
  if (!sb) return { ok: true, value: (demo.demoSetTests(exerciseKey, clean), null) };
  return settle(async () => (await db.saveInventedTests(sb, exerciseKey, clean), null));
}

export async function saveInventedAttemptAction(exerciseKey: string, input: unknown): Promise<Result<Attempt>> {
  const sb = await serverSupabase();
  if (!(await playable(sb, exerciseKey))) return { ok: false, error: INVALID };
  const parsed = parseAttemptInput(input);
  if (!parsed.ok) return { ok: false, error: "L'essai n'a pas pu être enregistré. Réessaie." };
  if (!sb) return { ok: true, value: demo.demoAddAttempt(exerciseKey, parsed.value) };
  return settle(() => db.insertInventedAttempt(sb, exerciseKey, parsed.value));
}
