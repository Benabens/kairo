"use server";

/**
 * Autoriser / refuser une demande d'accès OAuth (lib/oauth-consent.ts). L'action RENVOIE l'adresse
 * du client, la page y navigue (`location.assign`) : la CSP de l'app (`form-action`) bloquerait la
 * redirection d'un POST natif vers une adresse tierce (localhost, claude.ai…). Les échecs sont
 * renvoyés, jamais levés (Next masque le message d'une erreur levée en production).
 */
import { decideConsent, parseAuthorizationId, parseDecision, type DecisionResult } from "@/lib/oauth-consent";
import { supabaseConfigured } from "@/lib/supabase-env";
import { createServerSupabase } from "@/lib/supabase-server";

export async function decideConsentAction(authorizationId: string, decision: string): Promise<DecisionResult> {
  const id = parseAuthorizationId(authorizationId);
  const choice = parseDecision(decision);
  if (!id || !choice) return { ok: false, error: "Demande invalide." };
  if (!supabaseConfigured) return { ok: false, error: "Mode démonstration : aucune autorisation n'est envoyée." };
  try {
    const sb = await createServerSupabase();
    const { data } = await sb.auth.getClaims();
    if (!data?.claims?.sub) return { ok: false, error: "Ta session a expiré : reconnecte-toi, puis relance la connexion depuis ton application." };
    return await decideConsent(sb, id, choice);
  } catch {
    return { ok: false, error: "Kairo ne peut pas enregistrer ta réponse pour l'instant. Réessaie dans un instant." };
  }
}
