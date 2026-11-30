import type { SupabaseClient } from "@supabase/supabase-js";
import { fromDbError } from "../core/errors.js";
import {
  APPLICATION_COLUMNS,
  DETAIL_COLUMNS,
  LIST_COLUMNS,
  OPPORTUNITY_VIEW,
  type OpportunityDetailRow,
  type OpportunityRow,
  type TrackedApplicationRow,
} from "./columns.js";
import { type CountryFilter, resolveCountry } from "./pays.js";
import { ilikePattern, likeContains, searchWords } from "./search-words.js";

/** Erreur PostgREST → `KairoError` typée (le message brut va au journal, jamais au client). */
function unwrap<T>(result: { data: T | null; error: { message: string; code?: string } | null }): T | null {
  if (result.error) throw fromDbError(result.error);
  return result.data;
}

/**
 * Un pays reconnu (`resolveCountry`) se vérifie après coup sur `location` (frontière de mot) :
 * le préfiltre `.or()` est volontairement large, donc on lit plus large côté base pour compenser
 * les faux positifs que la vérification fine écarte, sans perdre de résultats légitimes.
 */
const PAYS_OVERFETCH_FACTOR = 5;
const PAYS_OVERFETCH_MAX = 200;

function paysFetchLimit(limite: number, hasCountry: boolean): number {
  return hasCountry ? Math.min(limite * PAYS_OVERFETCH_FACTOR, PAYS_OVERFETCH_MAX) : limite;
}

function filterByCountry<T extends { location: string }>(rows: T[], country: CountryFilter | null, limite: number): T[] {
  return country ? rows.filter((r) => country.matches(r.location)).slice(0, limite) : rows;
}

export interface BestOpportunitiesFilters {
  kind?: string;
  pays?: string;
  entreprise?: string;
  scoreMin: number;
  limite: number;
  inclureIgnorees?: boolean;
  excludeTracked?: boolean;
}

/**
 * Meilleures offres du compte : la même vue (`my_opportunity`) et le même tri que l'Inbox
 * (score desc), filtrée sans jamais recalculer une note (docs/RANKING.md).
 */
export async function bestOpportunities(sb: SupabaseClient, f: BestOpportunitiesFilters): Promise<OpportunityRow[]> {
  const country = f.pays ? resolveCountry(f.pays) : null;
  const query = () => {
    let q = sb.from(OPPORTUNITY_VIEW).select(LIST_COLUMNS).is("expired_at", null).gte("score", f.scoreMin);
    if (f.kind) q = q.eq("kind", f.kind);
    if (country) q = q.or(country.orExpr);
    else if (f.pays) q = q.ilike("location", likeContains(f.pays));
    if (f.entreprise) q = q.ilike("company", likeContains(f.entreprise));
    // `id` départage les ex aequo (même note, même `scraped_at` d'un upsert) : chaque fenêtre est une requête
    // à part, sans clé unique une offre pourrait sortir deux fois ou jamais.
    return q.order("score", { ascending: false, nullsFirst: false }).order("scraped_at", { ascending: false }).order("id");
  };
  if (!f.excludeTracked) {
    const { data, error } = await query().limit(country ? f.limite : paysFetchLimit(f.limite, false));
    if (error) throw fromDbError(error);
    return filterByCountry((data ?? []) as unknown as OpportunityRow[], country, f.limite).slice(0, f.limite);
  }
  // Sans les offres déjà suivies : d'abord les offres suivies du compte (quelques centaines d'identifiants),
  // puis le classement par fenêtres, jusqu'à en avoir assez. Avant : 5 000 offres lues à chaque appel pour en
  // garder une dizaine (egress, docs/egress.md). Même borne de 5 000 offres parcourues au plus.
  // PostgREST rend 1 000 lignes au plus par requête (max_rows) : les candidatures se lisent par pages.
  const followed = new Set<string>();
  for (let from = 0; from < TRACKED_MAX; from += PAGE_MAX) {
    let applications = sb.from("application").select("opportunity_id");
    if (f.inclureIgnorees) applications = applications.neq("status", "ignored");
    const { data: tracked, error: trackedError } = await applications.order("opportunity_id").range(from, from + PAGE_MAX - 1);
    if (trackedError) throw fromDbError(trackedError);
    const rows = (tracked ?? []) as { opportunity_id: string }[];
    for (const a of rows) followed.add(a.opportunity_id);
    if (rows.length < PAGE_MAX) break;
  }
  const window = Math.min(Math.max(f.limite * 2, 50) * (country ? PAYS_OVERFETCH_FACTOR : 1), PAGE_MAX);
  const kept: OpportunityRow[] = [];
  const seen = new Set<string>();
  for (let from = 0; from < BEST_SCAN_MAX; from += window) {
    const { data, error } = await query().range(from, Math.min(from + window, BEST_SCAN_MAX) - 1);
    if (error) throw fromDbError(error);
    const page = (data ?? []) as unknown as OpportunityRow[];
    for (const row of filterByCountry(
      page.filter((r) => !followed.has(r.id) && !seen.has(r.id)),
      country,
      f.limite,
    )) {
      seen.add(row.id);
      kept.push(row);
    }
    if (kept.length >= f.limite || page.length < window) break;
  }
  return kept.slice(0, f.limite);
}

/** Offres parcourues au plus par `bestOpportunities` sans les offres suivies ; candidatures lues au plus. */
const BEST_SCAN_MAX = 5_000;
const TRACKED_MAX = 10_000;
/** Lignes rendues au plus par une requête PostgREST (`max_rows` de Supabase). */
const PAGE_MAX = 1_000;

/** Détail d'une offre — null si absente ou hors de la lecture du compte (RLS). */
export async function opportunityDetail(sb: SupabaseClient, id: string): Promise<OpportunityDetailRow | null> {
  const result = await sb.from(OPPORTUNITY_VIEW).select(DETAIL_COLUMNS).eq("id", id).maybeSingle();
  return unwrap<OpportunityDetailRow>(result as never);
}

export interface DeadlineFilters {
  jours: number;
  limite: number;
  today: string; // AAAA-MM-JJ
  pays?: string;
}

/** Offres dont l'échéance de candidature tombe dans les N prochains jours — jamais une offre retirée. */
export async function upcomingDeadlines(sb: SupabaseClient, f: DeadlineFilters): Promise<OpportunityRow[]> {
  const until = new Date(`${f.today}T00:00:00Z`);
  until.setUTCDate(until.getUTCDate() + f.jours);
  const country = f.pays ? resolveCountry(f.pays) : null;
  let q = sb
    .from(OPPORTUNITY_VIEW)
    .select(LIST_COLUMNS)
    .is("expired_at", null)
    .not("deadline", "is", null)
    .gte("deadline", f.today)
    .lte("deadline", until.toISOString().slice(0, 10));
  if (country) q = q.or(country.orExpr);
  else if (f.pays) q = q.ilike("location", likeContains(f.pays));
  const { data, error } = await q.order("deadline", { ascending: true }).limit(paysFetchLimit(f.limite, country !== null));
  if (error) throw fromDbError(error);
  const rows = (data ?? []) as unknown as OpportunityRow[];
  return filterByCountry(rows, country, f.limite);
}

/** Candidatures suivies (hors « ignorées »), avec leur offre jointe — même lecture que le Pipeline. */
export async function trackedApplications(
  sb: SupabaseClient,
  limite: number,
  cursor?: { updatedAt: string; id: string },
  status?: string,
): Promise<TrackedApplicationRow[]> {
  const embed = `${APPLICATION_COLUMNS}, opportunity:${OPPORTUNITY_VIEW}!opportunity_id(${LIST_COLUMNS})`;
  let q = sb
    .from("application")
    .select(embed)
    .neq("status", "ignored")
    .order("updated_at", { ascending: false })
    .order("id", { ascending: true });
  if (cursor) q = q.or(`updated_at.lt.${cursor.updatedAt},and(updated_at.eq.${cursor.updatedAt},id.gt.${cursor.id})`);
  if (status) q = q.eq("status", status);
  const { data, error } = await q.limit(limite);
  if (error) throw fromDbError(error);
  return (data ?? []) as unknown as TrackedApplicationRow[];
}

/** Recherche libre — chaque mot doit apparaître dans le titre ou la société (⌘K de l'app). */
export async function searchOpportunities(sb: SupabaseClient, query: string, limite: number, pays?: string): Promise<OpportunityRow[]> {
  const words = searchWords(query);
  if (words.length === 0) return [];
  const country = pays ? resolveCountry(pays) : null;
  let q = sb.from(OPPORTUNITY_VIEW).select(LIST_COLUMNS);
  for (const word of words) {
    const pattern = ilikePattern(word);
    q = q.or(`title.ilike.${pattern},company.ilike.${pattern}`);
  }
  if (country) q = q.or(country.orExpr);
  else if (pays) q = q.ilike("location", likeContains(pays));
  const { data, error } = await q
    .order("score", { ascending: false, nullsFirst: false })
    .order("scraped_at", { ascending: false })
    .limit(paysFetchLimit(limite, country !== null));
  if (error) throw fromDbError(error);
  const rows = (data ?? []) as unknown as OpportunityRow[];
  return filterByCountry(rows, country, limite);
}
