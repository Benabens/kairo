/**
 * Réglage « écritures sans confirmation » (lib/mcp-preference.ts) : défaut = confirmation, seul un
 * FAUX explicite en dispense ; table absente = réglage masqué ; écriture limitée au compte de la
 * session, erreurs dites sans jamais lever. Faux client Supabase : aucun réseau.
 */
import { strict as assert } from "node:assert";
import { describe, it } from "node:test";

const { readMcpPreference, writeMcpPreference, MCP_PREFERENCE_TABLE, MCP_PREF_NO_ACCESS, MCP_PREF_NOT_SAVED } = await import("../mcp-preference.ts");

type Res = { data?: unknown; error?: { code?: string; message?: string } | null };

function fakeSb(opts: { select?: Res | Error; upsert?: Res | Error } = {}) {
  const calls: { table: string; op: string; args: unknown[] }[] = [];
  const settle = (r: Res | Error | undefined, fallback: Res) => (r instanceof Error ? Promise.reject(r) : Promise.resolve(r ?? fallback));
  const sb = {
    from(table: string) {
      return {
        select(cols: string) {
          return {
            limit(n: number) {
              calls.push({ table, op: "select", args: [cols, n] });
              return settle(opts.select, { data: [], error: null });
            },
          };
        },
        upsert(row: unknown, o: unknown) {
          calls.push({ table, op: "upsert", args: [row, o] });
          return settle(opts.upsert, { error: null });
        },
      };
    },
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return { sb: sb as any, calls };
}

describe("mcp_preference : lecture", () => {
  it("pas de ligne = confirmation demandée", async () => {
    const { sb, calls } = fakeSb();
    assert.deepEqual(await readMcpPreference(sb), { kind: "ok", confirmWrites: true });
    assert.equal(calls[0].table, MCP_PREFERENCE_TABLE);
    assert.deepEqual(calls[0].args, ["confirm_writes", 1]);
  });
  it("seul un faux explicite dispense de confirmer", async () => {
    assert.deepEqual(await readMcpPreference(fakeSb({ select: { data: [{ confirm_writes: false }], error: null } }).sb), { kind: "ok", confirmWrites: false });
    assert.deepEqual(await readMcpPreference(fakeSb({ select: { data: [{ confirm_writes: true }], error: null } }).sb), { kind: "ok", confirmWrites: true });
    for (const v of [null, undefined, "false", 0]) {
      assert.deepEqual(await readMcpPreference(fakeSb({ select: { data: [{ confirm_writes: v }], error: null } }).sb), { kind: "ok", confirmWrites: true }, String(v));
    }
    assert.deepEqual(await readMcpPreference(fakeSb({ select: { data: null, error: null } }).sb), { kind: "ok", confirmWrites: true });
  });
  it("table absente (migration pas appliquée) : réglage masqué, sans erreur", async () => {
    for (const error of [{ code: "PGRST205", message: "Could not find the table 'public.mcp_preference' in the schema cache" }, { code: "42P01" }]) {
      assert.deepEqual(await readMcpPreference(fakeSb({ select: { data: null, error } }).sb), { kind: "missing" });
    }
  });
  it("autre panne : état d'erreur, jamais une exception", async () => {
    assert.deepEqual(await readMcpPreference(fakeSb({ select: { data: null, error: { code: "500", message: "boom" } } }).sb), { kind: "error" });
    assert.deepEqual(await readMcpPreference(fakeSb({ select: new Error("réseau") }).sb), { kind: "error" });
  });
});

describe("mcp_preference : écriture", () => {
  it("upsert de la ligne du compte, sur user_id", async () => {
    const { sb, calls } = fakeSb();
    assert.deepEqual(await writeMcpPreference(sb, "u-1", false), { ok: true });
    const [row, o] = calls[0].args as [Record<string, unknown>, unknown];
    assert.equal(calls[0].op, "upsert");
    assert.equal(row.user_id, "u-1");
    assert.equal(row.confirm_writes, false);
    assert.equal(typeof row.updated_at, "string");
    assert.deepEqual(o, { onConflict: "user_id" });
  });
  it("refuse sans compte ou avec une valeur qui n'est pas un booléen, sans rien écrire", async () => {
    const { sb, calls } = fakeSb();
    assert.deepEqual(await writeMcpPreference(sb, "", true), { ok: false, error: MCP_PREF_NOT_SAVED });
    // @ts-expect-error valeur venue d'un client non typé
    assert.deepEqual(await writeMcpPreference(sb, "u-1", "false"), { ok: false, error: MCP_PREF_NOT_SAVED });
    assert.equal(calls.length, 0);
  });
  it("table absente : dit `missing` ; RLS (sans abonnement) : message dédié ; panne : message générique", async () => {
    assert.deepEqual(await writeMcpPreference(fakeSb({ upsert: { error: { code: "PGRST205" } } }).sb, "u-1", true), { ok: false, error: MCP_PREF_NOT_SAVED, missing: true });
    assert.deepEqual(await writeMcpPreference(fakeSb({ upsert: { error: { code: "42501" } } }).sb, "u-1", true), { ok: false, error: MCP_PREF_NO_ACCESS });
    assert.deepEqual(await writeMcpPreference(fakeSb({ upsert: { error: { code: "XX000" } } }).sb, "u-1", true), { ok: false, error: MCP_PREF_NOT_SAVED });
    assert.deepEqual(await writeMcpPreference(fakeSb({ upsert: new Error("réseau") }).sb, "u-1", true), { ok: false, error: MCP_PREF_NOT_SAVED });
  });
});
