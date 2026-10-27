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
 * Ordre des écritures (rejouable après une panne) : la carte, l'étape, l'échéance, PUIS le lien —
 * tant que le lien n'est pas posé, un nouvel appel refait ce qui manque (identifiants stables,
 * `stableUuid`) ; l'étape déjà là, `planLink` ne rajoute rien.
 *
 * Le dossier de candidature n'est JAMAIS lu : quand la carte en dépend (dossier en préparation),
 * le calcul le dit (sonde ci-dessous) et l'outil renvoie vers la fiche de l'app, sans rien écrire.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { fromDbError, KairoError } from "../core/errors.js";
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
const echeanceRow = appRule.echeanceRow as (d: EcheanceDraft) => Record<string, unknown>;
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

const INTERVIEW_COLUMNS = "id,application_id,company,role,title,kind,held_on";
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
export async function trackedBriefs(sb: SupabaseClient, limite = 500): Promise<TrackedBrief[]> {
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
 * dossier est en préparation (`dossierSummary`). Si elle y touche, le résultat dépendrait d'un
 * dossier que le MCP ne lit pas : on ne calcule pas à moitié, on le dit.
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

export type LinkComputation = { kind: "plan"; plan: LinkPlan | null; echeances: boolean } | { kind: "dossier" };

/** Ce que l'app écrirait en rattachant `interview` à `app` maintenant (lectures seules). */
export async function planLinkFor(
  sb: SupabaseClient,
  input: { userId: string; interview: InterviewRow; app: LinkApplicationRow; owner: boolean; now: Date },
): Promise<LinkComputation> {
  const { interview, app } = input;
  if (!(INTERVIEW_KINDS as readonly string[]).includes(interview.kind)) {
    throw new KairoError("entree_invalide", "Type d'entretien inconnu : modifie-le depuis sa fiche dans l'app.");
  }
  const [events, echeances] = await Promise.all([timeline(sb, app.id), echeancesAvailable(sb)]);
  const probe = dossierProbe();
  const kind = interview.kind as InterviewKind;
  // Identifiant stable : un nouvel appel après une panne retrouve la même étape (23505, pas de doublon).
  const eventId = stableUuid(input.userId, "rattacher_entretien", interview.id, app.id, kind, interview.held_on);
  let plan: LinkPlan | null;
  try {
    plan = planLink(
      {
        app: toAppApplication(app, probe.dossier),
        events,
        company: app.opportunity?.company ?? null,
        venue: input.owner ? "local" : "cloud",
        now: input.now.toISOString(),
        echeances,
      },
      { kind, heldOn: interview.held_on, title: interview.title },
      eventId,
    );
  } catch (err) {
    if (probe.touched()) return { kind: "dossier" };
    throw err;
  }
  if (probe.touched()) return { kind: "dossier" };
  return { kind: "plan", plan, echeances };
}

// ------------------------------------------------------------ écritures

export interface LinkWriteResult {
  etapeAjoutee: boolean;
  echeanceAjoutee: boolean;
}

/**
 * Écrit le rattachement calculé. `expectedLink` = le lien lu avant de demander (null, ou l'ancienne
 * candidature) : s'il a changé entre-temps, `conflit` — la carte et l'étape déjà écrites le sont
 * pour de bon, un nouvel appel termine (ordre rejouable, en tête du module).
 */
export async function writeLink(
  sb: SupabaseClient,
  input: { userId: string; interviewId: string; expectedLink: string | null; app: LinkApplicationRow; plan: LinkPlan | null },
): Promise<LinkWriteResult> {
  const { plan, app } = input;
  let etapeAjoutee = false;
  let echeanceAjoutee = false;
  if (plan) {
    const a = plan.application;
    const patch = {
      status: a.status,
      current_step: a.currentStep,
      next_action: a.nextAction,
      next_action_date: a.nextActionDate,
      next_due_at: a.nextDueAt,
      applied_at: a.appliedAt,
      last_contact_at: a.lastContactAt,
    };
    const upd = await sb.from("application").update(patch).eq("id", app.id).eq("updated_at", app.updated_at).select("id");
    if (upd.error) throw writeError(upd.error);
    if (((upd.data ?? []) as unknown[]).length === 0) {
      throw new KairoError("conflit", "Cette candidature vient d'être modifiée ailleurs : relis-la puis réessaie.");
    }
    const e = plan.event;
    const ev = await sb.from("application_event").insert({
      id: e.id,
      application_id: app.id,
      step: e.step,
      occurred_at: e.occurredAt,
      due_at: e.dueAt,
      note: e.note,
      link: e.link,
      source: e.source,
    });
    if (ev.error && ev.error.code !== "23505") throw writeError(ev.error);
    etapeAjoutee = !ev.error;
    if (plan.echeance) {
      const row = echeanceRow({ ...plan.echeance, applicationId: app.id });
      const ech = await sb
        .from("echeance")
        .insert({ id: stableUuid(input.userId, "rattacher_entretien:echeance", e.id), ...row, done_at: null });
      if (ech.error && ech.error.code !== "23505") throw writeError(ech.error);
      echeanceAjoutee = !ech.error;
    }
  }
  let link = sb.from("interview").update({ application_id: app.id }).eq("id", input.interviewId);
  link = input.expectedLink === null ? link.is("application_id", null) : link.eq("application_id", input.expectedLink);
  const linked = await link.select("id");
  if (linked.error) throw writeError(linked.error);
  if (((linked.data ?? []) as unknown[]).length === 0) {
    throw new KairoError("conflit", "Cet entretien vient d'être modifié ailleurs : relis-le puis réessaie.");
  }
  return { etapeAjoutee, echeanceAjoutee };
}

/** Détacher : le lien seul (comme « Candidature : Aucune » dans l'app), conditionné par sa valeur lue. */
export async function writeUnlink(sb: SupabaseClient, interviewId: string, expectedLink: string): Promise<void> {
  const { data, error } = await sb
    .from("interview")
    .update({ application_id: null })
    .eq("id", interviewId)
    .eq("application_id", expectedLink)
    .select("id");
  if (error) throw writeError(error);
  if (((data ?? []) as unknown[]).length === 0) {
    throw new KairoError("conflit", "Cet entretien vient d'être modifié ailleurs : relis-le puis réessaie.");
  }
}
