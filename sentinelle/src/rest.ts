/**
 * Lire la base COMME le compte de la sentinelle (son jeton de session, la clé publique, la RLS de
 * Kairo) — jamais en service-role. Sert à trouver une offre que le compte peut ouvrir : son Inbox
 * reste vide de notes (aucune IA n'est lancée pour lui), la fiche s'ouvre donc par son adresse.
 */
import type { BrowserContext } from "playwright";
import type { Config } from "./config.js";

/** Le jeton d'accès dans les cookies de @supabase/ssr (`sb-<ref>-auth-token`, découpé en `.0`, `.1`…). */
export function accessTokenFrom(cookies: Array<{ name: string; value: string }>): string | null {
  const parts = cookies
    .filter((c) => /^sb-[a-z0-9]+-auth-token(\.\d+)?$/.test(c.name))
    .sort((a, b) => Number(a.name.split(".")[1] ?? -1) - Number(b.name.split(".")[1] ?? -1));
  if (parts.length === 0) return null;
  let raw = parts.map((c) => c.value).join("");
  try {
    raw = decodeURIComponent(raw);
  } catch {
    // déjà décodé
  }
  const json = raw.startsWith("base64-") ? Buffer.from(raw.slice(7), "base64url").toString("utf8") : raw;
  try {
    const session = JSON.parse(json) as { access_token?: unknown };
    return typeof session.access_token === "string" ? session.access_token : null;
  } catch {
    return null;
  }
}

/** Quelques offres ouvertes que le compte voit, les plus récentes d'abord. */
export async function offerCandidates(cfg: Config, ctx: BrowserContext, fetchImpl: typeof fetch = fetch): Promise<string[]> {
  if (cfg.offerId) return [cfg.offerId];
  if (!cfg.supabaseUrl || !cfg.supabaseAnonKey)
    throw new Error("SUPABASE_URL / SUPABASE_ANON_KEY absentes : impossible de choisir une offre");
  const token = accessTokenFrom(await ctx.cookies());
  if (!token) throw new Error("jeton de session introuvable dans les cookies du compte");
  const headers = { apikey: cfg.supabaseAnonKey, authorization: `Bearer ${token}` };
  for (const query of ["select=id&expired_at=is.null&order=posted_at.desc.nullslast&limit=8", "select=id&limit=8"]) {
    const res = await fetchImpl(`${cfg.supabaseUrl}/rest/v1/my_opportunity?${query}`, { headers, signal: AbortSignal.timeout(15_000) });
    if (!res.ok) continue;
    const rows = (await res.json()) as Array<{ id?: unknown }>;
    const ids = rows.map((r) => r.id).filter((id): id is string => typeof id === "string");
    if (ids.length) return ids;
  }
  return [];
}
