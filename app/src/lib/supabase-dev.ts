/**
 * Client Supabase du bypass d'authentification — DÉVELOPPEMENT LOCAL UNIQUEMENT.
 *
 * En mode bypass (`DEV_SKIP_AUTH`, voir `dev-auth.ts`) personne ne s'est connecté. Pour
 * afficher les VRAIES données, on ouvre côté serveur une VRAIE session du propriétaire
 * (`ALLOWED_EMAIL`) : la clé service-role demande un lien de connexion à Supabase Auth
 * (aucun email envoyé) et l'échange aussitôt contre une session.
 *
 * Pourquoi une vraie session, et plus la clé service-role pour lire : depuis qu'il y a
 * plusieurs comptes (docs/TENANCY.md), service-role verrait les lignes de TOUS les comptes.
 * Avec la session du propriétaire, le bypass passe par la RLS comme la prod : il voit ce
 * que voit Ben, rien d'autre — et les mesures de vitesse faites en local sont honnêtes.
 *
 * GARDE-FOU STRICT : en production (`NODE_ENV === "production"`, posé par Vercel /
 * `next build`), cette fabrique renvoie TOUJOURS `null` — quoi que vaille `DEV_SKIP_AUTH`.
 * La clé reste server-only : variable non `NEXT_PUBLIC_`, module marqué `server-only`.
 */
import "server-only";
import { createClient } from "@supabase/supabase-js";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ownerEmail } from "./access";

let session: Promise<SupabaseClient> | null = null;

async function openOwnerSession(url: string, anonKey: string, serviceKey: string, email: string) {
  const options = { auth: { persistSession: false, autoRefreshToken: false } };
  const admin = createClient(url, serviceKey, options);
  const { data, error } = await admin.auth.admin.generateLink({ type: "magiclink", email });
  const tokenHash = data?.properties?.hashed_token;
  if (error || !tokenHash) {
    throw new Error(`bypass dev : lien de connexion refusé pour ${email} (${error?.message ?? "réponse vide"})`);
  }
  // La session vit en mémoire dans ce client, qui la rafraîchit seul.
  const client = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: true } });
  const { data: verified, error: verifyError } = await client.auth.verifyOtp({ type: "magiclink", token_hash: tokenHash });
  if (verifyError || !verified.session) {
    throw new Error(`bypass dev : session du propriétaire refusée (${verifyError?.message ?? "session absente"})`);
  }
  return client;
}

/**
 * Client du bypass dev, connecté comme le propriétaire — ou `null` si le contexte
 * l'interdit (prod, bypass inactif) ou si la config manque (URL, clés, `ALLOWED_EMAIL` →
 * l'appelant garde son repli). Une session refusée par Supabase remonte en erreur, honnête.
 */
export async function createDevOwnerSupabase(): Promise<SupabaseClient | null> {
  if (process.env.NODE_ENV === "production") return null; // garde-fou prod — non négociable
  if (process.env.DEV_SKIP_AUTH !== "true") return null;

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const email = ownerEmail();
  if (!url || !anonKey || !serviceKey || !email) return null;

  session ??= openOwnerSession(url, anonKey, serviceKey, email).catch((err) => {
    session = null; // la prochaine requête réessaie
    throw err;
  });
  return session;
}
