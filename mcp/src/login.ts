#!/usr/bin/env node
/**
 * Connexion interactive : écrit une vraie session utilisateur (access + refresh token) dans
 * `env.sessionFile`, que `server.ts` relit ensuite. Jamais de service_role ici — exactement le
 * même flux que `app/src/app/login/actions.ts` (lien magique, ou Google), pour un compte Kairo
 * déjà existant (inscription : par l'app).
 *
 * Usage : npm run login -- toi@exemple.com   (ou juste `npm run login`, l'email est demandé)
 *         npm run login -- --google
 */
import { createServer } from "node:http";
import { stdin, stdout } from "node:process";
import { createInterface } from "node:readline/promises";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { withSessionLock, writeSession } from "./auth/stdio/session-store.js";
import { type KairoEnv, loadEnv } from "./env.js";

const GOOGLE_PORT = 8765;
const GOOGLE_REDIRECT = `http://127.0.0.1:${GOOGLE_PORT}/callback`;

function newClient(env: KairoEnv): SupabaseClient {
  return createClient(env.supabaseUrl, env.supabaseAnonKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

async function persistAndReport(client: SupabaseClient, env: KairoEnv): Promise<void> {
  const { data, error } = await client.auth.getSession();
  if (error || !data.session) throw new Error(`Pas de session après vérification (${error?.message ?? "inconnue"}).`);
  const session = { accessToken: data.session.access_token, refreshToken: data.session.refresh_token };
  // Sous le verrou : un serveur stdio en plein renouvellement n'écrase pas la nouvelle session.
  await withSessionLock(env.sessionFile, () => writeSession(env.sessionFile, session));
  console.log(`Connecté : ${data.session.user.email ?? "(adresse inconnue)"}`);
  console.log(`Session écrite dans ${env.sessionFile}`);
}

type ParsedLink = { kind: "token_hash"; tokenHash: string; type: string } | { kind: "code"; code: string };

/** Les deux formes de lien de l'app (`app/src/lib/auth-link.ts`, `app/src/app/auth/verify/route.ts`) : token_hash ou code. */
function parseLinkInput(raw: string): ParsedLink | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const url = new URL(trimmed);
    const tokenHash = url.searchParams.get("token_hash");
    const code = url.searchParams.get("code");
    if (tokenHash) return { kind: "token_hash", tokenHash, type: url.searchParams.get("type") ?? "email" };
    if (code) return { kind: "code", code };
    return null;
  } catch {
    // Pas une URL : on suppose que c'est directement le token_hash collé.
    return { kind: "token_hash", tokenHash: trimmed, type: "email" };
  }
}

async function loginMagicLink(env: KairoEnv): Promise<void> {
  const client = newClient(env);
  const rl = createInterface({ input: stdin, output: stdout });
  try {
    const arg = process.argv[2];
    const email = (arg && !arg.startsWith("--") ? arg : await rl.question("Adresse email Kairo (compte existant) : ")).trim().toLowerCase();
    const { error: sendError } = await client.auth.signInWithOtp({ email, options: { shouldCreateUser: false } });
    if (sendError) throw new Error(`Envoi du lien impossible : ${sendError.message}`);
    console.log("Lien envoyé. Ouvre ta boîte mail, clique sur le lien Kairo (ou copie-le) puis colle-le ici.");
    const pasted = await rl.question("Lien reçu : ");
    const parsed = parseLinkInput(pasted);
    if (!parsed) throw new Error("Lien non reconnu.");
    const { error } =
      parsed.kind === "token_hash"
        ? await client.auth.verifyOtp({ type: parsed.type as "email", token_hash: parsed.tokenHash })
        : await client.auth.exchangeCodeForSession(parsed.code);
    if (error) throw new Error(`Vérification refusée : ${error.message}`);
    await persistAndReport(client, env);
  } finally {
    rl.close();
  }
}

/**
 * Nécessite d'avoir ajouté `http://127.0.0.1:8765/callback` aux Redirect URLs du projet
 * Supabase Auth (une fois, par Ben — pas fait par ce script : docs/AUTH-GOOGLE.md).
 */
async function loginGoogle(env: KairoEnv): Promise<void> {
  const client = newClient(env);
  const { data, error } = await client.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: GOOGLE_REDIRECT, skipBrowserRedirect: true },
  });
  if (error || !data.url) throw new Error(`Démarrage OAuth impossible : ${error?.message ?? "URL absente"}.`);
  console.log(`Si ce n'est pas déjà fait : ajouter ${GOOGLE_REDIRECT} aux "Redirect URLs" de Supabase Auth.`);
  console.log(`Ouvre cette adresse dans ton navigateur :\n${data.url}\n`);

  const code = await new Promise<string>((resolve, reject) => {
    const server = createServer((req, res) => {
      const url = new URL(req.url ?? "/", GOOGLE_REDIRECT);
      const c = url.searchParams.get("code");
      res.end(c ? "Connecté — tu peux fermer cet onglet." : "Code manquant dans la redirection.");
      server.close();
      if (c) resolve(c);
      else reject(new Error("Pas de code dans la redirection Google."));
    });
    server.listen(GOOGLE_PORT, "127.0.0.1"); // jamais sur le réseau local (audit S18)
    setTimeout(() => {
      server.close();
      reject(new Error("Délai dépassé (2 min) en attendant la redirection Google."));
    }, 120_000);
  });

  const { error: exchangeError } = await client.auth.exchangeCodeForSession(code);
  if (exchangeError) throw new Error(`Échange du code refusé : ${exchangeError.message}`);
  await persistAndReport(client, env);
}

async function main(): Promise<void> {
  const env = loadEnv();
  if (process.argv.includes("--google")) await loginGoogle(env);
  else await loginMagicLink(env);
}

main().catch((err) => {
  console.error("[kairo-mcp:login] échec :", err instanceof Error ? err.message : err);
  process.exit(1);
});
