/**
 * Entreprises cibles (brief de Ben du 21/10/2026, migration 175) — module PUR.
 *
 * Chaque compte compose SA liste : niveau 1 « rêve », niveau 2 « cible », dans son ordre. Kairo
 * propose des familles d'entreprises à cocher (le catalogue du scraper, `scraper/top_firms.yaml`,
 * copié dans `fixtures/top-firms.json`) ; rien n'est posé d'office. La liste ne touche que le
 * CLASSEMENT (`scraper/scoring/feasibility.py`, rank-v5 : une offre d'une entreprise de la liste
 * monte, le rêve plus que la cible, sans passer outre ce qui la ferme) — jamais une note d'IA.
 *
 * Une entreprise se reconnaît par ses noms EXACTS — celui que la personne a écrit, ceux que le
 * catalogue écrit pour la même firme, ceux de son organisation dans le Réseau — comparés par la
 * clé du Réseau (`orgNameKey`), jamais par ressemblance.
 */
import catalogue from "./fixtures/top-firms.json";
import { orgNameKey } from "./reseau/capture";

export type TargetTier = 1 | 2;

/** Une entreprise de la liste : le nom écrit, son niveau, les noms qui la désignent (le sien, son Réseau). */
export interface CompanyTarget {
  company: string;
  tier: TargetTier;
  names: string[];
}

export interface CatalogueFirm {
  name: string;
  aliases: string[];
  keys: string[];
}

export interface Family {
  key: string;
  label: string;
  firms: CatalogueFirm[];
}

/** Bornes de la migration 175. */
export const TARGETS_MAX = 60;
export const TARGET_NAME_MAX = 120;

export const TIER_LABEL: Record<TargetTier, string> = { 1: "Rêve", 2: "Cible" };

/** Ce que dit Réglages, et une écriture refusée, tant que la migration 175 n'est pas là. */
export const TARGETS_UNAVAILABLE = "Les entreprises cibles ne s'enregistrent pas encore. Réessaie plus tard.";

export const FAMILIES: readonly Family[] = (catalogue as { families: Family[] }).families;

const FIRMS = FAMILIES.flatMap((f) => f.firms);
/** Clé d'un nom écrit au catalogue → sa firme. */
const FIRM_BY_KEY = new Map(FIRMS.flatMap((firm) => firm.keys.map((key) => [key, firm] as const)));

function isTier(value: unknown): value is TargetTier {
  return value === 1 || value === 2;
}

/** Toutes les clés qui désignent une entrée : ses noms, et ceux que le catalogue écrit pour sa firme. */
function keysOf(names: readonly string[]): Set<string> {
  const keys = new Set(names.map(orgNameKey).filter(Boolean));
  for (const key of [...keys]) for (const k of FIRM_BY_KEY.get(key)?.keys ?? []) keys.add(k);
  return keys;
}

/** Les rêves d'abord, chacun des deux groupes dans son ordre. */
function ordered(list: readonly CompanyTarget[]): CompanyTarget[] {
  return [...list.filter((t) => t.tier === 1), ...list.filter((t) => t.tier === 2)];
}

function sameCompany(a: string, b: string): boolean {
  return orgNameKey(a) === orgNameKey(b);
}

/** `company_target_list` (175) : les lignes bien formées, rêves d'abord, dans l'ordre de la base. */
export function parseTargets(raw: unknown): CompanyTarget[] {
  if (!Array.isArray(raw)) return [];
  const rows = raw.flatMap((r) => {
    const row = (r ?? {}) as Record<string, unknown>;
    const company = typeof row.company === "string" ? row.company.trim() : "";
    if (!company || !orgNameKey(company) || !isTier(row.tier)) return [];
    const extra = Array.isArray(row.names) ? row.names.filter((n): n is string => typeof n === "string" && n.trim() !== "") : [];
    const names = [company, ...extra.filter((n) => !sameCompany(n, company))];
    return [{ company, tier: row.tier, names, position: typeof row.position === "number" ? row.position : 0 }];
  });
  rows.sort((a, b) => a.position - b.position);
  return ordered(rows.map(({ company, tier, names }) => ({ company, tier, names })));
}

/**
 * Ajoute une entreprise (en cible par défaut, en dernier de son niveau). Le nom tapé qui est un
 * nom exact du catalogue prend le nom de la firme (« goldman sachs » → « Goldman Sachs »).
 */
export function addTarget(
  list: readonly CompanyTarget[],
  raw: string,
  tier: TargetTier = 2,
): { list: CompanyTarget[]; error?: string } {
  const typed = raw.replace(/\s+/g, " ").trim();
  if (!orgNameKey(typed)) return { list: [...list], error: "Écris le nom de l'entreprise." };
  if (typed.length > TARGET_NAME_MAX) return { list: [...list], error: `Un nom fait ${TARGET_NAME_MAX} caractères au plus.` };
  const company = FIRM_BY_KEY.get(orgNameKey(typed))?.name ?? typed;
  const wanted = keysOf([company]);
  const held = list.find((t) => [...keysOf(t.names)].some((k) => wanted.has(k)));
  if (held) return { list: [...list], error: `${held.company} est déjà dans ta liste.` };
  if (list.length >= TARGETS_MAX) return { list: [...list], error: `Ta liste compte déjà ${TARGETS_MAX} entreprises, le maximum.` };
  return { list: ordered([...list, { company, tier, names: [company] }]) };
}

export function removeTarget(list: readonly CompanyTarget[], company: string): CompanyTarget[] {
  return list.filter((t) => !sameCompany(t.company, company));
}

/** Change le niveau : l'entreprise passe en dernier de son nouveau niveau. */
export function setTier(list: readonly CompanyTarget[], company: string, tier: TargetTier): CompanyTarget[] {
  const found = list.find((t) => sameCompany(t.company, company));
  if (!found || found.tier === tier) return [...list];
  return ordered([...list.filter((t) => t !== found), { ...found, tier }]);
}

/** Monte (-1) ou descend (+1) d'une place, sans quitter son niveau. */
export function moveTarget(list: readonly CompanyTarget[], company: string, delta: -1 | 1): CompanyTarget[] {
  const next = ordered(list);
  const at = next.findIndex((t) => sameCompany(t.company, company));
  const to = at + delta;
  if (at < 0 || to < 0 || to >= next.length || next[to].tier !== next[at].tier) return next;
  [next[at], next[to]] = [next[to], next[at]];
  return next;
}

/** La firme proposée est-elle déjà dans la liste (sous l'un de ses noms exacts) ? */
export function isListed(list: readonly CompanyTarget[], firm: CatalogueFirm): boolean {
  const keys = new Set(firm.keys);
  return list.some((t) => [...keysOf(t.names)].some((k) => keys.has(k)));
}

/** Coche (en cible) ou décoche une firme proposée. */
export function toggleFirm(list: readonly CompanyTarget[], firm: CatalogueFirm): CompanyTarget[] {
  if (!isListed(list, firm)) return addTarget(list, firm.name).list;
  const keys = new Set(firm.keys);
  return list.filter((t) => ![...keysOf(t.names)].some((k) => keys.has(k)));
}

/** La liste envoyée par un formulaire (accueil) : ce qui est bien formé, sans doublon, au plus 60. */
export function targetsFromPayload(raw: unknown): CompanyTarget[] {
  if (!Array.isArray(raw)) return [];
  let list: CompanyTarget[] = [];
  for (const item of raw) {
    const row = (item ?? {}) as { company?: unknown; tier?: unknown };
    if (typeof row.company !== "string" || !isTier(row.tier)) continue;
    list = addTarget(list, row.company, row.tier).list;
  }
  return list;
}

/** Ce que `company_target_set` reçoit : la liste dans son ordre, rêves d'abord. */
export function savePayload(list: readonly CompanyTarget[]): { company: string; tier: TargetTier }[] {
  return ordered(list).map(({ company, tier }) => ({ company, tier }));
}

/**
 * Le changement déplace-t-il des offres ? Un nom (dit dans la raison de chaque offre) ou un
 * niveau ; pas l'ordre dans un niveau. `top_firms.AccountTargets.key` lit en plus les alias du
 * Réseau : un alias ajouté là-bas est pris par le recalcul planifié du lendemain.
 */
export function targetsChanged(prev: readonly CompanyTarget[], next: readonly CompanyTarget[]): boolean {
  const sign = (list: readonly CompanyTarget[]) => list.map((t) => `${t.tier}:${t.company}`).sort().join("\n");
  return sign(prev) !== sign(next);
}

export interface TargetHit {
  company: string;
  tier: TargetTier;
}

/** Clé → entreprise de la liste (le meilleur niveau quand deux entrées désignent la même firme). */
export function targetIndex(list: readonly CompanyTarget[]): ReadonlyMap<string, TargetHit> {
  const index = new Map<string, TargetHit>();
  for (const t of ordered(list)) {
    for (const key of keysOf(t.names)) {
      const held = index.get(key);
      if (!held || t.tier < held.tier) index.set(key, { company: t.company, tier: t.tier });
    }
  }
  return index;
}

/** L'entreprise de la liste qui publie cette offre, ou null. */
export function targetOf(index: ReadonlyMap<string, TargetHit>, company: string): TargetHit | null {
  const key = orgNameKey(company);
  return (key && index.get(key)) || null;
}
