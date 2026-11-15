/**
 * Mesure ciblée de l'Inbox profonde via PostgREST, sous une vraie session propriétaire.
 * Lecture seule ; la service-role ne sert qu'à créer le lien Auth, jamais à appeler la RPC.
 *
 *   cd app
 *   KAIRO_ENV_FILE=/chemin/vers/app/.env.local npx tsx ../scripts/perf/measure-inbox.mts 10 etiquette
 */
import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";

const envFile = process.env.KAIRO_ENV_FILE ?? ".env.local";
const env = Object.fromEntries(
  readFileSync(envFile, "utf8").split("\n").filter((line) => /^[A-Z_]+=/.test(line)).map((line) => {
    const i = line.indexOf("=");
    return [line.slice(0, i), line.slice(i + 1).replace(/^["']|["']$/g, "")];
  }),
);
const passes = Number(process.argv[2] ?? 10);
const label = process.argv[3] ?? "";
const options = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, options);
const { data: link, error: linkError } = await admin.auth.admin.generateLink({ type: "magiclink", email: env.ALLOWED_EMAIL });
const tokenHash = link?.properties?.hashed_token;
if (linkError || !tokenHash) throw new Error(`lien refusé : ${linkError?.message ?? "réponse vide"}`);
const auth = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, options);
const { data: verified, error: verifyError } = await auth.auth.verifyOtp({ type: "magiclink", token_hash: tokenHash });
if (verifyError || !verified.session) throw new Error(`session refusée : ${verifyError?.message ?? "absente"}`);
const sb = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
  ...options,
  global: { headers: { Authorization: `Bearer ${verified.session.access_token}` } },
});

const args = {
  p_space: "internship", p_today: new Date().toISOString().slice(0, 10),
  p_last_visit: new Date(0).toISOString(), p_sort: "score", p_group: "tier",
  p_tiers: ["top", "great", "good", "fair", "weak"], p_kinds: null, p_sources: null,
  p_due: "all", p_only_new: false, p_only_ids: null,
  p_collapsed: ["tier:weak", "tier:dropped", "tier:unscored"], p_limit: 120,
};

for (const offset of [600, 840]) {
  const samples: number[] = [];
  let errors = 0;
  for (let pass = 1; pass <= passes; pass++) {
    const started = performance.now();
    const { data, error } = await sb.rpc("inbox_page", { ...args, p_offset: offset });
    const ms = Math.round(performance.now() - started);
    const payload = data as { rows?: unknown[] } | null;
    samples.push(ms);
    if (error) errors++;
    console.log(JSON.stringify({ label, offset, pass, ms, rows: payload?.rows?.length ?? 0, error: error?.message ?? null }));
  }
  console.log(JSON.stringify({
    label, offset, summary: true, calls: passes,
    max_ms: Math.max(...samples), over_3000: samples.filter((ms) => ms > 3000).length, errors,
  }));
}
