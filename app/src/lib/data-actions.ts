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
  persistApplication,
  persistManualOpportunity,
  persistProfile,
  removeApplication,
  supabaseHiddenOpportunities,
  supabaseSearchOpportunities,
  type ManualAddResult,
  type ManualOpportunityInput,
} from "./data";
import { devAuthEnabled } from "./dev-auth";
import { htmlToText } from "./html-text";
import { MOCK_OPPORTUNITIES } from "./mock-data";
import { supabaseConfigured } from "./supabase";
import { createDevServiceSupabase } from "./supabase-dev";
import { createServerSupabase } from "./supabase-server";
import type { Activity, Application, Opportunity, Profile, Space } from "./types";

export type ActionResult = { ok: true } | { ok: false; error: string };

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

export async function saveProfile(profile: Profile): Promise<ActionResult> {
  return attempt((sb) => persistProfile(sb, profile));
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

