/**
 * Couche d'accès aux données — Supabase quand il est configuré, fixtures sinon.
 *
 * Toute l'UI passe par ces fonctions, jamais par `mock-data.ts` ni par le
 * client Supabase en direct : les composants ne savent pas d'où viennent les données.
 *
 * - Lectures : `supabaseBootstrapData()` (une fois par rendu du shell, via
 *   `data-server.ts`) ne lit que le petit — cartes du kanban, candidatures,
 *   profil, effectifs. Le catalogue ne voyage jamais en entier : chaque écran
 *   demande ses lignes (`supabaseInboxView`, `supabaseTodaySlice`, recherche ⌘K).
 * - Écritures : les fonctions `persist*` / `removeApplication` reçoivent le
 *   client à utiliser ; elles sont appelées par les actions serveur de
 *   `data-actions.ts` APRÈS la mutation optimiste du store.
 * - Sans variables d'env (ou si Supabase est injoignable) : fallback mocks,
 *   l'app tourne toujours.
 */
import {
  LAST_VISIT_AT,
  MOCK_ACTIVITIES,
  MOCK_ALIAS_GROUPS,
  MOCK_AMAZON_TEST,
  MOCK_APPLICATIONS,
  MOCK_EVENTS,
  MOCK_OPPORTUNITIES,
  MOCK_LLM_JOBS,
  MOCK_MAIL_ROWS,
  MOCK_PROFILE,
  MOCK_SCRAPE_RUNS,
} from "./mock-data";
import type { SupabaseClient } from "@supabase/supabase-js";
import { APPLICATION_STATUS_LABELS, compareByScore, isRelevant, SPACE_IDS, tierOf } from "./constants";
import { coverageFrom } from "./coverage";
import { sanitizeDossier } from "./dossier";
import { parseEligibility, type Eligibility } from "./eligibility";
import { referenceNowMs } from "./format";
import {
  buildInboxView,
  emptyInboxCounts,
  inboxCountsOf,
  RELEVANT_TIER_IDS,
  type InboxCounts,
  type InboxQuery,
  type InboxView,
  type InboxWindow,
} from "./inbox-view";
import { parseStandingMap, type ApplyStanding } from "./apply-standing";
import { localApplyStanding, MOCK_APPLY_POLICIES } from "./apply-standing-local";
import { supabaseConfigured } from "./supabase-env";
import { matchesWords, SEARCH_LIMIT, searchWords } from "./search";
import type { SessionUser } from "./user";
import { DEFAULT_ALERT_THRESHOLD, isStudyLevel, NO_APPLY } from "./types";
import type {
  Activity,
  ActivityType,
  Application,
  ApplicationEvent,
  ApplicationStatus,
  ApplyStatus,
  Dossier,
  DossierField,
  Kind,
  LlmJob,
  Opportunity,
  Profile,
  RunnerFieldReport,
  RunnerReport,
  ScrapeRun,
  ScrapeTrigger,
  Space,
  Studies,
} from "./types";
import { profileMakesScoresStale } from "./llm-jobs";
import { cleanLanguages, cleanPlaces, feasibilityChanged } from "./feasibility";
import {
  cleanCitizenships,
  cleanCountry,
  cleanGraduationYear,
  cleanSchool,
  cleanStudyYear,
  studiesChanged,
} from "./research";
import { DEFAULT_PIPELINE_PREFS, parsePipelinePrefs, type PipelinePrefs } from "./pipeline-board";
import { readPipelinePrefs } from "./pipeline-prefs";
import { parseCompanyProcesses, type CompanyProcess } from "./company-process";
import { readCompanyProcesses } from "./company-process-db";
import { parseAliasGroups, parseCompanyReapplies, parseInterviewTraces, parsePostingRule, type CompanyReapply, type InterviewTrace, type PostingRule } from "./company-history";
import { readAliasGroups, readCompanyReapplies, readInterviewTraces, readPostingRules, readTrackedPostingRules } from "./company-history-db";
import { demoInterviews } from "./interviews/demo";
import { readEcheances } from "./agenda/db";
import { DEMO_ECHEANCES } from "./agenda/demo";
import { DEMO_LEVIERS } from "./leviers/demo";
import { readLeviers } from "./leviers/db";
import type { Levier } from "./leviers/levier";
import { fromRow as echeanceFromRow, type Echeance, type EcheanceRow } from "./agenda/echeance";
import { readCompanyTargets, type TargetsRead } from "./targets-db";
import { parseTargets, type CompanyTarget } from "./targets";
import { parseExpiry, type OfferExpiry } from "./offer-health";
import { readOfferExpiries, readTrackedExpiries } from "./offer-health-db";
import { parseFoundMarks, type FoundMark } from "./mail";
import { readFoundMarks } from "./mail-db";

/* ------------------------------------------------------------------ */
/* Correspondance colonnes Postgres (snake_case) → domaine (camelCase) */
/* ------------------------------------------------------------------ */

/** Colonne `space` ('internship' | 'job' | 'program') → espace UI. */
const SPACE_FROM_DB: Record<string, Space> = {
  internship: "stages",
  job: "jobs",
  program: "programmes",
};

/** Espace UI → colonne `space` en base. */
export const DB_SPACE: Record<Space, string> = {
  stages: "internship",
  jobs: "job",
  programmes: "program",
};

/** Kind de repli si la base contient une valeur hors nomenclature. */
const FALLBACK_KIND: Record<Space, Kind> = {
  stages: "internship",
  jobs: "job",
  programmes: "excellence_program",
};

const KNOWN_KINDS = new Set<string>([
  "internship",
  "job",
  "scholarship",
  "hackathon",
  "excellence_program",
  "api_credits",
  "conference",
  "research_program",
  "lab_request",
]);

export interface OpportunityRow {
  id: string;
  space: string;
  kind: string;
  title: string;
  company: string;
  location: string;
  remote: boolean;
  url: string | null;
  salary_min: number | null;
  salary_max: number | null;
  currency: string | null;
  source: string;
  posted_at: string | null;
  deadline: string | null;
  starts_at: string | null;
  ends_at: string | null;
  score: number | null;
  score_reason: string | null;
  scraped_at: string;
}

/**
 * Colonnes d'une offre dans les listes, le kanban et la fiche — tout SAUF
 * `description` (36 Mo sur 14 000 offres, lue à l'ouverture de la fiche par
 * `data-actions.ts`) et `dedupe_hash` (clé interne du scraper, inutile à l'UI).
 *
 * Le snapshot initial ne porte que les CARTES DU KANBAN (offres suivies) ; le
 * reste du catalogue ne voyage jamais en entier : chaque écran demande ses
 * lignes (`supabaseInboxView`, `supabaseTodaySlice`, recherche ⌘K).
 */
export const OPPORTUNITY_COLUMNS =
  "id,space,kind,title,company,location,remote,url,salary_min,salary_max,currency,source,posted_at,deadline,starts_at,ends_at,score,score_reason,scraped_at";

/**
 * D'où se lisent les offres : la vue `my_opportunity` (migration 031) — le catalogue que
 * voit le compte connecté + ses offres ajoutées à la main, avec SA lecture (`score`,
 * `score_reason`) sous les mêmes noms qu'avant. La table `opportunity` ne porte plus de
 * note : on n'y écrit que pour créer une offre privée (docs/TENANCY.md).
 */
export const OPPORTUNITY_VIEW = "my_opportunity";

/** Colonnes d'une offre qui dépendent du lecteur : jamais écrites dans `opportunity`. */
const PERSONAL_COLUMNS = ["score", "score_reason", "rule_action", "rule_flags"] as const;

interface ApplicationRow {
  id: string;
  opportunity_id: string;
  status: string;
  applied_at: string | null;
  last_contact_at: string | null;
  next_action: string | null;
  next_action_date: string | null;
  notes: string | null;
  current_step?: string | null;
  next_due_at?: string | null;
  apply_status?: string | null;
  dossier?: unknown;
  dossier_hash?: string | null;
  approved_at?: string | null;
  submitted_at?: string | null;
  apply_error?: string | null;
  captures?: unknown;
  updated_at: string;
}

/**
 * Colonnes d'une candidature lues par l'app, NOMMÉES : `dossier_previous` (copie du dossier
 * d'avant une re-préparation, migration 027) reste en base — jamais envoyée au navigateur.
 */
const APPLICATION_COLUMNS =
  "id,opportunity_id,status,applied_at,last_contact_at,next_action,next_action_date,notes," +
  "current_step,next_due_at,apply_status,dossier,dossier_hash,approved_at,submitted_at,apply_error,captures,updated_at";

export interface ApplicationEventRow {
  id: string;
  application_id: string;
  step: string;
  occurred_at: string;
  due_at: string | null;
  note: string | null;
  link: string | null;
  source: string;
  created_at: string;
}

interface ActivityRow {
  id: string;
  application_id: string;
  type: string;
  content: string;
  created_at: string;
}

interface ScrapeRunRow {
  id: string;
  started_at: string;
  finished_at: string | null;
  trigger: string;
  new_count: number;
  scored_count: number;
  alerts_sent: number;
  errors: unknown;
  /** `source_metrics->coverage` : le garde-fou de couverture ; absent d'une vieille ligne. */
  coverage?: unknown;
}

/** Colonnes du journal des scans lues par Réglages (le reste de `source_metrics` n'y sert pas). */
const SCRAPE_RUN_COLUMNS =
  "id,started_at,finished_at,trigger,new_count,scored_count,alerts_sent,errors,coverage:source_metrics->coverage";

/** Ligne `llm_job` (migrations 016 + 018) — payload/progress/usage en jsonb. */
interface LlmJobRow {
  id: string;
  kind: string;
  backend: string;
  status: string;
  attempts: number;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
  run_after: string | null;
  last_error: string | null;
  payload: Record<string, unknown> | null;
  progress: Record<string, unknown> | null;
  usage: Record<string, unknown> | null;
}

const LLM_JOB_COLUMNS =
  "id,kind,backend,status,attempts,created_at,started_at,finished_at,run_after,last_error,payload,progress,usage";

function num(v: unknown): number | undefined {
  return typeof v === "number" && Number.isFinite(v) ? v : undefined;
}

/** Un job du compte tel qu'il est en base (RLS : les siens seulement) — relu pour suivre son état. */
export async function readLlmJob(sb: SupabaseClient, jobId: string): Promise<LlmJob | null> {
  const { data, error } = await sb.from("llm_job").select(LLM_JOB_COLUMNS).eq("id", jobId).maybeSingle();
  if (error) throw new Error(error.message);
  return data ? toLlmJob(data as unknown as LlmJobRow) : null;
}

export function toLlmJob(row: LlmJobRow): LlmJob {
  const payload = row.payload ?? {};
  const progress = row.progress;
  const usage = row.usage;
  return {
    id: row.id,
    kind: row.kind as LlmJob["kind"],
    backend: row.backend as LlmJob["backend"],
    status: row.status as LlmJob["status"],
    attempts: row.attempts ?? 0,
    createdAt: row.created_at,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
    runAfter: row.run_after,
    lastError: row.last_error,
    estimated: num(payload.estimated) ?? null,
    reason: typeof payload.reason === "string" ? payload.reason : null,
    progress: progress
      ? { planned: num(progress.planned), scored: num(progress.scored), remaining: num(progress.remaining), passes: num(progress.passes) }
      : null,
    usage: usage
      ? {
          calls: num(usage.calls),
          inputTokens: num(usage.input_tokens),
          outputTokens: num(usage.output_tokens),
          costUsd: num(usage.cost_usd),
          model: typeof usage.model === "string" ? usage.model : undefined,
          billed: typeof usage.billed === "boolean" ? usage.billed : undefined,
        }
      : null,
  };
}

interface ProfileRow {
  headline: string;
  keywords: string[];
  exclude_keywords: string[];
  locations: string[];
  alert_threshold: number;
  // Migration 101 — absent tant qu'elle n'est pas appliquée.
  alert_email?: boolean | null;
  // Migration 030 — absents tant qu'elle n'est pas appliquée.
  study_level?: string | null;
  earliest_start?: string | null;
  max_full_time_months?: number | null;
  onboarded_at?: string | null;
  // Migration 090 (faisabilité).
  work_countries?: string[] | null;
  visa_countries?: string[] | null;
  worldwide?: boolean | null;
  languages?: string[] | null;
  // Migration 192 (programmes de recherche) — absents tant qu'elle n'est pas appliquée.
  school?: string | null;
  school_country?: string | null;
  citizenships?: string[] | null;
  study_year?: number | null;
  graduation_year?: number | null;
}

export function toOpportunity(row: OpportunityRow): Opportunity {
  const space = SPACE_FROM_DB[row.space] ?? "stages";
  return {
    id: row.id,
    space,
    kind: KNOWN_KINDS.has(row.kind) ? (row.kind as Kind) : FALLBACK_KIND[space],
    title: row.title,
    company: row.company,
    companyDomain: null,
    location: row.location,
    remote: row.remote,
    url: row.url ?? "",
    description: null, // chargée à l'ouverture de la fiche (data-actions.ts)
    salaryMin: row.salary_min,
    salaryMax: row.salary_max,
    currency: row.currency,
    source: row.source,
    // posted_at peut manquer (25 offres du run 1) : l'âge affiché retombe
    // sur la date de scrape plutôt que sur un NaN.
    postedAt: row.posted_at ?? row.scraped_at.slice(0, 10),
    deadline: row.deadline,
    startsAt: row.starts_at ?? null,
    endsAt: row.ends_at ?? null,
    // NULL (run CI sans LLM) ≠ vrai 0 : conservé tel quel, l'UI trie les
    // non-scorées en dernier et affiche « — » à la place du badge.
    score: row.score,
    scoreReason:
      row.score_reason ??
      (row.score === null ? "Pas encore scoré — en attente d'un run LLM." : ""),
    scrapedAt: row.scraped_at,
  };
}

const DOSSIER_KEYS = new Set([
  "version", "job", "eligibility", "fields", "empty", "profile_missing", "generated_at", "hash",
]);
const JOB_KEYS = new Set([
  "provider", "board", "gh_id", "title", "company", "location", "url", "employment_type", "duration", "apply_urls",
]);
const FIELD_KEYS = new Set([
  "key", "label", "field_name", "type", "required", "kind", "value", "source", "confidence",
  "flag", "options", "sources", "filename", "edited", "edited_at", "answered", "profile_key",
  // Dossier V2 (copilote).
  "survey_key", "widget", "step", "class", "reviewed_at", "local",
]);
/** Ce que le copilote ajoute au rapport d'essai d'un champ ; tout le reste appartient à l'essai. */
const COPILOT_RUNNER_KEYS = ["write", "write_reason", "corrected_in"] as const;

/** Clés inconnues d'un objet JSON : l'app les rend telles quelles (role, wanted, runner…). */
function extrasOf(o: Record<string, unknown>, known: Set<string>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(o).filter(([k]) => !known.has(k)));
}

function toRunner(raw: unknown): RunnerReport | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const fields = (r.fields && typeof r.fields === "object" ? r.fields : {}) as Record<string, Record<string, unknown>>;
  return {
    at: String(r.at ?? ""),
    ok: Boolean(r.ok),
    captcha: Boolean(r.captcha),
    mode: String(r.mode ?? "dry-run"),
    fields: Object.fromEntries(
      Object.entries(fields).map(([k, v]) => [
        k,
        {
          status: String(v?.status ?? "filled") as RunnerFieldReport["status"],
          ...(v && "value" in v ? { value: v.value as DossierField["value"] } : {}),
          ...(Array.isArray(v?.options) ? { options: (v.options as unknown[]).map(String) } : {}),
          ...(typeof v?.chosen === "string" ? { chosen: v.chosen } : {}),
          ...(typeof v?.write === "string" ? { write: v.write as RunnerFieldReport["write"] } : {}),
          ...(typeof v?.write_reason === "string" ? { writeReason: v.write_reason as RunnerFieldReport["writeReason"] } : {}),
          ...(v?.corrected_in === "panel" || v?.corrected_in === "page" ? { correctedIn: v.corrected_in } : {}),
        },
      ]),
    ),
  };
}

/**
 * Rapport d'essai à écrire. Le JSON d'origine fait foi (statuts, `problems`, `gaps`… : rien de
 * l'essai à blanc n'est perdu) ; seules les clés du copilote suivent le rapport typé. Un champ
 * que l'essai n'avait pas vu ne reçoit qu'elles : pas de statut d'essai inventé.
 */
function fromRunner(raw: unknown, runner: RunnerReport): Record<string, unknown> {
  const base =
    raw && typeof raw === "object"
      ? (raw as Record<string, unknown>)
      : { at: runner.at, ok: runner.ok, captcha: runner.captcha, mode: runner.mode };
  const rawFields = (base.fields && typeof base.fields === "object" ? base.fields : {}) as Record<string, Record<string, unknown>>;
  const fields: Record<string, Record<string, unknown>> = { ...rawFields };
  for (const [key, report] of Object.entries(runner.fields)) {
    const kept = Object.fromEntries(
      Object.entries(rawFields[key] ?? {}).filter(([k]) => !(COPILOT_RUNNER_KEYS as readonly string[]).includes(k)),
    );
    const entry = {
      ...kept,
      ...(report.write ? { write: report.write } : {}),
      ...(report.writeReason ? { write_reason: report.writeReason } : {}),
      ...(report.correctedIn ? { corrected_in: report.correctedIn } : {}),
    };
    if (key in rawFields || Object.keys(entry).length > 0) fields[key] = entry;
  }
  return { ...base, fields };
}

/** Dossier JSON écrit par scraper/apply_plan.py (clés snake_case) → objet typé. */
export function toDossier(raw: unknown): Dossier | null {
  if (!raw || typeof raw !== "object") return null;
  const d = raw as Record<string, unknown>;
  const job = (d.job ?? {}) as Record<string, unknown>;
  const fields = Array.isArray(d.fields) ? (d.fields as Record<string, unknown>[]) : [];
  const str = (v: unknown): string | null => (typeof v === "string" ? v : null);
  const list = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : []);
  return {
    version: Number(d.version ?? 1),
    job: {
      provider: String(job.provider ?? "greenhouse"),
      board: String(job.board ?? ""),
      ghId: String(job.gh_id ?? ""),
      title: str(job.title),
      company: str(job.company),
      location: str(job.location),
      url: str(job.url),
      employmentType: str(job.employment_type),
      duration: str(job.duration),
      applyUrls: list(job.apply_urls),
      extras: extrasOf(job, JOB_KEYS),
    },
    eligibility: {
      verdict: str((d.eligibility as Record<string, unknown> | undefined)?.verdict),
      reasons: list((d.eligibility as Record<string, unknown> | undefined)?.reasons),
      forced: Boolean((d.eligibility as Record<string, unknown> | undefined)?.forced),
    },
    fields: fields.map((f) => ({
      key: String(f.key ?? ""),
      label: String(f.label ?? ""),
      fieldName: String(f.field_name ?? ""),
      type: String(f.type ?? "input_text"),
      required: Boolean(f.required),
      kind: (f.kind as DossierField["kind"]) ?? "unknown",
      value: (f.value as DossierField["value"]) ?? "",
      source: String(f.source ?? ""),
      confidence: (f.confidence as DossierField["confidence"]) ?? "low",
      flag: (f.flag as DossierField["flag"]) ?? null,
      options: Array.isArray(f.options) ? f.options.map(String) : undefined,
      sources: Array.isArray(f.sources) ? f.sources.map(String) : undefined,
      filename: str(f.filename) ?? undefined,
      edited: f.edited === true ? true : undefined,
      editedAt: str(f.edited_at) ?? undefined,
      answered: typeof f.answered === "boolean" ? f.answered : undefined,
      profileKey: str(f.profile_key),
      surveyKey: str(f.survey_key) ?? undefined,
      widget: (str(f.widget) as DossierField["widget"] | null) ?? undefined,
      step: typeof f.step === "number" ? f.step : undefined,
      cls: (str(f.class) as DossierField["cls"] | null) ?? undefined,
      reviewedAt: str(f.reviewed_at) ?? undefined,
      local: typeof f.local === "boolean" ? f.local : undefined,
      extras: extrasOf(f, FIELD_KEYS),
    })),
    empty: list(d.empty),
    profileMissing: list(d.profile_missing),
    generatedAt: String(d.generated_at ?? ""),
    hash: String(d.hash ?? ""),
    runner: toRunner(d.runner),
    extras: extrasOf(d, DOSSIER_KEYS),
  };
}

/** Objet typé → JSON tel que le lit apply_runner.py (mêmes clés que le planificateur). */
export function fromDossier(dossier: Dossier): Record<string, unknown> {
  const d = sanitizeDossier(dossier);
  return {
    // Clés inconnues d'abord (runner, profile_fingerprint…) : jamais perdues à l'écriture.
    ...(d.extras ?? {}),
    version: d.version,
    job: {
      ...(d.job.extras ?? {}),
      provider: d.job.provider,
      board: d.job.board,
      gh_id: d.job.ghId,
      title: d.job.title,
      company: d.job.company,
      location: d.job.location,
      url: d.job.url,
      employment_type: d.job.employmentType,
      duration: d.job.duration,
      apply_urls: d.job.applyUrls,
    },
    eligibility: d.eligibility,
    fields: d.fields.map((f) => ({
      ...(f.extras ?? {}),
      key: f.key,
      label: f.label,
      field_name: f.fieldName,
      type: f.type,
      required: f.required,
      kind: f.kind,
      value: f.value,
      source: f.source,
      confidence: f.confidence,
      flag: f.flag,
      ...(f.options ? { options: f.options } : {}),
      ...(f.sources ? { sources: f.sources } : {}),
      ...(f.filename ? { filename: f.filename } : {}),
      ...(f.edited ? { edited: true } : {}),
      ...(f.editedAt ? { edited_at: f.editedAt } : {}),
      ...(f.answered !== undefined ? { answered: f.answered } : {}),
      ...(f.profileKey ? { profile_key: f.profileKey } : {}),
      ...(f.surveyKey !== undefined ? { survey_key: f.surveyKey } : {}),
      ...(f.widget !== undefined ? { widget: f.widget } : {}),
      ...(f.step !== undefined ? { step: f.step } : {}),
      ...(f.cls !== undefined ? { class: f.cls } : {}),
      ...(f.reviewedAt ? { reviewed_at: f.reviewedAt } : {}),
      ...(f.local !== undefined ? { local: f.local } : {}),
    })),
    empty: d.empty,
    profile_missing: d.profileMissing,
    generated_at: d.generatedAt,
    hash: d.hash,
    // Après les clés inconnues : le rapport typé y reporte les écritures du copilote.
    ...(d.runner ? { runner: fromRunner(d.extras?.runner, d.runner) } : {}),
  };
}

function toApplication(row: ApplicationRow): Application {
  return {
    id: row.id,
    opportunityId: row.opportunity_id,
    status: row.status as ApplicationStatus,
    appliedAt: row.applied_at,
    lastContactAt: row.last_contact_at,
    nextAction: row.next_action,
    nextActionDate: row.next_action_date,
    notes: row.notes,
    applyStatus: (row.apply_status as ApplyStatus | null) ?? null,
    dossier: toDossier(row.dossier),
    dossierHash: row.dossier_hash ?? null,
    approvedAt: row.approved_at ?? null,
    submittedAt: row.submitted_at ?? null,
    applyError: row.apply_error ?? null,
    captures: Array.isArray(row.captures) ? row.captures.map(String) : [],
    currentStep: row.current_step ?? null,
    nextDueAt: row.next_due_at ?? null,
    updatedAt: row.updated_at,
  };
}

export function toEvent(row: ApplicationEventRow): ApplicationEvent {
  return {
    id: row.id,
    applicationId: row.application_id,
    step: row.step,
    occurredAt: row.occurred_at,
    dueAt: row.due_at,
    note: row.note,
    link: row.link,
    source: (row.source as ApplicationEvent["source"]) ?? "manual",
    createdAt: row.created_at,
  };
}

function toActivity(row: ActivityRow): Activity {
  return {
    id: row.id,
    applicationId: row.application_id,
    type: row.type as ActivityType,
    content: row.content,
    createdAt: row.created_at,
  };
}

function toScrapeRun(row: ScrapeRunRow): ScrapeRun {
  return {
    id: row.id,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
    trigger: row.trigger as ScrapeTrigger,
    newCount: row.new_count,
    scoredCount: row.scored_count,
    alertsSent: row.alerts_sent,
    errors: Array.isArray(row.errors) ? row.errors.map(String) : [],
    coverage: coverageFrom({ coverage: row.coverage }),
  };
}

function toProfile(row: ProfileRow): Profile {
  return {
    headline: row.headline,
    keywords: row.keywords,
    excludeKeywords: row.exclude_keywords,
    locations: row.locations,
    alertThreshold: row.alert_threshold,
    alertEmail: row.alert_email === true,
    studyLevel: isStudyLevel(row.study_level) ? row.study_level : null,
    earliestStart: row.earliest_start ?? null,
    maxFullTimeMonths: row.max_full_time_months ?? null,
    workCountries: row.work_countries ?? [],
    visaCountries: row.visa_countries ?? [],
    worldwide: row.worldwide === true,
    languages: row.languages ?? [],
    // Colonne absente (avant la 030) : le seul profil existant est celui de Ben, complet.
    onboarded: row.onboarded_at === undefined ? true : row.onboarded_at !== null,
    // Colonnes absentes (avant la 192) : `null`, Réglages dit que ce n'est pas encore là.
    studies:
      row.citizenships === undefined
        ? null
        : {
            school: row.school ?? "",
            schoolCountry: row.school_country ?? null,
            citizenships: row.citizenships ?? [],
            studyYear: cleanStudyYear(row.study_year ?? null),
            graduationYear: cleanGraduationYear(row.graduation_year ?? null),
          },
  };
}

/* ------------------------------------------------------------------ */
/* "Nouveau depuis le dernier passage"                                */
/* ------------------------------------------------------------------ */

const DAY_MS = 86_400_000;

// Pas encore de suivi de visite en base : en mode Supabase, "nouveau" =
// scrapé dans les dernières 24 h. Sur les mocks, horodatage fixe des fixtures.
// Fonction (pas constante) : recalculé par appel, comme l'horloge de référence.
function lastVisitIso(): string {
  return supabaseConfigured
    ? new Date(referenceNowMs() - DAY_MS).toISOString()
    : LAST_VISIT_AT;
}

/* ------------------------------------------------------------------ */
/* Bootstrap (seed du store client de session)                        */
/* ------------------------------------------------------------------ */

/**
 * Photo des données au chargement. Le layout la passe une fois au store client
 * (`store.tsx`) qui gère ensuite les mutations optimistes de la session ; chaque
 * mutation est répercutée en base via `persist*`.
 */
export interface BootstrapData {
  /**
   * Cartes du kanban (offres qui ont une candidature) — PAS le catalogue. En mode
   * fixtures seulement, toutes les offres : l'écran calcule alors ses vues sur place.
   */
  opportunities: Opportunity[];
  applications: Application[];
  activities: Activity[];
  /** Étapes des candidatures (table `application_event`). */
  events: ApplicationEvent[];
  runs: ScrapeRun[];
  /** Jobs LLM récents (file `llm_job`) : état de la re-notation dans Réglages. */
  llmJobs: LlmJob[];
  profile: Profile;
  /** Session : email et nom éventuel, pour le pied de la sidebar (jamais en dur). */
  user: SessionUser;
  /**
   * Le compte connecté est celui du propriétaire (`kairo_is_owner()`, demandé à la base).
   * Sert à ne PAS proposer une fonction réservée à Ben ; la garde réelle est côté serveur.
   */
  owner: boolean;
  lastVisitAt: string;
  /** Réglages du tableau du Pipeline (table `pipeline_pref`, 120) ; tableau par défaut sans elle. */
  pipelinePrefs: PipelinePrefs;
  /** Entreprises où le compte est déjà en process (`company_process`, 126) ; vide sans elle. */
  companyProcesses: CompanyProcess[];
  /** Organisations du Réseau à plusieurs noms (150) : l'historique réunit leurs candidatures. */
  companyAliasGroups: string[][];
  /** Délais de recandidature notés par le compte (150) ; vide sans elle. */
  companyReapplies: CompanyReapply[];
  /** Entreprises cibles du compte (175), rêves d'abord ; vide sans elle. */
  companyTargets: CompanyTarget[];
  /** false : la migration 175 n'est pas là (la section le dit). */
  targetsAvailable: boolean;
  /** Offres suivies dont l'annonce énonce un délai de recandidature (151) : identifiant → règle. */
  postingRules: Record<string, PostingRule>;
  /** Entretiens notés dans la page Entretiens (142), sans leur contenu : l'historique par entreprise. Vide sans elle. */
  interviewTraces: InterviewTrace[];
  /** Échéances du compte (`echeance`, 160) ; null sans elle (l'agenda lit alors la timeline). */
  echeances: Echeance[] | null;
  /** Leviers du compte (`levier`, 185) : page Leviers, agenda ; null sans elle. */
  leviers: Levier[] | null;
  /** Offres suivies dont l'annonce est retirée (125) : identifiant → expiration ; vide sans elle. */
  offerExpiries: Record<string, OfferExpiry>;
  /** Candidatures trouvées dans les e-mails (176) : candidature → le message qui l'a créée ; vide sans elle. */
  foundMail: Record<string, FoundMark>;
  /**
   * Effectifs de la boîte par espace (signaux sans candidature, par palier, et
   * nouveaux pertinents) : badge de la sidebar, chapeau d'Aujourd'hui, paliers de
   * l'Inbox — comptés en base, sans charger une seule ligne.
   */
  inboxCounts: Record<Space, InboxCounts>;
}

function mockInboxCounts(): Record<Space, InboxCounts> {
  const tracked = new Set(MOCK_APPLICATIONS.map((a) => a.opportunityId));
  return Object.fromEntries(
    SPACE_IDS.map((s) => [
      s,
      inboxCountsOf(MOCK_OPPORTUNITIES.filter((o) => o.space === s && !tracked.has(o.id)), LAST_VISIT_AT),
    ]),
  ) as Record<Space, InboxCounts>;
}

/** Session des fixtures (mode sans Supabase). */
const MOCK_USER: SessionUser = { email: "demo@kairo.local", name: null };

/** Démo : les entretiens de la page Entretiens, plus le test HackerRank rattaché à la candidature Amazon. */
export function demoTraces(): InterviewTrace[] {
  return [
    ...demoInterviews().map((i) => ({ id: i.id, applicationId: i.applicationId, company: i.company, role: i.role, title: i.title, kind: i.kind, heldOn: i.heldOn, platform: i.platform, outcome: i.outcome })),
    MOCK_AMAZON_TEST,
  ];
}

export function mockBootstrapData(): BootstrapData {
  return {
    opportunities: MOCK_OPPORTUNITIES,
    applications: MOCK_APPLICATIONS,
    activities: MOCK_ACTIVITIES,
    events: MOCK_EVENTS,
    runs: [...MOCK_SCRAPE_RUNS].sort((a, b) =>
      a.startedAt < b.startedAt ? 1 : -1,
    ),
    llmJobs: MOCK_LLM_JOBS,
    profile: MOCK_PROFILE,
    user: MOCK_USER,
    owner: true, // démo : tout l'écran, comme le voit Ben
    lastVisitAt: LAST_VISIT_AT,
    pipelinePrefs: DEFAULT_PIPELINE_PREFS,
    companyProcesses: [],
    companyAliasGroups: MOCK_ALIAS_GROUPS,
    companyReapplies: MOCK_COMPANY_REAPPLIES,
    companyTargets: [],
    targetsAvailable: true,
    postingRules: {},
    interviewTraces: demoTraces(),
    echeances: DEMO_ECHEANCES,
    leviers: DEMO_LEVIERS,
    offerExpiries: {},
    foundMail: parseFoundMarks(MOCK_MAIL_ROWS),
    inboxCounts: mockInboxCounts(),
  };
}

// PostgREST plafonne chaque réponse à max-rows (1000 par défaut), quel que
// soit le .limit() demandé : on pagine pour ne jamais tronquer en silence.
// La première page rapporte le total (`count: "exact"`) et les suivantes
// partent EN PARALLÈLE — 14 pages en série coûtaient ~10 s par rendu.
const PAGE_SIZE = 1000;

interface PageResult {
  data: unknown;
  error: { message: string } | null;
  count?: number | null;
}

export async function fetchAllRows<Row>(
  page: (from: number, to: number) => PromiseLike<PageResult>,
): Promise<Row[]> {
  const first = await page(0, PAGE_SIZE - 1);
  if (first.error) throw new Error(first.error.message);
  const rows = [...((first.data ?? []) as Row[])];
  if (rows.length < PAGE_SIZE) return rows;

  const total = first.count ?? null;
  if (total === null) {
    // Sans total connu : pagination séquentielle classique.
    for (;;) {
      const { data, error } = await page(rows.length, rows.length + PAGE_SIZE - 1);
      if (error) throw new Error(error.message);
      const batch = (data ?? []) as Row[];
      rows.push(...batch);
      if (batch.length < PAGE_SIZE) return rows;
    }
  }
  const pending: PromiseLike<PageResult>[] = [];
  for (let from = rows.length; from < total; from += PAGE_SIZE) {
    pending.push(page(from, from + PAGE_SIZE - 1));
  }
  for (const result of await Promise.all(pending)) {
    if (result.error) throw new Error(result.error.message);
    rows.push(...((result.data ?? []) as Row[]));
  }
  return rows;
}

// Lignes relues par id (cartes du kanban hors snapshot) : longueur d'URL bornée.
const ID_CHUNK = 100;

async function fetchOpportunitiesByIds(
  sb: SupabaseClient,
  ids: string[],
): Promise<OpportunityRow[]> {
  const unique = Array.from(new Set(ids));
  const chunks: string[][] = [];
  for (let i = 0; i < unique.length; i += ID_CHUNK) chunks.push(unique.slice(i, i + ID_CHUNK));
  const results = await Promise.all(
    chunks.map((chunk) => sb.from(OPPORTUNITY_VIEW).select(OPPORTUNITY_COLUMNS).in("id", chunk)),
  );
  const rows: OpportunityRow[] = [];
  for (const r of results) {
    if (r.error) throw new Error(r.error.message);
    rows.push(...((r.data ?? []) as OpportunityRow[]));
  }
  return rows;
}

/** Offres relues par id (Réseau : offres ouvertes chez les organisations des contacts). */
export async function supabaseOpportunitiesByIds(sb: SupabaseClient, ids: string[]): Promise<Opportunity[]> {
  if (ids.length === 0) return [];
  return (await fetchOpportunitiesByIds(sb, ids)).map(toOpportunity);
}

/**
 * Éligibilité du compte pour une offre, lue dans SA lecture (`my_opportunity`) à l'ouverture
 * de la fiche. `null` : annonce jamais analysée pour lui, ou offre qu'il ne voit pas.
 */
export async function supabaseEligibility(sb: SupabaseClient, opportunityId: string): Promise<Eligibility | null> {
  const { data, error } = await sb
    .from(OPPORTUNITY_VIEW)
    .select("fit_verdict,fit_gaps,fit_checked_at")
    .eq("id", opportunityId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return parseEligibility(data);
}

/** Erreur PostgREST « fonction absente du cache de schéma » : la migration 025 n'est pas (encore) là. */
function isMissingRpc(error: { code?: string; message: string } | null): boolean {
  return !!error && (error.code === "PGRST202" || error.code === "42883");
}

/**
 * Effectifs de la boîte par espace — RPC `inbox_counts` (migration 025) : une
 * lecture groupée. Repli sans la RPC : 24 comptages `head` en parallèle, dont on
 * retire les offres suivies (`tracked`, déjà lues) — même résultat, plus bavard.
 */
async function supabaseInboxCounts(
  sb: SupabaseClient,
  lastVisitAt: string,
  rpc: { data: unknown; error: { code?: string; message: string } | null },
  tracked: OpportunityRow[],
): Promise<Record<Space, InboxCounts>> {
  const { data, error } = rpc;
  if (!error) {
    const bySpace = (data ?? {}) as Record<string, Partial<InboxCounts>>;
    return Object.fromEntries(
      SPACE_IDS.map((s) => [s, { ...emptyInboxCounts(), ...(bySpace[DB_SPACE[s]] ?? {}) }]),
    ) as Record<Space, InboxCounts>;
  }
  if (!isMissingRpc(error)) throw new Error(error.message);

  type Head = PromiseLike<{ count: number | null; error: { message: string } | null }>;
  const head = (space: Space) =>
    sb.from(OPPORTUNITY_VIEW).select("id", { count: "exact", head: true }).eq("space", DB_SPACE[space]);
  const filters: [keyof InboxCounts, (space: Space) => Head][] = [
    ["top", (s) => head(s).gte("score", 90)],
    ["great", (s) => head(s).gte("score", 80).lte("score", 89)],
    ["good", (s) => head(s).gte("score", 70).lte("score", 79)],
    ["fair", (s) => head(s).gte("score", 60).lte("score", 69)],
    ["weak", (s) => head(s).gte("score", 1).lte("score", 59)],
    ["dropped", (s) => head(s).lte("score", 0)],
    ["unscored", (s) => head(s).is("score", null)],
    ["fresh", (s) => head(s).gt("score", 0).gt("scraped_at", lastVisitAt)],
  ];
  const results = await Promise.all(SPACE_IDS.flatMap((space) => filters.map(([, count]) => count(space))));
  const counts = {} as Record<Space, InboxCounts>;
  SPACE_IDS.forEach((space, i) => {
    const c = emptyInboxCounts();
    filters.forEach(([key], k) => {
      const r = results[i * filters.length + k];
      if (r.error) throw new Error(r.error.message);
      c[key] = r.count ?? 0;
    });
    // Les comptages `head` voient aussi les offres suivies : on les retire.
    for (const row of tracked) {
      if (row.space !== DB_SPACE[space]) continue;
      c[tierOf(row.score)]--;
      if (isRelevant(row.score) && row.scraped_at > lastVisitAt) c.fresh--;
    }
    counts[space] = c;
  });
  return counts;
}

/** Profil d'un compte qui n'a pas encore fait son accueil : vide, à remplir. */
export const EMPTY_PROFILE: Profile = {
  headline: "",
  keywords: [],
  excludeKeywords: [],
  locations: [],
  alertThreshold: DEFAULT_ALERT_THRESHOLD,
  alertEmail: false,
  studyLevel: null,
  earliestStart: null,
  maxFullTimeMonths: null,
  workCountries: [],
  visaCountries: [],
  worldwide: false,
  languages: [],
  onboarded: false,
};

type TrackedRow = ApplicationRow & { opportunity: OpportunityRow | null };

/** PostgREST ne sait pas relier `application` à la vue (version qui n'infère pas ce lien). */
function isMissingRelationship(message: string): boolean {
  return /PGRST20[01]|could not find a relationship|more than one relationship/i.test(message);
}

/**
 * Les candidatures du compte, chacune avec son offre lue par `my_opportunity` (la carte du
 * kanban, avec SA note) : une seule lecture. Si PostgREST ne relie pas la vue, mêmes lignes
 * en deux lectures — candidatures, puis leurs offres par identifiant.
 */
async function fetchTrackedRows(sb: SupabaseClient): Promise<TrackedRow[]> {
  const applications = (select: string) =>
    fetchAllRows<TrackedRow>((from, to) =>
      sb.from("application").select(select, { count: "exact" }).order("id", { ascending: true }).range(from, to),
    );
  try {
    return await applications(
      `${APPLICATION_COLUMNS}, opportunity:${OPPORTUNITY_VIEW}!opportunity_id(${OPPORTUNITY_COLUMNS})`,
    );
  } catch (err) {
    if (!isMissingRelationship(err instanceof Error ? err.message : String(err))) throw err;
  }
  const rows = await applications(APPLICATION_COLUMNS);
  const offers = new Map((await fetchOpportunitiesByIds(sb, rows.map((r) => r.opportunity_id))).map((o) => [o.id, o]));
  return rows.map((r) => ({ ...r, opportunity: offers.get(r.opportunity_id) ?? null }));
}

/** Réponse brute d'une lecture PostgREST, avant mise en forme. */
type RawRead = { data: unknown; error: { code?: string; message: string } | null };

/**
 * Ce que le shell lit, avant d'être mis en forme — par une requête par lecture (l'ancien chemin)
 * ou en une seule (`shell_bundle`, migration 190). Les deux passent ensuite par le même
 * assemblage : mêmes fonctions d'analyse, même photo.
 */
export interface ShellReads {
  /** Le seuil de « nouveau » avec lequel les effectifs ont été comptés. */
  lastVisitAt: string;
  appRows: TrackedRow[];
  actRows: ActivityRow[];
  runs: RawRead;
  profiles: RawRead;
  llmJobs: RawRead;
  evRows: RawRead;
  countsRpc: RawRead;
  ownerRpc: RawRead;
  lastScan: RawRead;
  pipelinePrefs: PipelinePrefs;
  companyProcesses: CompanyProcess[];
  companyAliasGroups: string[][];
  companyReapplies: CompanyReapply[];
  echeances: Echeance[] | null;
  targets: TargetsRead;
  interviewTraces: InterviewTrace[];
  foundMail: Record<string, FoundMark>;
  /** Offres suivies retirées / délais de leurs annonces ; null = à relire par identifiants. */
  offerExpiries: Record<string, OfferExpiry> | null;
  postingRules: Record<string, PostingRule> | null;
  /** Réponse de `kairo_has_access()` lue avec le reste (lecture groupée seulement). */
  access?: RawRead;
}

/**
 * Jeton refusé par PostgREST (`PGRST30x` : expiré, invalide, « issued at future ») : le shell doit
 * voir la même erreur que par l'ancien chemin — réessais, attente du décalage d'horloge, purge.
 */
function tokenRefused(error: { code?: string; message: string }): boolean {
  return /^PGRST30/.test(error.code ?? "") || /jwt/i.test(error.message);
}

/** Fonction `shell_bundle` absente (migration 190 pas encore appliquée) : jusqu'à quand ne pas la redemander. */
let bundleMissingUntil = 0;
const BUNDLE_RETRY_MS = 10 * 60_000;

/**
 * La base n'a pas répondu à temps : délai de la requête dépassé (57014), pool de connexions de
 * PostgREST épuisé (PGRST000-003), base injoignable. Rien à voir avec la requête elle-même.
 */
function databaseBusy(error: { code?: string; message: string }): boolean {
  return error.code === "57014" || /^PGRST00[0-3]$/.test(error.code ?? "") || /statement timeout|fetch failed|ECONNRESET|socket hang up/i.test(error.message);
}

/**
 * Le shell n'a pas pu être lu parce que la base est saturée. Le layout montre alors un écran
 * d'attente qui recharge seul (`ShellWait`), au lieu de relire table par table.
 */
export class ShellBusyError extends Error {
  constructor(message: string) {
    super(`base saturée : ${message}`);
    this.name = "ShellBusyError";
  }
}

/**
 * Le shell en une lecture (`shell_bundle`, 190) : mêmes lignes que l'ancien chemin, sous la RLS du
 * compte. `null` : la fonction manque, ou a échoué pour une autre raison que la charge — l'appelant
 * relit par l'ancien chemin. Un jeton refusé lève, comme l'ancien chemin l'aurait fait.
 *
 * Base saturée (QA du 27/10) : relire par l'ancien chemin lançait une vingtaine de requêtes d'un
 * coup sur une base qui venait de dépasser son délai — elles échouaient à leur tour, après 15 s de
 * plus. On redemande la lecture groupée UNE fois (la première a remis ses pages en mémoire), puis
 * `ShellBusyError`.
 */
export async function readShellBundle(sb: SupabaseClient, lastVisitAt: string = lastVisitIso()): Promise<ShellReads | null> {
  if (Date.now() < bundleMissingUntil) return null;
  const read = () => sb.rpc("shell_bundle", { p_last_visit: lastVisitAt });
  let { data, error } = await read();
  if (error && databaseBusy(error)) {
    console.warn("[kairo/shell] lecture groupée trop lente, second essai :", error.message);
    ({ data, error } = await read());
  }
  if (error) {
    if (tokenRefused(error)) throw new Error(error.message);
    if (databaseBusy(error)) throw new ShellBusyError(error.message);
    // App déployée avant la 190 : on ne redemande pas à chaque rendu (10 min par processus).
    if (isMissingRpc(error)) bundleMissingUntil = Date.now() + BUNDLE_RETRY_MS;
    else console.warn("[kairo/shell] lecture groupée illisible, une lecture par table :", error.message);
    return null;
  }
  const b = (data ?? {}) as Record<string, unknown>;
  const ok = (v: unknown): RawRead => ({ data: v ?? null, error: null });
  const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
  const expiries: Record<string, OfferExpiry> = {};
  for (const row of list(b.expiries) as { id: string }[]) {
    const expiry = parseExpiry(row);
    if (expiry) expiries[row.id] = expiry;
  }
  const rules: Record<string, PostingRule> = {};
  for (const row of list(b.posting_rules) as { id: string; reapply_wait: unknown; reapply_quote: unknown }[]) {
    const rule = parsePostingRule(row.reapply_wait, row.reapply_quote);
    if (rule) rules[row.id] = rule;
  }
  return {
    lastVisitAt,
    appRows: list(b.tracked) as TrackedRow[],
    actRows: list(b.activities) as ActivityRow[],
    runs: ok(list(b.runs)),
    profiles: ok(list(b.profile)),
    llmJobs: ok(list(b.llm_jobs)),
    evRows: ok(list(b.events)),
    countsRpc: ok(b.inbox_counts),
    ownerRpc: ok(b.owner),
    lastScan: ok(b.last_scan),
    pipelinePrefs: parsePipelinePrefs((list(b.pipeline_pref) as { prefs?: unknown }[])[0]?.prefs),
    companyProcesses: parseCompanyProcesses(list(b.company_processes)),
    companyAliasGroups: parseAliasGroups(list(b.alias_groups)),
    companyReapplies: parseCompanyReapplies(list(b.reapplies)),
    echeances: (list(b.echeances) as EcheanceRow[]).map(echeanceFromRow),
    targets: { available: true, targets: parseTargets(list(b.targets)) },
    interviewTraces: parseInterviewTraces(list(b.interviews)),
    foundMail: parseFoundMarks(list(b.found_marks)),
    offerExpiries: expiries,
    postingRules: rules,
    access: ok(b.access),
  };
}

/** L'ancien chemin : une requête par lecture, toutes dans la même vague. */
async function collectShellReads(sb: SupabaseClient, lastVisitAt: string): Promise<ShellReads> {
  const [appRows, actRows, runs, profiles, llmJobs, evRows, countsRpc, ownerRpc, lastScan, pipelinePrefs, companyProcesses, companyAliasGroups, companyReapplies, echeances, targets, interviewTraces, foundMail, offerExpiries, postingRules] = await Promise.all([
    fetchTrackedRows(sb),
    fetchAllRows<ActivityRow>((from, to) =>
      sb
        .from("activity")
        .select("*", { count: "exact" })
        .order("created_at", { ascending: false })
        .order("id", { ascending: true })
        .range(from, to),
    ),
    // Journal des scans : réservé au propriétaire par la RLS (liste vide pour un autre compte).
    // Sans les métriques par board (≈ 80 Ko pour 30 runs) : seul le relevé de couverture sert ici.
    sb.from("scrape_run").select(SCRAPE_RUN_COLUMNS).order("started_at", { ascending: false }).limit(30),
    sb.from("profile").select("*").limit(1),
    // File llm_job (016 + 018) : jamais bloquant — table ou colonnes absentes → liste vide.
    // Sans les notes de la Capture (115) ni les bilans des Échéances (161) en file : ce ne sont
    // pas des jobs de Réglages, et leur payload porte un texte — rien à faire dans le shell.
    sb.from("llm_job").select(LLM_JOB_COLUMNS).not("kind", "in", "(capture_extract,agenda_extract)").order("created_at", { ascending: false }).limit(6),
    // Timeline des candidatures (022) : table absente → liste vide, jamais bloquant.
    sb.from("application_event").select("*").order("occurred_at", { ascending: false }).limit(2000),
    // Effectifs de la boîte (025) : RPC absente → comptages de repli, plus bas.
    sb.rpc("inbox_counts", { p_last_visit: lastVisitAt }),
    // Propriétaire ? — la base répond (030). Erreur ou RPC absente : non.
    sb.rpc("kairo_is_owner"),
    // Date du dernier scan, pour un compte qui ne lit pas le journal (032).
    sb.rpc("catalog_last_scan"),
    // Réglages du tableau du Pipeline (120) : jamais bloquant — table absente → tableau par défaut.
    readPipelinePrefs(sb),
    // Entreprises en process (126) : jamais bloquant — table absente → aucune.
    readCompanyProcesses(sb),
    // Historique par entreprise (150) : noms réunis par le Réseau, délais notés. Jamais bloquant.
    readAliasGroups(sb),
    readCompanyReapplies(sb),
    // Échéances (160) : jamais bloquant — table absente → null, l'agenda lit la timeline.
    readEcheances(sb),
    // Entreprises cibles (175) : Réglages et la fiche. Jamais bloquant.
    readCompanyTargets(sb),
    // Entretiens notés (142), sans leur contenu : jusqu'où une candidature est allée. Jamais bloquant.
    readInterviewTraces(sb),
    // Candidatures trouvées dans les e-mails (176) : leur marque. Jamais bloquant.
    readFoundMarks(sb),
    // Cartes dont l'annonce est retirée (125), délais de recandidature des annonces suivies (151) :
    // lus avec le reste (jointure sur ses candidatures) ; illisibles ainsi → par identifiants, après.
    readTrackedExpiries(sb),
    readTrackedPostingRules(sb),
  ]);
  return { lastVisitAt, appRows, actRows, runs, profiles, llmJobs, evRows, countsRpc, ownerRpc, lastScan, pipelinePrefs, companyProcesses, companyAliasGroups, companyReapplies, echeances, targets, interviewTraces, foundMail, offerExpiries, postingRules };
}

/**
 * Photo depuis Supabase : cartes du kanban, candidatures, timeline, profil et
 * effectifs de la boîte. Le catalogue (17 000 offres, 31 requêtes, 10 Mo avant le
 * 01/10/2026) n'en fait plus partie ; depuis la 190 tout le reste arrive en UNE
 * lecture (`shell_bundle`), l'ancien chemin (une requête par table) en repli.
 * Le client est injecté : client serveur lié aux cookies (`data-server.ts`).
 * Tout est lu sous la RLS du compte connecté : ses candidatures, son profil, sa file.
 * `reads` : la lecture groupée déjà faite pour cette requête (`data-server.ts` la partage avec
 * la garde du paywall) ; `null` = elle a échoué, on relit par l'ancien chemin.
 */
export async function supabaseBootstrapData(
  sb: SupabaseClient,
  user: SessionUser = { email: null, name: null },
  reads?: ShellReads | null,
  leviersEarly?: Promise<Levier[] | null>,
): Promise<BootstrapData> {
  // Leviers (185) : la page et l'agenda, lus à côté de la lecture groupée (la 190 ne les connaît
  // pas). Jamais bloquant — table absente → null. `leviersEarly` : déjà lancée avec la lecture groupée.
  const leviersRead = leviersEarly ?? readLeviers(sb);
  const r = (reads === undefined ? await readShellBundle(sb) : reads) ?? (await collectShellReads(sb, lastVisitIso()));
  const { lastVisitAt, appRows, actRows, runs, profiles, llmJobs, evRows, countsRpc, ownerRpc, lastScan } = r;
  if (evRows.error) console.warn("[kairo/timeline] application_event illisible :", evRows.error.message);
  if (runs.error) throw new Error(runs.error.message);
  if (llmJobs.error) console.warn("[kairo/llm] file llm_job illisible :", llmJobs.error.message);
  if (profiles.error) throw new Error(profiles.error.message);

  // Cartes du kanban : les offres des candidatures.
  const trackedRows = appRows.map((a) => a.opportunity).filter((o): o is OpportunityRow => o !== null);
  const [inboxCounts, offerExpiries, postingRules, leviers] = await Promise.all([
    supabaseInboxCounts(sb, lastVisitAt, countsRpc, trackedRows),
    // Cartes dont l'annonce est retirée (125) : badge du Pipeline. Sans elle : aucune.
    r.offerExpiries ?? readOfferExpiries(sb, trackedRows.map((o) => o.id)),
    // Délais de recandidature des annonces suivies (151) : l'historique par entreprise. Sans elle : aucun.
    r.postingRules ?? readPostingRules(sb, trackedRows.map((o) => o.id)),
    leviersRead,
  ]);

  const profileRow = (profiles.data as ProfileRow[] | null)?.[0];
  const scanRuns = ((runs.data ?? []) as ScrapeRunRow[]).map(toScrapeRun);
  return {
    opportunities: trackedRows.map(toOpportunity),
    applications: appRows.map(toApplication),
    activities: actRows.map(toActivity),
    events: ((evRows.data ?? []) as ApplicationEventRow[]).map(toEvent),
    runs: scanRuns.length > 0 ? scanRuns : lastScanRun(lastScan.error ? null : lastScan.data),
    llmJobs: llmJobs.error ? [] : ((llmJobs.data ?? []) as LlmJobRow[]).map(toLlmJob),
    profile: profileRow ? toProfile(profileRow) : EMPTY_PROFILE,
    user,
    owner: !ownerRpc.error && ownerRpc.data === true,
    lastVisitAt,
    pipelinePrefs: r.pipelinePrefs,
    companyProcesses: r.companyProcesses,
    companyAliasGroups: r.companyAliasGroups,
    companyReapplies: r.companyReapplies,
    companyTargets: r.targets.targets,
    targetsAvailable: r.targets.available,
    postingRules,
    interviewTraces: r.interviewTraces,
    echeances: r.echeances,
    leviers,
    offerExpiries,
    foundMail: r.foundMail,
    inboxCounts,
  };
}

/**
 * « Dernier scan » pour un compte qui ne lit pas le journal : une entrée sans détail,
 * datée par `catalog_last_scan()` — assez pour l'horodatage de la sidebar et de la topbar.
 */
function lastScanRun(startedAt: unknown): ScrapeRun[] {
  if (typeof startedAt !== "string" || startedAt === "") return [];
  return [
    { id: "last-scan", startedAt, finishedAt: startedAt, trigger: "cron", newCount: 0, scoredCount: 0, alertsSent: 0, errors: [], coverage: null },
  ];
}

/* ------------------------------------------------------------------ */
/* Vue de l'Inbox et tranche d'Aujourd'hui (lues à la demande)        */
/* ------------------------------------------------------------------ */

/** Jour de référence du rendu et seuil de « nouveau » — les mêmes côté serveur et client. */
export function viewClock(): { today: string; lastVisitAt: string } {
  return { today: new Date(referenceNowMs()).toISOString().slice(0, 10), lastVisitAt: lastVisitIso() };
}

/** Vue par défaut de l'Inbox d'un espace : tri par score, paliers pertinents. */
export function defaultInboxQuery(space: Space, collapsed: string[], clock = viewClock()): InboxQuery {
  return {
    space,
    sort: "score",
    group: "tier",
    tiers: RELEVANT_TIER_IDS,
    kinds: null,
    sources: null,
    due: "all",
    onlyNew: false,
    onlyIds: null,
    collapsed,
    ...clock,
  };
}

/** Toutes les lignes d'un espace sans candidature — repli sans la RPC, lourd par construction. */
async function supabaseInboxRows(sb: SupabaseClient, space: Space): Promise<Opportunity[]> {
  const [rows, apps] = await Promise.all([
    fetchAllRows<OpportunityRow>((from, to) =>
      sb
        .from(OPPORTUNITY_VIEW)
        .select(OPPORTUNITY_COLUMNS, { count: "exact" })
        .eq("space", DB_SPACE[space])
        .order("id", { ascending: true })
        .range(from, to),
    ),
    fetchAllRows<{ opportunity_id: string }>((from, to) =>
      sb
        .from("application")
        .select("opportunity_id", { count: "exact" })
        .order("id", { ascending: true })
        .range(from, to),
    ),
  ]);
  const tracked = new Set(apps.map((a) => a.opportunity_id));
  return rows.filter((r) => !tracked.has(r.id)).map(toOpportunity);
}

/**
 * Vue de l'Inbox pour un jeu de réglages : compteurs, en-têtes de groupes et
 * lignes de la fenêtre — calculée EN BASE par la RPC `inbox_view` (migration
 * 025, ~40 ms). Sans la RPC (migration absente), même vue calculée ici par
 * `buildInboxView` sur toutes les lignes de l'espace : même écran, plus lent.
 */
export async function supabaseInboxView(sb: SupabaseClient, query: InboxQuery, win: InboxWindow): Promise<InboxView> {
  // La première page établit la vue complète. Les suivantes ne recalculent pas ses
  // compteurs/facettes : `useInboxView` les fusionne avec cette première réponse (218).
  const rpc = win.offset > 0 ? "inbox_page" : "inbox_view";
  const { data, error } = await sb.rpc(rpc, {
    p_space: DB_SPACE[query.space],
    p_today: query.today,
    p_last_visit: query.lastVisitAt,
    p_sort: query.sort,
    p_group: query.group,
    p_tiers: query.tiers,
    p_kinds: query.kinds,
    p_sources: query.sources,
    p_due: query.due,
    p_only_new: query.onlyNew,
    p_only_ids: query.onlyIds,
    p_collapsed: query.collapsed,
    p_offset: win.offset,
    p_limit: win.limit,
  });
  if (!error) {
    const view = data as Omit<InboxView, "rows" | "standing"> & { rows: OpportunityRow[]; standing?: unknown };
    return { ...view, rows: view.rows.map(toOpportunity), standing: parseStandingMap(view.standing) };
  }
  // Une base entre le déploiement de l'app et 218 garde le chemin complet compatible.
  if (rpc === "inbox_page" && isMissingRpc(error)) {
    const { data: legacy, error: legacyError } = await sb.rpc("inbox_view", {
      p_space: DB_SPACE[query.space], p_today: query.today, p_last_visit: query.lastVisitAt,
      p_sort: query.sort, p_group: query.group, p_tiers: query.tiers, p_kinds: query.kinds,
      p_sources: query.sources, p_due: query.due, p_only_new: query.onlyNew,
      p_only_ids: query.onlyIds, p_collapsed: query.collapsed, p_offset: win.offset, p_limit: win.limit,
    });
    if (!legacyError) {
      const view = legacy as Omit<InboxView, "rows" | "standing"> & { rows: OpportunityRow[]; standing?: unknown };
      return { ...view, rows: view.rows.map(toOpportunity), standing: parseStandingMap(view.standing) };
    }
    if (!isMissingRpc(legacyError)) throw new Error(legacyError.message);
  }
  if (!isMissingRpc(error)) throw new Error(error.message);
  console.warn("[kairo/inbox] RPC inbox_view absente (migration 025) : vue calculée côté serveur");
  return buildInboxView(await supabaseInboxRows(sb, query.space), query, win);
}

/** Fixtures : la même vue, en mémoire (les candidatures des fixtures sorties de la boîte). */
export function mockInboxView(query: InboxQuery, win: InboxWindow): InboxView {
  const tracked = new Set(MOCK_APPLICATIONS.map((a) => a.opportunityId));
  const view = buildInboxView(MOCK_OPPORTUNITIES.filter((o) => o.space === query.space && !tracked.has(o.id)), query, win);
  return { ...view, standing: mockApplyStanding(view.rows.map((o) => o.id), query.today) };
}

/** Le délai noté par la personne des données d'exemple (150), lu par l'historique et la file. */
const MOCK_COMPANY_REAPPLIES = [{ id: "demo-reapply-amazon", company: "Amazon", months: 9, note: null, keys: MOCK_ALIAS_GROUPS[0] }];

/** La file à candidater des données d'exemple : la même référence que la base (`apply-standing-local.ts`). */
export function mockApplyStanding(ids: readonly string[], today: string): Record<string, ApplyStanding> {
  return localApplyStanding({
    ids, opportunities: MOCK_OPPORTUNITIES, applications: MOCK_APPLICATIONS, events: MOCK_EVENTS,
    aliasGroups: MOCK_ALIAS_GROUPS, policies: MOCK_APPLY_POLICIES, reapplies: MOCK_COMPANY_REAPPLIES, today,
  });
}

/** Ce qu'Aujourd'hui affiche d'un espace, au-delà des cartes du kanban (déjà dans le store). */
export interface TodaySlice {
  space: Space;
  /**
   * Signaux pertinents à échéance : date limite dans les 12 jours, événement qui
   * débute dans les 12 jours ou en cours. L'écran applique sa règle dessus.
   */
  deadlines: Opportunity[];
  /** Meilleurs signaux à trier (tri de référence) — l'écran en montre 4. */
  signals: Opportunity[];
}

/** Horizon du bloc Échéances (jours) et nombre de signaux lus pour « À trier ». */
export const TODAY_HORIZON_DAYS = 12;
export const TODAY_SIGNALS = 12;

export async function supabaseTodaySlice(sb: SupabaseClient, space: Space): Promise<TodaySlice> {
  const clock = viewClock();
  const { today } = clock;
  const until = new Date(Date.parse(`${today}T00:00:00Z`) + TODAY_HORIZON_DAYS * DAY_MS).toISOString().slice(0, 10);
  // Une annonce retirée (125) n'a plus d'échéance à tenir : écartée par la lecture même. Sans la
  // 125 (colonne absente), lecture sans ce filtre puis offres retirées relues — aucune, alors.
  const deadlineRows = (openOnly: boolean) =>
    fetchAllRows<OpportunityRow>((from, to) => {
      const q = sb
        .from(OPPORTUNITY_VIEW)
        .select(OPPORTUNITY_COLUMNS, { count: "exact" })
        .eq("space", DB_SPACE[space])
        .gt("score", 0)
        .or(
          `and(deadline.gte.${today},deadline.lte.${until}),` +
            `and(starts_at.gte.${today},starts_at.lte.${until}),` +
            `and(starts_at.lt.${today},ends_at.gte.${today})`,
        );
      return (openOnly ? q.is("expired_at", null) : q).order("id", { ascending: true }).range(from, to);
    });
  const [open, top] = await Promise.all([
    deadlineRows(true).catch((err: unknown) => {
      if (!/expired_at/.test(err instanceof Error ? err.message : String(err))) throw err;
      return null;
    }),
    supabaseInboxView(sb, { ...defaultInboxQuery(space, [], clock), group: "none" }, { offset: 0, limit: TODAY_SIGNALS }),
  ]);
  let deadlines = open;
  if (deadlines === null) {
    const all = await deadlineRows(false);
    const retired = await readOfferExpiries(sb, all.map((r) => r.id));
    deadlines = all.filter((r) => !retired[r.id]);
  }
  return { space, deadlines: deadlines.map(toOpportunity), signals: top.rows };
}

/** Fixtures : mêmes tranches, en mémoire. */
export function mockTodaySlice(space: Space): TodaySlice {
  const tracked = new Set(MOCK_APPLICATIONS.map((a) => a.opportunityId));
  const rows = MOCK_OPPORTUNITIES.filter((o) => o.space === space && !tracked.has(o.id) && isRelevant(o.score));
  return { space, deadlines: rows, signals: [...rows].sort(compareByScore).slice(0, TODAY_SIGNALS) };
}

/* ------------------------------------------------------------------ */
/* Recherche plein catalogue (⌘K)                                     */
/* ------------------------------------------------------------------ */

/**
 * Motif `ilike` d'un mot pour un filtre `or=` PostgREST : les jokers LIKE
 * (`%`, `_`, `\`) sont neutralisés, puis la valeur est mise entre guillemets
 * — `,` `.` `(` `)` y sont réservés — avec `\` et `"` échappés.
 */
function ilikePattern(word: string): string {
  const like = word.replace(/[\\%_]/g, (c) => `\\${c}`);
  const quoted = like.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
  return `"%${quoted}%"`;
}

/**
 * Recherche ⌘K sur TOUT le catalogue — écartées (0) et non scorées (NULL)
 * comprises, pas seulement le snapshot. Chaque mot doit apparaître dans le
 * titre ou la société (un filtre `or` par mot, ET entre eux). Meilleurs
 * scores d'abord (non scorées en dernier), plafonnée à `SEARCH_LIMIT`.
 */
export async function supabaseSearchOpportunities(
  sb: SupabaseClient,
  query: string,
  limit = SEARCH_LIMIT,
): Promise<Opportunity[]> {
  const words = searchWords(query);
  if (words.length === 0) return [];
  let q = sb.from(OPPORTUNITY_VIEW).select(OPPORTUNITY_COLUMNS);
  for (const word of words) {
    const pattern = ilikePattern(word);
    q = q.or(`title.ilike.${pattern},company.ilike.${pattern}`);
  }
  const { data, error } = await q
    .order("score", { ascending: false, nullsFirst: false })
    .order("scraped_at", { ascending: false })
    .order("id", { ascending: true })
    .limit(limit);
  if (error) throw new Error(error.message);
  return ((data ?? []) as OpportunityRow[]).map(toOpportunity);
}

/**
 * Page d'une offre (`/offres/<id>`) : la ligne telle que le compte la voit (RLS de
 * `my_opportunity` : une offre réservée ou ajoutée par un autre compte n'y est pas), avec son
 * texte. null : introuvable pour ce compte.
 */
export async function supabaseOfferPage(sb: SupabaseClient, id: string): Promise<Opportunity | null> {
  const { data, error } = await sb.from(OPPORTUNITY_VIEW).select(`${OPPORTUNITY_COLUMNS},description`).eq("id", id).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  const row = data as OpportunityRow & { description: string | null };
  return { ...toOpportunity(row), description: row.description ?? "" };
}

/**
 * Page d'une offre ET son expiration (125) en une lecture : `/offres/<id>` n'attend plus une
 * seconde requête. Sans la 125 (colonnes absentes) : l'offre, puis son expiration relue à part.
 */
export async function supabaseOfferPageRead(sb: SupabaseClient, id: string): Promise<{ opp: Opportunity; expiry: OfferExpiry | null } | null> {
  const { data, error } = await sb
    .from(OPPORTUNITY_VIEW)
    .select(`${OPPORTUNITY_COLUMNS},description,expired_at,expired_reason,expired_evidence`)
    .eq("id", id)
    .maybeSingle();
  if (error && /expired_/.test(error.message)) {
    const opp = await supabaseOfferPage(sb, id);
    return opp ? { opp, expiry: (await readOfferExpiries(sb, [id]))[id] ?? null } : null;
  }
  if (error) throw new Error(error.message);
  if (!data) return null;
  const row = data as OpportunityRow & { description: string | null };
  return { opp: { ...toOpportunity(row), description: row.description ?? "" }, expiry: parseExpiry(row) };
}

/** Mode fixtures : même règle, en mémoire. */
export function mockSearchOpportunities(query: string, limit = SEARCH_LIMIT): Opportunity[] {
  const words = searchWords(query);
  return MOCK_OPPORTUNITIES.filter((o) => matchesWords(o, words))
    .sort(compareByScore)
    .slice(0, limit);
}

/* ------------------------------------------------------------------ */
/* Écritures (mutations optimistes du store → base)                   */
/* Appelées par les actions serveur de `data-actions.ts`, qui choisissent  */
/* le client (session du propriétaire en bypass dev, cookies sinon).    */
/* ------------------------------------------------------------------ */

/**
 * Insère ou met à jour une candidature (l'id UUID est généré côté client,
 * l'upsert couvre donc création ET édition).
 */
/** Une candidature telle qu'elle est en base (RLS) — relue après un travail du cloud, qui écrit son dossier. */
export async function readApplication(sb: SupabaseClient, applicationId: string): Promise<Application | null> {
  const { data, error } = await sb.from("application").select(APPLICATION_COLUMNS).eq("id", applicationId).maybeSingle();
  if (error) throw new Error(error.message);
  return data ? toApplication(data as unknown as ApplicationRow) : null;
}

export async function persistApplication(sb: SupabaseClient, app: Application): Promise<Application> {
  const row = {
    id: app.id,
    opportunity_id: app.opportunityId,
    status: app.status,
    applied_at: app.appliedAt,
    last_contact_at: app.lastContactAt,
    next_action: app.nextAction,
    next_action_date: app.nextActionDate,
    notes: app.notes,
    apply_status: app.applyStatus,
    dossier: app.dossier ? fromDossier(app.dossier) : null,
    // Dossier abandonné : sa copie d'avant re-préparation (migration 027) part avec lui —
    // elle porte les mêmes réponses, rien ne doit en rester.
    ...(app.dossier ? {} : { dossier_previous: null }),
    dossier_hash: app.dossierHash,
    approved_at: app.approvedAt,
    submitted_at: app.submittedAt,
    apply_error: app.applyError,
    captures: app.captures,
    current_step: app.currentStep,
    next_due_at: app.nextDueAt,
  };
  // La RPC verrouille l'opportunité avant de choisir l'id canonique. Contrairement
  // à l'ancien rattrapage de 23505, elle ne supprime jamais la ligne concurrente
  // (et donc jamais son dossier, ses activités ou ses événements en cascade).
  // Colonnes NOMMÉES : la fonction rend la ligne entière, `dossier_previous` ne doit
  // pas voyager jusqu'à l'app.
  const { data, error } = await sb
    .rpc("application_save", { p_row: row, p_expected_updated_at: app.updatedAt ?? null })
    .select(APPLICATION_COLUMNS);
  if (error) throw new Error(error.message);
  const saved = (Array.isArray(data) ? data[0] : data) as unknown as ApplicationRow | null;
  if (!saved) throw new Error("La candidature enregistrée n'a pas pu être relue.");
  return toApplication(saved);
}

/** Insère une étape de timeline (id généré côté client). */
export async function persistEvent(sb: SupabaseClient, ev: ApplicationEvent): Promise<void> {
  const { error } = await sb.from("application_event").upsert({
    id: ev.id,
    application_id: ev.applicationId,
    step: ev.step,
    occurred_at: ev.occurredAt,
    due_at: ev.dueAt,
    note: ev.note,
    link: ev.link,
    source: ev.source,
  });
  if (error) throw new Error(error.message);
}

export async function removeEvent(sb: SupabaseClient, eventId: string): Promise<void> {
  const { error } = await sb.from("application_event").delete().eq("id", eventId);
  if (error) throw new Error(error.message);
}

/** Supprime une candidature (undo Suivre/Ignorer) — la timeline suit en cascade. */
export async function removeApplication(sb: SupabaseClient, applicationId: string): Promise<void> {
  const { error } = await sb.from("application").delete().eq("id", applicationId);
  if (error) throw new Error(error.message);
}

/** Ajoute une ligne de timeline. `created_at` est posé par la base (heure réelle). */
export async function persistActivity(sb: SupabaseClient, activity: Activity): Promise<void> {
  const { error } = await sb.from("activity").insert({
    id: activity.id,
    application_id: activity.applicationId,
    type: activity.type,
    content: activity.content,
  });
  if (error) throw new Error(error.message);
}

/** Le compte de la session (claim `sub`) — exigé pour écrire une ligne à son nom. */
async function sessionUserId(sb: SupabaseClient): Promise<string> {
  const { data } = await sb.auth.getClaims();
  const sub = (data?.claims as { sub?: unknown } | undefined)?.sub;
  if (typeof sub !== "string" || sub === "") throw new Error("Session introuvable : reconnecte-toi.");
  return sub;
}

/** Ce qu'un enregistrement du profil périme (voir `persistProfile`). */
export interface ProfileEffects {
  rescore: boolean;
  rerank: boolean;
}

/** La ligne `profile` du compte (RLS) ; le profil vide tant qu'il n'en a pas (accueil en cours). */
export async function readOwnProfile(sb: SupabaseClient): Promise<Profile> {
  const { data, error } = await sb.from("profile").select("*").limit(1);
  if (error) throw new Error(error.message);
  const row = (data as ProfileRow[] | null)?.[0];
  return row ? toProfile(row) : EMPTY_PROFILE;
}

/**
 * Écrit le profil DU COMPTE connecté (une ligne par compte, RLS) ; la crée s'il n'en a pas
 * encore — c'est l'accueil d'un nouveau compte. `onboarding` marque l'accueil terminé.
 * Renvoie ce que le changement périme, pour que l'action enfile le job correspondant
 * (jamais de calcul ni d'appel LLM ici) :
 * - `rescore` : intitulé, mots-clés recherchés ou exclus — l'empreinte de scoring du
 *   scraper. Les notes de l'IA sont à refaire ;
 * - `rerank` : pays, langues ou niveau d'études — l'empreinte du barème de faisabilité.
 *   Le classement est à recalculer, sans IA.
 */
export async function persistProfile(
  sb: SupabaseClient,
  profile: Profile,
  opts: { onboarding?: boolean } = {},
): Promise<ProfileEffects> {
  const { data, error } = await sb
    .from("profile")
    .select("*")
    .limit(1);
  if (error) throw new Error(error.message);
  const prev = (data as (ProfileRow & { id: string })[] | null)?.[0];
  const places = { workCountries: cleanPlaces(profile.workCountries), visaCountries: cleanPlaces(profile.visaCountries) };
  const languages = cleanLanguages(profile.languages);
  const fields = {
    headline: profile.headline,
    keywords: profile.keywords,
    exclude_keywords: profile.excludeKeywords,
    locations: profile.locations,
    alert_threshold: profile.alertThreshold,
    alert_email: profile.alertEmail,
    study_level: profile.studyLevel,
    earliest_start: profile.earliestStart,
    max_full_time_months: profile.maxFullTimeMonths,
    // Des codes bien formés seulement (la base refuse le reste, migration 090) ; un code déjà
    // en base que les listes de l'app ne proposent pas est gardé, jamais retiré en silence.
    work_countries: places.workCountries,
    visa_countries: places.visaCountries,
    worldwide: profile.worldwide,
    languages,
    ...(opts.onboarding ? { onboarded_at: new Date().toISOString() } : {}),
    // Ses études (192) : seulement depuis un écran qui les montre ; jamais vidées en silence.
    ...(profile.studies ? studiesColumns(profile.studies) : {}),
  };
  if (!prev) {
    // Premier profil de ce compte. `user_id` : la base le pose aussi (défaut), l'écrire
    // rend l'intention lisible — la RLS refuse toute autre valeur.
    const userId = await sessionUserId(sb);
    await writeProfileFields(fields, (row) => sb.from("profile").insert({ user_id: userId, ...row }));
    // Tout est à faire : première notation, et classement (copies d'une même annonce).
    return { rescore: true, rerank: true };
  }
  const rescore = profileMakesScoresStale(
    { headline: prev.headline ?? "", keywords: prev.keywords ?? [], excludeKeywords: prev.exclude_keywords ?? [] },
    profile,
  );
  const rerank =
    feasibilityChanged(
      {
        workCountries: prev.work_countries ?? [],
        visaCountries: prev.visa_countries ?? [],
        worldwide: prev.worldwide === true,
        languages: prev.languages ?? [],
        studyLevel: isStudyLevel(prev.study_level) ? prev.study_level : null,
      },
      { ...places, worldwide: profile.worldwide, languages, studyLevel: profile.studyLevel },
    ) ||
    (!!profile.studies &&
      studiesChanged(
        {
          school: prev.school ?? "",
          schoolCountry: prev.school_country ?? null,
          citizenships: prev.citizenships ?? [],
          studyYear: prev.study_year ?? null,
          graduationYear: prev.graduation_year ?? null,
        },
        profile.studies,
      ));
  await writeProfileFields(fields, (row) => sb.from("profile").update(row).eq("id", prev.id));
  return { rescore, rerank };
}

/**
 * Écrit les champs d'un profil. Tant que la migration 101 n'est pas appliquée, la base n'a pas
 * `alert_email` : le reste du profil s'écrit quand même (l'accueil et Réglages ne tombent
 * pas), l'adhésion à l'e-mail du jour attend la colonne.
 */
export async function writeProfileFields<T extends { alert_email?: boolean }>(
  fields: T,
  write: (row: Partial<T>) => PromiseLike<{ error: { message: string } | null }>,
): Promise<void> {
  let row: Partial<T> = { ...fields };
  let { error } = await write(row);
  // Colonnes d'une migration pas encore appliquée (101 : `alert_email` ; 192 : les études) :
  // le reste du profil s'écrit quand même, ces champs attendent leurs colonnes.
  for (const missing of OPTIONAL_PROFILE_COLUMNS) {
    if (!error || !missing.some((c) => error?.message.includes(c))) continue;
    row = { ...row };
    for (const c of missing) delete (row as Record<string, unknown>)[c];
    ({ error } = await write(row));
  }
  if (error) throw new Error(error.message);
}

const OPTIONAL_PROFILE_COLUMNS: readonly (readonly string[])[] = [
  ["alert_email"],
  ["school", "school_country", "citizenships", "study_year"],
  ["worldwide"],
  ["graduation_year"],
];

/** Les colonnes des études (192), nettoyées comme la base les borne. */
export function studiesColumns(s: Studies): { school: string | null; school_country: string | null; citizenships: string[]; study_year: number | null; graduation_year: number | null } {
  return {
    school: cleanSchool(s.school) || null,
    school_country: cleanCountry(s.schoolCountry),
    citizenships: cleanCitizenships(s.citizenships),
    study_year: cleanStudyYear(s.studyYear),
    graduation_year: cleanGraduationYear(s.graduationYear ?? null),
  };
}

/* ------------------------------------------------------------------ */
/* Ajout manuel (bouton « Ajouter » du kanban)                        */
/* ------------------------------------------------------------------ */

export interface ManualOpportunityInput {
  title: string;
  company: string;
  location: string;
  url: string;
  space: Space;
  /** Colonne de dépôt (statut de la candidature créée). */
  status: ApplicationStatus;
  /** Type et source d'une offre privée née ailleurs que dans « Ajouter » (demande à un labo). */
  kind?: Kind;
  source?: string;
  /**
   * Offre privée toujours NEUVE (demande à un labo) : jamais rapprochée d'une annonce connue ;
   * la valeur sale son empreinte (deux responsables du même labo = deux offres).
   */
  fresh?: string;
}

export interface ManualAddResult {
  opportunity: Opportunity;
  application: Application;
  activity: Activity;
  /** L'annonce existait déjà en base (même URL, ou même titre + société + lieu). */
  existed: boolean;
}

/** Kind d'une offre saisie à la main, selon l'espace courant. */
const MANUAL_KIND: Record<Space, Kind> = {
  stages: "internship",
  jobs: "job",
  programmes: "excellence_program",
};

// Même normalisation que `scraper/dedupe.py::norm` (minuscules, ponctuation →
// espace, espaces compactés) : `\w` Python = lettres + chiffres + `_` Unicode.
const NON_WORD = new RegExp("[^\\p{L}\\p{N}_\\s]+", "gu");

function normForHash(s: string): string {
  return s.toLowerCase().trim().replace(NON_WORD, " ").replace(/\s+/g, " ").trim();
}

/**
 * Empreinte de CONTENU (titre + société + lieu), identique à `dedupe.content_hash` du
 * scraper : celle des reprises et des ajouts à la main. Une annonce de page carrière porte
 * en plus son identifiant (`dedupe.offer_hash`) : elle se retrouve par son adresse
 * (`findOpportunityByUrl`) ou par ses trois champs (`findOpportunityByContent`).
 */
export async function contentHash(
  title: string,
  company: string,
  location: string,
): Promise<string> {
  const key = `${normForHash(title)}|${normForHash(company)}|${normForHash(location)}`;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

function normalizeUrl(raw: string): string | null {
  const u = raw.trim();
  if (!u) return null;
  return /^https?:\/\//i.test(u) ? u : `https://${u}`;
}

/**
 * Empreinte d'une offre PRIVÉE : salée par le compte. Deux comptes qui ajoutent la même
 * annonce ont chacun la leur, et elle ne prend jamais la place d'une offre du catalogue.
 */
export function privateHash(userId: string, hash: string): string {
  return `manual:${userId}:${hash}`;
}

function manualRow(input: ManualOpportunityInput, id: string, hash: string): OpportunityRow & {
  dedupe_hash: string;
} {
  const location = input.location.trim();
  const nowIso = new Date().toISOString();
  return {
    id,
    dedupe_hash: hash,
    space: DB_SPACE[input.space],
    kind: input.kind ?? MANUAL_KIND[input.space],
    title: input.title.trim(),
    company: input.company.trim(),
    location,
    remote: /remote|télétravail|à distance/i.test(location),
    url: normalizeUrl(input.url),
    salary_min: null,
    salary_max: null,
    currency: null,
    source: input.source ?? "custom:manual",
    posted_at: nowIso.slice(0, 10),
    deadline: null,
    starts_at: null,
    ends_at: null,
    // Pas encore lue pour ce compte (aucune ligne `opportunity_user`) : la notation la
    // prendra au prochain rattrapage. `score` ne sert qu'à l'affichage immédiat.
    score: null,
    score_reason: null,
    scraped_at: nowIso,
  };
}

function manualApplication(opportunityId: string, status: ApplicationStatus): Application {
  const today = new Date().toISOString().slice(0, 10);
  return {
    id: crypto.randomUUID(),
    opportunityId,
    status,
    appliedAt: status === "applied" || status === "followed_up" ? today : null,
    lastContactAt: null,
    nextAction: null,
    nextActionDate: null,
    notes: null,
    ...NO_APPLY,
  };
}

function manualActivity(applicationId: string, status: ApplicationStatus, existed: boolean): Activity {
  const column = APPLICATION_STATUS_LABELS[status];
  return {
    id: crypto.randomUUID(),
    applicationId,
    type: "status_change",
    content: existed
      ? `Ajouté à la main dans ${column} — annonce déjà connue du scraper.`
      : `Ajouté à la main dans ${column}.`,
    createdAt: new Date().toISOString(),
  };
}

/** Mode fixtures : même résultat, rien n'est persisté. */
export async function mockManualAdd(input: ManualOpportunityInput): Promise<ManualAddResult> {
  const row = manualRow(input, crypto.randomUUID(), "");
  const application = manualApplication(row.id, input.status);
  return {
    opportunity: toOpportunity(row),
    application,
    activity: manualActivity(application.id, input.status, false),
    existed: false,
  };
}

/**
 * Une offre que le compte voit déjà et qui porte une de ces valeurs : l'offre du catalogue
 * d'abord (`added_by` vide), sinon la sienne. Jamais celle d'un autre compte (RLS).
 */
async function findOpportunity(
  sb: SupabaseClient,
  column: "dedupe_hash" | "url",
  values: string[],
): Promise<OpportunityRow | null> {
  const { data, error } = await sb
    .from(OPPORTUNITY_VIEW)
    .select(OPPORTUNITY_COLUMNS)
    .in(column, values)
    .order("added_by", { ascending: true, nullsFirst: true })
    .order("id", { ascending: true })
    .limit(1);
  if (error) throw new Error(error.message);
  return ((data ?? []) as OpportunityRow[])[0] ?? null;
}

/**
 * L'offre que le compte voit déjà pour cette ADRESSE, par sa clé d'annonce (migration 096) :
 * la même annonce a plusieurs adresses — titre dans le chemin, paramètres de suivi, langue —
 * et celle que le compte colle n'est presque jamais, caractère pour caractère, celle du
 * catalogue. La base décide (`kairo_find_offer_by_url`, sous la RLS du compte : l'offre du
 * catalogue d'abord, sinon la sienne). Sans la 096 : l'adresse exacte, comme avant.
 */
export async function findOpportunityByUrl(sb: SupabaseClient, url: string): Promise<OpportunityRow | null> {
  const { data: id, error } = await sb.rpc("kairo_find_offer_by_url", { p_url: url });
  if (error) return findOpportunity(sb, "url", [url]);
  if (typeof id !== "string" || !id) return null;
  const { data, error: readError } = await sb
    .from(OPPORTUNITY_VIEW)
    .select(OPPORTUNITY_COLUMNS)
    .eq("id", id)
    .limit(1);
  if (readError) throw new Error(readError.message);
  return ((data ?? []) as OpportunityRow[])[0] ?? null;
}

/** Les mots d'un champ, dans l'ordre, en motif `ilike` : ce que la base rend n'est qu'une
 * liste de candidates, la comparaison exacte se fait ensuite sur les lignes. */
function likeWords(value: string): string {
  const words = normForHash(value).split(" ").filter(Boolean);
  return `%${words.map((word) => word.replace(/[\\%_]/g, "\\$&")).join("%")}%`;
}

/**
 * L'offre que le compte voit déjà sous ce titre, cette société et ce lieu — à la casse, à
 * la ponctuation et aux espaces près : la comparaison que faisait l'empreinte de contenu,
 * mais sur les lignes. Depuis que l'empreinte d'une annonce de page carrière porte son
 * identifiant (`dedupe.offer_hash`, scraper), l'empreinte seule ne la retrouve plus.
 * Sous la RLS du compte : l'offre du catalogue d'abord, sinon la sienne.
 */
export async function findOpportunityByContent(
  sb: SupabaseClient,
  title: string,
  company: string,
  location: string,
): Promise<OpportunityRow | null> {
  const [wantedTitle, wantedCompany, wantedLocation] = [title, company, location].map(normForHash);
  if (!wantedTitle || !wantedCompany) return null;
  // Les candidates d'abord, sur trois colonnes légères : un titre court chez un gros
  // employeur (« Intern » chez Amazon) en a des centaines, l'offre cherchée doit y être.
  const { data: candidates, error } = await sb
    .from(OPPORTUNITY_VIEW)
    .select("id,title,company,location")
    .ilike("title", likeWords(title))
    .ilike("company", likeWords(company))
    .order("added_by", { ascending: true, nullsFirst: true })
    .order("id", { ascending: true })
    .limit(1000);
  if (error) throw new Error(error.message);
  type Candidate = { id: string; title: string; company: string; location: string | null };
  const match = ((candidates ?? []) as Candidate[]).find(
    (row) =>
      normForHash(row.title) === wantedTitle &&
      normForHash(row.company) === wantedCompany &&
      normForHash(row.location ?? "") === wantedLocation,
  );
  if (!match) return null;
  const { data, error: readError } = await sb
    .from(OPPORTUNITY_VIEW)
    .select(OPPORTUNITY_COLUMNS)
    .eq("id", match.id)
    .limit(1);
  if (readError) throw new Error(readError.message);
  return ((data ?? []) as OpportunityRow[])[0] ?? null;
}

/**
 * Crée l'offre et sa candidature dans la colonne choisie. L'offre est PRIVÉE : visible
 * du seul compte qui l'ajoute (`added_by`, forcé par la base — un compte n'écrit jamais
 * dans le catalogue partagé). Si le compte voit déjà l'annonce (catalogue ou ajout
 * précédent : même empreinte titre + société + lieu, sinon même annonce d'après son
 * adresse, sinon mêmes titre, société et lieu sur une offre de page carrière), on la réutilise
 * plutôt que de la dupliquer ; si elle est déjà suivie, on refuse — la carte est déjà
 * dans le pipeline.
 */
export async function persistManualOpportunity(
  sb: SupabaseClient,
  input: ManualOpportunityInput,
): Promise<ManualAddResult> {
  const title = input.title.trim();
  const company = input.company.trim();
  if (!title || !company) throw new Error("titre et entreprise obligatoires");
  const userId = await sessionUserId(sb);
  const hash = await contentHash(title, company, input.fresh ?? input.location.trim());
  const mine = privateHash(userId, hash);
  const url = normalizeUrl(input.url);

  let existing: OpportunityRow | null = null;
  if (input.fresh === undefined) {
    existing = await findOpportunity(sb, "dedupe_hash", [hash, mine]);
    if (!existing && url) existing = await findOpportunityByUrl(sb, url);
    // Une annonce de page carrière ne porte pas l'empreinte de contenu : ses trois champs.
    if (!existing) existing = await findOpportunityByContent(sb, title, company, input.location.trim());
  }

  let opportunity: Opportunity;
  if (existing) {
    const { data: tracked, error } = await sb
      .from("application")
      .select("status")
      .eq("opportunity_id", existing.id)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (tracked) {
      const status = (tracked as { status: ApplicationStatus }).status;
      throw new Error(`déjà dans le pipeline (${APPLICATION_STATUS_LABELS[status]})`);
    }
    opportunity = toOpportunity(existing);
  } else {
    const row = manualRow(input, crypto.randomUUID(), mine);
    // Seuls les faits de l'annonce s'écrivent dans `opportunity` ; la note est personnelle.
    const facts = Object.fromEntries(
      Object.entries(row).filter(([k]) => !(PERSONAL_COLUMNS as readonly string[]).includes(k)),
    );
    const { error } = await sb.from("opportunity").insert({ ...facts, added_by: userId });
    if (error) throw new Error(error.message);
    opportunity = toOpportunity(row);
  }

  const requestedApplication = manualApplication(opportunity.id, input.status);
  const application = await persistApplication(sb, requestedApplication);
  const activity = manualActivity(application.id, input.status, existing !== null);
  await persistActivity(sb, activity);
  return { opportunity, application, activity, existed: existing !== null };
}
