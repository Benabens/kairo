/**
 * Coût de la couche de données, contre la vraie base (lecture seule, clé service-role de app/.env.local) :
 * ce que le serveur lit dans Supabase pour le shell, une vue de l'Inbox, une tranche d'Aujourd'hui.
 *   cd app && cp ../scripts/perf/measure-data.mts .measure.mts && npx tsx .measure.mts ; rm .measure.mts
 * (lancé depuis app/ : les imports ./src/lib et .env.local sont relatifs à ce dossier)
 */
import { gzipSync } from "node:zlib";
import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
const env = Object.fromEntries(readFileSync(".env.local", "utf8").split("\n").filter((l) => /^[A-Z_]+=/.test(l)).map((l) => { const i = l.indexOf("="); return [l.slice(0, i), l.slice(i + 1).replace(/^["']|["']$/g, "")]; }));
process.env.NEXT_PUBLIC_SUPABASE_URL = env.NEXT_PUBLIC_SUPABASE_URL;
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const data = await import("./src/lib/data.ts");
const { DEFAULT_COLLAPSED } = await import("./src/lib/inbox.ts");
let requests = 0, bytes = 0;
const counting: typeof fetch = async (input, init) => { requests++; const res = await fetch(input, init); bytes += (await res.clone().arrayBuffer()).byteLength; return res; };
const sb = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false }, global: { fetch: counting } });
async function bench<T>(label: string, run: () => Promise<T>, size: (v: T) => Record<string, unknown>) {
  const times: number[] = []; let last!: T;
  for (let i = 0; i < 5; i++) { requests = 0; bytes = 0; const t0 = performance.now(); last = await run(); times.push(performance.now() - t0); }
  times.sort((a, b) => a - b);
  const json = JSON.stringify(last);
  console.log(JSON.stringify({ label, median_ms: Math.round(times[2]), min_ms: Math.round(times[0]), supabase_requests: requests, supabase_bytes: bytes, json_bytes: Buffer.byteLength(json), json_gzip_bytes: gzipSync(json).byteLength, ...size(last) }));
}
await bench("shell (supabaseBootstrapData)", () => data.supabaseBootstrapData(sb, { email: null, name: null }), (v) => ({ opportunities: v.opportunities.length, applications: v.applications.length }));
await bench("inbox (vue par défaut, 160 lignes)", () => data.supabaseInboxView(sb, data.defaultInboxQuery("stages", [...DEFAULT_COLLAPSED].sort()), { offset: 0, limit: 160 }), (v) => ({ rows: v.rows.length, relevantTotal: v.relevantTotal }));
await bench("inbox (afficher plus : 120 lignes suivantes)", () => data.supabaseInboxView(sb, data.defaultInboxQuery("stages", [...DEFAULT_COLLAPSED].sort()), { offset: 160, limit: 120 }), (v) => ({ rows: v.rows.length }));
await bench("inbox (par entreprise)", () => data.supabaseInboxView(sb, { ...data.defaultInboxQuery("stages", []), group: "company" }, { offset: 0, limit: 160 }), (v) => ({ rows: v.rows.length, groups: v.groups.length, beyondHidden: v.beyondHidden }));
await bench("aujourd'hui (tranche stages)", () => data.supabaseTodaySlice(sb, "stages"), (v) => ({ deadlines: v.deadlines.length, signals: v.signals.length }));
