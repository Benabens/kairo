/**
 * Rattacher un entretien (page Entretiens, migration 142) à une candidature, ou l'en détacher —
 * sous le jeton du compte (RLS + paywall), avec la RÈGLE DE L'APP : `planLink`
 * (`app/src/lib/interviews/link.ts`, celle de `store.noteInterview`), copiée telle quelle par
 * `npm run sync:link` dans `generated/link-plan.ts` (témoin : `rattachement.test.mts`).
 *
 * Ce que le bouton « Rattacher » de la fiche écrit, ce module l'écrit aussi :
 * - le lien `interview.application_id` ;
 * - l'étape datée de la timeline (`application_event`), sauf si la même étape est déjà notée ce jour-là ;
 * - la carte recalculée depuis sa timeline (colonne, étape courante, prochaine action, dates) —
 *   UPDATE ÉTROIT de ces seules colonnes, conditionné par `updated_at` (jamais une ligne entière
 *   relue : ni dossier, ni notes réécrits) ;
 * - l'échéance d'un entretien du jour ou à venir (`echeance`, clé `event:<étape>`, migration 160).
 * Détacher = le lien seul, comme l'app (« Candidature : Aucune ») : l'étape reste dans l'historique.
 *
 * Ordre des écritures (rejouable après une panne) : le lien d'abord (comme l'app), puis la carte,
 * l'échéance et l'étape EN DERNIER — tant que l'étape manque, un nouvel appel recalcule et termine
 * (identifiants stables, `stableUuid`) ; l'étape écrite, `planLink` ne rajoute plus rien.
 *
 * Le dossier de candidature n'est JAMAIS lu : la règle le calcule avec une sonde à sa place ; si
 * elle y touche, seule sa PRÉSENCE est demandée à la base (un filtre). Sans dossier, le calcul est
 * celui de l'app ; avec un dossier dont la carte dépend, l'outil renvoie vers la fiche de l'app.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { fromDbError, KairoError } from "../core/errors.js";
import type { UniteJournal } from "./annulation.js";
import { OPPORTUNITY_VIEW } from "./columns.js";
import { stableUuid, writeError } from "./ecritures.js";
import { INTERVIEW_KINDS } from "./entretiens.js";
import * as appRule from "./generated/link-plan.js";
import { lireOuAbsent } from "./lecture.js";

// ------------------------------------------------------------ types de l'app (sous-ensemble utile)

export type InterviewKind = (typeof INTERVIEW_KINDS)[number];

/** `Application` de l'app (`app/src/lib/types.ts`), telle que la règle la lit. */
export interface AppApplication {
  id: string;
  opportunityId: string;
  status: string;
  appliedAt: string | null;
  lastContactAt: string | null;
  nextAction: string | null;
  nextActionDate: string | null;
  notes: null;
  applyStatus: string | null;
  /** Jamais lu en base : une sonde (voir `planLinkFor`). */
  dossier: unknown;
  dossierHash: string | null;
  approvedAt: string | null;
  submittedAt: string | null;
  applyError: string | null;
  captures: string[];
  currentStep: string | null;
  nextDueAt: string | null;
  updatedAt: string;
}

/** `ApplicationEvent` de l'app. */
export interface AppEvent {
  id: string;
  applicationId: string;
  step: string;
  occurredAt: string;
  dueAt: string | null;
  note: string | null;
  link: string | null;
  source: string;
  createdAt: string;
}

/** `EcheanceDraft` de l'app (`agenda/echeance.ts`) : passé tel quel à sa `toRow`. */
export type EcheanceDraft = Record<string, unknown> & { applicationId: string | null; sourceKey: string | null; dueDay: string | null };

export interface LinkPlan {
  effect: { step: string; occurredAt: string; note: string | null; moveCard: boolean };
  event: AppEvent;
  application: AppApplication;
  echeance: EcheanceDraft | null;
}

interface StepContext {
  app: AppApplication;
  events: readonly AppEvent[];
  company: string | null;
  venue: "local" | "cloud";
  now: string;
  echeances: boolean;
}

const planLink = appRule.planLink as (
  ctx: StepContext,
  interview: { kind: InterviewKind; heldOn: string; title: string | null },
  eventId: string,
) => LinkPlan | null;
const planStep = appRule.planStep as (
  ctx: StepContext,
  step: string,
  opts: { occurredAt?: string },
  eventId: string,
) => Omit<LinkPlan, "effect">;
const echeanceRow = appRule.echeanceRow as (d: EcheanceDraft) => Record<string, unknown>;
/** Ce que la règle « test passé » lit d'une échéance de la candidature (`interviews/outcome.ts` de l'app). */
export interface EcheanceLike {
  id: string;
  kind: string;
  doneAt: string | null;
  createdAt: string;
  dueDay: string | null;
}

export interface TestInterview {
  kind: InterviewKind;
  heldOn: string;
  outcome: string;
  title: string | null;
  platform: string | null;
}

export interface TestDonePlan {
  event: AppEvent;
  application: AppApplication;
  echeance: EcheanceDraft | null;
  close: string[];
  ambiguous: number;
}

const planTestDone = appRule.planTestDone as (
  ctx: StepContext,
  echeances: readonly EcheanceLike[],
  interview: TestInterview,
  eventId: string,
) => TestDonePlan | null;
/** Le test en ligne est-il derrière la personne (`interviews/outcome.ts` de l'app) ? */
export const testIsBehind = appRule.testIsBehind as (i: Pick<TestInterview, "kind" | "heldOn" | "outcome">, today: string) => boolean;
/** La phrase de l'app après un test passé. */
export const testDoneSummary = appRule.testDoneSummary as (p: Pick<TestDonePlan, "close" | "ambiguous">) => string;
/** L'étape « Test en ligne passé ». */
export const TEST_DONE_STEP = appRule.TEST_DONE_STEP as string;
/** L'étape de timeline d'un type d'entretien (`interviews/link.ts` de l'app). */
export const stepOfKind = appRule.stepOfKind as (kind: InterviewKind) => string;
/** Libellés des étapes de la timeline (`timeline.ts` de l'app). */
export const STEP_LABELS = appRule.STEP_LABELS as Record<string, string>;

// ------------------------------------------------------------ lectures

export interface InterviewRow {
  id: string;
  application_id: string | null;
  company: string;
  role: string | null;
  title: string | null;
  kind: string;
  held_on: string;
  /** Lus pour la règle « test passé » (jamais une note). */
  outcome?: string;
  platform?: string | null;
}

export interface LinkApplicationRow {
  id: string;
  opportunity_id: string;
  status: string;
  applied_at: string | null;
  last_contact_at: string | null;
  next_action: string | null;
  next_action_date: string | null;
  apply_status: string | null;
  apply_error: string | null;
  approved_at: string | null;
  submitted_at: string | null;
  dossier_hash: string | null;
  current_step: string | null;
  next_due_at: string | null;
  updated_at: string;
  opportunity: { id: string; title: string; company: string } | null;
}

const INTERVIEW_COLUMNS = "id,application_id,company,role,title,kind,held_on,outcome,platform";
/** Jamais `dossier`, `notes` ni `captures`. */
const APPLICATION_COLUMNS =
  "id,opportunity_id,status,applied_at,last_contact_at,next_action,next_action_date,apply_status,apply_error," +
  "approved_at,submitted_at,dossier_hash,current_step,next_due_at,updated_at";
const EVENT_COLUMNS = "id,application_id,step,occurred_at,due_at,note,link,source,created_at";

const PAS_DISPONIBLE = "La page Entretiens n'est pas encore ouverte sur ce compte.";

/** L'entretien du compte (RLS) — `introuvable` sinon. */
export async function interviewById(sb: SupabaseClient, id: string): Promise<InterviewRow> {
  const lu = await lireOuAbsent<InterviewRow>(() => sb.from("interview").select(INTERVIEW_COLUMNS).eq("id", id).maybeSingle());
  if (!lu.disponible) throw new KairoError("indisponible", PAS_DISPONIBLE);
  const row = lu.rows[0];
  if (!row) throw new KairoError("introuvable", "Entretien introuvable pour ce compte.");
  return row;
}

/** Les entretiens du compte sans candidature, le plus récent d'abord ; `null` = page pas encore ouverte. */
export async function unlinkedInterviews(sb: SupabaseClient, limite: number): Promise<InterviewRow[] | null> {
  const lu = await lireOuAbsent<InterviewRow>(() =>
    sb.from("interview").select(INTERVIEW_COLUMNS).is("application_id", null).order("held_on", { ascending: false }).limit(limite),
  );
  return lu.disponible ? lu.rows : null;
}

/** La candidature du compte, avec le résumé de son offre — `introuvable` sinon. */
export async function linkApplicationById(sb: SupabaseClient, id: string): Promise<LinkApplicationRow> {
  const { data, error } = await sb
    .from("application")
    .select(`${APPLICATION_COLUMNS}, opportunity:${OPPORTUNITY_VIEW}!opportunity_id(id,title,company)`)
    .eq("id", id)
    .maybeSingle();
  if (error) throw fromDbError(error);
  if (!data) throw new KairoError("introuvable", "Candidature introuvable pour ce compte.");
  return data as unknown as LinkApplicationRow;
}

async function timeline(sb: SupabaseClient, applicationId: string): Promise<AppEvent[]> {
  const { data, error } = await sb
    .from("application_event")
    .select(EVENT_COLUMNS)
    .eq("application_id", applicationId)
    .order("occurred_at", { ascending: false })
    .limit(500);
  if (error) throw fromDbError(error);
  return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
    id: String(r.id),
    applicationId: String(r.application_id),
    step: String(r.step),
    occurredAt: String(r.occurred_at),
    dueAt: (r.due_at as string | null) ?? null,
    note: (r.note as string | null) ?? null,
    link: (r.link as string | null) ?? null,
    source: String(r.source ?? "manual"),
    createdAt: String(r.created_at ?? r.occurred_at),
  }));
}

export interface TrackedBrief {
  id: string;
  status: string;
  opportunity: { id: string; title: string; company: string } | null;
}

/** Les candidatures suivies du compte (pas les mises de côté, comme la liste du formulaire de l'app). */
export async function trackedBriefs(sb: SupabaseClient, limite = 2000): Promise<TrackedBrief[]> {
  const { data, error } = await sb
    .from("application")
    .select(`id,status, opportunity:${OPPORTUNITY_VIEW}!opportunity_id(id,title,company)`)
    .neq("status", "ignored")
    .order("updated_at", { ascending: false })
    .limit(limite);
  if (error) throw fromDbError(error);
  return (data ?? []) as unknown as TrackedBrief[];
}

/** La table des échéances existe (160) : sans elle, l'app n'en écrit pas non plus. */
async function echeancesAvailable(sb: SupabaseClient): Promise<boolean> {
  return (await lireOuAbsent(() => sb.from("echeance").select("id").limit(1))).disponible;
}

// ------------------------------------------------------------ le calcul (règle de l'app)

/**
 * Sonde à la place du dossier : la règle de l'app ne regarde le dossier que pour une carte dont le
 * dossier est en préparation (`dossierSummary`). Elle note si la règle y a touché (`planLinkFor`).
 */
function dossierProbe(): { dossier: object; touched: () => boolean } {
  let touched = false;
  const dossier = new Proxy(
    {},
    {
      get() {
        touched = true;
        return undefined;
      },
      has() {
        touched = true;
        return false;
      },
      ownKeys() {
        touched = true;
        return [];
      },
      getOwnPropertyDescriptor() {
        touched = true;
        return undefined;
      },
    },
  );
  return { dossier, touched: () => touched };
}

function toAppApplication(r: LinkApplicationRow, dossier: unknown): AppApplication {
  return {
    id: r.id,
    opportunityId: r.opportunity_id,
    status: r.status,
    appliedAt: r.applied_at,
    lastContactAt: r.last_contact_at,
    nextAction: r.next_action,
    nextActionDate: r.next_action_date,
    notes: null,
    applyStatus: r.apply_status,
    dossier,
    dossierHash: r.dossier_hash,
    approvedAt: r.approved_at,
    submittedAt: r.submitted_at,
    applyError: r.apply_error,
    captures: [],
    currentStep: r.current_step,
    nextDueAt: r.next_due_at,
    updatedAt: r.updated_at,
  };
}

export type LinkComputation = { kind: "plan"; plan: LinkPlan | null } | { kind: "dossier" };

export function isInterviewKind(kind: string): kind is InterviewKind {
  return (INTERVIEW_KINDS as readonly string[]).includes(kind);
}

/** La candidature a-t-elle un dossier ? Un filtre, pas une lecture : son contenu ne quitte jamais la base. */
async function hasDossier(sb: SupabaseClient, applicationId: string): Promise<boolean> {
  const { data, error } = await sb.from("application").select("id").eq("id", applicationId).not("dossier", "is", null);
  if (error) throw fromDbError(error);
  return ((data ?? []) as unknown[]).length > 0;
}

/**
 * Ce que l'app écrirait en rattachant `interview` à `app` maintenant (lectures seules). Calcul avec
 * la sonde : si la règle n'a pas regardé le dossier, c'est le résultat de l'app. Si elle l'a
 * regardé : sans dossier en base, on recalcule avec « aucun dossier » (ce que l'app lit alors) ;
 * avec un dossier, on ne calcule pas à moitié → `dossier`.
 */
export async function planLinkFor(
  sb: SupabaseClient,
  input: { userId: string; interview: InterviewRow; app: LinkApplicationRow; owner: boolean; now: Date },
): Promise<LinkComputation> {
  const { interview, app } = input;
  if (!isInterviewKind(interview.kind)) {
    throw new KairoError("entree_invalide", "Type d'entretien inconnu : modifie-le depuis sa fiche dans l'app.");
  }
  const [events, echeances] = await Promise.all([timeline(sb, app.id), echeancesAvailable(sb)]);
  const kind = interview.kind;
  // Identifiant stable : un nouvel appel après une panne retrouve la même étape (23505, pas de doublon).
  const eventId = stableUuid(input.userId, "rattacher_entretien", interview.id, app.id, kind, interview.held_on);
  const compute = (dossier: unknown) =>
    planLink(
      {
        app: toAppApplication(app, dossier),
        events,
        company: app.opportunity?.company ?? null,
        venue: input.owner ? "local" : "cloud",
        now: input.now.toISOString(),
        echeances,
      },
      { kind, heldOn: interview.held_on, title: interview.title },
      eventId,
    );
  return withDossierProbe(sb, app.id, compute);
}

/** Étape manuelle calculée par l'unique `planStep` de l'app (aucune dérivation recopiée). */
export async function planManualStepFor(
  sb: SupabaseClient,
  input: { userId: string; app: LinkApplicationRow; step: string; day: string; owner: boolean; now: string },
): Promise<LinkPlan> {
  const [events, echeances] = await Promise.all([timeline(sb, input.app.id), echeancesAvailable(sb)]);
  const occurredAt = `${input.day}T12:00:00.000Z`;
  const eventId = stableUuid(input.userId, "changer_etape", input.app.id, input.step, input.day);
  const planned = planStep(
    {
      app: toAppApplication(input.app, null),
      events,
      company: input.app.opportunity?.company ?? null,
      venue: input.owner ? "local" : "cloud",
      now: input.now,
      echeances,
    },
    input.step,
    { occurredAt },
    eventId,
  );
  return { ...planned, effect: { step: input.step, occurredAt, note: null, moveCard: true } };
}

/**
 * Le calcul de l'app avec la sonde à la place du dossier : si la règle ne l'a pas regardé, c'est le
 * résultat de l'app ; sinon, sans dossier en base, on recalcule avec « aucun dossier » ; avec un
 * dossier, on ne calcule pas à moitié → `dossier`.
 */
async function withDossierProbe<P>(
  sb: SupabaseClient,
  applicationId: string,
  compute: (dossier: unknown) => P,
): Promise<{ kind: "plan"; plan: P } | { kind: "dossier" }> {
  const probe = dossierProbe();
  try {
    const plan = compute(probe.dossier);
    if (!probe.touched()) return { kind: "plan", plan };
  } catch (err) {
    if (!probe.touched()) throw err;
  }
  if (await hasDossier(sb, applicationId)) return { kind: "dossier" };
  return { kind: "plan", plan: compute(null) };
}

export type TestDoneComputation = { kind: "plan"; plan: TestDonePlan | null } | { kind: "dossier" };

/** Les échéances de la candidature, telles que la règle les lit ; `null` = table absente (160). */
async function echeancesOfApp(sb: SupabaseClient, applicationId: string): Promise<EcheanceLike[] | null> {
  const lu = await lireOuAbsent<{ id: string; kind: string; done_at: string | null; created_at: string; due_day: string | null }>(() =>
    sb.from("echeance").select("id,kind,done_at,created_at,due_day").eq("application_id", applicationId).limit(500),
  );
  if (!lu.disponible) return null;
  return lu.rows.map((r) => ({ id: r.id, kind: r.kind, doneAt: r.done_at, createdAt: r.created_at, dueDay: r.due_day }));
}

/**
 * Ce que l'app écrirait quand le test en ligne rattaché `interview` est derrière la personne
 * (`planTestDone`, `app/src/lib/interviews/outcome.ts`) : l'étape « Test en ligne passé », la carte
 * recalculée, les échéances de CE test à marquer faites. `after` : le rattachement calculé dans le
 * même appel (son étape et sa carte servent de point de départ). `plan: null` = rien à clore.
 */
export async function planTestDoneFor(
  sb: SupabaseClient,
  input: {
    userId: string;
    interview: Pick<InterviewRow, "id" | "kind" | "held_on" | "title"> & { outcome: string; platform: string | null };
    app: LinkApplicationRow;
    owner: boolean;
    now: Date;
    after?: LinkPlan | null;
  },
): Promise<TestDoneComputation> {
  const { interview, app, after } = input;
  // Seul un test en ligne est concerné (la règle de l'app le redit, avec le jour du compte).
  if (interview.kind !== "online_test") return { kind: "plan", plan: null };
  const kind = interview.kind;
  const [read, echeances] = await Promise.all([timeline(sb, app.id), echeancesOfApp(sb, app.id)]);
  const events = after ? [after.event, ...read.filter((e) => e.id !== after.event.id)] : read;
  const eventId = stableUuid(input.userId, "test_passe", interview.id, app.id, interview.held_on);
  return withDossierProbe(sb, app.id, (dossier) =>
    planTestDone(
      {
        // Après un rattachement du même appel : sa carte recalculée, avec la sonde à la place du dossier.
        app: after ? { ...after.application, dossier } : toAppApplication(app, dossier),
        events,
        company: app.opportunity?.company ?? null,
        venue: input.owner ? "local" : "cloud",
        now: input.now.toISOString(),
        echeances: echeances !== null,
      },
      echeances ?? [],
      { kind, heldOn: interview.held_on, outcome: interview.outcome, title: interview.title, platform: interview.platform },
      eventId,
    ),
  );
}

/** L'étape `step` est-elle notée ce jour-là dans la timeline de la candidature ? (pour le dire, jamais le supposer) */
export async function stepNotedOn(sb: SupabaseClient, applicationId: string, step: string, day: string): Promise<boolean> {
  return (await timeline(sb, applicationId)).some((e) => e.step === step && e.occurredAt.slice(0, 10) === day);
}

// ------------------------------------------------------------ écritures

export interface LinkWriteResult {
  lienEcrit: boolean;
  etapeAjoutee: boolean;
  echeanceAjoutee: boolean;
  /** `updated_at` de la carte après l'écriture (celui lu quand la carte n'a pas été écrite). */
  carteLue: string;
}

/** Une écriture conditionnelle qui n'a touché aucune ligne : quelqu'un a modifié la ligne entre-temps. */
function oneRowOrConflict(
  result: { data: unknown; error: { message: string; code?: string } | null },
  message: string,
): Record<string, unknown> {
  if (result.error) throw writeError(result.error);
  const rows = (result.data ?? []) as Record<string, unknown>[];
  if (rows.length === 0) throw new KairoError("conflit", message);
  return rows[0] ?? {};
}

const MODIFIE_AILLEURS = "Cet entretien vient d'être modifié ailleurs : relis-le puis réessaie.";

/** Les colonnes de la carte que la règle recalcule (UPDATE étroit : jamais le dossier ni les notes). */
const cardPatch = (a: AppApplication) => ({
  status: a.status,
  current_step: a.currentStep,
  next_action: a.nextAction,
  next_action_date: a.nextActionDate,
  next_due_at: a.nextDueAt,
  applied_at: a.appliedAt,
  last_contact_at: a.lastContactAt,
});

/** Les valeurs d'avant de la carte, pour les colonnes que `cardPatch` écrit (journal d'annulation). */
const cardBefore = (r: LinkApplicationRow) => ({
  status: r.status,
  current_step: r.current_step,
  next_action: r.next_action,
  next_action_date: r.next_action_date,
  next_due_at: r.next_due_at,
  applied_at: r.applied_at,
  last_contact_at: r.last_contact_at,
});

async function insertEvent(sb: SupabaseClient, applicationId: string, e: AppEvent, journal?: UniteJournal): Promise<boolean> {
  const row = {
    application_id: applicationId,
    step: e.step,
    occurred_at: e.occurredAt,
    due_at: e.dueAt,
    note: e.note,
    link: e.link,
    source: e.source,
  };
  const ev = await sb.from("application_event").insert({ id: e.id, ...row });
  if (ev.error && ev.error.code !== "23505") throw writeError(ev.error);
  // Déjà là (rejeu) : ce n'est pas cette écriture qui l'a posée, l'annuler ne la retire pas.
  if (!ev.error) journal?.ajout("application_event", e.id, { ecrit: row });
  return !ev.error;
}

/**
 * Écrit le rattachement calculé, dans l'ordre de l'app pour le lien (en premier), puis la carte,
 * l'échéance et l'étape EN DERNIER : tant que l'étape manque, un nouvel appel recalcule et termine
 * (identifiants stables) ; l'étape écrite, tout ce qui la précède l'est aussi.
 * `link` : le lien à poser et sa valeur lue avant la question (null = déjà rattaché à cette candidature).
 */
export async function writeLink(
  sb: SupabaseClient,
  input: { userId: string; interviewId: string; link: { expected: string | null } | null; app: LinkApplicationRow; plan: LinkPlan | null },
  journal?: UniteJournal,
): Promise<LinkWriteResult> {
  const { plan, app } = input;
  const avant = cardBefore(app); // lu AVANT toute écriture
  if (input.link) {
    let q = sb.from("interview").update({ application_id: app.id }).eq("id", input.interviewId);
    q = input.link.expected === null ? q.is("application_id", null) : q.eq("application_id", input.link.expected);
    const lien = oneRowOrConflict(await q.select("id,updated_at"), MODIFIE_AILLEURS);
    journal?.modification(
      "interview",
      input.interviewId,
      { application_id: input.link.expected },
      { application_id: app.id },
      lien.updated_at ? String(lien.updated_at) : undefined,
    );
  }
  if (!plan) return { lienEcrit: input.link !== null, etapeAjoutee: false, echeanceAjoutee: false, carteLue: app.updated_at };

  const card = oneRowOrConflict(
    await sb
      .from("application")
      .update(cardPatch(plan.application))
      .eq("id", app.id)
      .eq("updated_at", app.updated_at)
      .select("id,updated_at"),
    input.link
      ? "L'entretien est rattaché, mais sa candidature vient d'être modifiée ailleurs : relance le rattachement pour ajouter l'étape."
      : "Cette candidature vient d'être modifiée ailleurs : relis-la puis réessaie.",
  );
  journal?.modification("application", app.id, avant, cardPatch(plan.application), String(card.updated_at ?? "") || undefined);
  const e = plan.event;
  let echeanceAjoutee = false;
  if (plan.echeance) {
    const row = { ...echeanceRow({ ...plan.echeance, applicationId: app.id }), done_at: null };
    const id = stableUuid(input.userId, "rattacher_entretien:echeance", e.id);
    const ech = await sb.from("echeance").insert({ id, ...row });
    if (ech.error && ech.error.code !== "23505") throw writeError(ech.error);
    echeanceAjoutee = !ech.error;
    if (echeanceAjoutee) journal?.ajout("echeance", id, { ecrit: row });
  }
  const etapeAjoutee = await insertEvent(sb, app.id, e, journal);
  return { lienEcrit: input.link !== null, etapeAjoutee, echeanceAjoutee, carteLue: String(card.updated_at ?? app.updated_at) };
}

export interface TestDoneWriteResult {
  etapeAjoutee: boolean;
  /** Les échéances effectivement marquées faites (une échéance déjà faite n'est pas recomptée). */
  echeancesCloses: number;
}

/**
 * Écrit la règle « test passé » calculée (`planTestDoneFor`), dans l'ordre rejouable : la carte
 * (UPDATE étroit gardé par `updated_at` — `carteLue` : celui d'après un rattachement du même appel),
 * les échéances de ce test marquées faites seulement si elles sont encore ouvertes (jamais
 * supprimées), et l'étape EN DERNIER (id stable : un nouvel appel termine sans rien doubler).
 */
export async function writeTestDone(
  sb: SupabaseClient,
  input: { app: LinkApplicationRow; carteLue: string; plan: TestDonePlan; now: Date },
  journal?: UniteJournal,
): Promise<TestDoneWriteResult> {
  const { plan, app } = input;
  const avant = cardBefore(app); // lu AVANT l'écriture
  const card = oneRowOrConflict(
    await sb
      .from("application")
      .update(cardPatch(plan.application))
      .eq("id", app.id)
      .eq("updated_at", input.carteLue)
      .select("id,updated_at"),
    "Cette candidature vient d'être modifiée ailleurs : relis-la puis réessaie pour clore le test.",
  );
  // Après un rattachement du même appel, le journal garde les valeurs d'avant le rattachement.
  journal?.modification("application", app.id, avant, cardPatch(plan.application), String(card.updated_at ?? "") || undefined);
  let echeancesCloses = 0;
  const doneAt = input.now.toISOString();
  for (const id of plan.close) {
    const { data, error } = await sb
      .from("echeance")
      .update({ done_at: doneAt })
      .eq("id", id)
      .eq("application_id", app.id)
      .is("done_at", null)
      .select("id");
    if (error) throw writeError(error);
    const n = ((data ?? []) as unknown[]).length;
    if (n) journal?.modification("echeance", id, { done_at: null }, { done_at: doneAt });
    echeancesCloses += n;
  }
  return { etapeAjoutee: await insertEvent(sb, app.id, plan.event, journal), echeancesCloses };
}

/** Détacher : le lien seul (comme « Candidature : Aucune » dans l'app), conditionné par sa valeur lue. */
export async function writeUnlink(sb: SupabaseClient, interviewId: string, expectedLink: string, journal?: UniteJournal): Promise<void> {
  const row = oneRowOrConflict(
    await sb
      .from("interview")
      .update({ application_id: null })
      .eq("id", interviewId)
      .eq("application_id", expectedLink)
      .select("id,updated_at"),
    MODIFIE_AILLEURS,
  );
  journal?.modification(
    "interview",
    interviewId,
    { application_id: expectedLink },
    { application_id: null },
    row.updated_at ? String(row.updated_at) : undefined,
  );
}
