// Session réelle d'un compte (comme scripts/perf/measure-shell.mts) : lien magique généré par la clé
// service-role (aucun e-mail envoyé), échangé contre une session, rendue sous forme de cookies @supabase/ssr
// pour Playwright. Lecture seule ; `revoke(cookies)` ferme la session à la fin.
import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { createServerClient } from "@supabase/ssr";

export const env = Object.fromEntries(
  readFileSync(new URL("../../../app/.env.local", import.meta.url), "utf8")
    .split("\n")
    .filter((l) => /^[A-Z_]+=/.test(l))
    .map((l) => {
      const i = l.indexOf("=");
      return [l.slice(0, i), l.slice(i + 1).replace(/^["']|["']$/g, "")];
    }),
);

const URL_ = env.NEXT_PUBLIC_SUPABASE_URL;
const ANON = env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

export async function sessionCookies(email = env.ALLOWED_EMAIL, domain = "app.kairocareer.app") {
  const admin = createClient(URL_, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: link, error } = await admin.auth.admin.generateLink({ type: "magiclink", email });
  if (error || !link?.properties?.hashed_token) throw new Error(`lien refusé : ${error?.message}`);
  const jar = new Map();
  const ssr = createServerClient(URL_, ANON, {
    cookies: {
      getAll: () => [...jar].map(([name, value]) => ({ name, value })),
      setAll: (list) => list.forEach(({ name, value }) => (value ? jar.set(name, value) : jar.delete(name))),
    },
  });
  const { data, error: e2 } = await ssr.auth.verifyOtp({ type: "magiclink", token_hash: link.properties.hashed_token });
  if (e2 || !data.session) throw new Error(`session refusée : ${e2?.message}`);
  return {
    accessToken: data.session.access_token,
    userId: data.user.id,
    cookies: [...jar].map(([name, value]) => ({ name, value, domain, path: "/", secure: true, sameSite: "Lax", httpOnly: false })),
  };
}

export async function revoke(accessToken) {
  const c = createClient(URL_, ANON, { auth: { persistSession: false, autoRefreshToken: false } });
  // scope local : seule CETTE session est fermée, celles de Ben ailleurs restent ouvertes.
  const res = await fetch(`${URL_}/auth/v1/logout?scope=local`, {
    method: "POST",
    headers: { apikey: ANON, Authorization: `Bearer ${accessToken}` },
  });
  void c;
  return res.status;
}
