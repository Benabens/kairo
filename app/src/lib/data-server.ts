/**
 * Lectures serveur (layout du shell) : même BootstrapData que `data.ts`, mais
 * via le client serveur lié aux cookies — la RLS exige `authenticated`.
 * Exception : le bypass dev local lit via service-role (`supabase-dev.ts`).
 *
 * Défensif : une session illisible (token expiré, corrompu, ou rejeté par
 * PostgREST pour cause de décalage d'horloge — « JWT issued at future ») ne
 * doit JAMAIS produire un 500. On redirige alors vers /auth/signout, qui purge
 * le cookie invalide puis renvoie sur /login.
 */
import "server-only";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import type { SupabaseClient } from "@supabase/supabase-js";
import { allowedEmail, isAuthLikeError } from "./auth-guard";
import { mockBootstrapData, supabaseBootstrapData, type BootstrapData } from "./data";
import { DEV_USER, devAuthEnabled } from "./dev-auth";
import { supabaseConfigured } from "./supabase";
import { createDevServiceSupabase } from "./supabase-dev";
import { createServerSupabase } from "./supabase-server";
import type { SessionUser } from "./user";

/**
 * Identité de la session pour le pied de la sidebar : lue dans les claims du
 * JWT (vérification locale, comme le middleware — aucun aller-retour réseau).
 * Un échec ne casse rien : l'affichage retombe sur l'intitulé du profil.
 */
async function sessionUser(sb: SupabaseClient): Promise<SessionUser> {
  try {
    const { data } = await sb.auth.getClaims();
    const claims = data?.claims as
      | { email?: unknown; user_metadata?: Record<string, unknown> }
      | undefined;
    const email = typeof claims?.email === "string" ? claims.email : null;
    const meta = claims?.user_metadata ?? {};
    const raw = meta.full_name ?? meta.name;
    const name = typeof raw === "string" && raw.trim() !== "" ? raw.trim() : null;
    return { email, name };
  } catch {
    return { email: null, name: null };
  }
}

export async function getServerBootstrapData(): Promise<BootstrapData> {
  // Bypass dev local : pas de session → la RLS renverrait 0 ligne. On lit donc
  // la base avec le client service-role (bypass RLS, jamais disponible en prod
  // — voir `supabase-dev.ts`) pour voir les VRAIES données. Sans clé ni config
  // Supabase, fixtures comme avant. Une base configurée mais en panne remonte
  // en erreur, honnête (même politique que le chemin authentifié).
  if (devAuthEnabled((await headers()).get("host"))) {
    const devSupabase = createDevServiceSupabase();
    const user: SessionUser = { email: allowedEmail() || DEV_USER.email, name: null };
    return devSupabase ? supabaseBootstrapData(devSupabase, user) : mockBootstrapData();
  }

  // Fixtures UNIQUEMENT sans config.
  if (!supabaseConfigured) return mockBootstrapData();

  try {
    const sb = await createServerSupabase();
    return await supabaseBootstrapData(sb, await sessionUser(sb));
  } catch (err) {
    // Erreur d'auth/session → déconnexion propre (purge + login), pas un crash.
    if (isAuthLikeError(err)) redirect("/auth/signout");
    // Panne réelle (base indisponible…) : on laisse remonter, honnête.
    throw err;
  }
}
