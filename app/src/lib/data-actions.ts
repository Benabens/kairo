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
  persistManualOpportunity,
  persistProfile,
  removeApplication,
  supabaseHiddenOpportunities,
  supabaseSearchOpportunities,
  type ManualAddResult,
  type ManualOpportunityInput,
} from "./data";
import { allowedEmail } from "./auth-guard";
import { billingEnabled } from "./billing-server";
import { billingIdentity, quotaOf, subscriptionOf } from "./billing-session";
import type { Plan, QuotaStatus } from "./plans";
import { devAuthEnabled } from "./dev-auth";
import type { LlmJobKind } from "./llm-routing";
import { htmlToText } from "./html-text";
import { MOCK_OPPORTUNITIES, MOCK_TRAME_CONTACTS, MOCK_TRAME_ORGANIZATIONS } from "./mock-data";
import { supabaseConfigured } from "./supabase";
import { createDevServiceSupabase } from "./supabase-dev";
import { createServerSupabase } from "./supabase-server";
import { trameCompanyKey } from "./trame";
import type {
  Activity,
  ApplicationEvent,
  Application,
  LlmJob,
  Opportunity,
  Profile,
  Space,
  TrameContact,
  TrameLookup,
  TrameOrganization,
} from "./types";
import { toLlmJob } from "./data";

export type ActionResult = { ok: true } | { ok: false; error: string };
/** Résultat d'une action qui peut enfiler un job LLM (`saveProfile`, `enqueueLlmJob`). */
export type JobActionResult = { ok: true; job: LlmJob | null } | { ok: false; error: string };

/** Client serveur du contexte courant, ou `null` sans config Supabase (fixtures). */
async function serverSupabase(): Promise<SupabaseClient | null> {
  if (!supabaseConfigured) return null;
  if (devAuthEnabled((await headers()).get("host"))) {
    const dev = createDevServiceSupabase();
    if (dev) return dev;
  }
  return createServerSupabase();
}

async function attempt(op: (sb: SupabaseClient) => Promise<void>): Promise<ActionResult> {
  try {
    const sb = await serverSupabase();
    if (sb) await op(sb);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function saveApplication(app: Application): Promise<ActionResult> {
  return attempt((sb) => persistApplication(sb, app));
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
 * Enregistre le profil ; si le changement rend les notes obsolètes (intitulé,
 * mots-clés recherchés ou exclus), enfile un job `rescore` — idempotent (RPC
 * `llm_job_enqueue`, migration 018), consommé par le worker du backend de
 * l'utilisateur. Un enfilement qui échoue (migration absente…) n'annule
 * jamais l'enregistrement du profil : il est journalisé, `job` reste null.
 */
export async function saveProfile(profile: Profile): Promise<JobActionResult> {
  try {
    const sb = await serverSupabase();
    if (!sb) return { ok: true, job: null };
    const stale = await persistProfile(sb, profile);
    if (!stale) return { ok: true, job: null };
    try {
      const job = await enqueueViaRpc(sb, "rescore", { reason: "profile_changed", max_stale: 500 });
      return { ok: true, job };
    } catch (err) {
      console.warn("[kairo/llm] job rescore non enfilé :", err instanceof Error ? err.message : err);
      return { ok: true, job: null };
    }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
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
 * l'embarque pas (36 Mo sur 14 000 offres). Les annonces HTML (Greenhouse)
 * sont converties en texte. Chaîne vide si l'offre n'en a pas (ou n'existe
 * plus).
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
  return htmlToText((data as { description: string | null } | null)?.description ?? "");
}

/**
 * Offres écartées (score 0) ou non scorées (NULL) d'un espace — hors du
 * snapshot initial, chargées quand l'Inbox passe sur « Tous ». En mode
 * fixtures tout est déjà dans le snapshot : rien à ajouter.
 */
export async function loadHiddenOpportunities(space: Space): Promise<Opportunity[]> {
  const sb = await serverSupabase();
  if (!sb) return [];
  return supabaseHiddenOpportunities(sb, space);
}

/**
 * Recherche ⌘K sur l'ensemble du catalogue (titre ou société, chaque mot),
 * pas seulement les offres du snapshot : écartées et non scorées comprises,
 * quel que soit l'espace. Lancée à la frappe, jamais au chargement initial.
 * Fixtures : même filtre, en mémoire.
 */
export async function searchOpportunities(query: string): Promise<Opportunity[]> {
  const sb = await serverSupabase();
  if (!sb) return mockSearchOpportunities(query);
  return supabaseSearchOpportunities(sb, query);
}

export type ManualAddActionResult =
  | { ok: true; result: ManualAddResult }
  | { ok: false; error: string };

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
/* Pont Kairo ↔ Trame (migration 013) — lecture par RPC de `public` seulement */
/* ------------------------------------------------------------------------- */

interface TrameContactRow {
  person_id: string;
  slug: string;
  person_name: string;
  organization_id: string;
  organization_name: string;
  relation_kind?: string | null;
  start_date?: string | null;
  end_date?: string | null;
  evidence?: string | null;
  role: string | null;
  is_primary: boolean;
  met_at: string | null;
  met_on: string | null;
  met_context: string | null;
  last_contact_at: string | null;
  last_interaction_at: string | null;
  last_interaction_title: string | null;
}

function mapTrameContact(r: TrameContactRow): TrameContact {
  return {
    personId: r.person_id,
    slug: r.slug,
    name: r.person_name,
    organizationId: r.organization_id,
    organizationName: r.organization_name,
    relationKind: (["current", "past", "intern", "knows_someone"] as const).find((k) => k === r.relation_kind) ?? "current",
    startDate: r.start_date ?? null,
    endDate: r.end_date ?? null,
    evidence: r.evidence ?? null,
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
 * quelqu'un) via la v2 du RPC (migration 023) ; tant qu'elle manque, la v1
 * (postes actuels). JAMAIS bloquant : pont absent → `available: false`.
 */
export async function fetchTrameContacts(opportunityId: string): Promise<TrameLookup> {
  try {
    const sb = await serverSupabase();
    if (!sb) {
      const opp = MOCK_OPPORTUNITIES.find((o) => o.id === opportunityId);
      const contacts = opp ? (MOCK_TRAME_CONTACTS[trameCompanyKey(opp.company)] ?? []) : [];
      return { available: true, contacts };
    }
    let { data, error } = await sb.rpc("trame_contacts_for_opportunity_v2", {
      p_opportunity_id: opportunityId,
    });
    if (error && /PGRST202|could not find the function/i.test(`${error.code ?? ""} ${error.message}`)) {
      ({ data, error } = await sb.rpc("trame_contacts_for_opportunity", { p_opportunity_id: opportunityId }));
    }
    if (error) {
      console.warn("[trame] contacts indisponibles :", error.message);
      return { available: false, contacts: [] };
    }
    return { available: true, contacts: ((data ?? []) as TrameContactRow[]).map(mapTrameContact) };
  } catch (err) {
    console.warn("[trame] contacts indisponibles :", err);
    return { available: false, contacts: [] };
  }
}

/** Organisations Trame de Ben, pour « lier une entreprise ». Vide si le pont est absent. */
export async function fetchTrameOrganizations(): Promise<TrameOrganization[]> {
  try {
    const sb = await serverSupabase();
    if (!sb) return MOCK_TRAME_ORGANIZATIONS;
    const { data, error } = await sb.rpc("trame_organizations");
    if (error) {
      console.warn("[trame] organisations indisponibles :", error.message);
      return [];
    }
    return ((data ?? []) as { id: string; name: string; kind: string; contact_count: number }[]).map(
      (o) => ({ id: o.id, name: o.name, kind: o.kind, contactCount: Number(o.contact_count) }),
    );
  } catch (err) {
    console.warn("[trame] organisations indisponibles :", err);
    return [];
  }
}

/** Crée l'alias employeur (texte libre de l'offre) → organisation du Réseau. Refusé si déjà lié ailleurs. */
export async function linkTrameCompany(company: string, organizationId: string): Promise<ActionResult> {
  return attempt(async (sb) => {
    const { error } = await sb.rpc("trame_link_company", {
      p_company: company,
      p_organization_id: organizationId,
    });
    if (error) throw new Error(error.message);
  });
}

/** Retire l'alias posé depuis Kairo (l'alias canonique = le nom de l'organisation, non retirable). */
export async function unlinkTrameCompany(company: string): Promise<ActionResult> {
  return attempt(async (sb) => {
    const { error } = await sb.rpc("trame_unlink_company", { p_company: company });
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
  plan: Plan;
  status: string;
  hasCustomer: boolean;
  currentPeriodEnd: string | null;
  trialEnd: string | null;
  quota: QuotaStatus | null;
  stripeEnabled: boolean;
}

export async function fetchBillingSummary(): Promise<BillingSummary> {
  const empty: BillingSummary = {
    configured: false, owner: true, email: null, plan: "free", status: "none", hasCustomer: false,
    currentPeriodEnd: null, trialEnd: null, quota: null, stripeEnabled: false,
  };
  if (!supabaseConfigured) return empty;
  if (devAuthEnabled((await headers()).get("host"))) return { ...empty, configured: true, email: allowedEmail() || null };
  const sb = await createServerSupabase();
  const me = await billingIdentity(sb);
  if (!me) return { ...empty, configured: true };
  if (me.owner) return { ...empty, configured: true, owner: true, email: me.email, stripeEnabled: billingEnabled() };
  const sub = await subscriptionOf(sb, me.userId);
  const quota = await quotaOf(sb, me.userId, sub);
  return {
    configured: true, owner: false, email: me.email, plan: sub.plan, status: sub.status,
    hasCustomer: Boolean(sub.stripeCustomerId), currentPeriodEnd: sub.currentPeriodEnd, trialEnd: sub.trialEnd,
    quota, stripeEnabled: billingEnabled(),
  };
}
