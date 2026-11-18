/**
 * « Repostuler » (migrations 150-152, `app/src/lib/company-history.ts`) : pour une entreprise qui a
 * refusé le compte, ses AUTRES offres ouvertes, non suivies, bien notées pour lui.
 *
 * - Entreprise = clé normalisée du nom + alias EXPLICITES du Réseau (`company_alias_groups`, 150),
 *   jamais une ressemblance ; AUCUN effet sur la note.
 * - Offres : la fonction de l'app `company_open_offers` (152, sous la RLS du compte : ouvertes,
 *   échéance pas passée, pas déjà suivies, note ≥ seuil, triées par note) ; base sans la 152 →
 *   même règle relue sur `my_opportunity`.
 * - Délai de recandidature : celui que la PERSONNE a noté (`company_reapply_list`, 150), jamais
 *   deviné. Trop tôt = dit, jamais bloquant (CLAUDE.md « Historique par entreprise »).
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { fromDbError } from "../core/errors.js";
import { LIST_COLUMNS, OPPORTUNITY_VIEW, type OpportunityRow } from "./columns.js";
import { type OpportunitySummary, summaryOf } from "./format.js";
import { chaines, jour, MISSING_CODES } from "./lecture.js";
import { trackedApplications } from "./queries.js";
import { companyKey, personText } from "./ressources.js";
import { ilikePattern } from "./search-words.js";
import { inline } from "./tiers.js";

/** « Correspond à ton profil » : le seuil par défaut de l'Inbox, comme « Repostuler » dans l'app. */
export const REPOSTULER_MIN_SCORE = 70;

export interface Refus {
  candidature_id: string;
  titre: string;
  refuse_le: string | null;
}

export interface EntrepriseRefus {
  entreprise: string;
  cles: string[];
  refus: Refus[];
  delai: { mois: number; note: string | null; possible_des: string | null; trop_tot: boolean } | null;
  offres: OpportunitySummary[];
}

function addMonths(day: string, months: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + months);
  return d.toISOString().slice(0, 10);
}

async function rpcRows<T>(sb: SupabaseClient, fn: string, args?: Record<string, unknown>): Promise<T[] | null> {
  const { data, error } = await sb.rpc(fn, args);
  if (error) {
    if (MISSING_CODES.has(error.code ?? "")) return null;
    throw fromDbError(error);
  }
  return Array.isArray(data) ? (data as T[]) : [];
}

/** Clés réunies par le Réseau (alias explicites) : chaque groupe = les clés d'une même organisation. */
export async function aliasGroups(sb: SupabaseClient): Promise<string[][]> {
  const rows = (await rpcRows<{ keys?: unknown }>(sb, "company_alias_groups")) ?? [];
  return rows.map((r) => chaines(r.keys)).filter((g) => g.length > 0);
}

export function keysOf(name: string, groups: string[][]): string[] {
  const key = companyKey(name);
  const g = groups.find((x) => x.includes(key));
  return g ? [...new Set(g)].sort() : [key];
}

/**
 * Offres ouvertes des clés pour le compte : `company_open_offers` (152), sinon la même règle relue
 * sur `my_opportunity` (préfiltre par le mot le plus long, puis égalité de clé).
 */
async function openOffers(
  sb: SupabaseClient,
  keys: string[],
  spaces: string[],
  today: string,
  minScore: number,
  tracked: Set<string>,
): Promise<OpportunityRow[]> {
  const out: OpportunityRow[] = [];
  let missing = false;
  for (const space of spaces) {
    const rows = await rpcRows<OpportunityRow>(sb, "company_open_offers", {
      p_keys: keys,
      p_space: space,
      p_today: today,
      p_min_score: minScore,
      p_limit: 20,
    });
    if (rows === null) {
      missing = true;
      break;
    }
    out.push(...rows);
  }
  if (!missing) return dedupe(out.filter((o) => !tracked.has(o.id)));
  const longest = (s: string) => s.split(" ").sort((a, b) => b.length - a.length)[0] ?? "";
  const words = [...new Set(keys.map(longest).filter((w) => w.length >= 2))];
  if (words.length === 0) return [];
  const r = await sb
    .from(OPPORTUNITY_VIEW)
    .select(LIST_COLUMNS)
    .is("expired_at", null)
    .or(words.map((w) => `company.ilike.${ilikePattern(w)}`).join(","))
    .order("score", { ascending: false, nullsFirst: false })
    .limit(200);
  if (r.error) throw fromDbError(r.error);
  return ((r.data ?? []) as unknown as OpportunityRow[]).filter(
    (o) =>
      keys.includes(companyKey(o.company)) &&
      spaces.includes(o.space) &&
      !tracked.has(o.id) &&
      (o.score ?? 0) >= Math.max(minScore, 1) &&
      (!o.deadline || o.deadline >= today),
  );
}

function dedupe(rows: OpportunityRow[]): OpportunityRow[] {
  return [...new Map(rows.map((o) => [o.id, o])).values()].sort(
    (a, b) => (b.score ?? 0) - (a.score ?? 0) || String(a.deadline ?? "9999").localeCompare(String(b.deadline ?? "9999")),
  );
}

/**
 * Entreprises qui ont refusé le compte (candidature au statut « Refusé »), avec leurs offres ouvertes.
 * `entreprise` : une seule (clé ou alias) ; sinon toutes, la plus récente d'abord. Sans offre ouverte,
 * l'entreprise reste listée (la personne voit que rien ne correspond).
 */
export async function readRecandidatures(
  sb: SupabaseClient,
  today: string,
  opts: {
    entreprise?: string;
    noteMin?: number;
    limiteOffres?: number;
    /** Arrêt après N entreprises retenues (les plus récemment refusées d'abord). */
    maxEntreprises?: number;
    /** Ne retenir que les entreprises qui ont au moins une offre à proposer. */
    avecOffresSeulement?: boolean;
  },
): Promise<EntrepriseRefus[] & { limiteAtteinte?: boolean }> {
  const [apps, groups, reapplies] = await Promise.all([
    trackedApplications(sb, 500),
    aliasGroups(sb),
    rpcRows<{ company?: unknown; months?: unknown; note?: unknown; keys?: unknown }>(sb, "company_reapply_list"),
  ]);
  const tracked = new Set(apps.map((a) => a.opportunity_id));
  const wanted = opts.entreprise ? keysOf(opts.entreprise, groups) : null;
  const byCompany = new Map<string, { name: string; keys: string[]; refus: Refus[]; spaces: Set<string>; last: string }>();
  for (const a of apps) {
    if (a.status !== "rejected" || !a.opportunity) continue;
    const keys = keysOf(a.opportunity.company, groups);
    if (wanted && !keys.some((k) => wanted.includes(k))) continue;
    const id = keys.join("|");
    const when = jour(a.last_contact_at) ?? jour(a.updated_at) ?? jour(a.applied_at);
    const entry = byCompany.get(id) ?? { name: inline(a.opportunity.company, 120), keys, refus: [], spaces: new Set<string>(), last: "" };
    entry.refus.push({ candidature_id: a.id, titre: inline(a.opportunity.title), refuse_le: when });
    entry.spaces.add(a.opportunity.space);
    if (when && when > entry.last) entry.last = when;
    byCompany.set(id, entry);
  }
  const minScore = opts.noteMin ?? REPOSTULER_MIN_SCORE;
  const out: EntrepriseRefus[] & { limiteAtteinte?: boolean } = [];
  for (const e of [...byCompany.values()].sort((a, b) => b.last.localeCompare(a.last))) {
    const rule = (reapplies ?? []).find((r) => {
      const ks = chaines(r.keys);
      return (ks.length > 0 ? ks : [companyKey(typeof r.company === "string" ? r.company : "")]).some((k) => e.keys.includes(k));
    });
    const months =
      rule && Number.isInteger(rule.months) && (rule.months as number) >= 0 && (rule.months as number) <= 36
        ? (rule.months as number)
        : null;
    const possible = months !== null && e.last ? addMonths(e.last, months) : null;
    // `limiteOffres: 0` : seulement les entreprises (contrôle d'un outil d'écriture), sans lire leurs offres.
    const offers = opts.limiteOffres === 0 ? [] : await openOffers(sb, e.keys, [...e.spaces], today, minScore, tracked);
    if (opts.avecOffresSeulement && offers.length === 0) continue;
    if (opts.maxEntreprises !== undefined && out.length >= opts.maxEntreprises) {
      out.limiteAtteinte = true;
      break;
    }
    out.push({
      entreprise: e.name,
      cles: e.keys,
      refus: e.refus,
      delai:
        months === null
          ? null
          : { mois: months, note: personText(rule?.note, 300), possible_des: possible, trop_tot: possible !== null && possible > today },
      offres: offers.slice(0, opts.limiteOffres ?? 10).map(summaryOf),
    });
  }
  return out;
}
