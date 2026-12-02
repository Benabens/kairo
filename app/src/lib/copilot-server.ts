/**
 * Copilote de candidature — côté serveur des routes `/api/copilot/*` (jalon S1).
 * Spec : docs/COPILOT-SPEC.md § 10 (routes), § 12.1 (identité), § 6.1 (dossier).
 *
 * - Identité : `Authorization: Bearer <jeton d'accès Supabase>`, vérifié ici. TOUT se lit et
 *   s'écrit avec un client qui porte ce jeton : c'est la RLS du compte qui décide — jamais de
 *   clé de service (elle n'existe pas sur Vercel). Le remplissage d'un autre compte n'existe pas.
 * - Aucune route n'appelle un modèle : le relevé d'une étape dépose une tâche (`copilot_task`),
 *   un worker écrit les réponses dans `application.dossier` — la seule source des réponses.
 * - Rien de sensible ne sort d'ici : les erreurs sont des codes stables et un message fixe en
 *   français (`CopilotError`) ; le journal ne garde que le code d'erreur de la base, jamais son
 *   détail (il peut contenir une ligne entière), une valeur de champ ou un jeton.
 */
import "server-only";
import { createHash, randomInt } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { mayEnter, ownerEmail, signupOpen } from "./access";
import { postingOf } from "./ats";
import { rateLimit } from "./rate-limit";
import { isClockSkewError, isTransientAuthError } from "./auth-guard";
import {
  ATTESTATION_CHOICES,
  ATTESTATION_TYPES,
  brainNotice,
  brainStatus,
  correctionRefusal,
  formUrlOf,
  keptRow,
  MAX_BATCH,
  MAX_SURVEY_BYTES,
  newPairingCode,
  outcomeRows,
  panelFields,
  parsePairingCode,
  parseRunPatch,
  parseSubmittedBody,
  retainRow,
  runCounts,
  formUrlOfRef,
  runJobRef,
  sanitizeSurvey,
  TERMINAL_STATES,
  withCorrection,
  withRetained,
  withReview,
  withWrites,
  type AttestationChoice,
  type AttestationType,
  type BlockedReason,
  type BrainStatus,
  type CopilotConfig,
  type CopilotError,
  type CopilotErrorCode,
  type FieldValue,
  type PairedExtension,
  type PairedSession,
  type PairingCode,
  type Provider,
  type RunCounts,
  type RunState,
  type RunSummary,
  type RunView,
} from "./copilot";
import { employerCaps, employerKey, isSentStep } from "./employer-limit";
import { inProcessRefusal, processOf } from "./company-process";
import { buildHistoryIndex, reapplyRefusal, standingOf, type HistoryEntry } from "./company-history";
import { readAliasGroups, readCompanyReapplies, readPostingRules } from "./company-history-db";
import { parisDay } from "./dashboard";
import type { Application, ApplicationEvent, ApplicationStatus, ApplyStatus, Kind } from "./types";
import { readCompanyProcesses } from "./company-process-db";
import { expiredRefusal } from "./offer-health";
import { readOfferExpiries } from "./offer-health-db";
import { officialTargets } from "./official-form-db";
import { ADAPTED_BUCKET, adaptedPath, DOCUMENT_BUCKET, DOCUMENT_LINK_SECONDS, DOCUMENTS, documentKind, documentPath, documentsIn } from "./account-documents";
import { fetchAllRows, fromDossier, OPPORTUNITY_VIEW, toDossier } from "./data";
import { dossierHash, statusFor } from "./dossier";
import type { Dossier } from "./types";
import { accessFrom } from "./paywall";

/** `GET /config` : ce que l'extension doit savoir avant de travailler. Se change ici, sans la publier. */
export const COPILOT_CONFIG: CopilotConfig = {
  minExtensionVersion: "0.1.0",
  disabledProviders: [],
  marksDisabled: [],
  autosend: { enabled: false, certified: [] },
};

/* ------------------------------------------------------------------ */
/* Couture : la base et l'horloge                                      */
/* ------------------------------------------------------------------ */

export interface CopilotDeps {
  /** Client Supabase qui parle au nom du porteur du jeton (clé anon seule sans jeton). */
  client: (token: string | null) => SupabaseClient | null;
  now: () => Date;
  /**
   * La fonction Supabase `copilot-pair` : un code d'appairage contre la session de l'extension.
   * Elle seule tient la clé de service (jamais Vercel). null : injoignable.
   */
  pair: (code: string) => Promise<{ status: number; body: unknown } | null>;
  /** Entier au hasard dans [0, max[ — de qualité cryptographique (codes d'appairage). */
  randomInt: (max: number) => number;
}

async function pairThroughSupabase(code: string): Promise<{ status: number; body: unknown } | null> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) return null;
  try {
    const res = await fetch(`${url}/functions/v1/copilot-pair`, {
      method: "POST",
      headers: { "content-type": "application/json", apikey: anonKey, authorization: `Bearer ${anonKey}` },
      body: JSON.stringify({ code }),
      signal: AbortSignal.timeout(10_000),
    });
    return { status: res.status, body: await res.json().catch(() => null) };
  } catch {
    return null;
  }
}

function supabaseFor(token: string | null): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) return null;
  return createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    ...(token ? { global: { headers: { Authorization: `Bearer ${token}` } } } : {}),
  });
}

let deps: CopilotDeps = { client: supabaseFor, now: () => new Date(), pair: pairThroughSupabase, randomInt: (max) => randomInt(max) };

/** Remplace la base ou l'horloge (tests). Rend de quoi remettre ce qu'il y avait. */
export function setCopilotDeps(over: Partial<CopilotDeps>): () => void {
  const before = deps;
  deps = { ...deps, ...over };
  return () => {
    deps = before;
  };
}

/* ------------------------------------------------------------------ */
/* Réponses et erreurs                                                 */
/* ------------------------------------------------------------------ */

/** Refus prévu d'une route : un statut HTTP, un code stable, un message pour le panneau. */
class Refusal extends Error {
  constructor(
    readonly status: number,
    readonly code: CopilotErrorCode,
    message: string,
  ) {
    super(message);
  }
}

function refuse(status: number, code: CopilotErrorCode, message: string): never {
  throw new Refusal(status, code, message);
}

function json(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: { "cache-control": "no-store" } });
}

function errorResponse(status: number, code: CopilotErrorCode, message: string): Response {
  return json({ error: { code, message } } satisfies CopilotError, status);
}

/** Erreur de la base ou de l'auth, réduite à son code : le reste peut porter une ligne, donc une réponse. */
function errorCode(err: unknown): string {
  const e = (err ?? {}) as { code?: unknown; name?: unknown };
  return typeof e.code === "string" && e.code ? e.code : typeof e.name === "string" && e.name ? e.name : "inconnue";
}

const SIGNED_OUT = "Connecte-toi à Kairo pour continuer.";
const EXTENSION_REVOKED = "Cette extension a été déconnectée depuis Kairo. Reconnecte-la avec un nouveau code.";
const COPILOT_SUBSCRIPTION_REQUIRED = "Ton abonnement Kairo n'est pas actif : abonne-toi depuis Kairo pour reprendre tes candidatures.";
const UNREACHABLE = "Kairo est injoignable pour l'instant. Réessaie.";

/**
 * Une route : ses refus deviennent des `CopilotError`, tout le reste un 500 sans détail. Deux
 * refus de PostgREST se disent pour ce qu'ils sont : un jeton expiré entre sa vérification et la
 * requête (401 : l'extension se rafraîchit), et un jeton valide refusé parce que l'horloge de
 * PostgREST retarde sur celle de l'auth (503 : passager, elle réessaie — voir `auth-retry.ts`).
 */
async function respond(route: string, run: () => Promise<Response>): Promise<Response> {
  try {
    return await run();
  } catch (err) {
    if (err instanceof Refusal) return errorResponse(err.status, err.code, err.message);
    const code = errorCode(err);
    if (isClockSkewError(new Error(`${code} ${String((err as { message?: unknown } | null)?.message ?? "")}`))) {
      return errorResponse(503, "server", UNREACHABLE);
    }
    if (code === "PGRST301") return errorResponse(401, "unauthenticated", SIGNED_OUT);
    console.error(`[copilot] ${route} : ${code}`);
    return errorResponse(500, "server", "Kairo n'a pas pu répondre. Réessaie dans un instant.");
  }
}

/* ------------------------------------------------------------------ */
/* Identité (spec § 12.1)                                              */
/* ------------------------------------------------------------------ */

/** Le client Supabase d'un jeton (ou anonyme) ; sans configuration, le copilote ne peut rien. */
function clientFor(token: string | null): SupabaseClient {
  return deps.client(token) ?? refuse(503, "server", "Kairo n'est pas configuré pour le copilote.");
}

/** Même porte que le site (`access.ts`) : inscriptions fermées, seule l'adresse du propriétaire entre. */
function mayUseCopilot(email: string | null): boolean {
  return signupOpen() || !ownerEmail() || mayEnter(email);
}

/**
 * Supabase Auth injoignable (réseau, 5xx) : ni « jeton invalide » ni « code faux » — l'extension
 * garde sa session et réessaie. Même distinction que le middleware du site.
 */
function unlessUnreachable(error: unknown): void {
  if (error && isTransientAuthError(error)) refuse(503, "server", UNREACHABLE);
}

/**
 * Le client qui parle au nom du porteur du jeton, une fois le jeton vérifié. Presque aucune
 * route n'a besoin de l'identifiant du compte : la base le pose elle-même (`auth.uid()`), la
 * RLS filtre.
 */
async function sessionOf(request: Request, opts: AccountOptions = {}): Promise<SupabaseClient> {
  return (await accountOf(request, opts)).sb;
}

interface AccountOptions {
  /** Route ouverte sans abonnement : fermer une session d'extension se fait toujours. */
  withoutSubscription?: boolean;
}

/**
 * La session et son compte. L'identifiant ne sert qu'à nommer le dossier du compte dans le
 * stockage (`<compte>/…`) : ce sont les politiques du stockage qui décident, pas ce chemin.
 */
async function accountOf(request: Request, { withoutSubscription = false }: AccountOptions = {}): Promise<{ sb: SupabaseClient; userId: string }> {
  const token = /^Bearer\s+(\S+)$/i.exec(request.headers.get("authorization") ?? "")?.[1] ?? null;
  if (!token) refuse(401, "unauthenticated", SIGNED_OUT);
  const sb = clientFor(token);
  // `getClaims` : signature et expiration vérifiées (localement si la clé est asymétrique,
  // sinon auprès de Supabase) — tolérant au décalage d'horloge, comme le middleware du site.
  const { data, error } = await sb.auth.getClaims(token).catch((err: unknown) => ({ data: null, error: err ?? new Error("auth") }));
  unlessUnreachable(error);
  const claims = (data?.claims ?? {}) as { sub?: unknown; email?: unknown };
  if (error || typeof claims.sub !== "string" || claims.sub === "") refuse(401, "unauthenticated", SIGNED_OUT);
  if (!mayUseCopilot(typeof claims.email === "string" ? claims.email : null)) refuse(401, "unauthenticated", SIGNED_OUT);
  // Les deux questions à la base partent ensemble (chantier perf-donnees, 27/11) : en série, chaque
  // appel de Réglages au copilote payait un aller-retour de plus. L'ordre des refus ne change pas.
  const [revoked, access] = await Promise.all([
    sb.rpc("copilot_session_revoked"),
    withoutSubscription ? null : sb.rpc("kairo_has_access"),
  ]);
  // Une extension déconnectée depuis l'app : sa session est fermée, mais un jeton d'accès déjà
  // émis vit jusqu'à une heure. C'est la base qui dit (d'après le jeton présenté lui-même) s'il
  // est celui d'un appairage révoqué. Base d'avant la migration 087 : rien n'a pu l'être.
  if (revoked.error && !isMissingFunction(revoked.error)) throw revoked.error;
  if (revoked.data === true) refuse(401, "unauthenticated", EXTENSION_REVOKED);
  // Paywall (lib/paywall.ts) : sans abonnement en cours, le copilote est fermé comme le reste —
  // la base le refuserait de toute façon (RLS, migration 140) ; ici, la personne lit pourquoi.
  // Réponse illisible (base d'avant la 140, panne) : rien n'est fermé ici, la RLS décide.
  if (access && !accessFrom(access)) {
    refuse(402, "subscription_required", COPILOT_SUBSCRIPTION_REQUIRED);
  }
  return { sb, userId: claims.sub as string };
}

/** PostgREST ne connaît pas cette fonction (migration pas encore appliquée). */
function isMissingFunction(error: unknown): boolean {
  return ["PGRST202", "42883"].includes(errorCode(error));
}

/* ------------------------------------------------------------------ */
/* Requêtes et lignes                                                  */
/* ------------------------------------------------------------------ */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Corps d'une requête ordinaire (un relevé a sa propre limite). */
const MAX_BODY_BYTES = 65_536;

const byteLength = (text: string): number => new TextEncoder().encode(text).length;

/** Corps JSON de la requête : un objet, ou rien (`{}`). */
async function bodyOf(request: Request, maxBytes = MAX_BODY_BYTES, tooBig = "Requête trop volumineuse."): Promise<Record<string, unknown>> {
  const text = await request.text().catch(() => "");
  if (byteLength(text) > maxBytes) refuse(413, "invalid", tooBig);
  let body: unknown;
  try {
    body = text.trim() === "" ? {} : JSON.parse(text);
  } catch {
    refuse(400, "invalid", "Requête illisible.");
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) refuse(400, "invalid", "Requête illisible.");
  return body as Record<string, unknown>;
}

/** Résultat d'une requête à la base : ses lignes, ou l'erreur levée telle quelle (voir `respond`). */
async function rows<T>(query: PromiseLike<{ data: unknown; error: unknown }>): Promise<T[]> {
  const { data, error } = await query;
  if (error) throw error;
  return (data ?? []) as T[];
}

const pgCode = (err: unknown): string => String((err as { code?: unknown } | null)?.code ?? "");

/** Colonnes d'un remplissage lues par les routes : jamais `survey` (lourd, inutile au panneau). */
const RUN_COLUMNS =
  "id,application_id,batch_id,position,state,blocked_reason,provider,form_url,step_index,step_count,counts,submit_clicked_at,created_at";

interface RunRow {
  id: string;
  application_id: string;
  batch_id: string | null;
  position: number;
  state: RunState;
  blocked_reason: BlockedReason | null;
  provider: Provider | null;
  form_url: string | null;
  step_index: number;
  step_count: number | null;
  counts: RunCounts | null;
  submit_clicked_at: string | null;
  created_at: string;
}

/** D'une candidature, ce qu'un résumé de remplissage en montre : le poste, tel que le dossier le dit. */
interface JobRow {
  id: string;
  opportunity_id: string;
  job: Record<string, unknown> | null;
}

interface OfferRow {
  id: string;
  source: string | null;
  url: string | null;
  title: string | null;
  company: string | null;
  location: string | null;
  /** La ligne gardée de son groupe de doublons (091) : la même annonce, tenue d'une page carrière. */
  duplicate_of?: string | null;
}

const JOB_COLUMNS = "id,opportunity_id,job:dossier->job";

const text = (v: unknown): string | null => (typeof v === "string" && v.trim() !== "" ? v : null);
const webUrl = (v: unknown): string | null => (typeof v === "string" && /^https?:\/\//i.test(v) ? v : null);
/** L'adresse de l'offre quand Greenhouse la sert lui-même (board US ou EU) : le formulaire y est. */
const onGreenhouse = (v: unknown): string | null => (typeof v === "string" && /^https:\/\/[a-z0-9.-]*\.greenhouse\.io\//i.test(v) ? v : null);

/**
 * Résumés de remplissages. Le poste et l'adresse du formulaire viennent du dossier ; l'offre
 * (vue `my_opportunity` : ce que CE compte lit) ne sert que là où le dossier ne dit pas tout.
 */
/**
 * Le formulaire de l'annonce d'un remplissage : sur l'hôte de l'offre quand c'est bien la même
 * annonce (une plateforme a plusieurs hôtes : Lever Europe), sinon sur l'hôte par défaut.
 */
function formOf(ref: string | null, offerUrl: string | null | undefined): string | null {
  const fromOffer = postingOf(offerUrl ?? "");
  return fromOffer && fromOffer.ref === ref ? fromOffer.formUrl : formUrlOfRef(ref);
}

async function summariesOf(sb: SupabaseClient, runs: RunRow[], known?: JobRow[]): Promise<RunSummary[]> {
  if (runs.length === 0) return [];
  const apps = known ?? (await rows<JobRow>(sb.from("application").select(JOB_COLUMNS).in("id", [...new Set(runs.map((r) => r.application_id))])));
  const formUrl = (a: JobRow) => formUrlOf(a.job);
  const partial = apps.filter((a) => !formUrl(a) || !runJobRef(a.job, null) || !text(a.job?.title) || !text(a.job?.company) || !text(a.job?.location));
  const offers = partial.length
    ? await rows<OfferRow>(sb.from(OPPORTUNITY_VIEW).select("id,source,url,title,company,location,duplicate_of").in("id", [...new Set(partial.map((a) => a.opportunity_id))]))
    : [];
  const official = await officialTargets(sb, apps, offers);
  return runs.map((run) => {
    const app = apps.find((a) => a.id === run.application_id);
    const seen = offers.find((o) => o.id === app?.opportunity_id);
    // Offre vue sur un agrégateur : c'est son formulaire officiel qu'on ouvre et auquel le
    // remplissage se rattache (la personne l'a donné, ou le catalogue tient la même annonce).
    // Le poste montré, lui, reste celui qu'elle suit.
    const target = app ? official.get(app.id) : undefined;
    const offer = seen && target ? { ...seen, source: target.source, url: target.url } : seen;
    // Ce qu'elle a DONNÉ passe devant tout, même devant l'adresse qu'un premier remplissage a
    // laissée au dossier : c'est sa correction.
    const given = target?.via === "chosen" ? { source: null, url: target.url } : null;
    const jobRef = given ? runJobRef(null, given) : runJobRef(app?.job, offer);
    return {
      id: run.id,
      applicationId: run.application_id,
      batchId: run.batch_id,
      position: run.position,
      state: run.state,
      blockedReason: run.blocked_reason,
      provider: run.provider,
      openUrl: given
        ? (onGreenhouse(given.url) ?? formOf(jobRef, given.url) ?? given.url)
        : ((app ? formUrl(app) : null) ?? onGreenhouse(offer?.url) ?? formOf(jobRef, offer?.url) ?? webUrl(offer?.url)),
      formUrl: run.form_url,
      jobRef,
      stepIndex: run.step_index,
      stepCount: run.step_count,
      counts: run.counts,
      job: {
        title: text(app?.job?.title) ?? text(offer?.title),
        company: text(app?.job?.company) ?? text(offer?.company),
        location: text(app?.job?.location) ?? text(offer?.location),
      },
      createdAt: run.created_at,
    };
  });
}

const RUN_MISSING = "Remplissage introuvable.";

/** Le remplissage, s'il est au compte de la session (RLS) ; sinon il n'existe pas : 404. */
async function runOf(sb: SupabaseClient, id: string): Promise<RunRow> {
  if (!UUID.test(id)) refuse(404, "not_found", RUN_MISSING);
  const [run] = await rows<RunRow>(sb.from("copilot_run").select(RUN_COLUMNS).eq("id", id));
  if (!run) refuse(404, "not_found", RUN_MISSING);
  return run;
}

/**
 * Colonnes d'une candidature lues par le copilote, NOMMÉES : `dossier_previous` (copie d'avant
 * une re-préparation) ne quitte jamais la base.
 */
const APPLICATION_COLUMNS = "id,opportunity_id,apply_status,approved_at,dossier,updated_at";

interface ApplicationRow {
  id: string;
  opportunity_id: string;
  apply_status: string | null;
  approved_at: string | null;
  dossier: unknown;
  /** Change à chaque écriture de la candidature : c'est la « version » du dossier. */
  updated_at: string;
}

async function applicationOf(sb: SupabaseClient, id: string): Promise<ApplicationRow> {
  const [app] = await rows<ApplicationRow>(sb.from("application").select(APPLICATION_COLUMNS).eq("id", id));
  if (!app) refuse(404, "not_found", RUN_MISSING);
  return app;
}

/** Le résumé d'un remplissage dont on tient déjà la candidature — compteurs lus dans le dossier quand il existe. */
async function summaryOf(sb: SupabaseClient, run: RunRow, app: ApplicationRow, dossier: Dossier | null): Promise<RunSummary> {
  const job = (app.dossier && typeof app.dossier === "object" ? (app.dossier as { job?: unknown }).job : null) ?? null;
  const [summary] = await summariesOf(
    sb,
    [dossier ? { ...run, counts: runCounts(panelFields(dossier)) } : run],
    [{ id: app.id, opportunity_id: app.opportunity_id, job: job as JobRow["job"] }],
  );
  return summary;
}

const RUN_OVER = "Ce remplissage est terminé.";

/** Un remplissage envoyé ou abandonné ne se modifie plus (la garde de la base le refuse aussi). */
function mustBeLive(run: RunRow): void {
  if (TERMINAL_STATES.includes(run.state)) refuse(409, "run_not_live", RUN_OVER);
}

/** Ce qu'une route change dans le dossier : le dossier lui-même, et les colonnes qui en découlent. */
interface DossierChange {
  dossier: Dossier;
  columns?: { apply_status?: string | null; approved_at?: string | null };
}

/**
 * Lit, modifie, réécrit le dossier d'une candidature — l'écriture ne passe que si personne n'a
 * écrit entre-temps (garde sur `updated_at` : le worker du cerveau et la fiche de l'app écrivent
 * le même dossier). Devancée : UNE reprise sur le dossier frais, puis 503. `change` rend null
 * quand il n'y a rien à écrire. Rend la candidature et le dossier tels qu'ils sont après coup.
 */
async function changeDossier(
  sb: SupabaseClient,
  applicationId: string,
  change: (dossier: Dossier, app: ApplicationRow) => DossierChange | null | Promise<DossierChange | null>,
): Promise<{ app: ApplicationRow; dossier: Dossier | null }> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const app = await applicationOf(sb, applicationId);
    const dossier = toDossier(app.dossier);
    const next = dossier ? await change(dossier, app) : null;
    if (!dossier || !next) return { app, dossier };
    const [saved] = await rows<{ updated_at: string }>(
      sb
        .from("application")
        .update({ dossier: fromDossier(next.dossier), ...next.columns })
        .eq("id", app.id)
        .eq("updated_at", app.updated_at)
        .select("updated_at"),
    );
    if (saved) return { app: { ...app, ...next.columns, updated_at: saved.updated_at }, dossier: next.dossier };
  }
  refuse(503, "server", "Le dossier a changé pendant l'écriture. Réessaie.");
}

/** Met à jour le remplissage ; la garde de la base peut encore le dire terminé (course avec un abandon). */
async function updateRun(sb: SupabaseClient, run: RunRow, update: Record<string, unknown>): Promise<RunRow> {
  const { data, error } = await sb.from("copilot_run").update(update).eq("id", run.id).select(RUN_COLUMNS);
  if (error) {
    if (pgCode(error) === "P0001") refuse(409, "run_not_live", RUN_OVER);
    throw error;
  }
  const [updated] = (data ?? []) as unknown as RunRow[];
  if (!updated) refuse(404, "not_found", RUN_MISSING);
  return updated;
}

/**
 * Où en est le cerveau pour ce remplissage : ses tâches encore ouvertes le disent ; quand il
 * n'y en a plus, la dernière dit ce qu'il reste à savoir (`brainNotice`) — un code, jamais
 * son message ni une réponse.
 */
async function brainOf(sb: SupabaseClient, runId: string): Promise<Pick<RunView, "brain" | "notice" | "brainOnMac">> {
  const tasks = await rows<{ status: string; backend: string | null; created_at: string; started_at: string | null; message: string | null; result: unknown }>(
    sb.from("copilot_task").select("status,backend,created_at,started_at,message,result").eq("run_id", runId).order("created_at", { ascending: false }).limit(10),
  );
  const open = tasks.filter((t) => ["queued", "running", "waiting"].includes(t.status));
  const brain = brainStatus(
    open.map((t) => ({ status: t.status, createdAt: t.created_at, startedAt: t.started_at })),
    deps.now().getTime(),
  );
  const notice = open.length === 0 ? brainNotice(tasks[0] ?? null) : null;
  return {
    brain,
    ...(notice ? { notice } : {}),
    // Dès la mise en file : « ton remplissage attend ton Mac ». Plus dès qu'il a pris la tâche.
    ...(open.some((t) => t.backend === "claude-cli" && t.status === "queued" && t.started_at === null) ? { brainOnMac: true } : {}),
  };
}

/* ------------------------------------------------------------------ */
/* Routes                                                              */
/* ------------------------------------------------------------------ */

/** `GET /config`. */
export function getConfig(request: Request): Promise<Response> {
  return respond("GET config", async () => {
    await sessionOf(request);
    return json(COPILOT_CONFIG);
  });
}

/**
 * Un remplissage créé puis jamais ouvert — aucune extension ne l'a touché (pas de signe de vie)
 * — ne reste pas « vivant » indéfiniment : passé ce délai il est abandonné. Sans cela, un clic
 * fait sans extension laissait un lot orphelin (test réel du 13/10), repris des jours plus tard.
 */
const ORPHAN_AFTER_MS = 30 * 60_000;

/* ------------------------------------------------------------------ */
/* Documents du compte (CV, relevé de notes)                           */
/* ------------------------------------------------------------------ */

/** Les noms du dossier du compte dans le stockage ; stockage injoignable : « pas maintenant ». */
async function storedNames(sb: SupabaseClient, userId: string): Promise<string[]> {
  const { data, error } = await sb.storage.from(DOCUMENT_BUCKET).list(userId, { limit: 20 });
  if (error) refuse(503, "server", UNREACHABLE);
  return (data ?? []).map((file) => file.name);
}

/** Ce que le compte a déposé : le panneau de l'extension le dit avant de remplir. */
export function listDocuments(request: Request): Promise<Response> {
  return respond("GET /documents", async () => {
    const { sb, userId } = await accountOf(request);
    return json({ documents: documentsIn(await storedNames(sb, userId)) });
  });
}

/**
 * Un lien court vers le document du compte : l'extension le lit, le pose dans le champ de la
 * page et ne le garde pas. Le fichier ne passe pas par Kairo, et rien n'en est écrit au journal.
 */
export function getDocument(request: Request, kind: string): Promise<Response> {
  return respond("GET /documents/:kind", async () => {
    const { sb, userId } = await accountOf(request);
    const known = documentKind(kind) ?? refuse(404, "not_found", "Ce document n'existe pas.");
    // Le CV adapté à l'offre de CE remplissage (Mon CV, 179) passe devant le CV du compte.
    const run = new URL(request.url).searchParams.get("run");
    if (known === "cv" && run) {
      const adapted = await adaptedCvLink(sb, userId, run);
      if (adapted) return json({ url: adapted, adapted: true });
    }
    const spec = DOCUMENTS[known];
    if (!documentsIn(await storedNames(sb, userId))[known]) refuse(404, "not_found", spec.missing);
    const { data, error } = await sb.storage.from(DOCUMENT_BUCKET).createSignedUrl(documentPath(userId, known), DOCUMENT_LINK_SECONDS);
    if (error || !data?.signedUrl) refuse(503, "server", UNREACHABLE);
    return json({ url: data.signedUrl });
  });
}

/**
 * Le lien court vers le PDF adapté à l'offre d'un remplissage du compte (« Mon CV » adapté,
 * migration 179), s'il a été composé ; null sinon — le CV du compte sert alors, comme avant.
 * Tout passe par la session du compte : jamais le remplissage, l'Adaptation ni le PDF d'un autre.
 */
async function adaptedCvLink(sb: SupabaseClient, userId: string, runId: string): Promise<string | null> {
  if (!UUID.test(runId)) return null;
  try {
    const runs = await rows<{ application_id: string }>(sb.from("copilot_run").select("application_id").eq("id", runId).limit(1));
    if (!runs[0]) return null;
    const apps = await rows<{ opportunity_id: string }>(sb.from("application").select("opportunity_id").eq("id", runs[0].application_id).limit(1));
    if (!apps[0]) return null;
    const adaptations = await rows<{ id: string; pdf_at: string | null }>(sb.from("cv_adaptation").select("id,pdf_at").eq("opportunity_id", apps[0].opportunity_id).limit(1));
    const adaptation = adaptations[0];
    if (!adaptation?.pdf_at) return null;
    const { data, error } = await sb.storage.from(ADAPTED_BUCKET).createSignedUrl(adaptedPath(userId, adaptation.id), DOCUMENT_LINK_SECONDS);
    return error || !data?.signedUrl ? null : data.signedUrl;
  } catch {
    // Table absente (179 pas encore appliquée), réseau : le CV du compte, comme avant.
    return null;
  }
}

/**
 * Abandonne les remplissages orphelins du compte (RLS : jamais ceux d'un autre). Une file en
 * cours n'en a pas : dès qu'un remplissage de son lot a été ouvert, les suivants attendent leur
 * tour aussi longtemps qu'il faut. Au mieux : un échec ici ne bloque ni une ouverture ni une liste.
 */
async function expireOrphans(sb: SupabaseClient): Promise<void> {
  try {
    const before = new Date(deps.now().getTime() - ORPHAN_AFTER_MS).toISOString();
    const untouched = (q: ReturnType<SupabaseClient["from"]>) => q.select("id,batch_id").eq("state", "queued").is("heartbeat_at", null);
    const stale = await rows<{ id: string; batch_id: string | null }>(untouched(sb.from("copilot_run")).lt("created_at", before));
    if (stale.length === 0) return;
    const batches = [...new Set(stale.map((r) => r.batch_id).filter((b): b is string => b !== null))];
    // Un lot « entamé » : au moins un de ses remplissages n'est plus dans l'état de sa création.
    const lot = batches.length ? await rows<{ batch_id: string; state: RunState; heartbeat_at: string | null }>(sb.from("copilot_run").select("batch_id,state,heartbeat_at").in("batch_id", batches)) : [];
    const started = new Set(lot.filter((r) => r.state !== "queued" || r.heartbeat_at !== null).map((r) => r.batch_id));
    const orphans = stale.filter((r) => r.batch_id === null || !started.has(r.batch_id)).map((r) => r.id);
    if (orphans.length) await sb.from("copilot_run").update({ state: "abandoned", blocked_reason: null }).in("id", orphans).eq("state", "queued").is("heartbeat_at", null);
  } catch {
    // Volontairement muet : le ménage se refera au prochain appel.
  }
}

/** Lecture par paquets : une liste d'identifiants trop longue ne tient pas dans une adresse. */
async function byIds<T>(ids: string[], read: (chunk: string[]) => PromiseLike<{ data: unknown; error: unknown }>): Promise<T[] | null> {
  const out: T[] = [];
  for (let i = 0; i < ids.length; i += 100) {
    const res = await read(ids.slice(i, i + 100));
    if (res.error) return null;
    out.push(...((res.data ?? []) as T[]));
  }
  return out;
}

/**
 * Le plafond de candidatures d'un employeur (« maximum of N applications », lu dans l'annonce
 * avec sa citation — `opportunity.apply_limit`, migration 111). Ce que la file dit avant de
 * partir, le serveur le tient, par la MÊME règle (`lib/employer-limit.ts`) : le plafond vaut pour
 * toutes les offres suivies de l'employeur, et comptent les candidatures parties, plus celles
 * dont un remplissage est déjà ouvert — sans quoi il suffirait d'ouvrir les fiches une à une.
 * Colonne absente ou illisible : aucun plafond connu, rien n'est refusé.
 */
async function refuseOverEmployerLimit(sb: SupabaseClient, apps: JobRow[]): Promise<void> {
  const mine = await rows<{ id: string; opportunity_id: string; current_step: string | null; apply_status: string | null }>(
    sb.from("application").select("id,opportunity_id,current_step,apply_status").limit(5000),
  );
  type Offer = { id: string; company: string | null; apply_limit: number | null; apply_limit_quote: string | null };
  const offers = await byIds<Offer>([...new Set(mine.map((a) => a.opportunity_id))], (chunk) =>
    sb.from("opportunity").select("id,company,apply_limit,apply_limit_quote").in("id", chunk),
  );
  if (!offers) return;
  const offerOf = new Map(offers.map((o) => [o.id, o]));
  const sent = (a: (typeof mine)[number]): boolean => isSentStep(a.current_step) || a.apply_status === "submitted";
  const caps = employerCaps(
    mine.map((a) => {
      const o = offerOf.get(a.opportunity_id);
      return { company: o?.company, applyLimit: typeof o?.apply_limit === "number" && text(o.apply_limit_quote) ? { max: o.apply_limit, quote: o.apply_limit_quote! } : null, sent: sent(a) };
    }),
  );
  if (caps.size === 0) return;
  const employerOf = (applicationId: string): string => employerKey(offerOf.get(mine.find((a) => a.id === applicationId)?.opportunity_id ?? "")?.company);
  const inBatch = new Set(apps.map((a) => a.id));
  // Remplissages déjà ouverts pour d'AUTRES candidatures (pas encore parties) : ils occupent une place.
  const live = await rows<{ application_id: string }>(sb.from("copilot_run").select("application_id").not("state", "in", "(submitted,abandoned)"));
  const gone = new Set(mine.filter(sent).map((a) => a.id));
  const open = [...new Set(live.map((r) => r.application_id))].filter((id) => !inBatch.has(id) && !gone.has(id));
  for (const [key, cap] of caps) {
    const wanted = apps.filter((a) => employerOf(a.id) === key).length;
    if (wanted === 0) continue;
    const running = open.filter((id) => employerOf(id) === key).length;
    if (cap.sent + running + wanted <= cap.max) continue;
    const s = (n: number): string => (n > 1 ? "s" : "");
    const head = `${cap.company} accepte ${cap.max} candidature${s(cap.max)} au plus (son annonce : « ${cap.quote} »)`;
    const already = [cap.sent > 0 ? `tu en as déjà envoyé ${cap.sent}` : "", running > 0 ? `${running} ${running > 1 ? "sont" : "est"} en cours dans le copilote` : ""].filter(Boolean).join(" et ");
    if (wanted === 1) {
      refuse(409, "employer_limit", `${head}, et ${already}. Cette candidature n'a pas été ouverte${running > 0 ? " : ferme d'abord un remplissage en cours" : ""}.`);
    }
    const left = Math.max(0, cap.max - cap.sent - running);
    refuse(409, "employer_limit", `${head}${already ? `, et ${already}` : ""} : ce lot en compte ${wanted}. Gardes-en ${left === 0 ? "aucune" : left}, puis relance.`);
  }
}

const RETIRED_RUN = "Offre retirée : l'annonce n'est plus en ligne. Rien n'est rempli.";

/** Le remplissage est arrêté sur « annonce fermée » (par Kairo ou par la page). */
const isRetiredRun = (run: RunRow): boolean => run.state === "blocked" && run.blocked_reason === "posting_closed";

/** L'annonce de cette offre est retirée pour Kairo (passe de nuit, 125) ; sans la 125 : non. */
async function retiredOffer(sb: SupabaseClient, opportunityId: string): Promise<boolean> {
  return Boolean((await readOfferExpiries(sb, [opportunityId]))[opportunityId]);
}

async function retiredOfRun(sb: SupabaseClient, run: RunRow): Promise<boolean> {
  const [app] = await rows<{ opportunity_id: string }>(sb.from("application").select("opportunity_id").eq("id", run.application_id));
  return app ? retiredOffer(sb, app.opportunity_id) : false;
}

/**
 * Test réel du 17/10 (#32, #38). Une offre dont l'annonce est retirée (passe de nuit,
 * migration 125) n'est jamais préparée : le panneau chargeait à vide. Une entreprise où la
 * personne est déjà en process (126 : saisie à la main, alias explicites du Réseau) ne reçoit
 * pas de nouvelle candidature sans sa confirmation explicite (`confirm_in_process: true`).
 * Colonnes ou fonction absentes : rien n'est connu, rien n'est refusé.
 */
async function refuseRetiredOrInProcess(sb: SupabaseClient, apps: JobRow[], confirmed: boolean): Promise<void> {
  const offerIds = [...new Set(apps.map((a) => a.opportunity_id))];
  const [expiries, offers] = await Promise.all([
    readOfferExpiries(sb, offerIds),
    rows<{ id: string; company: string | null }>(sb.from(OPPORTUNITY_VIEW).select("id,company").in("id", offerIds)),
  ]);
  const companyOf = (app: JobRow): string => text(offers.find((o) => o.id === app.opportunity_id)?.company) ?? text(app.job?.company) ?? "Cette offre";
  for (const app of apps) {
    const expiry = expiries[app.opportunity_id];
    if (expiry) refuse(409, "offer_expired", expiredRefusal(companyOf(app), expiry));
  }
  if (confirmed) return;
  const processes = await readCompanyProcesses(sb);
  for (const app of apps) {
    const process = processOf(companyOf(app), processes);
    if (process) refuse(409, "company_in_process", inProcessRefusal(process));
  }
}

/**
 * Historique par entreprise (150-151) : une candidature dans une entreprise dont le délai de
 * recandidature n'est pas écoulé — celui que la personne a noté, sinon celui d'une annonce, cité
 * — ou qui limite les candidatures par saison alors qu'une est déjà partie —, ou au MÊME poste
 * qu'une candidature déjà partie (même intitulé comparable, 21/10), ne se prépare pas
 * sans sa confirmation explicite (`confirm_reapply: true`). La MÊME règle que la fiche et la file
 * (`lib/company-history.ts`). Jamais un blocage : une question. Illisible : rien n'est demandé.
 */
async function refuseTooEarly(sb: SupabaseClient, apps: JobRow[], confirmed: boolean): Promise<void> {
  if (confirmed) return;
  type AppRow = { id: string; opportunity_id: string; status: string; apply_status: string | null; applied_at: string | null; submitted_at: string | null; last_contact_at: string | null; updated_at: string | null; notes: string | null };
  type EventRow = { id: string; application_id: string; step: string; occurred_at: string; note: string | null; created_at: string };
  let mine: AppRow[];
  let events: EventRow[];
  try {
    // Toutes, page par page : PostgREST plafonne une réponse à 1 000 lignes, et un refus manqué est une question manquée.
    [mine, events] = await Promise.all([
      fetchAllRows<AppRow>((from, to) => sb.from("application").select("id,opportunity_id,status,apply_status,applied_at,submitted_at,last_contact_at,updated_at,notes", { count: "exact" }).order("id").range(from, to)),
      fetchAllRows<EventRow>((from, to) => sb.from("application_event").select("id,application_id,step,occurred_at,note,created_at", { count: "exact" }).order("id").range(from, to)),
    ]);
  } catch {
    return;
  }
  const offerIds = [...new Set([...mine.map((a) => a.opportunity_id), ...apps.map((a) => a.opportunity_id)])];
  const [offers, rules, aliasGroups, reapplies] = await Promise.all([
    byIds<{ id: string; company: string | null; title: string | null; kind: string | null }>(offerIds, (chunk) => sb.from(OPPORTUNITY_VIEW).select("id,company,title,kind").in("id", chunk)),
    readPostingRules(sb, offerIds),
    readAliasGroups(sb),
    readCompanyReapplies(sb),
  ]);
  if (!offers) return;
  const offerOf = new Map(offers.map((o) => [o.id, o]));
  const eventsOf = new Map<string, ApplicationEvent[]>();
  for (const e of events) {
    const list = eventsOf.get(e.application_id) ?? [];
    list.push({ id: e.id, applicationId: e.application_id, step: e.step, occurredAt: e.occurred_at, dueAt: null, note: e.note, link: null, source: "manual", createdAt: e.created_at });
    eventsOf.set(e.application_id, list);
  }
  const entries: HistoryEntry[] = mine.flatMap((a) => {
    const offer = offerOf.get(a.opportunity_id);
    if (!text(offer?.company)) return [];
    const application: Application = {
      id: a.id, opportunityId: a.opportunity_id, status: a.status as ApplicationStatus, appliedAt: a.applied_at, lastContactAt: a.last_contact_at,
      nextAction: null, nextActionDate: null, notes: a.notes, applyStatus: (a.apply_status as ApplyStatus | null) ?? null, dossier: null, dossierHash: null,
      approvedAt: null, submittedAt: a.submitted_at, applyError: null, captures: [], currentStep: null, nextDueAt: null, updatedAt: a.updated_at,
    };
    return [{ opportunityId: a.opportunity_id, company: offer!.company!, title: offer!.title ?? "", application, events: eventsOf.get(a.id) ?? [] }];
  });
  const index = buildHistoryIndex({ entries, aliasGroups, reapplies, postingRules: rules });
  const today = parisDay(deps.now().toISOString());
  for (const app of apps) {
    const offer = offerOf.get(app.opportunity_id);
    const company = text(offer?.company) ?? text(app.job?.company);
    const title = text(offer?.title) ?? text(app.job?.title);
    const post = title ? { title, kind: (offer?.kind ?? null) as Kind | null } : null;
    const standing = standingOf(company, app.opportunity_id, index, rules[app.opportunity_id], post);
    const refusal = standing ? reapplyRefusal(standing, today) : null;
    if (refusal) refuse(409, "reapply_too_early", refusal);
  }
}

/**
 * `POST /batches {application_ids, label?, confirm_in_process?, confirm_reapply?}` : un lot et un remplissage par candidature, dans
 * l'ordre donné. Une candidature dont le remplissage vit encore (onglet fermé, page rechargée
 * ailleurs, bloqué…) ne bloque rien : ce remplissage est REPRIS — seul, il est rendu tel quel
 * (`resumed`) ; parmi d'autres, il rejoint le nouveau lot. Tout ou rien pour ce qui naît : le
 * lot est retiré si la base refuse (candidature d'un autre compte).
 */
export function postBatch(request: Request): Promise<Response> {
  return respond("POST batches", async () => {
    const sb = await sessionOf(request);
    // Cadence par compte (règle `copilot_batch` en base, 089) : la route est ouverte à tout compte.
    if (!(await rateLimit(sb, "copilot_batch")).allowed) refuse(429, "quota_exceeded", "Trop d'ouvertures en peu de temps. Réessaie dans quelques minutes.");
    const body = await bodyOf(request);
    const ids = body.application_ids;
    if (!Array.isArray(ids) || ids.length < 1 || ids.length > MAX_BATCH) {
      refuse(400, "invalid", `Un lot compte entre 1 et ${MAX_BATCH} candidatures.`);
    }
    if (!ids.every((id): id is string => typeof id === "string" && UUID.test(id)) || new Set(ids).size !== ids.length) {
      refuse(400, "invalid", "Chaque candidature du lot se désigne une fois, par son identifiant.");
    }
    const label = body.label ?? null;
    if (label !== null && (typeof label !== "string" || label.length > 80)) {
      refuse(400, "invalid", "Le nom du lot fait 80 caractères au plus.");
    }
    // Sous la RLS du compte : la candidature d'un autre n'est pas dans la réponse.
    const apps = await rows<JobRow>(sb.from("application").select(JOB_COLUMNS).in("id", ids));
    if (apps.length !== ids.length) refuse(404, "not_found", "Candidature introuvable.");
    // Un remplissage jamais ouvert depuis longtemps n'est pas « vivant » : il ne se reprend pas,
    // et n'occupe pas une place sous le plafond d'un employeur.
    await expireOrphans(sb);
    await refuseRetiredOrInProcess(sb, apps, body.confirm_in_process === true);
    await refuseTooEarly(sb, apps, body.confirm_reapply === true);
    await refuseOverEmployerLimit(sb, apps);

    // Les remplissages encore vivants de ces candidatures. Sous la RLS du compte : jamais celui d'un autre.
    const living = () => rows<RunRow>(sb.from("copilot_run").select(RUN_COLUMNS).in("application_id", ids).not("state", "in", "(submitted,abandoned)"));
    const resume = async (run: RunRow) => json({ batchId: run.batch_id, runs: await summariesOf(sb, [run], apps), resumed: true });
    let alive = await living();
    if (ids.length === 1 && alive[0]) return resume(alive[0]);

    const [batch] = await rows<{ id: string }>(sb.from("copilot_batch").insert({ label }).select("id"));
    const taken = new Set(alive.map((r) => r.application_id));
    const fresh = ids.map((application_id, position) => ({ batch_id: batch.id, application_id, position })).filter((r) => !taken.has(r.application_id));
    let born: RunRow[] = [];
    if (fresh.length > 0) {
      const created = await sb.from("copilot_run").insert(fresh).select(RUN_COLUMNS);
      if (created.error) {
        await sb.from("copilot_batch").delete().eq("id", batch.id);
        // 23505 : index « un seul remplissage vivant par candidature » — un autre onglet vient
        // d'en ouvrir un entre la lecture et l'écriture. 42501 : garde de la 080.
        if (pgCode(created.error) === "23505") {
          alive = await living();
          if (ids.length === 1 && alive[0]) return resume(alive[0]);
          refuse(409, "already_running", "Un remplissage vient d'être ouvert ailleurs pour l'une de ces candidatures. Réessaie.");
        }
        if (pgCode(created.error) === "42501") refuse(404, "not_found", "Candidature introuvable.");
        throw created.error;
      }
      born = (created.data ?? []) as unknown as RunRow[];
    }
    // Les vivants rejoignent le lot, à la place que la demande leur donne : l'extension ouvre
    // (ou ramène devant) chaque remplissage du lot, sans rien recréer pour eux.
    const adopted: RunRow[] = [];
    for (const run of alive) {
      const [moved] = await rows<RunRow>(
        sb.from("copilot_run").update({ batch_id: batch.id, position: ids.indexOf(run.application_id) }).eq("id", run.id).select(RUN_COLUMNS),
      );
      if (moved) adopted.push(moved);
    }
    const runs = [...born, ...adopted].sort((a, b) => a.position - b.position);
    // Première ouverture du copilote par le propriétaire : ses règles de cases de consentement
    // sont posées (sous son jeton), et la fiche le lui dit (spec § 7.5).
    const rulesSeeded = await seedOwnerRules(sb);
    return json({ batchId: batch.id, runs: await summariesOf(sb, runs, apps), ...(rulesSeeded ? { rulesSeeded: true } : {}) }, 201);
  });
}

/* ------------------------------------------------------------------ */
/* Cases de consentement : les règles de la personne (spec § 7.5, 083) */
/* Une case n'est jamais cochée d'office : seulement selon le choix    */
/* qu'elle a enregistré pour son type. Pas de ligne = « me demander ». */
/* ------------------------------------------------------------------ */

const RULES_UNAVAILABLE = "Les règles de cases de consentement ne sont pas encore disponibles sur ce serveur.";
/** PostgREST ne connaît pas cette table (migration pas encore appliquée). */
const isMissingTable = (error: unknown): boolean => ["PGRST205", "42P01"].includes(errorCode(error));

/**
 * Les dix règles du propriétaire, écrites UNE fois sous son jeton (« cocher pour moi », sa
 * décision du 07/10). Rend vrai quand elles viennent de l'être : à lui montrer. Tout autre
 * compte, ou déjà une ligne : rien. Base sans la 083 : rien non plus — et donc aucune règle.
 */
async function seedOwnerRules(sb: SupabaseClient): Promise<boolean> {
  const { data, error } = await sb.rpc("attestation_owner_defaults");
  if (error && !isMissingFunction(error)) throw error;
  return data === true;
}

/** `GET /attestations` : le choix de la personne pour chacun des dix types. */
export function listAttestationChoices(request: Request): Promise<Response> {
  return respond("GET attestations", async () => {
    const sb = await sessionOf(request);
    // La lecture part avec l'écriture des règles du propriétaire (une seule fois dans la vie du compte) :
    // relue seulement si elles viennent d'être écrites, sinon un aller-retour de plus à chaque ouverture.
    const choicesQuery = () => sb.from("attestation_choice").select("type,choice");
    const [seeded, first] = await Promise.all([seedOwnerRules(sb), choicesQuery()]);
    const found = seeded ? await choicesQuery() : first;
    if (found.error) {
      if (isMissingTable(found.error)) refuse(503, "server", RULES_UNAVAILABLE);
      throw found.error;
    }
    const mine = new Map(((found.data ?? []) as { type: string; choice: string }[]).map((r) => [r.type, r.choice]));
    const choices = Object.fromEntries(
      ATTESTATION_TYPES.map((type): [AttestationType, AttestationChoice] => {
        const choice = mine.get(type);
        return [type, choice === "check" || choice === "leave" ? choice : "ask"];
      }),
    );
    return json({ choices, seeded });
  });
}

/** `PUT /attestations/:type {choice}` : « cocher pour moi », « me demander » ou « laisser décochée ». */
export function setAttestationChoice(request: Request, type: string): Promise<Response> {
  return respond("PUT attestations", async () => {
    const sb = await sessionOf(request);
    const choice = (await bodyOf(request)).choice;
    if (!(ATTESTATION_TYPES as readonly string[]).includes(type) || !(ATTESTATION_CHOICES as readonly unknown[]).includes(choice)) {
      refuse(400, "invalid", "Ce réglage n'existe pas.");
    }
    // « me demander » s'écrit aussi : une ligne dit que la personne a réglé ce type elle-même.
    const { error } = await sb.from("attestation_choice").upsert({ type, choice, decided_at: deps.now().toISOString() }, { onConflict: "user_id,type" });
    if (error) {
      if (isMissingTable(error)) refuse(503, "server", RULES_UNAVAILABLE);
      throw error;
    }
    return json({ ok: true });
  });
}

/** `GET /runs?live=1[&batch=<id>]` : les remplissages vivants du compte (ni envoyés, ni abandonnés). */
export function listRuns(request: Request): Promise<Response> {
  return respond("GET runs", async () => {
    const sb = await sessionOf(request);
    const params = new URL(request.url).searchParams;
    if (params.get("live") !== "1") refuse(400, "invalid", "Seuls les remplissages en cours se listent (live=1).");
    const batch = params.get("batch");
    if (batch !== null && !UUID.test(batch)) refuse(400, "invalid", "Ce lot n'existe pas.");
    // Une page ouverte plus tard ne doit pas se rattacher à un remplissage que personne n'a jamais ouvert.
    await expireOrphans(sb);
    const live = sb.from("copilot_run").select(RUN_COLUMNS).not("state", "in", "(submitted,abandoned)");
    const runs = await rows<RunRow>(
      (batch ? live.eq("batch_id", batch) : live).order("created_at", { ascending: false }).order("position").limit(100),
    );
    return json({ runs: await summariesOf(sb, runs) });
  });
}

/** `GET /runs/:id` : le remplissage, la version du dossier, l'état du cerveau, les champs du panneau. */
export function getRun(request: Request, id: string): Promise<Response> {
  return respond("GET run", async () => {
    const sb = await sessionOf(request);
    let run = await runOf(sb, id);
    const app = await applicationOf(sb, run.application_id);
    // L'annonce a été retirée depuis l'ouverture (passe de nuit, 125) : le panneau ne charge
    // plus un formulaire mort, il dit « offre retirée » (raison `posting_closed`, 080) — même
    // bloqué pour une autre raison (« Formulaire introuvable » sur une page morte).
    if (!TERMINAL_STATES.includes(run.state) && !isRetiredRun(run) && (await retiredOffer(sb, app.opportunity_id))) {
      const [closed] = await rows<RunRow>(
        sb.from("copilot_run").update({ state: "blocked", blocked_reason: "posting_closed" }).eq("id", run.id).select(RUN_COLUMNS),
      );
      if (closed) run = closed;
    }
    const dossier = toDossier(app.dossier);
    const view: RunView = {
      run: await summaryOf(sb, run, app, dossier),
      version: app.updated_at,
      ...(await brainOf(sb, run.id)),
      fields: dossier ? panelFields(dossier) : [],
    };
    return json(view);
  });
}

/**
 * `PATCH /runs/:id` (`RunPatch`) : où en est l'extension. Chaque appel est un signe de vie ; les
 * écritures relues rejoignent le rapport par champ du dossier ; les compteurs du remplissage
 * sont recalculés depuis le dossier. Jamais « envoyée » : c'est `POST /runs/:id/submitted`.
 */
export function patchRun(request: Request, id: string): Promise<Response> {
  return respond("PATCH run", async () => {
    const sb = await sessionOf(request);
    const run = await runOf(sb, id);
    const patch = parseRunPatch(await bodyOf(request)) ?? refuse(400, "invalid", "Mise à jour invalide.");
    mustBeLive(run);
    const state = patch.state ?? run.state;
    const blockedReason = state === "blocked" ? (patch.blockedReason ?? run.blocked_reason) : null;
    if (state === "blocked" && !blockedReason) refuse(400, "invalid", "Un remplissage bloqué dit pourquoi.");
    if (patch.blockedReason && state !== "blocked") refuse(400, "invalid", "Une raison de blocage va avec l'état « blocked ».");

    // « Retirée » tient tant que la base dit l'annonce retirée (125) : la page n'y relance rien.
    // Fermée par la page seule (l'extension l'a vue close) : elle peut la rouvrir.
    const keepClosed = isRetiredRun(run) && !(state === "blocked" && blockedReason === "posting_closed") && (await retiredOfRun(sb, run));
    const now = deps.now().toISOString();
    const writes = patch.writes ?? {};
    const { app, dossier } = await changeDossier(sb, run.application_id, (d) => {
      const next = withWrites(d, writes, now);
      return next === d ? null : { dossier: next };
    });
    const updated = await updateRun(sb, run, {
      state: keepClosed ? "blocked" : state,
      blocked_reason: keepClosed ? "posting_closed" : blockedReason,
      heartbeat_at: now,
      ...(patch.provider !== undefined ? { provider: patch.provider } : {}),
      ...(patch.formUrl !== undefined ? { form_url: patch.formUrl } : {}),
      ...(patch.stepIndex !== undefined ? { step_index: patch.stepIndex } : {}),
      ...(patch.stepCount !== undefined ? { step_count: patch.stepCount } : {}),
      ...(state === "unconfirmed" && !run.submit_clicked_at ? { submit_clicked_at: now } : {}),
      ...(dossier ? { counts: runCounts(panelFields(dossier)) } : {}),
    });
    return json({ run: await summaryOf(sb, updated, app, dossier) });
  });
}

const SURVEY_TOO_BIG = "Relevé trop volumineux (256 Ko au plus).";

/**
 * `POST /runs/:id/survey {step, survey}` : le relevé d'une étape. Sa STRUCTURE seulement est
 * gardée sur le remplissage (`sanitizeSurvey` jette toute valeur), puis une tâche `resolve` est
 * déposée pour le cerveau — aucun modèle n'est appelé d'ici. Répond tout de suite : les champs
 * se lisent ensuite par `GET /runs/:id/fields`. Une résolution déjà ouverte pour ce remplissage
 * n'est pas une erreur : le worker lira le relevé le plus récent.
 */
export function postSurvey(request: Request, id: string): Promise<Response> {
  return respond("POST survey", async () => {
    const sb = await sessionOf(request);
    const run = await runOf(sb, id);
    mustBeLive(run);
    // Une annonce retirée (125) ne se résout plus : aucune tâche n'est déposée pour elle.
    if (isRetiredRun(run) && (await retiredOfRun(sb, run))) refuse(409, "offer_expired", RETIRED_RUN);
    // Le corps brut peut dépasser le relevé assaini (clés jetées) : garde large ici, exacte ensuite.
    const body = await bodyOf(request, MAX_SURVEY_BYTES * 2, SURVEY_TOO_BIG);
    const read = sanitizeSurvey(body.survey) ?? refuse(400, "invalid", "Relevé illisible.");
    const step = body.step === undefined ? read.step.index : body.step;
    if (typeof step !== "number" || !Number.isInteger(step) || step < 0 || step > 1000) refuse(400, "invalid", "Étape invalide.");
    const survey = { ...read, step: { ...read.step, index: step } };
    if (byteLength(JSON.stringify(survey)) > MAX_SURVEY_BYTES) refuse(413, "invalid", SURVEY_TOO_BIG);

    await updateRun(sb, run, {
      survey,
      step_index: step,
      ...(survey.step.count !== null ? { step_count: survey.step.count } : {}),
      state: "resolving",
      blocked_reason: null,
      heartbeat_at: deps.now().toISOString(),
    });
    const queued = await sb.rpc("copilot_task_enqueue", { p_run: run.id, p_kind: "resolve", p_input: { step } });
    // 23505 : une résolution est déjà ouverte pour ce remplissage (index unique de la 081).
    if (queued.error && pgCode(queued.error) !== "23505") {
      if (pgCode(queued.error) === "P0001") refuse(429, "quota_exceeded", "Trop de demandes aujourd'hui : réessaie demain.");
      if (pgCode(queued.error) === "42501") refuse(404, "not_found", RUN_MISSING);
      throw queued.error;
    }
    const [app] = await rows<{ updated_at: string }>(sb.from("application").select("updated_at").eq("id", run.application_id));
    if (!app) refuse(404, "not_found", RUN_MISSING);
    return json({ version: app.updated_at, brain: "pending" satisfies BrainStatus }, 202);
  });
}

/**
 * `GET /runs/:id/fields?after=<version>` : les champs du panneau si le dossier a changé depuis
 * `after`, sinon une liste vide. Interrogé toutes les 2 s tant que le cerveau travaille.
 */
export function getFields(request: Request, id: string): Promise<Response> {
  return respond("GET fields", async () => {
    const sb = await sessionOf(request);
    const run = await runOf(sb, id);
    const app = await applicationOf(sb, run.application_id);
    // Le « + » du fuseau, non encodé dans l'adresse, se lit comme une espace : même version.
    const after = new URL(request.url).searchParams.get("after");
    const same = after !== null && (after === app.updated_at || after.replace(/ /g, "+") === app.updated_at);
    const dossier = same ? null : toDossier(app.dossier);
    return json({ version: app.updated_at, brain: (await brainOf(sb, run.id)).brain, fields: dossier ? panelFields(dossier) : [] });
  });
}

const FIELD_MISSING = "Champ introuvable.";

/**
 * Clé du champ visé par `/runs/:id/fields/:key[/review]`, lue dans l'adresse elle-même : une clé
 * du dossier peut porter « : » ou « / » (`page:…`), et un seul décodage y suffit toujours.
 */
function fieldKeyOf(request: Request): string {
  const parts = new URL(request.url).pathname.split("/");
  try {
    return decodeURIComponent(parts[parts.indexOf("runs") + 3] ?? "");
  } catch {
    return "";
  }
}

/** Réponse d'une correction ou d'un « ok » : le champ tel que le panneau le montre, et les compteurs à jour. */
async function fieldResponse(sb: SupabaseClient, run: RunRow, app: ApplicationRow, dossier: Dossier | null, key: string, changed: boolean): Promise<Response> {
  const fields = dossier ? panelFields(dossier) : [];
  const field = fields.find((f) => f.key === key);
  if (!field) refuse(404, "not_found", FIELD_MISSING);
  const counts = runCounts(fields);
  if (changed) await updateRun(sb, run, { counts });
  return json({ version: app.updated_at, field, counts });
}

/** Statuts où la candidature n'appartient plus à la préparation : une correction n'y touche pas (comme la fiche). */
const FROZEN_APPLY_STATUSES = ["queued", "submitting", "submitted"];

/**
 * `PUT /runs/:id/fields/:key {value, where}` : correction par la personne, dans le panneau ou
 * dans la page. Même règle que l'édition dans la fiche (`store.editDossierField`) : la valeur
 * devient la sienne, le statut de préparation est revu et la validation retirée — l'empreinte
 * validée (`dossier_hash`) reste, l'exécuteur refusera donc un dossier changé depuis. Le champ
 * est relu. N'apprend rien (la mémoire des réponses est une autre route, hors S1).
 */
export function putField(request: Request, id: string): Promise<Response> {
  return respond("PUT field", async () => {
    const sb = await sessionOf(request);
    const run = await runOf(sb, id);
    mustBeLive(run);
    const key = fieldKeyOf(request);
    const body = await bodyOf(request);
    const where = body.where;
    if (where !== "panel" && where !== "page") refuse(400, "invalid", "Dis où la correction a eu lieu : « panel » ou « page ».");
    const now = deps.now().toISOString();
    let changed = false;
    const { app, dossier } = await changeDossier(sb, run.application_id, async (d, current) => {
      const field = d.fields.find((f) => f.key === key);
      if (!field) refuse(404, "not_found", FIELD_MISSING);
      const refusal = correctionRefusal(field, body.value);
      if (refusal) refuse(400, "invalid", refusal);
      const next = withCorrection(d, key, body.value as FieldValue, where, now);
      changed = next !== d;
      if (!changed) return null;
      // Même valeur renvoyée : un « ok », rien d'autre ne bouge.
      if (JSON.stringify(field.value) === JSON.stringify(body.value)) return { dossier: next };
      // Elle change une réponse qu'elle avait fait retenir : la ligne retenue ne dit plus ce
      // qu'elle répond. Oubliée AVANT d'écrire le dossier — jamais une ancienne réponse rejouée
      // « sûre » ailleurs pendant que le panneau propose à nouveau de retenir.
      const stale = keptRow(d, field);
      if (stale) {
        const forgotten = await sb.from("copilot_answer").delete().eq("scope", stale.scope).eq("question", stale.question);
        if (forgotten.error && !isMissingTable(forgotten.error)) throw forgotten.error;
      }
      const frozen = FROZEN_APPLY_STATUSES.includes(current.apply_status ?? "");
      return {
        dossier: { ...next, hash: await dossierHash(next) },
        columns: frozen ? {} : { apply_status: statusFor(next), approved_at: null },
      };
    });
    return fieldResponse(sb, run, app, dossier, key, changed);
  });
}

/** `POST /runs/:id/fields/:key/review` : « ok » — un champ à vérifier devient relu. Sans effet sur tout autre champ. */
export function reviewField(request: Request, id: string): Promise<Response> {
  return respond("POST review", async () => {
    const sb = await sessionOf(request);
    const run = await runOf(sb, id);
    mustBeLive(run);
    const key = fieldKeyOf(request);
    const now = deps.now().toISOString();
    let changed = false;
    const { app, dossier } = await changeDossier(sb, run.application_id, (d) => {
      const next = withReview(d, key, now);
      changed = next !== d;
      return changed ? { dossier: next } : null;
    });
    return fieldResponse(sb, run, app, dossier, key, changed);
  });
}

/* ------------------------------------------------------------------ */
/* Réponses retenues (décision du 13/10 : « il demande, il retient »)  */
/* Ce que la personne a répondu elle-même et demande de garder vit     */
/* dans `copilot_answer` (migration 116), écrit sous SON jeton : le    */
/* cerveau le relit et répond à la même question la fois suivante.     */
/* ------------------------------------------------------------------ */

const NOT_RETAINABLE = "Cette réponse ne se retient pas.";
const ANSWERS_UNAVAILABLE = "Kairo ne peut pas encore retenir de réponse. Réessaie plus tard.";
const ANSWERS_FULL = "Tu as retenu 500 réponses, le maximum. Oublies-en dans Kairo › Réglages › Réponses retenues.";

/**
 * `POST /runs/:id/fields/:key/retain {retain}` : garde la réponse qu'elle a donnée à ce champ
 * pour ses prochaines candidatures (ou l'oublie, `retain: false`). Seulement une réponse à
 * elle, à une question ordinaire (`retainRow`) : la base refuse le reste elle aussi (116). La
 * réponse du dossier ne change pas : ni son empreinte ni le statut de préparation ne bougent.
 */
export function retainField(request: Request, id: string): Promise<Response> {
  return respond("POST retain", async () => {
    const sb = await sessionOf(request);
    const run = await runOf(sb, id);
    mustBeLive(run);
    const key = fieldKeyOf(request);
    const retain = (await bodyOf(request)).retain;
    if (typeof retain !== "boolean") refuse(400, "invalid", "Dis s'il faut retenir cette réponse, ou l'oublier.");
    const now = deps.now().toISOString();
    const current = toDossier((await applicationOf(sb, run.application_id)).dossier);
    const field = current?.fields.find((f) => f.key === key);
    if (!current || !field) refuse(404, "not_found", FIELD_MISSING);
    const row = retainRow(current, field);
    if (!row) refuse(400, "invalid", NOT_RETAINABLE);
    const written = retain
      ? await sb.from("copilot_answer").upsert({ ...row, updated_at: now }, { onConflict: "user_id,scope,question" })
      : await sb.from("copilot_answer").delete().eq("scope", row.scope).eq("question", row.question);
    if (written.error) {
      if (isMissingTable(written.error)) refuse(503, "server", ANSWERS_UNAVAILABLE);
      // La garde de la base (libellé, forme de la réponse) dit non là où l'app aurait dit oui.
      if (pgCode(written.error) === "23514") refuse(400, "invalid", NOT_RETAINABLE);
      if (pgCode(written.error) === "P0001") refuse(400, "invalid", ANSWERS_FULL);
      throw written.error;
    }
    let changed = false;
    const { app, dossier } = await changeDossier(sb, run.application_id, (d) => {
      const next = withRetained(d, key, retain ? now : null);
      changed = next !== d;
      return changed ? { dossier: next } : null;
    });
    return fieldResponse(sb, run, app, dossier, key, changed);
  });
}

/** Ce que Réglages montre d'une réponse retenue (jamais la liste d'options ni le fait de profil). */
interface AnswerRow { scope: string; question: string; label: string; value: unknown; updated_at: string }

/** `GET /answers` : les réponses retenues du compte, la plus récente d'abord. Base sans la 116 : aucune, dit. */
export function listAnswers(request: Request): Promise<Response> {
  return respond("GET answers", async () => {
    const sb = await sessionOf(request);
    const found = await sb.from("copilot_answer").select("scope,question,label,value,updated_at").order("updated_at", { ascending: false }).limit(500);
    if (found.error) {
      if (isMissingTable(found.error)) return json({ available: false, answers: [] });
      throw found.error;
    }
    const answers = ((found.data ?? []) as AnswerRow[]).map((r) => ({ scope: r.scope, question: r.question, label: r.label, value: r.value, updatedAt: r.updated_at }));
    return json({ available: true, answers });
  });
}

/** `DELETE /answers {scope, question}` : oublie une réponse retenue. Déjà oubliée : rien à faire. */
export function forgetAnswer(request: Request): Promise<Response> {
  return respond("DELETE answers", async () => {
    const sb = await sessionOf(request);
    const { scope, question } = await bodyOf(request);
    if (typeof question !== "string" || question === "" || question.length > 500 || (scope !== undefined && (typeof scope !== "string" || scope.length > 120))) {
      refuse(400, "invalid", "Cette réponse n'existe pas.");
    }
    const { error } = await sb.from("copilot_answer").delete().eq("scope", scope ?? "").eq("question", question);
    if (error && !isMissingTable(error)) throw error;
    return json({ ok: true });
  });
}

/**
 * `POST /runs/:id/submitted` (`SubmittedBody`) : la confirmation est vue. La base passe
 * remplissage, candidature et parcours à « envoyée » d'un seul geste (`copilot_mark_submitted`),
 * puis la mesure reçoit une ligne par champ rapporté — des booléens, jamais une valeur.
 * REJOUABLE : la RPC ne refait rien sur un remplissage déjà envoyé, et les lignes de mesure déjà
 * là sont laissées (le compte n'a que le droit d'insérer : insertion en ignorant les doublons).
 */
export function postSubmitted(request: Request, id: string): Promise<Response> {
  return respond("POST submitted", async () => {
    const sb = await sessionOf(request);
    const run = await runOf(sb, id);
    const body = parseSubmittedBody(await bodyOf(request, MAX_SURVEY_BYTES)) ?? refuse(400, "invalid", "Compte rendu d'envoi invalide.");
    if (run.state === "abandoned") refuse(409, "run_not_live", RUN_OVER);
    const marked = await sb.rpc("copilot_mark_submitted", { p_run: run.id, p_note: body.confirmation?.text || null });
    if (marked.error) {
      if (pgCode(marked.error) === "42501") refuse(404, "not_found", RUN_MISSING);
      if (pgCode(marked.error) === "P0001") refuse(409, "invalid", "Ce remplissage n'en est pas à l'envoi.");
      throw marked.error;
    }
    const app = await applicationOf(sb, run.application_id);
    const dossier = toDossier(app.dossier);
    const measured = dossier ? outcomeRows(run, dossier, body.outcomes) : [];
    if (measured.length > 0) {
      const { error } = await sb.from("copilot_field_outcome").upsert(measured, { onConflict: "run_id,field_key", ignoreDuplicates: true });
      if (error) throw error;
    }
    return json({ run: await summaryOf(sb, await runOf(sb, run.id), app, dossier) });
  });
}

/** `POST /runs/:id/abandon` : fermé par la personne. Terminal ; redemandé, ne change rien. */
export function abandonRun(request: Request, id: string): Promise<Response> {
  return respond("POST abandon", async () => {
    const sb = await sessionOf(request);
    const run = await runOf(sb, id);
    if (run.state === "submitted") refuse(409, "run_not_live", RUN_OVER);
    const closed = run.state === "abandoned" ? run : await updateRun(sb, run, { state: "abandoned", blocked_reason: null });
    const [summary] = await summariesOf(sb, [closed]);
    return json({ run: summary });
  });
}

/* ------------------------------------------------------------------ */
/* Connexion de l'extension                                            */
/* L'extension ne parle qu'à Kairo : ces routes font le lien avec      */
/* Supabase. Aucune n'écrit un jeton, un code ou une adresse dans un   */
/* journal.                                                            */
/*                                                                     */
/* Depuis le 09/10 (décision de Ben) : APPAIRAGE depuis l'app, où la   */
/* personne est déjà connectée — un code à usage unique affiché dans   */
/* Kairo, tapé dans le panneau (migration 087). La connexion par code  */
/* reçu par e-mail (spec § 12.1) reste là, éteinte (`COPILOT_LOGIN`).  */
/* ------------------------------------------------------------------ */

/** Voies de connexion ouvertes. `emailCode` : le code à 6 chiffres par e-mail, gardé pour plus tard. */
export const COPILOT_LOGIN = { emailCode: false };

const PAIR_REFUSED = "Code invalide ou expiré. Demande-en un nouveau dans Kairo.";
const PAIR_LOST = "La connexion n'a pas abouti. Demande un nouveau code dans Kairo.";

/**
 * `POST /auth/pairing` (session du site) : un code d'appairage pour ce compte. Tiré ici, montré
 * une fois ; la base n'en reçoit que le début et l'empreinte de la partie secrète.
 */
export function pairingStart(request: Request): Promise<Response> {
  return respond("POST auth/pairing", async () => {
    const sb = await sessionOf(request);
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const made = newPairingCode(deps.randomInt);
      const { data, error } = await sb.rpc("copilot_pairing_start", {
        p_selector: made.selector,
        p_verifier_hash: createHash("sha256").update(made.verifier).digest("hex"),
      });
      if (!error) {
        const row = (Array.isArray(data) ? data[0] : data) as { expires_at?: unknown } | null;
        if (typeof row?.expires_at !== "string") throw new Error("copilot_pairing_start");
        return json({ code: made.code, expiresAt: new Date(row.expires_at).toISOString() } satisfies PairingCode, 201);
      }
      // Le début du code est celui d'un autre code vivant : on en tire un autre.
      if (pgCode(error) === "23505") continue;
      if (pgCode(error) === "P0001") refuse(429, "quota_exceeded", "Trop de codes demandés. Réessaie dans une heure.");
      if (pgCode(error) === "42501") refuse(403, "invalid", "Un code se demande depuis Kairo, pas depuis l'extension.");
      if (isMissingFunction(error)) refuse(503, "server", "L'appairage n'est pas encore disponible sur ce serveur.");
      throw error;
    }
    throw new Error("copilot_pairing_start : collisions");
  });
}

/**
 * `POST /auth/pair {code}` (sans session) : le code tapé dans le panneau contre la session de
 * l'extension. La vérification du code et la création de la session sont faites par la fonction
 * Supabase `copilot-pair` ; cette route ne relaie que ses réponses prévues.
 */
export function authPair(request: Request): Promise<Response> {
  return respond("POST auth/pair", async () => {
    const code = parsePairingCode((await bodyOf(request)).code);
    if (!code) refuse(401, "unauthenticated", PAIR_REFUSED);
    const answer = await deps.pair(`${code.selector}${code.verifier}`);
    if (answer?.status === 200) {
      const tokens = tokensOf(answer.body);
      const email = (answer.body as { email?: unknown } | null)?.email;
      if (tokens && typeof email === "string" && email !== "") return json({ ...tokens, email } satisfies PairedSession);
    }
    const error = (answer?.body as { error?: { code?: unknown; message?: unknown } } | null)?.error;
    if (answer?.status === 401 && error?.code === "unauthenticated") refuse(401, "unauthenticated", PAIR_REFUSED);
    if (answer?.status === 503 && error?.message === PAIR_LOST) refuse(503, "server", PAIR_LOST);
    if (answer && answer.status !== 503) console.warn(`[copilot] POST auth/pair : fonction ${answer.status}`);
    refuse(503, "server", UNREACHABLE);
  });
}

/** `GET /auth/pairings` (session du site) : les extensions connectées à ce compte. */
export function listPairings(request: Request): Promise<Response> {
  return respond("GET auth/pairings", async () => {
    const sb = await sessionOf(request);
    // Connectée = sa session lui a été rattachée (un code échangé dont la session n'a pas pu naître ne l'est pas).
    const found = await rows<{ id: string; connected_at: string }>(
      sb.from("copilot_pairing").select("id,connected_at").not("connected_at", "is", null).is("revoked_at", null).order("connected_at", { ascending: false }),
    );
    return json({ extensions: found.map((r) => ({ id: r.id, connectedAt: r.connected_at }) satisfies PairedExtension) });
  });
}

/** `DELETE /auth/pairings/:id` (session du site) : déconnecte cette extension — sa session est fermée. */
export function revokePairing(request: Request, id: string): Promise<Response> {
  return respond("DELETE auth/pairings", async () => {
    const sb = await sessionOf(request, { withoutSubscription: true });
    const missing = () => refuse(404, "not_found", "Extension introuvable.");
    if (!UUID.test(id)) missing();
    const { data, error } = await sb.rpc("copilot_pairing_revoke", { p_id: id });
    if (error) throw error;
    if (data !== true) missing();
    return json({ ok: true });
  });
}

/** `POST /auth/logout` (session de l'extension) : « Se déconnecter » dans le panneau ferme SA session. */
export function authLogout(request: Request): Promise<Response> {
  return respond("POST auth/logout", async () => {
    const sb = await sessionOf(request, { withoutSubscription: true });
    const { error } = await sb.rpc("copilot_pairing_close");
    if (error && !isMissingFunction(error)) throw error;
    return json({ ok: true });
  });
}

const EMAIL_CODE_OFF = "La connexion par e-mail est désactivée : connecte l'extension depuis Kairo.";
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const emailOf = (v: unknown): string => (typeof v === "string" && v.length <= 254 && EMAIL.test(v.trim()) ? v.trim().toLowerCase() : "");

/** Les trois valeurs d'une session que l'extension garde ; null si Supabase n'en a pas rendu. */
function tokensOf(session: unknown): { access_token: string; refresh_token: string; expires_at: number | null } | null {
  const s = (session ?? {}) as { access_token?: unknown; refresh_token?: unknown; expires_at?: unknown };
  if (typeof s.access_token !== "string" || typeof s.refresh_token !== "string") return null;
  return { access_token: s.access_token, refresh_token: s.refresh_token, expires_at: typeof s.expires_at === "number" ? s.expires_at : null };
}

/**
 * `POST /auth/start {email}` : envoie un code à 6 chiffres. Ne crée jamais de compte, et répond
 * pareil que le compte existe ou non — la route ne sert pas à sonder les adresses.
 */
export function authStart(request: Request): Promise<Response> {
  return respond("POST auth/start", async () => {
    if (!COPILOT_LOGIN.emailCode) refuse(404, "not_found", EMAIL_CODE_OFF);
    const email = emailOf((await bodyOf(request)).email);
    if (!email) refuse(400, "invalid", "Adresse e-mail invalide.");
    const sb = clientFor(null);
    if (mayUseCopilot(email)) {
      const sent = await sb.auth
        .signInWithOtp({ email, options: { shouldCreateUser: false } })
        .catch((err: unknown) => ({ error: err ?? new Error("auth") }));
      if (sent.error) console.warn(`[copilot] POST auth/start : ${errorCode(sent.error)}`);
    }
    return json({ ok: true });
  });
}

/** `POST /auth/verify {email, code}` : le code reçu par e-mail contre une session. */
export function authVerify(request: Request): Promise<Response> {
  return respond("POST auth/verify", async () => {
    if (!COPILOT_LOGIN.emailCode) refuse(404, "not_found", EMAIL_CODE_OFF);
    const body = await bodyOf(request);
    const email = emailOf(body.email);
    const code = typeof body.code === "string" ? body.code.trim() : "";
    const wrong = () => refuse(401, "unauthenticated", "Code invalide ou expiré.");
    if (!email || !/^\d{6}$/.test(code) || !mayUseCopilot(email)) wrong();
    const { data, error } = await clientFor(null)
      .auth.verifyOtp({ email, token: code, type: "email" })
      .catch((err: unknown) => ({ data: null, error: err ?? new Error("auth") }));
    unlessUnreachable(error);
    return json(tokensOf(data?.session) ?? wrong());
  });
}

/** `POST /auth/refresh {refresh_token}` : une session fraîche (le jeton présenté ne resservira pas). */
export function authRefresh(request: Request): Promise<Response> {
  return respond("POST auth/refresh", async () => {
    const token = (await bodyOf(request)).refresh_token;
    const expired = () => refuse(401, "unauthenticated", "Session expirée : reconnecte-toi.");
    if (typeof token !== "string" || token === "" || token.length > 4096) expired();
    const { data, error } = await clientFor(null)
      .auth.refreshSession({ refresh_token: token as string })
      .catch((err: unknown) => ({ data: null, error: err ?? new Error("auth") }));
    unlessUnreachable(error);
    return json(tokensOf(data?.session) ?? expired());
  });
}
