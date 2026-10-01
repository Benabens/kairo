/**
 * Couche d'accès aux données — Supabase quand il est configuré, fixtures sinon.
 *
 * Toute l'UI passe par ces fonctions, jamais par `mock-data.ts` ni par le
 * client Supabase en direct. Les signatures n'ont pas bougé depuis l'étape
 * mocks : les composants ne savent pas d'où viennent les données.
 *
 * - Lectures : `getBootstrapData()` (appelé une fois par le layout serveur)
 *   photographie la base ; le store client gère ensuite la session.
 * - Écritures : les fonctions `persist*` / `removeApplication` reçoivent le
 *   client à utiliser ; elles sont appelées par les actions serveur de
 *   `data-actions.ts` APRÈS la mutation optimiste du store.
 * - Sans variables d'env (ou si Supabase est injoignable) : fallback mocks,
 *   l'app tourne toujours.
 */
import {
  LAST_VISIT_AT,
  MOCK_ACTIVITIES,
  MOCK_APPLICATIONS,
  MOCK_OPPORTUNITIES,
  MOCK_LLM_JOBS,
  MOCK_PROFILE,
  MOCK_SCRAPE_RUNS,
} from "./mock-data";
import type { SupabaseClient } from "@supabase/supabase-js";
import { APPLICATION_STATUS_LABELS, compareByScore, SPACE_IDS } from "./constants";
import { referenceNowMs } from "./format";
import { getSupabase, supabaseConfigured } from "./supabase";
import { matchesWords, SEARCH_LIMIT, searchWords } from "./search";
import type { SessionUser } from "./user";
import { NO_APPLY } from "./types";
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
  OpportunityWithApplication,
  Profile,
  RunnerFieldReport,
  RunnerReport,
  ScrapeRun,
  ScrapeTrigger,
  Space,
} from "./types";
import { profileMakesScoresStale } from "./llm-jobs";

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
const DB_SPACE: Record<Space, string> = {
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
 * Colonnes embarquées dans le snapshot initial — tout ce que les listes, le
 * kanban et la fiche affichent, SAUF `description` (36 Mo sur 14 000 offres,
 * lue à l'ouverture de la fiche par `data-actions.ts`) et `dedupe_hash` (clé
 * interne du scraper, inutile à l'UI).
 *
 * Le snapshot ne contient que les offres PERTINENTES (score > 0) et les cartes
 * du kanban ; les écartées (0) et non scorées (NULL) — ~73 % des lignes — se
 * chargent à la demande par espace (`supabaseHiddenOpportunities`, filtre
 * « Tous » de l'Inbox).
 */
export const OPPORTUNITY_COLUMNS =
  "id,space,kind,title,company,location,remote,url,salary_min,salary_max,currency,source,posted_at,deadline,starts_at,ends_at,score,score_reason,scraped_at";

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
}

interface ApplicationEventRow {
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
}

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
const FIELD_KEYS = new Set([
  "key", "label", "field_name", "type", "required", "kind", "value", "source", "confidence",
  "flag", "options", "sources", "filename", "edited", "answered", "profile_key",
]);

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
        },
      ]),
    ),
  };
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
      answered: typeof f.answered === "boolean" ? f.answered : undefined,
      profileKey: str(f.profile_key),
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
export function fromDossier(d: Dossier): Record<string, unknown> {
  return {
    // Clés inconnues d'abord (runner, profile_fingerprint…) : jamais perdues à l'écriture.
    ...(d.extras ?? {}),
    version: d.version,
    job: {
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
      ...(f.answered !== undefined ? { answered: f.answered } : {}),
      ...(f.profileKey ? { profile_key: f.profileKey } : {}),
    })),
    empty: d.empty,
    profile_missing: d.profileMissing,
    generated_at: d.generatedAt,
    hash: d.hash,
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
  };
}

function toEvent(row: ApplicationEventRow): ApplicationEvent {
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
  };
}

function toProfile(row: ProfileRow): Profile {
  return {
    headline: row.headline,
    keywords: row.keywords,
    excludeKeywords: row.exclude_keywords,
    locations: row.locations,
    alertThreshold: row.alert_threshold,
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

/** Vrai si l'opportunité a été scrapée après le dernier passage de l'utilisateur. */
export function isNew(opp: { scrapedAt: string }): boolean {
  return opp.scrapedAt > lastVisitIso();
}

/* ------------------------------------------------------------------ */
/* Bootstrap (seed du store client de session)                        */
/* ------------------------------------------------------------------ */

/**
 * Photo complète des données au chargement. Le layout la passe une fois au
 * store client (`store.tsx`) qui gère ensuite les mutations optimistes de la
 * session ; chaque mutation est répercutée en base via `persist*`.
 */
export interface BootstrapData {
  /** Offres pertinentes (score > 0) + cartes du kanban — pas tout le catalogue. */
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
  lastVisitAt: string;
  /** Total réel de la table `opportunity` (écartées et non scorées comprises). */
  totalOpportunities: number;
  /**
   * Effectifs hors snapshot par espace : l'Inbox les affiche dans ses paliers
   * (« Écartées · 580 », « Non scorées · 245 ») avant même de les charger —
   * c'est ce qui permet de savoir ce qu'on met de côté.
   */
  hiddenCounts: Record<Space, HiddenCounts>;
}

/** Offres écartées par les règles (score 0) et pas encore scorées (NULL). */
export interface HiddenCounts {
  dropped: number;
  unscored: number;
}

function mockHiddenCounts(): Record<Space, HiddenCounts> {
  const counts = Object.fromEntries(
    SPACE_IDS.map((s) => [s, { dropped: 0, unscored: 0 }]),
  ) as Record<Space, HiddenCounts>;
  for (const o of MOCK_OPPORTUNITIES) {
    if (o.score === null) counts[o.space].unscored++;
    else if (o.score === 0) counts[o.space].dropped++;
  }
  return counts;
}

/** Session des fixtures (mode sans Supabase). */
const MOCK_USER: SessionUser = { email: "demo@kairo.local", name: null };

export function mockBootstrapData(): BootstrapData {
  return {
    opportunities: MOCK_OPPORTUNITIES,
    applications: MOCK_APPLICATIONS,
    activities: MOCK_ACTIVITIES,
    events: [],
    runs: [...MOCK_SCRAPE_RUNS].sort((a, b) =>
      a.startedAt < b.startedAt ? 1 : -1,
    ),
    llmJobs: MOCK_LLM_JOBS,
    profile: MOCK_PROFILE,
    user: MOCK_USER,
    lastVisitAt: LAST_VISIT_AT,
    totalOpportunities: MOCK_OPPORTUNITIES.length,
    hiddenCounts: mockHiddenCounts(),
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

async function fetchAllRows<Row>(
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
    chunks.map((chunk) => sb.from("opportunity").select(OPPORTUNITY_COLUMNS).in("id", chunk)),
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
 * Effectifs écartées / non scorées par espace — six comptages `head` en
 * parallèle (une requête groupée exigerait une RPC). Les cartes suivies à
 * score 0 ou NULL y sont comptées : cas rare, sans effet sur la lecture.
 */
async function supabaseHiddenCounts(sb: SupabaseClient): Promise<Record<Space, HiddenCounts>> {
  const head = (space: Space, filter: "score.is.null" | "score.eq.0") =>
    sb
      .from("opportunity")
      .select("id", { count: "exact", head: true })
      .eq("space", DB_SPACE[space])
      .or(filter);
  const results = await Promise.all(
    SPACE_IDS.flatMap((space) => [head(space, "score.eq.0"), head(space, "score.is.null")]),
  );
  const counts = {} as Record<Space, HiddenCounts>;
  SPACE_IDS.forEach((space, i) => {
    const dropped = results[i * 2];
    const unscored = results[i * 2 + 1];
    if (dropped.error) throw new Error(dropped.error.message);
    if (unscored.error) throw new Error(unscored.error.message);
    counts[space] = { dropped: dropped.count ?? 0, unscored: unscored.count ?? 0 };
  });
  return counts;
}

/** Photo depuis Supabase : offres pertinentes (score > 0) + cartes du kanban.
 *  Le client est injecté : navigateur (legacy) ou client serveur lié aux
 *  cookies (`data-server.ts` — cas nominal). */
export async function supabaseBootstrapData(
  sb: SupabaseClient,
  user: SessionUser = { email: null, name: null },
): Promise<BootstrapData> {
  const [oppRows, appRows, actRows, runs, profiles, total, hiddenCounts, llmJobs, evRows] = await Promise.all([
    fetchAllRows<OpportunityRow>((from, to) =>
      sb
        .from("opportunity")
        .select(OPPORTUNITY_COLUMNS, { count: "exact" })
        // Pertinentes seulement : les écartées (0) et non scorées (NULL)
        // pesaient ~73 % du snapshot pour ne servir que le filtre « Tous ».
        .gt("score", 0)
        .order("score", { ascending: false })
        .order("scraped_at", { ascending: false }) // à score égal, le plus récent d'abord
        .order("id", { ascending: true }) // tri secondaire stable entre pages
        .range(from, to),
    ),
    fetchAllRows<ApplicationRow>((from, to) =>
      sb
        .from("application")
        .select("*", { count: "exact" })
        .order("id", { ascending: true })
        .range(from, to),
    ),
    fetchAllRows<ActivityRow>((from, to) =>
      sb
        .from("activity")
        .select("*", { count: "exact" })
        .order("created_at", { ascending: false })
        .order("id", { ascending: true })
        .range(from, to),
    ),
    sb.from("scrape_run").select("*").order("started_at", { ascending: false }).limit(30),
    sb.from("profile").select("*").limit(1),
    sb.from("opportunity").select("id", { count: "exact", head: true }),
    supabaseHiddenCounts(sb),
    // File llm_job (016 + 018) : jamais bloquant — table ou colonnes absentes → liste vide.
    sb.from("llm_job").select(LLM_JOB_COLUMNS).order("created_at", { ascending: false }).limit(6),
    // Timeline des candidatures (022) : table absente → liste vide, jamais bloquant.
    sb.from("application_event").select("*").order("occurred_at", { ascending: false }).limit(2000),
  ]);
  if (evRows.error) console.warn("[kairo/timeline] application_event illisible :", evRows.error.message);
  if (runs.error) throw new Error(runs.error.message);
  if (llmJobs.error) console.warn("[kairo/llm] file llm_job illisible :", llmJobs.error.message);
  if (profiles.error) throw new Error(profiles.error.message);
  if (total.error) throw new Error(total.error.message);

  // Cartes du kanban à score 0 ou NULL : hors du snapshot pertinent, relues par id.
  const loaded = new Set(oppRows.map((r) => r.id));
  const missing = appRows.map((a) => a.opportunity_id).filter((id) => !loaded.has(id));
  const trackedRows = await fetchOpportunitiesByIds(sb, missing);

  const profileRow = (profiles.data as ProfileRow[] | null)?.[0];
  return {
    opportunities: [...oppRows, ...trackedRows].map(toOpportunity),
    applications: appRows.map(toApplication),
    activities: actRows.map(toActivity),
    events: ((evRows.data ?? []) as ApplicationEventRow[]).map(toEvent),
    runs: ((runs.data ?? []) as ScrapeRunRow[]).map(toScrapeRun),
    llmJobs: llmJobs.error ? [] : ((llmJobs.data ?? []) as LlmJobRow[]).map(toLlmJob),
    profile: profileRow ? toProfile(profileRow) : MOCK_PROFILE,
    user,
    lastVisitAt: lastVisitIso(),
    totalOpportunities: total.count ?? oppRows.length + trackedRows.length,
    hiddenCounts,
  };
}

/**
 * Offres d'un espace hors du snapshot : écartées par les règles (0) et pas
 * encore scorées (NULL). Chargées à la demande quand l'Inbox passe sur
 * « Tous » — sans candidature (les cartes suivies sont déjà dans le snapshot).
 */
export async function supabaseHiddenOpportunities(
  sb: SupabaseClient,
  space: Space,
): Promise<Opportunity[]> {
  const rows = await fetchAllRows<OpportunityRow>((from, to) =>
    sb
      .from("opportunity")
      .select(OPPORTUNITY_COLUMNS, { count: "exact" })
      .eq("space", DB_SPACE[space])
      .or("score.is.null,score.eq.0")
      .order("score", { ascending: false, nullsFirst: false })
      .order("scraped_at", { ascending: false })
      .order("id", { ascending: true })
      .range(from, to),
  );
  return rows.map(toOpportunity);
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
  let q = sb.from("opportunity").select(OPPORTUNITY_COLUMNS);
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

/** Mode fixtures : même règle, en mémoire. */
export function mockSearchOpportunities(query: string, limit = SEARCH_LIMIT): Opportunity[] {
  const words = searchWords(query);
  return MOCK_OPPORTUNITIES.filter((o) => matchesWords(o, words))
    .sort(compareByScore)
    .slice(0, limit);
}

export async function getBootstrapData(): Promise<BootstrapData> {
  // Fixtures UNIQUEMENT quand Supabase n'est pas configuré. Configuré mais en
  // panne → on laisse l'erreur remonter : servir des mocks en silence pendant
  // que le client, lui, écrirait en base réelle serait bien pire qu'une 500.
  // Côté serveur, préférer `data-server.ts` (session cookies + RLS).
  if (!supabaseConfigured) return mockBootstrapData();
  return supabaseBootstrapData(getSupabase());
}

/* ------------------------------------------------------------------ */
/* Lectures                                                           */
/* ------------------------------------------------------------------ */

function join(data: BootstrapData, space?: Space): OpportunityWithApplication[] {
  const byOpportunity = new Map(data.applications.map((a) => [a.opportunityId, a]));
  return data.opportunities
    .filter((o) => !space || o.space === space)
    .map((o) => ({ ...o, application: byOpportunity.get(o.id) ?? null }));
}

/** Toutes les opportunités (optionnellement filtrées par espace), + candidature jointe. */
export async function getOpportunities(
  space?: Space,
): Promise<OpportunityWithApplication[]> {
  return join(await getBootstrapData(), space);
}

/** Une opportunité par id, avec sa candidature éventuelle. */
export async function getOpportunity(
  id: string,
): Promise<OpportunityWithApplication | null> {
  return join(await getBootstrapData()).find((o) => o.id === id) ?? null;
}

/**
 * Feed / Inbox : opportunités d'un espace pas encore triées (aucune candidature),
 * triées par score décroissant (non scorées en dernier). Les items "ignorés" ou
 * déjà suivis n'y sont plus.
 */
export async function getInboxOpportunities(
  space: Space,
): Promise<OpportunityWithApplication[]> {
  return join(await getBootstrapData(), space)
    .filter((o) => o.application === null)
    .sort(compareByScore);
}

/** Kanban : opportunités d'un espace ayant une candidature (tous statuts). */
export async function getTrackedOpportunities(
  space: Space,
): Promise<OpportunityWithApplication[]> {
  return join(await getBootstrapData(), space).filter((o) => o.application !== null);
}

/** Timeline d'activité d'une candidature (plus récent d'abord). */
export async function getActivities(
  applicationId: string,
): Promise<Activity[]> {
  const data = await getBootstrapData();
  return data.activities
    .filter((a) => a.applicationId === applicationId)
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}

/** Historique des runs du scraper (plus récent d'abord). */
export async function getScrapeRuns(): Promise<ScrapeRun[]> {
  return (await getBootstrapData()).runs;
}

export async function getLatestScrapeRun(): Promise<ScrapeRun | null> {
  return (await getScrapeRuns())[0] ?? null;
}

/** Profil de scoring (une seule ligne). */
export async function getProfile(): Promise<Profile> {
  return (await getBootstrapData()).profile;
}

/* ------------------------------------------------------------------ */
/* Agrégats utiles à la nav / topbar                                  */
/* ------------------------------------------------------------------ */

export interface SpaceCounts {
  /** Opportunités dans l'inbox (non triées). */
  inbox: number;
  /** Dont nouvelles depuis le dernier passage. */
  inboxNew: number;
  /** Cartes dans le kanban (candidatures actives + archivées). */
  tracked: number;
}

/** Compteurs par espace, pour badges de nav et switch d'espace. */
export async function getSpaceCounts(): Promise<Record<Space, SpaceCounts>> {
  const data = await getBootstrapData();
  const counts = {} as Record<Space, SpaceCounts>;
  for (const space of SPACE_IDS) {
    const all = join(data, space);
    const inbox = all.filter((o) => o.application === null);
    counts[space] = {
      inbox: inbox.length,
      inboxNew: inbox.filter((o) => isNew(o)).length,
      tracked: all.filter((o) => o.application !== null).length,
    };
  }
  return counts;
}

/* ------------------------------------------------------------------ */
/* Écritures (mutations optimistes du store → base)                   */
/* Appelées par les actions serveur de `data-actions.ts`, qui choisissent  */
/* le client (service-role en bypass dev, session cookies sinon).       */
/* ------------------------------------------------------------------ */

/**
 * Insère ou met à jour une candidature (l'id UUID est généré côté client,
 * l'upsert couvre donc création ET édition).
 */
export async function persistApplication(sb: SupabaseClient, app: Application): Promise<void> {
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
    dossier_hash: app.dossierHash,
    approved_at: app.approvedAt,
    submitted_at: app.submittedAt,
    apply_error: app.applyError,
    captures: app.captures,
    current_step: app.currentStep,
    next_due_at: app.nextDueAt,
  };
  let { error } = await sb.from("application").upsert(row);
  if (error?.code === "23505") {
    // unique(opportunity_id) : une ligne rivale existe (autre onglet/session).
    // Dernier écrivain gagnant — on remplace la rivale (sa timeline suit en cascade).
    await sb
      .from("application")
      .delete()
      .eq("opportunity_id", app.opportunityId)
      .neq("id", app.id);
    ({ error } = await sb.from("application").upsert(row));
  }
  if (error) throw new Error(error.message);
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

/** Écrit le profil (ligne unique, seedée par le scraper). */
/**
 * Écrit le profil ; renvoie `true` si le changement rend les notes obsolètes
 * (intitulé, mots-clés recherchés ou exclus — l'empreinte de scoring du scraper) :
 * l'action `saveProfile` enfile alors un job `rescore` (jamais d'appel LLM ici).
 */
export async function persistProfile(sb: SupabaseClient, profile: Profile): Promise<boolean> {
  const { data, error } = await sb
    .from("profile")
    .select("id,headline,keywords,exclude_keywords")
    .limit(1);
  if (error) throw new Error(error.message);
  const prev = (data as
    | { id: string; headline: string; keywords: string[]; exclude_keywords: string[] }[]
    | null)?.[0];
  const id = prev?.id;
  // Pas de policy d'insert anon sur profile : la ligne est seedée par le
  // scraper. Échouer bruyamment vaut mieux qu'un no-op perdu en silence.
  if (!id || !prev) throw new Error("profil absent en base — lance `uv run python ingest.py` (seed)");
  const stale = profileMakesScoresStale(
    { headline: prev.headline ?? "", keywords: prev.keywords ?? [], excludeKeywords: prev.exclude_keywords ?? [] },
    profile,
  );
  const { error: updateError } = await sb
    .from("profile")
    .update({
      headline: profile.headline,
      keywords: profile.keywords,
      exclude_keywords: profile.excludeKeywords,
      locations: profile.locations,
      alert_threshold: profile.alertThreshold,
    })
    .eq("id", id);
  if (updateError) throw new Error(updateError.message);
  return stale;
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
 * Empreinte `dedupe_hash` identique à celle du scraper : une offre ajoutée à
 * la main est reconnue (pas dupliquée) si le scraper la croise plus tard.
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

function manualRow(input: ManualOpportunityInput, id: string, hash: string): OpportunityRow & {
  dedupe_hash: string;
  rule_action: string;
  rule_flags: string[];
} {
  const location = input.location.trim();
  const nowIso = new Date().toISOString();
  return {
    id,
    dedupe_hash: hash,
    space: DB_SPACE[input.space],
    kind: MANUAL_KIND[input.space],
    title: input.title.trim(),
    company: input.company.trim(),
    location,
    remote: /remote|télétravail|à distance/i.test(location),
    url: normalizeUrl(input.url),
    salary_min: null,
    salary_max: null,
    currency: null,
    source: "custom:manual",
    posted_at: nowIso.slice(0, 10),
    deadline: null,
    starts_at: null,
    ends_at: null,
    // Pas encore scorée : `rescore.py` la notera au prochain rattrapage —
    // `keep` la rend éligible (les règles n'y sont jamais passées).
    score: null,
    score_reason: null,
    scraped_at: nowIso,
    rule_action: "keep",
    rule_flags: [],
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

async function findOpportunity(
  sb: SupabaseClient,
  column: "dedupe_hash" | "url",
  value: string,
): Promise<OpportunityRow | null> {
  const { data, error } = await sb
    .from("opportunity")
    .select(OPPORTUNITY_COLUMNS)
    .eq(column, value)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data as OpportunityRow | null) ?? null;
}

/**
 * Crée l'offre (source `custom:manual`, score NULL) et sa candidature dans la
 * colonne choisie. Si l'annonce existe déjà en base (même empreinte titre +
 * société + lieu, sinon même URL), on la réutilise plutôt que de la dupliquer ;
 * si elle est déjà suivie, on refuse — la carte est déjà dans le pipeline.
 */
export async function persistManualOpportunity(
  sb: SupabaseClient,
  input: ManualOpportunityInput,
): Promise<ManualAddResult> {
  const title = input.title.trim();
  const company = input.company.trim();
  if (!title || !company) throw new Error("titre et entreprise obligatoires");
  const hash = await contentHash(title, company, input.location.trim());
  const url = normalizeUrl(input.url);

  let existing = await findOpportunity(sb, "dedupe_hash", hash);
  if (!existing && url) existing = await findOpportunity(sb, "url", url);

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
    const row = manualRow(input, crypto.randomUUID(), hash);
    const { error } = await sb.from("opportunity").insert(row);
    if (error) throw new Error(error.message);
    opportunity = toOpportunity(row);
  }

  const application = manualApplication(opportunity.id, input.status);
  await persistApplication(sb, application);
  const activity = manualActivity(application.id, input.status, existing !== null);
  await persistActivity(sb, activity);
  return { opportunity, application, activity, existed: existing !== null };
}

