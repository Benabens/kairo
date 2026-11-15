/**
 * Charge légère du transport HTTP RÉEL (phase 9, mcp/docs/conformance.md § Charge) : vrai serveur
 * Streamable HTTP sur 127.0.0.1, vrai vérificateur JWT (JWKS local), vrai résolveur + paywall,
 * registre réel découvert, quota câblé comme `http-server.ts` (`sharedRateLimitQuota` : seau local,
 * puis `rate_limit_hit` en base — ici simulé, avec un plafond d'écritures).
 *
 * - 50 requêtes concurrentes : toutes servies, chaque réponse porte l'id de SA requête ;
 * - 10 vagues de 50 : le tas ne grossit pas (pas de fuite par requête) ;
 * - au-delà du seau ou du plafond d'écritures en base : `quota_depasse`, jamais une écriture de plus.
 */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import { createHttpAuth } from "../auth/http/resolver.js";
import { createTokenVerifier } from "../auth/http/verify.js";
import { tokenBucketQuota } from "../core/quota.js";
import { discoverRegistry } from "../core/registry.js";
import { silentLogger } from "../observability/logger.js";
import { testEngine } from "../testing/context.js";
import { APP_IDS } from "../testing/fixtures.js";
import { writeDb } from "../testing/write-db.js";
import { sharedRateLimitQuota } from "../transport/http/quota.js";
import { ISSUER, makeKeys, modernBody, modernHeaders, PUBLIC_URL, post, signToken } from "../transport/http/testkit.mjs";
import { serveHttp } from "../transport/http.js";

setFlagsFromString("--expose-gc");
const gc = runInNewContext("gc") as () => void;

type Json = Record<string, unknown>;
const WRITE_CAP = 20;

async function start(bucket: { capacity: number; refillPerSecond: number }) {
  const hits: Record<string, number> = {};
  const w = writeDb("2026-01-10", {
    rpc: {
      // `rate_limit_hit` (071 + 181) simulé : `mcp_write` refusé au-delà de WRITE_CAP, le reste passe.
      rate_limit_hit: (args) => {
        const scope = String(args.p_scope);
        hits[scope] = (hits[scope] ?? 0) + 1;
        const allowed = scope !== "mcp_write" || (hits[scope] ?? 0) <= WRITE_CAP;
        return [{ allowed, remaining: allowed ? 1 : 0, retry_after_seconds: allowed ? 0 : 30 }];
      },
    },
  });
  const registry = await discoverRegistry();
  const engine = await testEngine({
    registry,
    quota: sharedRateLimitQuota({ registry, local: tokenBucketQuota(bucket), log: silentLogger }),
  });
  const keys = await makeKeys();
  const auth = createHttpAuth({
    verify: createTokenVerifier({ issuer: ISSUER, resource: PUBLIC_URL, keys: keys.jwks }),
    supabaseUrl: "https://ref-test.supabase.co",
    supabaseAnonKey: "anon",
    createDb: () => w.client,
  });
  const binding = await serveHttp({
    engine,
    port: 0,
    host: "127.0.0.1",
    publicUrl: PUBLIC_URL,
    resolveAuth: auth.resolver,
    allowedOrigins: [],
    allowedHosts: ["127.0.0.1"],
    authorizationServers: [ISSUER],
  });
  const token = await signToken(keys);
  const url = `http://127.0.0.1:${binding.port}/mcp`;
  async function call(id: number, name: string, args: Json = {}): Promise<{ status: number; body: Json }> {
    const body = modernBody(id, "tools/call", { name, arguments: args });
    const r = await post(url, body, modernHeaders(body, token));
    return { status: r.status, body: (await r.json()) as Json };
  }
  return { w, hits, call, close: () => binding.close() };
}

const resultOf = (b: Json) => (b.result ?? {}) as Json;
const isQuota = (b: Json) => JSON.stringify(resultOf(b)).includes("quota_depasse");
const UNLIMITED = { capacity: 100_000, refillPerSecond: 100_000 };

describe("charge HTTP — 50 requêtes concurrentes et mémoire", () => {
  let s: Awaited<ReturnType<typeof start>>;
  before(async () => {
    s = await start(UNLIMITED);
  });
  after(() => s.close());

  it("50 appels concurrents : tous servis, chaque réponse porte l'id de SA requête", async () => {
    const ids = Array.from({ length: 50 }, (_, i) => 1000 + i);
    const out = await Promise.all(ids.map((id) => s.call(id, "suivi")));
    for (const [i, r] of out.entries()) {
      assert.equal(r.status, 200);
      assert.equal(r.body.id, ids[i]);
      assert.notEqual(resultOf(r.body).isError, true, JSON.stringify(r.body).slice(0, 300));
    }
  });

  it("10 vagues de 50 : le tas ne grossit pas (moins de 15 Mo entre la 2e et la 10e vague)", async () => {
    let id = 5000;
    const wave = () => Promise.all(Array.from({ length: 50 }, () => s.call(id++, "meilleures_offres")));
    await wave();
    await wave();
    gc();
    const base = process.memoryUsage().heapUsed;
    for (let i = 0; i < 8; i++) {
      const out = await wave();
      assert.ok(out.every((r) => r.status === 200 && resultOf(r.body).isError !== true));
    }
    gc();
    const grown = process.memoryUsage().heapUsed - base;
    assert.ok(grown < 15 * 1024 * 1024, `le tas a grossi de ${(grown / 1024 / 1024).toFixed(1)} Mo`);
  });
});

describe("charge HTTP — les quotas tiennent sous la concurrence", () => {
  it("seau local de 30 sans recharge : 50 lectures concurrentes → 30 servies, 20 « quota_depasse »", async () => {
    const s = await start({ capacity: 30, refillPerSecond: 0.0001 });
    try {
      const out = await Promise.all(Array.from({ length: 50 }, (_, i) => s.call(i + 1, "suivi")));
      const refused = out.filter((r) => isQuota(r.body)).length;
      assert.equal(refused, 20);
      assert.equal(out.filter((r) => resultOf(r.body).isError !== true).length, 30);
    } finally {
      await s.close();
    }
  });

  it(`plafond d'écritures en base (${WRITE_CAP}) : 50 écritures concurrentes → ${WRITE_CAP} notes au plus, le reste refusé`, async () => {
    const s = await start(UNLIMITED);
    try {
      // Client sans élicitation : `confirme: true` va jusqu'à l'écriture si le quota la laisse passer.
      const out = await Promise.all(
        Array.from({ length: 50 }, (_, i) =>
          s.call(i + 1, "noter_candidature", { candidature_id: APP_IDS.interview, note: `note ${i}`, confirme: true }),
        ),
      );
      assert.equal(out.filter((r) => isQuota(r.body)).length, 50 - WRITE_CAP);
      assert.equal(s.hits.mcp_write, 50);
      // Les 20 admises ont VRAIMENT écrit (le test n'est pas vide), aucune des 30 refusées.
      assert.equal(s.w.db.activity.length, WRITE_CAP);
    } finally {
      await s.close();
    }
  });
});
