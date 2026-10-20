import type { SupabaseClient } from "@supabase/supabase-js";
import {
  APPLICATION_COLUMNS,
  DETAIL_COLUMNS,
  LIST_COLUMNS,
  OPPORTUNITY_VIEW,
  type OpportunityDetailRow,
  type OpportunityRow,
  type TrackedApplicationRow,
} from "./columns.js";
import { ilikePattern, likeContains, searchWords } from "./search-words.js";

function unwrap<T>(result: { data: T | null; error: { message: string } | null }): T | null {
  if (result.error) throw new Error(result.error.message);
  return result.data;
}

export interface BestOpportunitiesFilters {
  kind?: string;
  pays?: string;
  entreprise?: string;
  scoreMin: number;
  limite: number;
}

/**
 * Meilleures offres du compte : la même vue (`my_opportunity`) et le même tri que l'Inbox
 * (score desc), filtrée sans jamais recalculer une note (docs/RANKING.md).
 */
export async function bestOpportunities(sb: SupabaseClient, f: BestOpportunitiesFilters): Promise<OpportunityRow[]> {
  let q = sb.from(OPPORTUNITY_VIEW).select(LIST_COLUMNS).is("expired_at", null).gte("score", f.scoreMin);
  if (f.kind) q = q.eq("kind", f.kind);
  if (f.pays) q = q.ilike("location", likeContains(f.pays));
  if (f.entreprise) q = q.ilike("company", likeContains(f.entreprise));
  const { data, error } = await q
    .order("score", { ascending: false, nullsFirst: false })
    .order("scraped_at", { ascending: false })
    .limit(f.limite);
  if (error) throw new Error(error.message);
  return (data ?? []) as unknown as OpportunityRow[];
}

/** Détail d'une offre — null si absente ou hors de la lecture du compte (RLS). */
export async function opportunityDetail(sb: SupabaseClient, id: string): Promise<OpportunityDetailRow | null> {
  const result = await sb.from(OPPORTUNITY_VIEW).select(DETAIL_COLUMNS).eq("id", id).maybeSingle();
  return unwrap<OpportunityDetailRow>(result as never);
}

export interface DeadlineFilters {
  jours: number;
  limite: number;
  today: string; // AAAA-MM-JJ
}

/** Offres dont l'échéance de candidature tombe dans les N prochains jours — jamais une offre retirée. */
export async function upcomingDeadlines(sb: SupabaseClient, f: DeadlineFilters): Promise<OpportunityRow[]> {
  const until = new Date(`${f.today}T00:00:00Z`);
  until.setUTCDate(until.getUTCDate() + f.jours);
  const { data, error } = await sb
    .from(OPPORTUNITY_VIEW)
    .select(LIST_COLUMNS)
    .is("expired_at", null)
    .not("deadline", "is", null)
    .gte("deadline", f.today)
    .lte("deadline", until.toISOString().slice(0, 10))
    .order("deadline", { ascending: true })
    .limit(f.limite);
  if (error) throw new Error(error.message);
  return (data ?? []) as unknown as OpportunityRow[];
}

/** Candidatures suivies (hors « ignorées »), avec leur offre jointe — même lecture que le Pipeline. */
export async function trackedApplications(sb: SupabaseClient, limite: number): Promise<TrackedApplicationRow[]> {
  const embed = `${APPLICATION_COLUMNS}, opportunity:${OPPORTUNITY_VIEW}!opportunity_id(${LIST_COLUMNS})`;
  const { data, error } = await sb
    .from("application")
    .select(embed)
    .neq("status", "ignored")
    .order("updated_at", { ascending: false })
    .limit(limite);
  if (error) throw new Error(error.message);
  return (data ?? []) as unknown as TrackedApplicationRow[];
}

/** Recherche libre — chaque mot doit apparaître dans le titre ou la société (⌘K de l'app). */
export async function searchOpportunities(sb: SupabaseClient, query: string, limite: number): Promise<OpportunityRow[]> {
  const words = searchWords(query);
  if (words.length === 0) return [];
  let q = sb.from(OPPORTUNITY_VIEW).select(LIST_COLUMNS);
  for (const word of words) {
    const pattern = ilikePattern(word);
    q = q.or(`title.ilike.${pattern},company.ilike.${pattern}`);
  }
  const { data, error } = await q
    .order("score", { ascending: false, nullsFirst: false })
    .order("scraped_at", { ascending: false })
    .limit(limite);
  if (error) throw new Error(error.message);
  return (data ?? []) as unknown as OpportunityRow[];
}
