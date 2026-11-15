/**
 * Ce que le serveur lit dans Supabase pour rendre une page du shell — SOUS LA RLS, avec un vrai jeton
 * (règle du dépôt : jamais une mesure de vitesse en service-role). Chantier perf-2610 (26/10/2026).
 *
 * Le jeton : une vraie session du propriétaire (`ALLOWED_EMAIL`), ouverte comme le bypass de dev
 * (`lib/supabase-dev.ts`) — la clé service-role demande un lien de connexion à Supabase Auth, aucun
 * e-mail n'est envoyé, et le lien est aussitôt échangé contre une session. Tout le reste passe par
 * le client de cette session : il voit ce que voit Ben, rien d'autre. Lecture seule.
 *
 * Mesure, pour chaque lecture (médiane de N passes, défaut 5) : durée, requêtes Supabase, octets
 * reçus, vagues (requêtes qui partent après la réponse d'une autre) et taille JSON de ce que le
 * serveur passe au navigateur (≈ la charge RSC). Le layout du shell = bootstrap + Réseau + accès,
 * en parallèle, comme `app/(shell)/layout.tsx`.
 *
 *   cd app && cp ../scripts/perf/measure-shell.mts .measure-shell.mts \
 *     && npx tsx --conditions=react-server .measure-shell.mts [passes] [étiquette] ; rm .measure-shell.mts
 * (lancé depuis app/ : les imports ./src/lib et .env.local sont relatifs à ce dossier)
 */
import { gzipSync } from "node:zlib";
import { readFileSync } from "node:fs";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const env = Object.fromEntries(
  readFileSync(".env.local", "utf8")
    .split("\n")
    .filter((l) => /^[A-Z_]+=/.test(l))
    .map((l) => {
      const i = l.indexOf("=");
      return [l.slice(0, i), l.slice(i + 1).replace(/^["']|["']$/g, "")];
    }),
);
process.env.NEXT_PUBLIC_SUPABASE_URL = env.NEXT_PUBLIC_SUPABASE_URL;
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

const PASSES = Number(process.argv[2] ?? 5);
const LABEL = process.argv[3] ?? "";
// `froid <secondes>` : le layout seul, après une pause (les connexions de PostgREST se ferment
// après ~30 s d'inactivité : c'est le premier chargement d'une page après un moment).
const COLD = process.argv[4] === "froid" ? Number(process.argv[5] ?? 90) : 0;

const data = await import("./src/lib/data.ts");
const reseau = await import("./src/lib/reseau/server.ts");

// Compteur : requêtes, octets, et « vagues » — une vague commence quand une requête part alors
// qu'aucune autre n'est en vol (la précédente a dû répondre avant : une attente en série).
let requests = 0;
let bytes = 0;
let waves = 0;
let inflight = 0;
let calls: { path: string; ms: number; kb: number }[] = [];
const counting: typeof fetch = async (input, init) => {
  requests++;
  if (inflight === 0) waves++;
  inflight++;
  const t0 = performance.now();
  const path = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url).pathname.replace(/^\/rest\/v1\//, "");
  try {
    const res = await fetch(input, init);
    const n = (await res.clone().arrayBuffer()).byteLength;
    bytes += n;
    calls.push({ path, ms: Math.round(performance.now() - t0), kb: Math.round(n / 1024) });
    return res;
  } finally {
    inflight--;
  }
};

async function ownerClient(): Promise<SupabaseClient> {
  const options = { auth: { persistSession: false, autoRefreshToken: false } };
  const admin = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, options);
  const { data: link, error } = await admin.auth.admin.generateLink({ type: "magiclink", email: env.ALLOWED_EMAIL });
  const tokenHash = link?.properties?.hashed_token;
  if (error || !tokenHash) throw new Error(`lien refusé : ${error?.message ?? "réponse vide"}`);
  const auth = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, options);
  const { data: verified, error: verifyError } = await auth.auth.verifyOtp({ type: "magiclink", token_hash: tokenHash });
  if (verifyError || !verified.session) throw new Error(`session refusée : ${verifyError?.message ?? "absente"}`);
  // Client de lecture : le jeton de la session en en-tête, comme le client serveur lié aux cookies.
  return createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
    ...options,
    global: { fetch: counting, headers: { Authorization: `Bearer ${verified.session.access_token}` } },
  });
}

const sb = await ownerClient();
const user = { email: env.ALLOWED_EMAIL ?? null, name: null };

function sizes(v: unknown): Record<string, number> {
  if (!v || typeof v !== "object") return {};
  const out: Record<string, number> = {};
  for (const [k, x] of Object.entries(v as Record<string, unknown>)) out[k] = Buffer.byteLength(JSON.stringify(x) ?? "");
  return out;
}

async function bench<T>(name: string, run: () => Promise<T>, detail?: (v: T) => Record<string, unknown>) {
  const times: number[] = [];
  let last!: T;
  let stats = { requests: 0, bytes: 0, waves: 0 };
  for (let i = 0; i < PASSES; i++) {
    requests = 0;
    bytes = 0;
    waves = 0;
    calls = [];
    const t0 = performance.now();
    last = await run();
    times.push(performance.now() - t0);
    stats = { requests, bytes, waves };
  }
  times.sort((a, b) => a - b);
  const json = JSON.stringify(last);
  console.log(
    JSON.stringify({
      label: LABEL,
      bench: name,
      median_ms: Math.round(times[Math.floor(times.length / 2)]),
      min_ms: Math.round(times[0]),
      max_ms: Math.round(times[times.length - 1]),
      supabase_requests: stats.requests,
      waves: stats.waves,
      supabase_kb: Math.round(stats.bytes / 1024),
      payload_kb: Math.round(Buffer.byteLength(json) / 1024),
      payload_gzip_kb: Math.round(gzipSync(json).byteLength / 1024),
      // Dernière passe : les requêtes les plus longues (chemin, ms, Ko).
      slowest: [...calls].sort((a, b) => b.ms - a.ms).slice(0, 6).map((c) => `${c.path}:${c.ms}ms/${c.kb}Ko`).join(" "),
      ...(detail ? detail(last) : {}),
    }),
  );
}

// Le layout du shell : les trois lectures parallèles de `app/(shell)/layout.tsx`.
const layout = () =>
  Promise.all([data.supabaseBootstrapData(sb, user), reseau.readNetwork(sb), sb.rpc("kairo_has_access")]).then(([boot, network]) => ({ boot, network }));

if (COLD > 0) {
  for (let i = 0; i < PASSES; i++) {
    await new Promise((r) => setTimeout(r, COLD * 1000));
    const t0 = performance.now();
    await layout();
    const cold = Math.round(performance.now() - t0);
    const t1 = performance.now();
    await layout();
    console.log(JSON.stringify({ label: LABEL, bench: `layout après ${COLD} s de pause`, cold_ms: cold, warm_ms: Math.round(performance.now() - t1) }));
  }
  process.exit(0);
}

await bench("layout du shell (bootstrap + Réseau + accès)", layout, (v) => {
  const s = sizes(v.boot);
  const top = Object.entries(s).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k, n]) => `${k}:${Math.round(n / 1024)}`);
  return { boot_kb: Math.round(Buffer.byteLength(JSON.stringify(v.boot)) / 1024), network_kb: Math.round(Buffer.byteLength(JSON.stringify(v.network)) / 1024), heaviest_kb: top.join(" ") };
});
await bench("bootstrap seul", () => data.supabaseBootstrapData(sb, user));
await bench("Réseau seul (readNetwork)", () => reseau.readNetwork(sb), (v) => ({ links: v.snapshot.links.length, offers: v.opportunities.length }));
const { DEFAULT_COLLAPSED } = await import("./src/lib/inbox.ts");
await bench("Inbox (vue servie avec la page)", () => data.supabaseInboxView(sb, data.defaultInboxQuery("stages", [...DEFAULT_COLLAPSED].sort()), { offset: 0, limit: 160 }), (v) => ({ rows: v.rows.length }));
await bench("Inbox (curseur 600, page 120)", () => data.supabaseInboxView(sb, data.defaultInboxQuery("stages", [...DEFAULT_COLLAPSED].sort()), { offset: 600, limit: 120 }), (v) => ({ rows: v.rows.length }));
await bench("Inbox (curseur 840, page 120)", () => data.supabaseInboxView(sb, data.defaultInboxQuery("stages", [...DEFAULT_COLLAPSED].sort()), { offset: 840, limit: 120 }), (v) => ({ rows: v.rows.length }));
await bench("Inbox (file MCP, 120)", async () => {
  const { data: rows, error } = await sb.rpc("inbox_queue", { p_today: new Date().toISOString().slice(0, 10), p_limit: 120 });
  if (error) throw new Error(error.message);
  return rows;
});
await bench("Aujourd'hui (tranche stages)", () => data.supabaseTodaySlice(sb, "stages"), (v) => ({ deadlines: v.deadlines.length, signals: v.signals.length }));
