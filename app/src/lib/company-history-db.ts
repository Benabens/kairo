/**
 * L'historique par entreprise en base (migrations 150-152) : lu avec le chargement du shell et
 * par le serveur du copilote, écrit depuis la fiche. Le client est injecté (cookies du compte,
 * ou jeton de l'extension) : la RLS ne rend que ses lignes.
 *
 * Sans les migrations : aucun délai noté, aucun nom réuni par le Réseau, aucun délai d'annonce,
 * pas de liste « Repostuler » — et une écriture répond « indisponible ». Jamais une panne de
 * l'écran : l'historique se calcule quand même sur les candidatures. La liste « Repostuler »
 * (152) se lit dans `data-actions.ts` (`fetchRepostulerOffers`).
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { parseAliasGroups, parseCompanyReapplies, parseInterviewTraces, parsePostingRule, type CompanyReapply, type InterviewTrace, type PostingRule } from "./company-history";

function isMissing(error: { code?: string }): boolean {
  // Table, colonne ou fonction absente (PostgREST, Postgres).
  return ["PGRST202", "PGRST204", "PGRST205", "42P01", "42703", "42883"].includes(error.code ?? "");
}

export const REAPPLY_UNAVAILABLE = "Le délai entre deux candidatures ne s'enregistre pas encore. Réessaie plus tard.";

const UUID = /^[0-9a-f-]{36}$/i;
const CHUNK = 100;
const MAX_IDS = 2000;

async function rpcList<T>(sb: SupabaseClient, fn: string, parse: (raw: unknown) => T[]): Promise<T[]> {
  try {
    const { data, error } = await sb.rpc(fn);
    if (error) {
      if (!isMissing(error)) console.warn(`[kairo/historique] ${fn} illisible :`, error.message);
      return [];
    }
    return parse(data);
  } catch (err) {
    console.warn(`[kairo/historique] ${fn} illisible :`, err instanceof Error ? err.message : err);
    return [];
  }
}

/** Les organisations du Réseau qui portent plusieurs noms : leurs clés. Jamais bloquant. */
export function readAliasGroups(sb: SupabaseClient): Promise<string[][]> {
  return rpcList(sb, "company_alias_groups", parseAliasGroups);
}

/** Les délais notés par le compte. Jamais bloquant. */
export function readCompanyReapplies(sb: SupabaseClient): Promise<CompanyReapply[]> {
  return rpcList(sb, "company_reapply_list", parseCompanyReapplies);
}

export async function writeCompanyReapply(sb: SupabaseClient, input: { company: string; months: number; note: string | null }): Promise<void> {
  const { error } = await sb.rpc("company_reapply_set", { p_company: input.company, p_months: input.months, p_note: input.note });
  if (error) throw new Error(isMissing(error) ? REAPPLY_UNAVAILABLE : error.message);
}

export async function deleteCompanyReapply(sb: SupabaseClient, id: string): Promise<void> {
  const { error } = await sb.from("company_reapply").delete().eq("id", id);
  if (error) throw new Error(isMissing(error) ? REAPPLY_UNAVAILABLE : error.message);
}

export async function writeCompanyApplyRule(
  sb: SupabaseClient,
  input: { company: string; kind: "interdit" | "limite_atteinte" | "attendre_jusqu_au"; until: string | null; note: string | null },
): Promise<void> {
  const { error } = await sb.rpc("company_apply_rule_set", {
    p_company: input.company,
    p_kind: input.kind,
    p_until: input.until,
    p_note: input.note,
  });
  if (error) throw new Error(isMissing(error) ? "Les règles personnelles ne s’enregistrent pas encore. Réessaie plus tard." : error.message);
}

export async function deleteCompanyApplyRule(sb: SupabaseClient, company: string): Promise<void> {
  const { error } = await sb.from("company_apply_rule").delete().ilike("company", company);
  if (error) throw new Error(isMissing(error) ? "Les règles personnelles ne s’enregistrent pas encore. Réessaie plus tard." : error.message);
}

/**
 * Ce que les annonces de ces offres énoncent (délai ou règle de saison, 151), par offre. Lu dans
 * la table (droit par colonne), comme le plafond de candidatures. Illisible : rien.
 */
export async function readPostingRules(sb: SupabaseClient, ids: readonly string[]): Promise<Record<string, PostingRule>> {
  return postingRulesByIds(sb, ids);
}

/**
 * Les délais des annonces SUIVIES (candidatures du compte, RLS), en une lecture qui n'attend pas
 * la liste des cartes (jointure sur `application`). `null` : illisible ainsi — l'appelant relit
 * par identifiants (`readPostingRules`), comme avant.
 */
export async function readTrackedPostingRules(sb: SupabaseClient): Promise<Record<string, PostingRule> | null> {
  try {
    const { data, error } = await sb
      .from("opportunity")
      .select("id,reapply_wait,reapply_quote,application!inner(id)")
      .not("reapply_quote", "is", null)
      .limit(MAX_IDS);
    if (error) return null;
    const found: Record<string, PostingRule> = {};
    for (const row of (data ?? []) as { id: string; reapply_wait: unknown; reapply_quote: unknown }[]) {
      const rule = parsePostingRule(row.reapply_wait, row.reapply_quote);
      if (rule) found[row.id] = rule;
    }
    return found;
  } catch {
    return null;
  }
}

async function postingRulesByIds(sb: SupabaseClient, ids: readonly string[]): Promise<Record<string, PostingRule>> {
  const wanted = [...new Set(ids)].filter((id) => UUID.test(id)).slice(0, MAX_IDS);
  const found: Record<string, PostingRule> = {};
  const chunks = Array.from({ length: Math.ceil(wanted.length / CHUNK) }, (_, i) => wanted.slice(i * CHUNK, (i + 1) * CHUNK));
  await Promise.all(
    chunks.map(async (chunk) => {
      try {
        const { data, error } = await sb.from("opportunity").select("id,reapply_wait,reapply_quote").in("id", chunk).not("reapply_quote", "is", null);
        if (error) return;
        for (const row of (data ?? []) as { id: string; reapply_wait: unknown; reapply_quote: unknown }[]) {
          const rule = parsePostingRule(row.reapply_wait, row.reapply_quote);
          if (rule) found[row.id] = rule;
        }
      } catch {
        // Illisible : aucun délai connu dans ce paquet.
      }
    }),
  );
  return found;
}

/**
 * Les entretiens et tests notés dans la page Entretiens (142), sans leur contenu (ni notes, ni
 * exercices) : ils disent jusqu'où une candidature est allée (« refus après le test HackerRank »),
 * et ceux sans candidature dans Kairo ont leur ligne sur la page Entreprises. Jamais bloquant :
 * table absente ou illisible → aucun.
 */
export async function readInterviewTraces(sb: SupabaseClient): Promise<InterviewTrace[]> {
  try {
    const { data, error } = await sb
      .from("interview")
      .select("id,application_id,company,role,title,kind,held_on,platform,outcome")
      .order("held_on", { ascending: false })
      .limit(500);
    if (error) {
      if (!isMissing(error)) console.warn("[kairo/historique] interview illisible :", error.message);
      return [];
    }
    return parseInterviewTraces(data);
  } catch (err) {
    console.warn("[kairo/historique] interview illisible :", err instanceof Error ? err.message : err);
    return [];
  }
}

/**
 * Les noms en clair de chaque organisation du Réseau (024) : son nom, puis ses alias — pour que la
 * page Entreprises écrive « Amazon · Amazon Web Services (AWS) » et qu'un Ctrl+F les trouve tous.
 * Seules les organisations à plusieurs noms servent. Illisibles : aucun (les noms des offres restent).
 */
export async function readOrganizationNames(sb: SupabaseClient): Promise<string[][]> {
  try {
    const reseau = sb.schema("reseau");
    const [orgs, aliases] = await Promise.all([
      reseau.from("organization").select("id, name").limit(5000),
      reseau.from("organization_alias").select("organization_id, alias").limit(5000),
    ]);
    if (orgs.error || aliases.error || !orgs.data || !aliases.data) return [];
    const byOrg = new Map<string, string[]>();
    for (const o of orgs.data as { id: string; name: string | null }[]) if (o.name?.trim()) byOrg.set(o.id, [o.name.trim()]);
    for (const a of aliases.data as { organization_id: string; alias: string | null }[]) {
      const list = byOrg.get(a.organization_id);
      const alias = a.alias?.trim();
      if (list && alias && !list.includes(alias)) list.push(alias);
    }
    return [...byOrg.values()].filter((names) => names.length > 1);
  } catch {
    return [];
  }
}
