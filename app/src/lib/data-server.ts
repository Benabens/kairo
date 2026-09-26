/**
 * Lectures serveur (layout du shell) : même BootstrapData que `data.ts`, mais
 * via le client serveur lié aux cookies — la RLS exige `authenticated`.
 * Exception : le bypass dev local lit via service-role (`supabase-dev.ts`).
 *
 * Défensif : une lecture refusée par PostgREST (401) ne doit JAMAIS produire
 * un 500 — ni, surtout, tuer une session valide. Ordre des opérations :
 *   1. réessai borné (~3 s) : un jeton FRAIS est parfois rejeté « JWT issued
 *      at future » (PGRST303) par décalage d'horloge Auth ↔ PostgREST — c'est
 *      la vraie cause des « sessions expirées » de septembre 2026 ;
 *   2. si l'échec persiste, vérification LOCALE du jeton (signature + exp) :
 *      jeton valide → panne côté Supabase, on remonte l'erreur SANS toucher
 *      aux cookies (un rechargement suffit) ; jeton réellement invalide →
 *      /auth/signout, qui purge et renvoie sur /login.
 */
import "server-only";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import type { SupabaseClient } from "@supabase/supabase-js";
import { allowedEmail, isAuthLikeError, isClockSkewError } from "./auth-guard";
import { withClockSkewRetry } from "./auth-retry";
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

/**
 * Le jeton porté par les cookies est-il valide LOCALEMENT (signature vérifiée
 * contre les clés publiques du projet, `exp` dans le futur) ? Vrai = la
 * session est vivante quoi qu'en dise PostgREST ; faux = réellement morte.
 * Toute exception vaut « inconnu » → on ne purge pas sur un doute.
 */
async function sessionLooksValid(sb: SupabaseClient): Promise<boolean> {
  try {
    const { data, error } = await sb.auth.getClaims();
    if (error) return false;
    return typeof (data?.claims as { email?: unknown } | undefined)?.email === "string";
  } catch {
    return true;
  }
}

/**
 * Résultat d'un chargement serveur : les données, ou « en attente » quand
 * PostgREST refuse encore un jeton FRAIS pour cause de décalage d'horloge après
 * ~15 s de réessais. Le shell affiche alors un état de chargement qui se
 * rafraîchit seul — jamais l'écran d'erreur, jamais de purge, jamais /login.
 */
export type ServerBootstrap = { data: BootstrapData } | { pending: "clock_skew" };

export async function getServerBootstrap(): Promise<ServerBootstrap> {
  try {
    return { data: await getServerBootstrapData() };
  } catch (err) {
    if (isClockSkewError(err)) {
      console.warn("[kairo/auth] JWT issued at future après ~15 s : état d'attente rendu, session conservée");
      return { pending: "clock_skew" };
    }
    throw err;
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

  const sb = await createServerSupabase();
  try {
    const user = await sessionUser(sb);
    return await withClockSkewRetry(() => supabaseBootstrapData(sb, user), {
      onRetry: (attempt, err) =>
        console.warn(
          `[kairo/auth] lecture refusée (${err instanceof Error ? err.message : String(err)}) — réessai ${attempt}`,
        ),
    });
  } catch (err) {
    // Panne réelle (base indisponible…) : on laisse remonter, honnête.
    if (!isAuthLikeError(err)) throw err;
    // Décalage d'horloge persistant (~15 s) : JAMAIS une session morte — remonte
    // tel quel, `getServerBootstrap` rend l'état d'attente.
    if (isClockSkewError(err)) throw err;
    // Jeton valide mais PostgREST le refuse encore après ~3 s : panne côté
    // Supabase, PAS une session morte. Cookies intacts, erreur honnête.
    if (await sessionLooksValid(sb)) throw err;
  }
  // Session réellement invalide → déconnexion propre (purge + login).
  redirect("/auth/signout?error=session");
}
