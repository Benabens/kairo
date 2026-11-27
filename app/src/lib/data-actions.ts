"use server";

/**
 * Écritures et lectures à la demande, exécutées CÔTÉ SERVEUR (server actions).
 *
 * Pourquoi pas le client navigateur ? La RLS n'autorise que `authenticated`
 * (migration 003). En bypass dev local (`DEV_SKIP_AUTH`), le navigateur n'a
 * aucune session : ses écritures étaient rejetées (like, kanban, notes,
 * réglages → rollback + toast d'erreur). Ici le client est choisi selon le
 * contexte de la requête :
 * - bypass dev local → service-role (`supabase-dev.ts`, jamais en prod) ;
 * - sinon → client serveur lié aux cookies (session magic link).
 * Sans config Supabase (fixtures) : no-op, comme avant.
 *
 * Les échecs sont RENVOYÉS (`ActionResult`), pas levés : en production Next
 * masque le message d'une erreur levée par une action, et le toast du store
 * doit pouvoir dire pourquoi l'écriture a échoué.
 */
import { headers } from "next/headers";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  mockManualAdd,
  mockSearchOpportunities,
  persistActivity,
  persistEvent,
  removeEvent,
  persistApplication,
  readApplication,
  persistManualOpportunity,
  persistProfile,
  readOwnProfile,
  readLlmJob,
  removeApplication,
  mockInboxView,
  mockApplyStanding,
  mockTodaySlice,
  supabaseEligibility,
  supabaseInboxView,
  supabaseSearchOpportunities,
  supabaseTodaySlice,
  type ManualAddResult,
  type ManualOpportunityInput,
  type TodaySlice,
  DB_SPACE,
  toOpportunity,
  type OpportunityRow,
} from "./data";
import { isSpace, SCORE_TIERS, HIDDEN_TIERS } from "./constants";
import { DEFAULT_SCORE_FILTER, DUE_OPTIONS, isInboxSort } from "./inbox";
import type { InboxQuery, InboxView, InboxWindow } from "./inbox-view";
import { parseStandingMap, type ApplyStanding } from "./apply-standing";
import { allowedEmail } from "./auth-guard";
import { billingEnabled, checkoutClosedReason } from "./billing-server";
import { billingIdentity, quotaOf, subscriptionOf } from "./billing-session";
import { limitsFor, type QuotaStatus } from "./plans";
import { devAuthEnabled } from "./dev-auth";
import type { LlmJobKind } from "./llm-routing";
import { rateLimit, retryDelayLabel } from "./rate-limit";
import { careersUrl, loadSources, MOCK_SOURCES, requestSource, unfollowSource, type SourcesState } from "./sources";
import type { Eligibility } from "./eligibility";
import { MOCK_RESEARCH_PROGRAMS } from "./mock-research";
import type { ResearchFacts } from "./research";
import { readResearchFacts } from "./research-db";
import { MOCK_APPLICATIONS, MOCK_ELIGIBILITY, MOCK_OFFER_EXPIRIES, MOCK_OPPORTUNITIES, MOCK_OFFER_CONTACTS, MOCK_LINKABLE_ORGANIZATIONS } from "./mock-data";
import { orgNameKey } from "./reseau/capture";
import { supabaseConfigured } from "./supabase-env";
import { applyOnboardingPatch, type OnboardingErrors, type OnboardingPatch, type OnboardingStep } from "./onboarding";
import { parseStats, type StatRow } from "./apply-stats";
import { LAUNCH_SINCE, MOCK_LAUNCH_STATS, parseLaunchStats, type LaunchStats } from "./launch-stats";
import { MOCK_SENTINEL_RUNS, parseRuns, type HealthRun } from "./sentinel-health";
import type { AiQuota, QueueFacts } from "./send-queue";
import { aggregatorOf } from "./ats";
import { employerLikeOf, officialTarget, officialUrlProblem, rankCandidates, type OfficialCandidate } from "./official-form";
import { officialTargets, type OfferLine } from "./official-form-db";
import { MOCK_APPLY_STATS } from "./mock-data";
import { isOwner } from "./owner";
import { serverSupabase } from "./server-supabase";
import { createServerSupabase } from "./supabase-server";
import { offerNetworkCacheKey } from "./reseau/offer-network";
import { relationFromDb, relationRank } from "./reseau/relations";
import { ORG_KINDS } from "./reseau/types";
import type {
  Activity,
  ApplicationEvent,
  Application,
  LlmJob,
  Opportunity,
  Profile,
  Space,
  OfferContact,
  OfferContactsLookup,
  LinkableOrganization,
} from "./types";
import { toLlmJob } from "./data";
import type { PipelinePrefs } from "./pipeline-board";
import { writePipelinePrefs } from "./pipeline-prefs";
import type { CompanyProcess } from "./company-process";
import { TARGET_NAME_MAX, TARGETS_MAX, targetsChanged, targetsFromPayload, type CompanyTarget } from "./targets";
import { readCompanyTargets, writeCompanyTargets } from "./targets-db";
import { deleteCompanyProcess, readCompanyProcesses, writeCompanyProcess } from "./company-process-db";
import { deleteEcheance as removeEcheanceRow, readAliasGroups as readEcheanceAliasGroups, writeEcheance } from "./agenda/db";
import { ECHEANCE_KINDS, NOTE_MAX, QUOTE_MAX, TITLE_MAX, type Echeance } from "./agenda/echeance";
import { deleteLevier as removeLevierRow, writeLevier } from "./leviers/db";
import { levierProblem, type Levier } from "./leviers/levier";
import type { OfferExpiry } from "./offer-health";
import { readOfferExpiries } from "./offer-health-db";
import type { CompanyReapply, PostingRule } from "./company-history";
import { deleteCompanyApplyRule, deleteCompanyReapply, readAliasGroups, readCompanyReapplies, readPostingRules, writeCompanyApplyRule, writeCompanyReapply } from "./company-history-db";

export type ActionResult = { ok: true } | { ok: false; error: string };
export type ApplicationActionResult = { ok: true; application: Application } | { ok: false; error: string };
/** Résultat d'une action qui enfile un job (`enqueueLlmJob`). */
export type JobActionResult = { ok: true; job: LlmJob | null } | { ok: false; error: string };
/** Résultat de `saveProfile` : les jobs que le changement a enfilés (aucun, un ou deux). */
export type ProfileSaveResult = { ok: true; jobs: LlmJob[] } | { ok: false; error: string };


async function attempt(op: (sb: SupabaseClient) => Promise<void>): Promise<ActionResult> {
  try {
    const sb = await serverSupabase();
    if (sb) await op(sb);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

/** Réglages → « Entreprises suivies » : les suivis du compte et ses demandes en cours. */
export async function fetchSources(): Promise<SourcesState> {
  const sb = await serverSupabase();
  return sb ? loadSources(sb) : MOCK_SOURCES;
}

/**
 * Dépose l'adresse d'une page carrière à suivre. Rien n'est lu ici : la demande part en
 * file (`source_request`), le worker reconnaît la plateforme et la valide au prochain scan.
 */
export async function followCompany(url: string, company: string): Promise<ActionResult> {
  try {
    const sb = await serverSupabase();
    if (!sb) {
      // Mode fixtures : même verdict de saisie, rien n'est persisté.
      const checked = careersUrl(url);
      return checked.ok ? { ok: true } : { ok: false, error: checked.error };
    }
    const limit = await rateLimit(sb, "source_request");
    if (!limit.allowed) {
      return { ok: false, error: `Trop de demandes d'un coup. Réessaie dans ${retryDelayLabel(limit.retryAfter)}.` };
    }
    await requestSource(sb, { url, company });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function unfollowCompany(registryId: string): Promise<ActionResult> {
  return attempt((sb) => unfollowSource(sb, registryId));
}

export async function saveApplication(app: Application): Promise<ApplicationActionResult> {
  try {
    const sb = await serverSupabase();
    return { ok: true, application: sb ? await persistApplication(sb, app) : app };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

/** Relit une candidature en base : un travail du cloud (préparation, essai) vient d'écrire son dossier. */
export async function fetchApplication(applicationId: string): Promise<Application | null> {
  try {
    const sb = await serverSupabase();
    return sb ? await readApplication(sb, applicationId) : null;
  } catch {
    return null;
  }
}

export async function deleteApplication(applicationId: string): Promise<ActionResult> {
  return attempt((sb) => removeApplication(sb, applicationId));
}

export async function saveActivity(activity: Activity): Promise<ActionResult> {
  return attempt((sb) => persistActivity(sb, activity));
}

export async function saveEvent(event: ApplicationEvent): Promise<ActionResult> {
  return attempt((sb) => persistEvent(sb, event));
}

export async function deleteEvent(eventId: string): Promise<ActionResult> {
  return attempt((sb) => removeEvent(sb, eventId));
}

/**
 * Enregistre le profil, puis enfile ce que le changement périme (RPC `llm_job_enqueue`,
 * idempotente : un seul job ouvert par type) — jamais de calcul ni d'appel LLM d'ici :
 * - pays, langues ou niveau d'études → `rerank` : le classement est recalculé sans IA par
 *   le worker toujours allumé, pour tous les comptes (migration 100, cadence bornée en base) ;
 * - intitulé, mots-clés recherchés ou exclus → `rescore` : les notes sont refaites par le
 *   worker du backend de l'utilisateur.
 * Un enfilement qui échoue (migration absente, cadence dépassée…) n'annule jamais
 * l'enregistrement du profil : il est journalisé, et le scan suivant rattrape.
 */
export async function saveProfile(profile: Profile): Promise<ProfileSaveResult> {
  try {
    const sb = await serverSupabase();
    if (!sb) return { ok: true, jobs: [] };
    const effects = await persistProfile(sb, profile);
    const jobs: LlmJob[] = [];
    if (effects.rerank) {
      const job = await enqueueOrLog(sb, "rerank", { reason: "profile_changed" });
      if (job) jobs.push(job);
    }
    // Cadence bornée (migration 071) : le profil est enregistré, la renotation attendra.
    if (effects.rescore && (await rateLimit(sb, "llm_enqueue")).allowed) {
      const job = await enqueueOrLog(sb, "rescore", { reason: "profile_changed", max_stale: 500 });
      if (job) jobs.push(job);
    }
    return { ok: true, jobs };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

/** Pipeline : garde les réglages du tableau du compte (limites d'en-cours, colonnes repliées, couloirs). */
export async function savePipelinePrefs(prefs: PipelinePrefs): Promise<ActionResult> {
  return attempt(async (sb) => {
    await writePipelinePrefs(sb, prefs);
  });
}

/**
 * L'annonce de cette offre est-elle retirée (migration 125) ? Lu à l'ouverture de la fiche ;
 * null : ouverte, ou illisible (sans la 125, aucune offre n'est retirée).
 */
export async function fetchOfferExpiry(opportunityId: string): Promise<OfferExpiry | null> {
  const sb = await serverSupabase();
  if (!sb) return MOCK_OFFER_EXPIRIES[opportunityId] ?? null;
  return (await readOfferExpiries(sb, [opportunityId]))[opportunityId] ?? null;
}

/** Les délais de recandidature notés par le compte (150), relus après une écriture. */
export type ReapplyActionResult = { ok: true; reapplies: CompanyReapply[] } | { ok: false; error: string };

/** Fiche : « délai entre deux candidatures » noté sur l'entreprise (0 = aucun délai). */
export async function saveCompanyReapply(company: string, months: number, note: string | null): Promise<ReapplyActionResult> {
  try {
    const sb = await serverSupabase();
    if (!sb) return { ok: true, reapplies: [] };
    const name = company.trim();
    if (!name || name.length > 200) return { ok: false, error: "Nom d'entreprise invalide." };
    if (!Number.isInteger(months) || months < 0 || months > 36) return { ok: false, error: "Le délai se note en mois, de 0 à 36." };
    if (note !== null && note.length > 300) return { ok: false, error: "La note fait 300 caractères au plus." };
    await writeCompanyReapply(sb, { company: name, months, note });
    return { ok: true, reapplies: await readCompanyReapplies(sb) };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function removeCompanyReapply(id: string): Promise<ReapplyActionResult> {
  try {
    const sb = await serverSupabase();
    if (!sb) return { ok: true, reapplies: [] };
    if (!/^[0-9a-f-]{36}$/i.test(id)) return { ok: false, error: "Entrée introuvable." };
    await deleteCompanyReapply(sb, id);
    return { ok: true, reapplies: await readCompanyReapplies(sb) };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export type CompanyApplyRuleActionResult = { ok: true } | { ok: false; error: string };

export async function saveCompanyApplyRule(
  company: string,
  kind: "interdit" | "limite_atteinte" | "attendre_jusqu_au",
  until: string | null,
  note: string | null,
): Promise<CompanyApplyRuleActionResult> {
  try {
    const sb = await serverSupabase();
    if (!sb) return { ok: true };
    if (!company.trim() || company.length > 160) return { ok: false, error: "Nom d’entreprise invalide." };
    if ((kind === "attendre_jusqu_au") !== Boolean(until)) return { ok: false, error: "Choisis une date seulement pour « attendre jusqu’au »." };
    await writeCompanyApplyRule(sb, { company: company.trim(), kind, until, note: note?.trim() || null });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function removeCompanyApplyRule(company: string): Promise<CompanyApplyRuleActionResult> {
  try {
    const sb = await serverSupabase();
    if (sb) await deleteCompanyApplyRule(sb, company.trim());
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

/** La liste d'entreprises cibles du compte (175), relue après l'écriture, et le recalcul enfilé. */
export type TargetsActionResult = { ok: true; targets: CompanyTarget[]; job: LlmJob | null } | { ok: false; error: string };

/** Ce qui ne passerait pas en base (mêmes bornes que la 175) : la liste entière est refusée. */
function targetsProblem(list: unknown): string | null {
  if (!Array.isArray(list) || list.length > TARGETS_MAX) return `Ta liste compte ${TARGETS_MAX} entreprises au plus.`;
  for (const t of list as Partial<CompanyTarget>[]) {
    const name = typeof t?.company === "string" ? t.company.trim() : "";
    if (!name || name.length > TARGET_NAME_MAX) return "Un nom d'entreprise est vide ou trop long.";
    if (t.tier !== 1 && t.tier !== 2) return "Chaque entreprise est un rêve ou une cible.";
  }
  return null;
}

/**
 * Réglages et accueil : remplace la liste d'entreprises cibles du compte, puis enfile le
 * recalcul du classement (`rerank`, sans IA) quand un nom ou un niveau change — l'ordre dans
 * un niveau ne déplace aucune offre. Un enfilement qui échoue n'annule pas l'enregistrement.
 */
export async function saveCompanyTargets(list: CompanyTarget[]): Promise<TargetsActionResult> {
  const problem = targetsProblem(list);
  if (problem) return { ok: false, error: problem };
  try {
    const sb = await serverSupabase();
    if (!sb) return { ok: true, targets: list, job: null };
    const before = await readCompanyTargets(sb);
    const targets = await writeCompanyTargets(sb, list);
    const job = targetsChanged(before.targets, targets) ? await enqueueOrLog(sb, "rerank", { reason: "targets_changed" }) : null;
    return { ok: true, targets, job };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

/** Le plafond de candidatures énoncé par l'annonce de ces offres (111), pour l'historique d'une entreprise. */
export async function fetchApplyLimits(ids: string[]): Promise<Record<string, { max: number; quote: string }>> {
  const wanted = [...new Set(Array.isArray(ids) ? ids : [])].filter((id) => typeof id === "string" && /^[0-9a-f-]{36}$/i.test(id)).slice(0, 200);
  const found: Record<string, { max: number; quote: string }> = {};
  if (wanted.length === 0) return found;
  try {
    const sb = await serverSupabase();
    if (!sb) return found;
    const { data, error } = await sb.from("opportunity").select("id,apply_limit,apply_limit_quote").in("id", wanted).not("apply_limit", "is", null);
    if (error) return found;
    for (const row of (data ?? []) as { id: string; apply_limit: unknown; apply_limit_quote: unknown }[]) {
      // Jamais un plafond sans la phrase de l'annonce qui le dit.
      if (typeof row.apply_limit === "number" && Number.isInteger(row.apply_limit) && row.apply_limit >= 1 && typeof row.apply_limit_quote === "string" && row.apply_limit_quote.trim()) {
        found[row.id] = { max: row.apply_limit, quote: row.apply_limit_quote.trim() };
      }
    }
  } catch {
    // Illisible : l'historique n'en dit rien.
  }
  return found;
}

/**
 * La file à candidater d'une offre (migration 199, `inbox_standing`) : déjà candidaté dans la
 * firme, drapeau sourcé, adresse directe. null : base sans la 199, ou illisible — la fiche n'en
 * dit rien. Données d'exemple : la même référence (`apply-standing-local.ts`).
 */
export async function fetchApplyStanding(opportunityId: string, today: string): Promise<ApplyStanding | null> {
  if (typeof opportunityId !== "string" || !/^[0-9a-f-]{36}$|^op-[0-9]+$/i.test(opportunityId)) return null;
  const day = typeof today === "string" && /^\d{4}-\d{2}-\d{2}$/.test(today) ? today : new Date().toISOString().slice(0, 10);
  try {
    const sb = await serverSupabase();
    if (!sb) return mockApplyStanding([opportunityId], day)[opportunityId] ?? null;
    const { data, error } = await sb.rpc("inbox_standing", { p_ids: [opportunityId], p_today: day });
    if (error) return null;
    return parseStandingMap(data)[opportunityId] ?? null;
  } catch {
    return null;
  }
}

/** Les organisations du Réseau à plusieurs noms (150), relues après un lien posé ou retiré. */
export async function fetchCompanyAliasGroups(): Promise<string[][]> {
  const sb = await serverSupabase();
  return sb ? readAliasGroups(sb) : [];
}

/** Ce que l'annonce d'offres énonce sur la recandidature (151) — la fiche lit celle qu'elle ouvre. */
export async function fetchPostingRules(ids: string[]): Promise<Record<string, PostingRule>> {
  const sb = await serverSupabase();
  if (!sb || !Array.isArray(ids)) return {};
  return readPostingRules(sb, ids.filter((id) => typeof id === "string").slice(0, 200));
}

/** « Correspond à ton profil » : le seuil par défaut de l'Inbox (70 et plus). */
const REPOSTULER_MIN_SCORE = Number(DEFAULT_SCORE_FILTER);

/**
 * « Repostuler » (152) : les offres ouvertes, non suivies, notées 70 ou plus pour le compte, des
 * entreprises désignées par leurs clés (nom normalisé + alias explicites, calculées par
 * l'historique). null : liste indisponible (fonction absente, panne) — l'écran ne la montre pas.
 */
export async function fetchRepostulerOffers(keys: string[], space: Space, today: string): Promise<Opportunity[] | null> {
  if (!isSpace(space) || !/^\d{4}-\d{2}-\d{2}$/.test(today) || !Array.isArray(keys)) return null;
  const wanted = [...new Set(keys.filter((k): k is string => typeof k === "string" && k !== "" && k.length <= 200))].slice(0, 200);
  if (wanted.length === 0) return [];
  const sb = await serverSupabase();
  // Démo (fixtures) : les mêmes règles sur les offres de démonstration.
  if (!sb) {
    const tracked = new Set(MOCK_APPLICATIONS.map((a) => a.opportunityId));
    return MOCK_OPPORTUNITIES.filter((o) => o.space === space && wanted.includes(orgNameKey(o.company)) && !tracked.has(o.id) && (o.score ?? 0) >= REPOSTULER_MIN_SCORE && (!o.deadline || o.deadline >= today));
  }
  try {
    const { data, error } = await sb.rpc("company_open_offers", { p_keys: wanted, p_space: DB_SPACE[space], p_today: today, p_min_score: REPOSTULER_MIN_SCORE });
    if (error) {
      if (!["PGRST202", "42883"].includes(error.code ?? "")) console.warn("[kairo/historique] offres à repostuler illisibles :", error.message);
      return null;
    }
    return ((data ?? []) as OpportunityRow[]).map(toOpportunity);
  } catch (err) {
    console.warn("[kairo/historique] offres à repostuler illisibles :", err instanceof Error ? err.message : err);
    return null;
  }
}

/** Les entreprises où le compte est en process (126), relues après une écriture. */
export type ProcessActionResult = { ok: true; processes: CompanyProcess[] } | { ok: false; error: string };

/** Fiche / Pipeline : « je suis en process ici » — date (aujourd'hui par défaut) et note. */
export async function saveCompanyProcess(company: string, since: string | null, note: string | null): Promise<ProcessActionResult> {
  try {
    const sb = await serverSupabase();
    if (!sb) return { ok: true, processes: [] };
    const name = company.trim();
    if (!name || name.length > 200) return { ok: false, error: "Nom d'entreprise invalide." };
    if (since !== null && !/^\d{4}-\d{2}-\d{2}$/.test(since)) return { ok: false, error: "Date invalide." };
    if (note !== null && note.length > 500) return { ok: false, error: "La note fait 500 caractères au plus." };
    await writeCompanyProcess(sb, { company: name, since, note });
    return { ok: true, processes: await readCompanyProcesses(sb) };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function removeCompanyProcess(id: string): Promise<ProcessActionResult> {
  try {
    const sb = await serverSupabase();
    if (!sb) return { ok: true, processes: [] };
    if (!/^[0-9a-f-]{36}$/i.test(id)) return { ok: false, error: "Entrée introuvable." };
    await deleteCompanyProcess(sb, id);
    return { ok: true, processes: await readCompanyProcesses(sb) };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

/* ------------------------------------------------------------------------- */
/* Échéances (migration 160)                                                  */
/* ------------------------------------------------------------------------- */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Ce que la base refuserait, dit avant l'écriture (le message de la contrainte n'est pas lisible). */
function echeanceProblem(e: Echeance): string | null {
  if (!UUID_RE.test(e.id)) return "Échéance introuvable.";
  if (!ECHEANCE_KINDS.includes(e.kind)) return "Type d'échéance inconnu.";
  const title = e.title.trim();
  if (!title || title.length > TITLE_MAX) return `Le titre fait de 1 à ${TITLE_MAX} caractères.`;
  if (e.company && e.company.trim().length > TITLE_MAX) return `Le nom de l'entreprise fait ${TITLE_MAX} caractères au plus.`;
  if (e.applicationId !== null && !UUID_RE.test(e.applicationId)) return "Candidature introuvable.";
  for (const d of [e.dueDay, e.planDay]) if (d !== null && !DAY_RE.test(d)) return "Date invalide.";
  if (e.precision !== "none" && !e.dueDay) return "Il manque le jour.";
  if (e.precision === "time" && !e.dueAt) return "Il manque l'heure.";
  if (e.durationMin !== null && !(Number.isInteger(e.durationMin) && e.durationMin >= 1 && e.durationMin <= 1440)) return "Durée invalide (1 à 1 440 minutes).";
  if (e.link && !/^https?:\/\/\S+$/i.test(e.link)) return "Le lien commence par https://.";
  if (e.note && e.note.length > NOTE_MAX) return `La note fait ${NOTE_MAX} caractères au plus.`;
  if (e.quote && e.quote.length > QUOTE_MAX) return `La citation fait ${QUOTE_MAX} caractères au plus.`;
  return null;
}

/** Écrit une échéance (créée avec son identifiant par l'app, ou modifiée, ou cochée « fait »). */
export async function saveEcheance(e: Echeance): Promise<ActionResult> {
  const problem = echeanceProblem(e);
  if (problem) return { ok: false, error: problem };
  return attempt((sb) => writeEcheance(sb, e));
}

export async function removeEcheance(id: string): Promise<ActionResult> {
  if (!UUID_RE.test(id)) return { ok: false, error: "Échéance introuvable." };
  return attempt((sb) => removeEcheanceRow(sb, id));
}

/* ------------------------------------------------------------------------- */
/* Leviers (migration 185)                                                    */
/* ------------------------------------------------------------------------- */

/** Écrit un levier (créé avec son identifiant par l'app, ou modifié). */
export async function saveLevier(l: Levier): Promise<ActionResult> {
  const problem = levierProblem(l);
  if (problem) return { ok: false, error: problem };
  return attempt((sb) => writeLevier(sb, l));
}

export async function removeLevier(id: string): Promise<ActionResult> {
  if (!UUID_RE.test(id)) return { ok: false, error: "Levier introuvable." };
  return attempt((sb) => removeLevierRow(sb, id));
}

/** Les alias explicites du Réseau, par organisation (rattachement d'un bilan). */
export async function fetchAliasGroups(): Promise<string[][]> {
  const sb = await serverSupabase();
  return sb ? readEcheanceAliasGroups(sb) : [];
}

/** Relit un job du compte : Réglages suit le recalcul du classement jusqu'à sa fin. */
export async function fetchLlmJob(jobId: string): Promise<LlmJob | null> {
  try {
    const sb = await serverSupabase();
    return sb && /^[0-9a-f-]{36}$/i.test(jobId) ? await readLlmJob(sb, jobId) : null;
  } catch {
    return null;
  }
}

/** Enfile un job ; un refus est journalisé (type seulement, jamais de contenu) et rend null. */
async function enqueueOrLog(sb: SupabaseClient, kind: LlmJobKind, payload: Record<string, unknown>): Promise<LlmJob | null> {
  try {
    return await enqueueViaRpc(sb, kind, payload);
  } catch (err) {
    console.warn(`[kairo/llm] job ${kind} non enfilé :`, err instanceof Error ? err.message : err);
    return null;
  }
}

/** RPC `llm_job_enqueue` (018) : un seul job ouvert par type, renvoyé tel quel s'il existe. */
async function enqueueViaRpc(
  sb: SupabaseClient,
  kind: LlmJobKind,
  payload: Record<string, unknown>,
): Promise<LlmJob | null> {
  const { data, error } = await sb.rpc("llm_job_enqueue", { p_kind: kind, p_payload: payload });
  if (error) throw new Error(error.message);
  const row = (Array.isArray(data) ? data[0] : data) as Parameters<typeof toLlmJob>[0] | null;
  return row ? toLlmJob(row) : null;
}

/**
 * Texte de l'annonce, lu à l'ouverture de la fiche — le snapshot initial ne
 * l'embarque pas (36 Mo sur 14 000 offres). Rendu tel que la source l'a donné
 * (Markdown, HTML, texte) : la fiche le lit en blocs sûrs (`lib/annonce-text.ts`).
 * Chaîne vide si l'offre n'en a pas (ou n'existe plus).
 */
export async function fetchDescription(opportunityId: string): Promise<string> {
  const sb = await serverSupabase();
  if (!sb) {
    return MOCK_OPPORTUNITIES.find((o) => o.id === opportunityId)?.description ?? "";
  }
  const { data, error } = await sb
    .from("opportunity")
    .select("description")
    .eq("id", opportunityId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data as { description: string | null } | null)?.description ?? "";
}

/**
 * Éligibilité du compte pour une offre, lue à l'ouverture de la fiche (`lib/eligibility.ts`).
 * `null` : annonce jamais analysée. Sans base (démo) : celle des fixtures.
 */
export async function fetchEligibility(opportunityId: string): Promise<Eligibility | null> {
  const sb = await serverSupabase();
  if (!sb) return MOCK_ELIGIBILITY[opportunityId] ?? MOCK_RESEARCH_PROGRAMS.find((p) => p.opportunity.id === opportunityId)?.eligibility ?? null;
  return supabaseEligibility(sb, opportunityId);
}

/**
 * Ce que la page officielle d'un programme de recherche dit (fiche), lu sous la session du compte.
 * `null` : jamais lue. Sans base (démo) : les vraies lectures de la démo.
 */
export async function fetchResearchFacts(opportunityId: string): Promise<ResearchFacts | null> {
  const sb = await serverSupabase();
  if (!sb) return MOCK_RESEARCH_PROGRAMS.find((p) => p.opportunity.id === opportunityId)?.facts ?? null;
  return readResearchFacts(sb, opportunityId);
}

const TIER_IDS = new Set<string>([...SCORE_TIERS, ...HIDDEN_TIERS].map((t) => t.id));
const GROUP_MODES = new Set(["tier", "due", "age", "company", "location", "none"]);
const DUE_IDS = new Set<string>(DUE_OPTIONS.map((o) => o.id));
/** Fenêtre maximale servie en un appel (« Afficher plus » avance par pages de 120). */
const MAX_WINDOW = 1000;
/** Bornes des listes passées par le navigateur (une action serveur est un point d'entrée public). */
const MAX_LIST = 2000;

/** Une action serveur reçoit ce que le navigateur envoie : on ne garde que des valeurs connues. */
function checkedInboxRequest(query: InboxQuery, win: InboxWindow): { query: InboxQuery; win: InboxWindow } {
  const strings = (v: unknown, max = MAX_LIST): string[] =>
    Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, max) : [];
  if (!isSpace(query.space)) throw new Error("espace inconnu");
  if (!isInboxSort(query.sort) || !GROUP_MODES.has(query.group) || !DUE_IDS.has(query.due)) throw new Error("réglages de vue inconnus");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(query.today) || Number.isNaN(Date.parse(query.lastVisitAt))) throw new Error("horloge de vue invalide");
  const tiers = strings(query.tiers).filter((t) => TIER_IDS.has(t)) as InboxQuery["tiers"];
  return {
    query: {
      space: query.space,
      sort: query.sort,
      group: query.group,
      tiers,
      kinds: query.kinds === null ? null : (strings(query.kinds, 20) as InboxQuery["kinds"]),
      sources: query.sources === null ? null : strings(query.sources, 200),
      due: query.due,
      onlyNew: query.onlyNew === true,
      onlyIds: query.onlyIds === null ? null : strings(query.onlyIds).filter((id) => /^[0-9a-f-]{36}$/i.test(id)),
      collapsed: strings(query.collapsed),
      today: query.today,
      lastVisitAt: query.lastVisitAt,
    },
    win: {
      offset: Math.max(0, Math.floor(Number(win.offset) || 0)),
      limit: Math.min(MAX_WINDOW, Math.max(1, Math.floor(Number(win.limit) || 1))),
    },
  };
}

/**
 * Vue de l'Inbox pour les réglages de l'écran : compteurs, groupes et lignes de
 * la fenêtre seulement (RPC `inbox_view`). Appelée à chaque changement de tri, de
 * filtre, de groupe replié et par « Afficher plus ».
 */
export async function fetchInboxView(query: InboxQuery, win: InboxWindow): Promise<InboxView> {
  const checked = checkedInboxRequest(query, win);
  const sb = await serverSupabase();
  if (!sb) return mockInboxView(checked.query, checked.win);
  return supabaseInboxView(sb, checked.query, checked.win);
}

/** Aujourd'hui : signaux à échéance et meilleurs signaux à trier d'un espace. */
export async function fetchTodaySlice(space: Space): Promise<TodaySlice> {
  if (!isSpace(space)) throw new Error("espace inconnu");
  const sb = await serverSupabase();
  if (!sb) return mockTodaySlice(space);
  return supabaseTodaySlice(sb, space);
}

/** Résultats de ⌘K : les offres, et celles dont l'annonce est retirée (125), à ranger dessous. */
export interface SearchResult {
  rows: Opportunity[];
  expired: Record<string, OfferExpiry>;
}

/**
 * Recherche ⌘K sur l'ensemble du catalogue (titre ou société, chaque mot),
 * pas seulement les offres du snapshot : écartées et non scorées comprises,
 * quel que soit l'espace. Lancée à la frappe, jamais au chargement initial.
 * Les annonces retirées sont dites (sans la 125 : aucune). Fixtures : même filtre, en mémoire.
 */
export async function searchOpportunities(query: string): Promise<SearchResult> {
  const sb = await serverSupabase();
  if (!sb) {
    const rows = mockSearchOpportunities(query);
    return { rows, expired: Object.fromEntries(rows.flatMap((r) => (MOCK_OFFER_EXPIRIES[r.id] ? [[r.id, MOCK_OFFER_EXPIRIES[r.id]]] : []))) };
  }
  const rows = await supabaseSearchOpportunities(sb, query);
  return { rows, expired: await readOfferExpiries(sb, rows.map((r) => r.id)) };
}

export type ManualAddActionResult =
  | { ok: true; result: ManualAddResult }
  | { ok: false; error: string };

export type OnboardingActionResult =
  | { ok: true }
  | { ok: false; errors: OnboardingErrors }
  | { ok: false; error: string };

const ONBOARDING_FAILURE = "Ta réponse n'a pas pu être enregistrée. Réessaie dans un instant.";

/**
 * Une étape de l'accueil : son morceau du profil, enregistré tout de suite (un onglet fermé ne
 * perd rien). Aucun job : le worker ne note ni ne reclasse un compte dont l'accueil n'est pas
 * fini (scoring/account.py) — tout part à la fin. Un compte qui a fini son accueil n'est jamais
 * modifié d'ici (onglet resté ouvert) : Réglages est l'endroit pour changer son profil.
 */
export async function saveOnboardingStep(
  step: OnboardingStep,
  patch: OnboardingPatch,
  targets?: unknown,
): Promise<OnboardingActionResult> {
  try {
    const sb = await serverSupabase();
    if (!sb) return { ok: true }; // démo : rien à enregistrer
    const current = await readOwnProfile(sb);
    if (current.onboarded) return { ok: true };
    const next = applyOnboardingPatch(current, patch);
    if (!next.ok) return { ok: false, errors: next.errors };
    if (Object.keys(patch).length > 0) await persistProfile(sb, next.profile);
    // Entreprises cibles (175) : facultatives, jamais bloquantes — un échec se journalise, Réglages les reprend.
    if (targets !== undefined) {
      await writeCompanyTargets(sb, targetsFromPayload(targets)).catch((err: unknown) =>
        console.error("[kairo/bienvenue] entreprises cibles non enregistrées :", err instanceof Error ? err.message : err),
      );
    }
    return { ok: true };
  } catch (err) {
    console.error(`[kairo/bienvenue] étape ${step} non enregistrée :`, err instanceof Error ? err.message : err);
    return { ok: false, error: ONBOARDING_FAILURE };
  }
}

/**
 * Fin de l'accueil : le profil est marqué fini (l'app s'ouvre). Chaque étape a déjà enregistré
 * son morceau ; rien n'est revalidé ici, sinon ce que la personne vient d'envoyer. Puis la
 * première notation et le reclassement. Un enfilement qui échoue n'annule pas la fin : il est journalisé.
 */
export async function finishOnboarding(patch: OnboardingPatch = {}): Promise<OnboardingActionResult> {
  try {
    const sb = await serverSupabase();
    if (!sb) return { ok: true }; // démo : rien à enregistrer
    const current = await readOwnProfile(sb);
    if (current.onboarded) return { ok: true };
    const next = applyOnboardingPatch(current, patch);
    if (!next.ok) return { ok: false, errors: next.errors };
    await persistProfile(sb, next.profile, { onboarding: true });
    // `rerank` : les copies d'une même annonce se rangent derrière une seule ligne, sans IA.
    // `rescore` : la notation des offres POUR CE COMPTE (`score` note le scan du jour, à Ben
    // seul) ; elle écrit chaque note déjà corrigée par le profil enregistré.
    await enqueueOrLog(sb, "rerank", { reason: "onboarding" });
    await enqueueOrLog(sb, "rescore", { reason: "onboarding" });
    return { ok: true };
  } catch (err) {
    console.error("[kairo/bienvenue] profil non enregistré :", err instanceof Error ? err.message : err);
    return { ok: false, error: "Ton profil n'a pas pu être enregistré. Réessaie dans un instant." };
  }
}

/** Une offre de l'écran de fin : notée pour ce compte, avec la raison de sa note. */
export interface FirstOffer {
  id: string;
  title: string;
  company: string;
  location: string | null;
  space: string;
  score: number;
  reason: string | null;
}

export interface FirstOffers {
  offers: FirstOffer[];
  /** Une notation demandée à l'accueil tourne encore (ou attend son tour). */
  pending: boolean;
  /** La notation a échoué : on le dit, l'app s'ouvre quand même. */
  failed: boolean;
}
/* `space` d'une offre : l'espace de l'app (`stages`…), pas son nom en base. */

function spaceOfDb(value: string): string {
  return (Object.entries(DB_SPACE).find(([, db]) => db === value)?.[0] as string | undefined) ?? "stages";
}

/**
 * Fin de l'accueil : les premières offres vraiment notées pour ce profil (`my_opportunity`, la
 * lecture du compte), dans les espaces choisis. Rien d'inventé : sans note, une liste vide et
 * l'état de la notation.
 */
export async function onboardingFirstOffers(spaces: string[]): Promise<FirstOffers> {
  const sb = await serverSupabase();
  if (!sb) return { offers: [], pending: false, failed: false };
  const wanted = spaces.filter(isSpace).map((space) => DB_SPACE[space]);
  let q = sb
    .from("my_opportunity")
    .select("id,space,title,company,location,score,score_reason")
    .is("expired_at", null)
    .gt("score", 0)
    .order("score", { ascending: false, nullsFirst: false })
    .order("scraped_at", { ascending: false })
    .limit(5);
  if (wanted.length > 0) q = q.in("space", wanted);
  const [rows, job] = await Promise.all([
    q,
    sb.from("llm_job").select("status").eq("kind", "rescore").order("created_at", { ascending: false }).limit(1),
  ]);
  const status = (job.data as { status: string }[] | null)?.[0]?.status ?? null;
  const offers = ((rows.data ?? []) as { id: string; space: string; title: string; company: string; location: string | null; score: number; score_reason: string | null }[]).map(
    (r) => ({ id: r.id, title: r.title, company: r.company, location: r.location, space: spaceOfDb(r.space), score: r.score, reason: r.score_reason }),
  );
  return {
    offers: rows.error ? [] : offers,
    pending: status === "queued" || status === "waiting" || status === "running",
    failed: status === "failed",
  };
}

/**
 * « Ajouter » du kanban : crée l'offre (ou retrouve celle déjà en base) et sa
 * candidature dans la colonne choisie, côté serveur — pas de mutation optimiste
 * ici : l'id et l'empreinte de dédoublonnage naissent en base.
 */
export async function addManualOpportunity(
  input: ManualOpportunityInput,
): Promise<ManualAddActionResult> {
  try {
    const sb = await serverSupabase();
    const result = sb ? await persistManualOpportunity(sb, input) : await mockManualAdd(input);
    return { ok: true, result };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}


/* ------------------------------------------------------------------------- */
/* « Ton réseau ici » (migrations 013 → 024) — RPC `public.reseau_*` seulement */
/* ------------------------------------------------------------------------- */

interface OfferContactRow {
  person_id: string;
  slug: string;
  person_name: string;
  organization_id: string;
  organization_name: string;
  relation_kind: string | null;
  start_date: string | null;
  end_date: string | null;
  evidence: string | null;
  role: string | null;
  is_primary: boolean;
  met_at: string | null;
  met_on: string | null;
  met_context: string | null;
  last_contact_at: string | null;
  last_interaction_at: string | null;
  last_interaction_title: string | null;
}

function mapOfferContact(r: OfferContactRow): OfferContact {
  return {
    personId: r.person_id,
    slug: r.slug,
    name: r.person_name,
    organizationId: r.organization_id,
    organizationName: r.organization_name,
    relationKind: relationFromDb(r.relation_kind),
    startDate: r.start_date,
    endDate: r.end_date,
    evidence: r.evidence,
    role: r.role,
    isPrimary: r.is_primary,
    metAt: r.met_at,
    metOn: r.met_on,
    metContext: r.met_context,
    lastContactAt: r.last_contact_at,
    lastInteractionAt: r.last_interaction_at,
    lastInteractionTitle: r.last_interaction_title,
  };
}

/**
 * Contacts que Ben connaît dans l'entreprise de l'offre (alias explicites
 * seulement), TOUS types de lien (y travaille, stage, ancien, connaît
 * quelqu'un). JAMAIS bloquant : RPC indisponible → `available: false`.
 */
export async function fetchOfferContacts(opportunityId: string): Promise<OfferContactsLookup> {
  try {
    const sb = await serverSupabase();
    if (!sb) {
      const opp = MOCK_OPPORTUNITIES.find((o) => o.id === opportunityId);
      const contacts = opp ? (MOCK_OFFER_CONTACTS[offerNetworkCacheKey(opp.company)] ?? []) : [];
      return { available: true, contacts };
    }
    const { data, error } = await sb.rpc("reseau_contacts_for_opportunity_v2", {
      p_opportunity_id: opportunityId,
    });
    if (error) {
      console.warn("[reseau] contacts de l'offre indisponibles :", error.message);
      return { available: false, contacts: [] };
    }
    // L'ordre vient de la base ; un lien « à préciser » (117) y est rangé avec les liens
    // indirects — on le passe derrière eux (tri stable : le reste de l'ordre ne bouge pas).
    const contacts = ((data ?? []) as OfferContactRow[]).map(mapOfferContact);
    return { available: true, contacts: contacts.sort((a, b) => relationRank(a.relationKind) - relationRank(b.relationKind)) };
  } catch (err) {
    console.warn("[reseau] contacts de l'offre indisponibles :", err);
    return { available: false, contacts: [] };
  }
}

/** Organisations du Réseau de Ben, pour « Lier à une organisation ». null = illisibles (≠ aucune). */
export async function fetchLinkableOrganizations(): Promise<LinkableOrganization[] | null> {
  try {
    const sb = await serverSupabase();
    if (!sb) return MOCK_LINKABLE_ORGANIZATIONS;
    const { data, error } = await sb.rpc("reseau_organizations");
    if (error) {
      console.warn("[reseau] organisations indisponibles :", error.message);
      return null;
    }
    return ((data ?? []) as { id: string; name: string; kind: string; contact_count: number }[]).map((o) => ({
      id: o.id,
      name: o.name,
      kind: ORG_KINDS.find((k) => k === o.kind) ?? "entreprise",
      contactCount: Number(o.contact_count),
    }));
  } catch (err) {
    console.warn("[reseau] organisations indisponibles :", err);
    return null;
  }
}

/** Crée l'alias employeur (texte libre de l'offre) → organisation du Réseau. Refusé si déjà lié ailleurs. */
export async function linkCompanyToOrganization(company: string, organizationId: string): Promise<ActionResult> {
  return attempt(async (sb) => {
    const { error } = await sb.rpc("reseau_link_company", {
      p_company: company,
      p_organization_id: organizationId,
    });
    if (error) throw new Error(error.message);
  });
}

/** Retire l'alias posé depuis Kairo (l'alias canonique = le nom de l'organisation, non retirable). */
export async function removeCompanyAlias(company: string): Promise<ActionResult> {
  return attempt(async (sb) => {
    const { error } = await sb.rpc("reseau_unlink_company", { p_company: company });
    if (error) throw new Error(error.message);
  });
}

/**
 * Enfile un job LLM pour l'utilisateur de la session : backend déduit de son
 * adresse (`backendFor`), jamais d'appel LLM depuis Vercel. Le worker du
 * backend (Mac de Ben pour claude-cli, serveur pour sdk) l'exécutera.
 */
export async function enqueueLlmJob(
  kind: LlmJobKind,
  payload: Record<string, unknown>,
): Promise<JobActionResult> {
  try {
    const sb = await serverSupabase();
    if (!sb) return { ok: true, job: null };
    // RPC idempotent (018/019) : backend décidé en SQL par kairo_is_owner(), un seul job
    // ouvert par type, renvoyé tel quel s'il existe. Vercel n'appelle jamais un LLM.
    return { ok: true, job: await enqueueViaRpc(sb, kind, payload) };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

/** Réglages → « Abonnement » : plan, quotas consommés, état Stripe. Propriétaire = jamais facturé. */
export interface BillingSummary {
  configured: boolean;
  owner: boolean;
  email: string | null;
  /** Abonnement en cours : la seule offre de Kairo (plus de plan gratuit). */
  subscribed: boolean;
  status: string;
  hasCustomer: boolean;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  cancelAt: string | null;
  trialEnd: string | null;
  quota: QuotaStatus | null;
  /** Stripe branché : le portail de gestion marche pour un abonné. */
  stripeEnabled: boolean;
  /** Un NOUVEL abonnement peut être souscrit (vente en règle : lib/billing.ts). */
  checkoutOpen: boolean;
}

/**
 * Le quota « candidatures aidées par l'IA » du compte pour le mois en cours — ce que la file
 * « À envoyer » dit AVANT de partir (décision de Ben du 12/10 : hors quota, le formulaire est
 * rempli par les règles seules, jamais refusé). Même lecture que le worker
 * (`scraper/copilot_worker.py`, `_budget`) : le registre `copilot_dossier` du mois, sous la RLS
 * du compte, et la limite de son plan. null : illisible — la file ne dit alors rien de l'IA.
 */
export async function fetchCopilotQuota(): Promise<AiQuota | null> {
  const sb = await serverSupabase();
  if (!sb) return null;
  try {
    // Le propriétaire est servi par son abonnement (claude-cli) : pas de quota.
    if (await isOwner(sb)) return { unlimited: true, limit: 0, aided: [] };
    const me = await billingIdentity(sb);
    if (!me) return null;
    const sub = await subscriptionOf(sb, me.userId);
    const now = new Date();
    const month = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString().slice(0, 10);
    const { data, error } = await sb.from("copilot_dossier").select("application_id").eq("user_id", me.userId).eq("month", month);
    if (error) return null;
    return {
      unlimited: false,
      // Sans abonnement : aucune candidature aidée par l'IA (règles seules).
      limit: sub.subscribed ? limitsFor(sub.limits).apply_dossiers_per_month : 0,
      aided: ((data ?? []) as { application_id: string }[]).map((r) => r.application_id),
    };
  } catch {
    return null;
  }
}

/**
 * Ce que la file « À envoyer » lit de ses offres en plus de leur carte, sous la RLS du compte :
 * les relevés de SON classement (`rank_flags`, migration 092 — un stage qui exige un niveau
 * au-dessus du sien passe derrière) et le plafond de candidatures que l'annonce énonce
 * (`apply_limit`, migration 111). Ce qui ne se lit pas (panne, migration pas encore appliquée)
 * manque, simplement : la file n'en dit alors rien.
 */
export async function fetchQueueFacts(opportunityIds: string[]): Promise<QueueFacts> {
  const ids = [...new Set(opportunityIds)].filter((id) => typeof id === "string" && /^[0-9a-f-]{36}$/i.test(id)).slice(0, 500);
  const facts: QueueFacts = {};
  if (ids.length === 0) return facts;
  try {
    const sb = await serverSupabase();
    if (!sb) return facts;
    const [flags, caps, expiries, apps] = await Promise.all([
      sb.from("my_opportunity").select("id,rank_flags,url,source,duplicate_of").in("id", ids),
      sb.from("opportunity").select("id,apply_limit,apply_limit_quote").in("id", ids).not("apply_limit", "is", null),
      // Annonces retirées (125) : elles sortent de la file. Sans la 125 : aucune.
      readOfferExpiries(sb, ids),
      // Les candidatures de ces offres, pour leur formulaire officiel : lues avec le reste plutôt qu'après.
      sb.from("application").select("id,opportunity_id").in("opportunity_id", ids),
    ]);
    const offers = (flags.error ? [] : (flags.data ?? [])) as { id: string; rank_flags: unknown; url: string | null; source: string | null; duplicate_of: string | null }[];
    for (const row of offers) {
      facts[row.id] = { rankFlags: Array.isArray(row.rank_flags) ? row.rank_flags.filter((f): f is string => typeof f === "string") : [] };
    }
    // Offres vues sur un agrégateur : leur formulaire officiel, s'il est connu (lib/official-form.ts).
    for (const [id, official] of await officialOf(sb, offers, apps)) facts[id] = { ...facts[id], official };
    for (const row of (caps.error ? [] : (caps.data ?? [])) as { id: string; apply_limit: unknown; apply_limit_quote: unknown }[]) {
      const max = row.apply_limit;
      // Jamais un plafond sans la phrase de l'annonce qui le dit.
      if (typeof max !== "number" || !Number.isInteger(max) || max < 1 || typeof row.apply_limit_quote !== "string" || !row.apply_limit_quote.trim()) continue;
      facts[row.id] = { ...facts[row.id], applyLimit: { max, quote: row.apply_limit_quote.trim() } };
    }
    for (const [id, expired] of Object.entries(expiries)) facts[id] = { ...facts[id], expired };
  } catch {
    // Illisible : la file garde son ordre par note et échéance.
  }
  return facts;
}

/**
 * Le formulaire officiel des offres SUIVIES de la liste (identifiant d'offre → cible), sous la
 * RLS du compte : voir `officialTargets`.
 */
async function officialOf(
  sb: SupabaseClient,
  offers: OfferLine[],
  applications: { data: unknown; error: unknown },
): Promise<Map<string, { url: string; source: string | null }>> {
  const found = new Map<string, { url: string; source: string | null }>();
  if (offers.length === 0) return found;
  // `applications` : les candidatures des offres demandées, lues en même temps qu'elles ; on garde celles des offres lisibles.
  const known = new Set(offers.map((o) => o.id));
  const rows = (applications.error ? [] : (applications.data ?? [])) as { id: string; opportunity_id: string }[];
  const apps = rows.filter((a) => known.has(a.opportunity_id));
  const targets = await officialTargets(sb, apps, offers);
  for (const app of apps) {
    const target = targets.get(app.id);
    if (target) found.set(app.opportunity_id, { url: target.url, source: target.source });
  }
  return found;
}

/** Ce que la fiche montre du formulaire officiel d'une offre vue sur un agrégateur. */
export interface OfficialFormState {
  /** L'adresse donnée par la personne pour cette candidature. */
  chosen: string | null;
  /** La même annonce, tenue d'une page carrière par le catalogue : c'est elle qui s'ouvrira. */
  kept: { url: string; source: string | null } | null;
  /** Les annonces officielles du même employeur, les plus proches d'abord — à choisir, jamais choisies pour elle. */
  candidates: OfficialCandidate[];
}

/**
 * Le formulaire officiel d'une candidature dont l'offre vient d'un agrégateur. null : rien à
 * montrer (l'offre n'en vient pas, la migration 112 n'est pas appliquée, lecture impossible).
 */
/** Annonces officielles d'un employeur lues avant de les classer : assez pour un grand groupe, les six plus proches sont montrées. */
const CANDIDATES_READ = 400;

export async function fetchOfficialForm(applicationId: string | null, opportunityId: string): Promise<OfficialFormState | null> {
  try {
    const sb = await serverSupabase();
    if (!sb) {
      // Sans base (données d'exemple) : les autres annonces de la même société, pour voir le bloc.
      const mock = MOCK_OPPORTUNITIES.find((o) => o.id === opportunityId);
      if (!mock || aggregatorOf(mock.url) === null) return null;
      const same = MOCK_OPPORTUNITIES.filter((o) => o.id !== mock.id && o.company === mock.company).map((o) => ({ id: o.id, title: o.title, location: o.location, url: o.url }));
      return { chosen: null, kept: null, candidates: rankCandidates(mock, same).slice(0, 6) };
    }
    if ((applicationId !== null && !/^[0-9a-f-]{36}$/i.test(applicationId)) || !/^[0-9a-f-]{36}$/i.test(opportunityId)) return null;
    const own = await sb.from("my_opportunity").select("id,title,location,url,source,duplicate_of,cluster_key").eq("id", opportunityId).maybeSingle();
    const offer = own.data as (OfferLine & { title: string; location: string | null; cluster_key: string | null }) | null;
    if (own.error || !offer || aggregatorOf(offer.url) === null) return null;
    // Pas encore de candidature : rien n'a pu être donné, mais la table doit exister pour qu'on sache.
    const given = await sb.from("application_official_form").select("url").eq("application_id", applicationId ?? "00000000-0000-4000-8000-000000000000").maybeSingle();
    if (given.error) return null; // table absente (112) : la fiche n'en dit rien
    const keptRow = offer.duplicate_of ? await sb.from("my_opportunity").select("id,url,source").eq("id", offer.duplicate_of).maybeSingle() : null;
    const kept = officialTarget(offer, { kept: (keptRow?.data as OfferLine | null) ?? null });
    const like = employerLikeOf(offer.cluster_key);
    const same = like
      ? await sb.from("my_opportunity").select("id,title,location,url").like("cluster_key", like).like("source", "ats:%").is("duplicate_of", null).neq("id", offer.id).limit(CANDIDATES_READ)
      : null;
    const candidates = rankCandidates(offer, ((same?.error ? [] : (same?.data ?? [])) as OfficialCandidate[])).slice(0, 6);
    return { chosen: (given.data as { url: string } | null)?.url ?? null, kept: kept ? { url: kept.url, source: kept.source } : null, candidates };
  } catch {
    return null;
  }
}

/**
 * La personne dit où candidater (`url`), ou retire ce qu'elle avait dit (`null`). Vérifiée ici
 * et par la base : https, jamais un agrégateur, seulement sur SA candidature (RLS, 112).
 */
export async function saveOfficialForm(applicationId: string, url: string | null): Promise<ActionResult> {
  const problem = url === null ? null : officialUrlProblem(url);
  if (problem) return { ok: false, error: problem };
  try {
    const sb = await serverSupabase();
    if (!sb) return { ok: true };
    if (!/^[0-9a-f-]{36}$/i.test(applicationId)) return { ok: false, error: "Candidature introuvable." };
    const { error } =
      url === null
        ? await sb.from("application_official_form").delete().eq("application_id", applicationId)
        : await sb.from("application_official_form").upsert({ application_id: applicationId, url: url.trim(), chosen_at: new Date().toISOString() }, { onConflict: "application_id" });
    if (error) return { ok: false, error: "Cette adresse n'a pas pu être enregistrée. Réessaie dans un instant." };
    return { ok: true };
  } catch {
    return { ok: false, error: "Cette adresse n'a pas pu être enregistrée. Réessaie dans un instant." };
  }
}

export type ApplyStatsResult =
  | { ok: true; rows: StatRow[] }
  /** `forbidden` : pas le propriétaire. `unavailable` : la migration 093 n'est pas appliquée. */
  | { ok: false; reason: "forbidden" | "unavailable" | "error" };

/**
 * Taux de réussite de « Candidater » par plateforme, tous comptes (page d'administration).
 * Réservé au propriétaire : gardé ici (`isOwner`) ET dans la fonction SQL — masquer la section
 * ne protège rien. Des comptes seulement : aucune candidature n'y est nommée.
 */
export async function fetchApplyStats(days: number): Promise<ApplyStatsResult> {
  const sb = await serverSupabase();
  // Sans Supabase (fixtures) : des chiffres d'exemple, comme le reste de l'app.
  if (!sb) return { ok: true, rows: parseStats(MOCK_APPLY_STATS) };
  const window = Number.isInteger(days) ? Math.min(365, Math.max(1, days)) : 30;
  // La question « propriétaire ? » part avec la lecture (chantier perf-donnees, 27/11) : la fonction SQL
  // refuse elle-même tout autre compte (093), rien n'est rendu avant la réponse.
  const [owner, { data, error }] = await Promise.all([isOwner(sb), sb.rpc("apply_platform_stats", { p_days: window })]);
  if (!owner) return { ok: false, reason: "forbidden" };
  if (error) {
    const missing = ["PGRST202", "42883"].includes(String((error as { code?: string }).code ?? ""));
    return { ok: false, reason: missing ? "unavailable" : "error" };
  }
  return { ok: true, rows: parseStats(data) };
}

export type LaunchStatsResult =
  | { ok: true; stats: LaunchStats }
  /** `forbidden` : pas le propriétaire. `unavailable` : la migration 191 n'est pas appliquée. */
  | { ok: false; reason: "forbidden" | "unavailable" | "error" };

/**
 * Compteur de lancement (Réglages, propriétaire) : inscriptions par jour et par source,
 * activés, actifs à J7. Gardé ici (`isOwner`) ET dans la fonction SQL (migration 191).
 * Des agrégats seulement : aucun compte n'y est nommé.
 */
export async function fetchLaunchStats(): Promise<LaunchStatsResult> {
  const sb = await serverSupabase();
  if (!sb) return { ok: true, stats: parseLaunchStats(MOCK_LAUNCH_STATS) };
  // En parallèle, comme `fetchApplyStats` : la fonction SQL refuse tout autre compte (191, 210).
  const [owner, { data, error }] = await Promise.all([isOwner(sb), sb.rpc("launch_stats", { p_since: LAUNCH_SINCE })]);
  if (!owner) return { ok: false, reason: "forbidden" };
  if (error) {
    const missing = ["PGRST202", "42883"].includes(String((error as { code?: string }).code ?? ""));
    return { ok: false, reason: missing ? "unavailable" : "error" };
  }
  return { ok: true, stats: parseLaunchStats(data) };
}

export type SentinelRunsResult =
  | { ok: true; runs: HealthRun[] }
  /** `forbidden` : pas le propriétaire. `unavailable` : la migration 210 n'est pas appliquée. */
  | { ok: false; reason: "forbidden" | "unavailable" | "error" };

/**
 * Santé (Réglages, propriétaire) : les 48 derniers passages de la sentinelle (docs/SENTINELLE.md).
 * Gardé ici (`isOwner`) ET par la RLS de `sentinel_run` (migration 210).
 */
export async function fetchSentinelRuns(): Promise<SentinelRunsResult> {
  const sb = await serverSupabase();
  if (!sb) return { ok: true, runs: parseRuns(MOCK_SENTINEL_RUNS) };
  // En parallèle, comme `fetchApplyStats` : la RLS de `sentinel_run` ne montre rien à un autre compte (210).
  const [owner, { data, error }] = await Promise.all([
    isOwner(sb),
    sb.from("sentinel_run").select("started_at, ok, version, steps").order("started_at", { ascending: false }).limit(48),
  ]);
  if (!owner) return { ok: false, reason: "forbidden" };
  if (error) {
    const missing = ["PGRST205", "42P01"].includes(String((error as { code?: string }).code ?? ""));
    return { ok: false, reason: missing ? "unavailable" : "error" };
  }
  return { ok: true, runs: parseRuns(data) };
}

export async function fetchBillingSummary(): Promise<BillingSummary> {
  const empty: BillingSummary = {
    configured: false, owner: true, email: null, subscribed: false, status: "none", hasCustomer: false,
    currentPeriodEnd: null, cancelAtPeriodEnd: false, cancelAt: null, trialEnd: null, quota: null, stripeEnabled: false, checkoutOpen: false,
  };
  if (!supabaseConfigured) return empty;
  if (devAuthEnabled((await headers()).get("host"))) return { ...empty, configured: true, email: allowedEmail() || null };
  const sb = await createServerSupabase();
  const me = await billingIdentity(sb);
  if (!me) return { ...empty, configured: true };
  if (me.owner) return { ...empty, configured: true, owner: true, email: me.email, stripeEnabled: billingEnabled() };
  const sub = await subscriptionOf(sb, me.userId);
  const quota = sub.subscribed ? await quotaOf(sb, me.userId, sub) : null;
  return {
    configured: true, owner: false, email: me.email, subscribed: sub.subscribed, status: sub.status,
    hasCustomer: Boolean(sub.stripeCustomerId), currentPeriodEnd: sub.currentPeriodEnd,
    cancelAtPeriodEnd: sub.cancelAtPeriodEnd, cancelAt: sub.cancelAt, trialEnd: sub.trialEnd,
    quota, stripeEnabled: billingEnabled(), checkoutOpen: checkoutClosedReason() === null,
  };
}
