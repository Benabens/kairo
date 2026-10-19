/**
 * Préparation — la partie PRIVÉE en base (migration 143) : le plan d'un compte pour une
 * entreprise, ses choses à travailler, ses séances, ses essais sur les exercices inventés du
 * catalogue, le tour qu'un entretien a passé, l'exercice qu'on sait réexpliquer. Client injecté
 * (cookies du compte) : la RLS ne rend que ses lignes.
 *
 * Sans la 143 : `available: false` à la lecture, « pas encore disponible » à l'écriture ; les
 * pages Entretiens (142) ne lisent jamais ces colonnes — elles tournent sans la 143.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { AttemptInput } from "../interviews/input";
import { isAttemptStatus, isTestStatus, type Attempt, type TestResult } from "../interviews/model";

export const PREP_UNAVAILABLE = "La préparation n'est pas encore disponible. Réessaie plus tard.";

export type Read<T> = { available: true; value: T } | { available: false };

type Row = Record<string, unknown>;
const str = (v: unknown): string | null => (typeof v === "string" ? v : null);
const num = (v: unknown): number | null => (typeof v === "number" ? v : null);

function isMissing(error: { code?: string }): boolean {
  return ["PGRST205", "42P01", "PGRST202", "42883", "42703", "PGRST204"].includes(error.code ?? "");
}

function failure(error: { code?: string; message: string }): Error {
  if (isMissing(error)) return new Error(PREP_UNAVAILABLE);
  if (/prep_plan_one_per_company/.test(error.message)) return new Error("Ce plan existe déjà.");
  if (/_cap:/.test(error.message)) return new Error("Tu as atteint le nombre maximal pour ce plan : supprime ce qui ne sert plus.");
  if (error.code === "23514") return new Error("Un champ est trop long ou n'a pas la forme attendue.");
  console.warn("[kairo/preparation] écriture refusée :", error.code ?? "sans code");
  return new Error("L'enregistrement n'a pas abouti. Réessaie.");
}

export interface PlanItem {
  id: string;
  text: string;
  perWeek: number | null;
  position: number;
}

export interface PlanSession {
  id: string;
  itemId: string;
  doneOn: string;
}

export interface Plan {
  id: string;
  companyKey: string;
  remindOn: string | null;
  items: PlanItem[];
  sessions: PlanSession[];
}

/** Ce que le compte a fait autour d'une entreprise : ses entretiens (avec leur tour) et leurs exercices. */
export interface MyCompanyWork {
  interviews: { id: string; heldOn: string; kind: string; title: string | null; role: string | null; outcome: string; prepRoundKey: string | null }[];
  exercises: { id: string; interviewId: string; title: string; difficulty: string | null; oralPrompt: string | null; readyAt: string | null }[];
}

const SESSIONS_SHOWN = 400;

export async function readPlan(sb: SupabaseClient, companyKey: string): Promise<Read<Plan | null>> {
  const { data, error } = await sb
    .from("prep_plan")
    .select("id,company_key,remind_on,prep_plan_item(id,text,per_week,position,prep_session(id,item_id,done_on))")
    .eq("company_key", companyKey)
    .maybeSingle();
  if (error) {
    if (isMissing(error)) return { available: false };
    throw failure(error);
  }
  if (!data) return { available: true, value: null };
  const row = data as Row;
  const items = (Array.isArray(row.prep_plan_item) ? (row.prep_plan_item as Row[]) : []).map((i) => ({
    id: String(i.id),
    text: String(i.text ?? ""),
    perWeek: num(i.per_week),
    position: num(i.position) ?? 0,
    sessions: Array.isArray(i.prep_session) ? (i.prep_session as Row[]) : [],
  }));
  return {
    available: true,
    value: {
      id: String(row.id),
      companyKey: String(row.company_key),
      remindOn: str(row.remind_on),
      items: items.map((i) => ({ id: i.id, text: i.text, perWeek: i.perWeek, position: i.position })).sort((a, b) => a.position - b.position),
      sessions: items
        .flatMap((i) => i.sessions.map((s) => ({ id: String(s.id), itemId: String(s.item_id), doneOn: String(s.done_on) })))
        .sort((a, b) => b.doneOn.localeCompare(a.doneOn))
        .slice(0, SESSIONS_SHOWN),
    },
  };
}

/** Les plans du compte qui ont un rappel (pour « À faire »). */
export async function readReminders(sb: SupabaseClient): Promise<{ companyKey: string; remindOn: string }[]> {
  const { data, error } = await sb.from("prep_plan").select("company_key,remind_on").not("remind_on", "is", null).limit(100);
  if (error) return [];
  return ((data ?? []) as Row[]).flatMap((r) => (r.remind_on ? [{ companyKey: String(r.company_key), remindOn: String(r.remind_on) }] : []));
}

/** Crée le plan de l'entreprise avec ses premières choses à travailler (ou rend celui qui existe). */
export async function createPlan(
  sb: SupabaseClient,
  companyKey: string,
  remindOn: string | null,
  items: { text: string; perWeek: number | null }[],
): Promise<void> {
  const { data, error } = await sb.from("prep_plan").insert({ company_key: companyKey, remind_on: remindOn }).select("id").single();
  if (error) throw failure(error);
  const planId = String((data as Row).id);
  if (items.length === 0) return;
  const { error: itemsError } = await sb
    .from("prep_plan_item")
    .insert(items.map((i, position) => ({ plan_id: planId, text: i.text, per_week: i.perWeek, position })));
  if (itemsError) throw failure(itemsError);
}

export async function setReminder(sb: SupabaseClient, planId: string, remindOn: string | null): Promise<void> {
  const { error } = await sb.from("prep_plan").update({ remind_on: remindOn }).eq("id", planId);
  if (error) throw failure(error);
}

export async function deletePlan(sb: SupabaseClient, planId: string): Promise<void> {
  const { error } = await sb.from("prep_plan").delete().eq("id", planId);
  if (error) throw failure(error);
}

export async function addItem(sb: SupabaseClient, planId: string, text: string, perWeek: number | null, position: number): Promise<void> {
  const { error } = await sb.from("prep_plan_item").insert({ plan_id: planId, text, per_week: perWeek, position });
  if (error) throw failure(error);
}

export async function deleteItem(sb: SupabaseClient, itemId: string): Promise<void> {
  const { error } = await sb.from("prep_plan_item").delete().eq("id", itemId);
  if (error) throw failure(error);
}

export async function addSession(sb: SupabaseClient, itemId: string, doneOn: string): Promise<PlanSession> {
  const { data, error } = await sb.from("prep_session").insert({ item_id: itemId, done_on: doneOn }).select("id,item_id,done_on").single();
  if (error) throw failure(error);
  const r = data as Row;
  return { id: String(r.id), itemId: String(r.item_id), doneOn: String(r.done_on) };
}

export async function deleteSession(sb: SupabaseClient, sessionId: string): Promise<void> {
  const { error } = await sb.from("prep_session").delete().eq("id", sessionId);
  if (error) throw failure(error);
}

/** Les entretiens du compte (avec leur tour) et leurs exercices, pour une liste d'entretiens. */
export async function readWork(sb: SupabaseClient, interviewIds: string[]): Promise<Read<MyCompanyWork>> {
  if (interviewIds.length === 0) return { available: true, value: { interviews: [], exercises: [] } };
  const [interviews, exercises] = await Promise.all([
    sb.from("interview").select("id,held_on,kind,title,role,outcome,prep_round_key").in("id", interviewIds),
    sb.from("interview_exercise").select("id,interview_id,title,difficulty,oral_prompt,ready_at").in("interview_id", interviewIds).order("position"),
  ]);
  for (const res of [interviews, exercises]) {
    if (res.error) {
      if (isMissing(res.error)) return { available: false };
      throw failure(res.error);
    }
  }
  return {
    available: true,
    value: {
      interviews: ((interviews.data ?? []) as Row[]).map((r) => ({
        id: String(r.id),
        heldOn: String(r.held_on ?? "").slice(0, 10),
        kind: String(r.kind ?? "other"),
        title: str(r.title),
        role: str(r.role),
        outcome: String(r.outcome ?? "pending"),
        prepRoundKey: str(r.prep_round_key),
      })),
      exercises: ((exercises.data ?? []) as Row[]).map((r) => ({
        id: String(r.id),
        interviewId: String(r.interview_id),
        title: String(r.title ?? ""),
        difficulty: str(r.difficulty),
        oralPrompt: str(r.oral_prompt),
        readyAt: str(r.ready_at),
      })),
    },
  };
}

/** Le tour du catalogue qu'un entretien a passé (null : aucun). */
export async function setInterviewRound(sb: SupabaseClient, interviewId: string, roundKey: string | null): Promise<void> {
  const { error } = await sb.from("interview").update({ prep_round_key: roundKey }).eq("id", interviewId);
  if (error) throw failure(error);
}

export async function readInterviewRound(sb: SupabaseClient, interviewId: string): Promise<string | null> {
  const { data, error } = await sb.from("interview").select("prep_round_key").eq("id", interviewId).maybeSingle();
  if (error || !data) return null;
  return str((data as Row).prep_round_key);
}

export async function setExerciseReady(sb: SupabaseClient, exerciseId: string, ready: boolean): Promise<void> {
  const { error } = await sb.from("interview_exercise").update({ ready_at: ready ? new Date().toISOString() : null }).eq("id", exerciseId);
  if (error) throw failure(error);
}

/* ------------------------- S'entraîner sur le catalogue ------------------------- */

const ATTEMPT_COLS =
  "id,exercise_key,started_at,finished_at,elapsed_seconds,time_limit_seconds,code,tests,status,passed,failed,output,results,created_at";

function toAttempt(r: Row): Attempt {
  const results: TestResult[] = Array.isArray(r.results)
    ? (r.results as Row[]).flatMap((x): TestResult[] =>
        typeof x?.name === "string" && isTestStatus(x.status) ? [{ name: x.name, status: x.status, message: str(x.message) }] : [],
      )
    : [];
  return {
    id: String(r.id),
    exerciseId: String(r.exercise_key),
    startedAt: String(r.started_at),
    finishedAt: String(r.finished_at),
    elapsedSeconds: num(r.elapsed_seconds) ?? 0,
    timeLimitSeconds: num(r.time_limit_seconds),
    code: String(r.code ?? ""),
    tests: str(r.tests),
    status: isAttemptStatus(r.status) ? r.status : "error",
    passed: num(r.passed) ?? 0,
    failed: num(r.failed) ?? 0,
    output: str(r.output),
    results,
    createdAt: String(r.created_at ?? ""),
  };
}

export async function readInventedPractice(sb: SupabaseClient, exerciseKey: string): Promise<Read<{ tests: string | null; attempts: Attempt[] }>> {
  const [practice, attempts] = await Promise.all([
    sb.from("prep_practice").select("tests").eq("exercise_key", exerciseKey).maybeSingle(),
    sb.from("prep_attempt").select(ATTEMPT_COLS).eq("exercise_key", exerciseKey).order("created_at", { ascending: false }).limit(50),
  ]);
  for (const res of [practice, attempts]) {
    if (res.error) {
      if (isMissing(res.error)) return { available: false };
      throw failure(res.error);
    }
  }
  return {
    available: true,
    value: { tests: str((practice.data as Row | null)?.tests), attempts: ((attempts.data ?? []) as Row[]).map(toAttempt) },
  };
}

export async function saveInventedTests(sb: SupabaseClient, exerciseKey: string, tests: string | null): Promise<void> {
  const { error } = await sb.from("prep_practice").upsert({ exercise_key: exerciseKey, tests }, { onConflict: "user_id,exercise_key" });
  if (error) throw failure(error);
}

export async function insertInventedAttempt(sb: SupabaseClient, exerciseKey: string, a: AttemptInput): Promise<Attempt> {
  const { data, error } = await sb
    .from("prep_attempt")
    .insert({
      exercise_key: exerciseKey,
      started_at: a.startedAt,
      finished_at: a.finishedAt,
      elapsed_seconds: a.elapsedSeconds,
      time_limit_seconds: a.timeLimitSeconds,
      code: a.code,
      tests: a.tests,
      status: a.status,
      passed: a.passed,
      failed: a.failed,
      output: a.output,
      results: a.results,
    })
    .select(ATTEMPT_COLS)
    .single();
  if (error) throw failure(error);
  return toAttempt(data as Row);
}

/* ------------- Mes exercices inventés sur le modèle des miens (privés) ------------- */

/** Un exercice inventé par l'IA de Kairo sur le modèle d'un des miens, pour moi seul. */
export interface Variant {
  id: string;
  sourceExerciseId: string;
  title: string;
  difficulty: "easy" | "medium" | "hard" | null;
  summary: string | null;
  timeLimitMinutes: number | null;
  createdAt: string;
}

export interface VariantRecord extends Variant {
  statement: string;
  rules: string[];
  signature: string;
  imports: string[];
  exampleTests: string;
  /** L'exercice d'origine (le mien) : son titre, son entretien, l'entreprise. */
  source: { title: string; interviewId: string; company: string };
}

/** Mes tests et mes essais sur une variante sont rangés sous cette clé (`prep_practice`, `prep_attempt`). */
export const variantKey = (variantId: string): string => `v-${variantId.toLowerCase()}`;

const VARIANT_COLS = "id,source_exercise_id,title,difficulty,summary,time_limit_minutes,created_at";
const difficultyOf = (v: unknown): Variant["difficulty"] => (v === "easy" || v === "medium" || v === "hard" ? v : null);
const texts = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

function toVariant(r: Row): Variant {
  return {
    id: String(r.id),
    sourceExerciseId: String(r.source_exercise_id),
    title: String(r.title ?? ""),
    difficulty: difficultyOf(r.difficulty),
    summary: str(r.summary),
    timeLimitMinutes: num(r.time_limit_minutes),
    createdAt: String(r.created_at ?? ""),
  };
}

/** Les variantes de mes exercices (la RLS ne rend que les miennes). */
export async function readVariants(sb: SupabaseClient, sourceExerciseIds: string[]): Promise<Read<Variant[]>> {
  if (sourceExerciseIds.length === 0) return { available: true, value: [] };
  const { data, error } = await sb.from("practice_variant").select(VARIANT_COLS).in("source_exercise_id", sourceExerciseIds).order("created_at");
  if (error) {
    if (isMissing(error)) return { available: false };
    throw failure(error);
  }
  return { available: true, value: ((data ?? []) as Row[]).map(toVariant) };
}

export async function readVariant(sb: SupabaseClient, id: string): Promise<Read<VariantRecord | null>> {
  const { data, error } = await sb
    .from("practice_variant")
    .select(
      `${VARIANT_COLS},statement,rules,signature,imports,example_tests,` +
        "source:interview_exercise!practice_variant_source_fkey(title,interview_id,interview:interview!interview_exercise_interview_fkey(company))",
    )
    .eq("id", id)
    .maybeSingle();
  if (error) {
    if (isMissing(error)) return { available: false };
    throw failure(error);
  }
  if (!data) return { available: true, value: null };
  const r = data as unknown as Row; // select composé : le typage de supabase-js ne le lit pas
  const source = (r.source ?? {}) as Row;
  const interview = (source.interview ?? {}) as Row;
  return {
    available: true,
    value: {
      ...toVariant(r),
      statement: String(r.statement ?? ""),
      rules: texts(r.rules),
      signature: String(r.signature ?? ""),
      imports: texts(r.imports),
      exampleTests: String(r.example_tests ?? ""),
      source: { title: String(source.title ?? ""), interviewId: String(source.interview_id ?? ""), company: String(interview.company ?? "") },
    },
  };
}
