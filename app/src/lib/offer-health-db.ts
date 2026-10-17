/**
 * Expiration des offres en base (colonnes de la migration 125, lues par `my_opportunity`) :
 * à part du chargement des cartes, pour que l'app tourne sans la 125 — colonne absente ou
 * lecture en échec : aucune offre retirée, rien n'est bloqué.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { parseExpiry, type OfferExpiry } from "./offer-health";

const UUID = /^[0-9a-f-]{36}$/i;

/** Identifiant d'offre → son expiration ; les offres ouvertes n'y sont pas. */
export async function readOfferExpiries(sb: SupabaseClient, ids: readonly string[]): Promise<Record<string, OfferExpiry>> {
  const wanted = [...new Set(ids)].filter((id) => UUID.test(id)).slice(0, 500);
  const found: Record<string, OfferExpiry> = {};
  if (wanted.length === 0) return found;
  try {
    const { data, error } = await sb
      .from("my_opportunity")
      .select("id,expired_at,expired_reason,expired_evidence")
      .in("id", wanted)
      .not("expired_at", "is", null);
    if (error) return found;
    for (const row of (data ?? []) as { id: string }[]) {
      const expiry = parseExpiry(row);
      if (expiry) found[row.id] = expiry;
    }
  } catch {
    // Illisible : aucune offre retirée.
  }
  return found;
}
