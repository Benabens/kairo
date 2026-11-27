/**
 * Lecture, sous la RLS du compte, des formulaires officiels connus pour des candidatures —
 * une seule fois, pour les routes du copilote comme pour la fiche et la file (`official-form.ts`
 * décide ; ici on ne fait que lire).
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { officialTarget, type OfficialTarget } from "./official-form";

/** Une offre telle que le compte la lit (`my_opportunity`), avec la ligne gardée de son groupe de doublons (091). */
export interface OfferLine {
  id: string;
  url: string | null;
  source: string | null;
  duplicate_of?: string | null;
}

/**
 * Le formulaire officiel de chaque candidature (identifiant de candidature → cible) : l'adresse
 * que la personne a donnée (`application_official_form`, migration 112) — elle vaut même sans
 * l'offre —, sinon la même annonce tenue d'une page carrière par le catalogue, si CE compte la
 * voit. Rien de connu, table absente ou lecture ratée : rien, l'adresse de l'offre reste.
 */
export async function officialTargets(sb: SupabaseClient, apps: { id: string; opportunity_id: string }[], offers: OfferLine[]): Promise<Map<string, OfficialTarget>> {
  const found = new Map<string, OfficialTarget>();
  if (apps.length === 0) return found;
  const keptIds = [...new Set(offers.map((o) => o.duplicate_of).filter((id): id is string => typeof id === "string"))];
  // Les deux lectures sont indépendantes : ensemble (chantier perf-donnees, 27/11).
  const [given, keptRows] = await Promise.all([
    sb.from("application_official_form").select("application_id,url").in("application_id", apps.map((a) => a.id)),
    keptIds.length ? sb.from("my_opportunity").select("id,url,source").in("id", keptIds) : Promise.resolve({ data: [], error: null }),
  ]);
  const chosen = new Map(((given.error ? [] : (given.data ?? [])) as { application_id: string; url: string }[]).map((r) => [r.application_id, r.url]));
  const kept = new Map(((keptRows.error ? [] : (keptRows.data ?? [])) as OfferLine[]).map((k) => [k.id, k]));
  for (const app of apps) {
    const offer = offers.find((o) => o.id === app.opportunity_id);
    const target = officialTarget(offer ?? { url: null, source: null }, { chosen: chosen.get(app.id), kept: offer?.duplicate_of ? kept.get(offer.duplicate_of) : null });
    if (target) found.set(app.id, target);
  }
  return found;
}
