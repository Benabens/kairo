/**
 * Expiration des offres en base (colonnes de la migration 125, lues par `my_opportunity`) :
 * à part du chargement des cartes, pour que l'app tourne sans la 125 — colonne absente ou
 * lecture en échec : aucune offre retirée, rien n'est bloqué.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { parseExpiry, type OfferExpiry } from "./offer-health";

const UUID = /^[0-9a-f-]{36}$/i;
const CHUNK = 100;
const MAX_IDS = 2000;

/** Identifiant d'offre → son expiration ; les offres ouvertes n'y sont pas. */
export async function readOfferExpiries(sb: SupabaseClient, ids: readonly string[]): Promise<Record<string, OfferExpiry>> {
  const wanted = [...new Set(ids)].filter((id) => UUID.test(id)).slice(0, MAX_IDS);
  const found: Record<string, OfferExpiry> = {};
  // Par paquets : 500 identifiants dans une seule adresse GET dépasseraient ce que la passerelle accepte.
  const chunks = Array.from({ length: Math.ceil(wanted.length / CHUNK) }, (_, i) => wanted.slice(i * CHUNK, (i + 1) * CHUNK));
  await Promise.all(
    chunks.map(async (chunk) => {
      try {
        const { data, error } = await sb
          .from("my_opportunity")
          .select("id,expired_at,expired_reason,expired_evidence")
          .in("id", chunk)
          .not("expired_at", "is", null);
        if (error) return;
        for (const row of (data ?? []) as { id: string }[]) {
          const expiry = parseExpiry(row);
          if (expiry) found[row.id] = expiry;
        }
      } catch {
        // Illisible : aucune offre retirée dans ce paquet.
      }
    }),
  );
  return found;
}
