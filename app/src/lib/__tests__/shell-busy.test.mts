/**
 * Base saturée (QA du 27/10, `docs/qa-2710/RAPPORT.md`) : quand `shell_bundle` (190) dépasse le délai
 * de la base, le shell NE relit PAS par l'ancien chemin — une vingtaine de requêtes lancées d'un coup
 * sur une base déjà saturée, qui finissaient elles aussi en 500 (journaux du 27/10 : 10 à 13 s puis
 * 15 s de plus, ~30 s pour la personne). Il redemande la lecture groupée UNE fois (la première a remis
 * les pages en mémoire), puis rend la main à l'écran d'attente.
 * Lancer : `npm test`.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

const { readShellBundle, supabaseBootstrapData, ShellBusyError } = await import("../data");

type Reply = { data?: unknown; error?: { code?: string; message: string } | null };

/** Client factice : `shell_bundle` répond dans l'ordre de `replies` ; toute autre lecture est comptée. */
function fakeSb(replies: Reply[]) {
  const calls: string[] = [];
  const builder: Record<string, unknown> = {};
  for (const op of ["select", "eq", "in", "is", "not", "gte", "gt", "lt", "neq", "or", "order", "limit", "range", "maybeSingle"]) {
    builder[op] = () => builder;
  }
  builder.then = (resolve: (value: unknown) => void) => resolve({ data: [], error: null, count: 0 });
  let n = 0;
  const sb = {
    rpc: (name: string) => {
      calls.push(`rpc:${name}`);
      if (name !== "shell_bundle") return builder;
      const r = replies[Math.min(n++, replies.length - 1)];
      return Promise.resolve({ data: r.data ?? null, error: r.error ?? null });
    },
    from: (table: string) => {
      calls.push(`from:${table}`);
      return builder;
    },
  };
  return { sb: sb as never, calls };
}

const TIMEOUT = { code: "57014", message: "canceling statement due to statement timeout" };
const BUNDLE = { tracked: [], activities: [], runs: [], profile: [], llm_jobs: [], events: [], inbox_counts: null, owner: true, access: true };

describe("shell_bundle sur une base saturée", () => {
  it("un délai dépassé : un second essai, et la lecture groupée gagne", async () => {
    const { sb, calls } = fakeSb([{ error: TIMEOUT }, { data: BUNDLE }]);
    const reads = await readShellBundle(sb);
    assert.ok(reads);
    assert.equal(calls.filter((c) => c === "rpc:shell_bundle").length, 2);
  });

  it("deux délais dépassés : ShellBusyError, jamais l'ancien chemin", async () => {
    const { sb, calls } = fakeSb([{ error: TIMEOUT }]);
    await assert.rejects(supabaseBootstrapData(sb, undefined, undefined), ShellBusyError);
    assert.equal(calls.filter((c) => c === "rpc:shell_bundle").length, 2);
    // Seule la lecture des Leviers (lancée à côté, jamais bloquante) touche une table.
    assert.deepEqual(calls.filter((c) => c.startsWith("from:") && c !== "from:levier"), []);
  });

  it("pool de connexions épuisé (PGRST003) : même règle", async () => {
    const { sb } = fakeSb([{ error: { code: "PGRST003", message: "Timed out acquiring connection from connection pool." } }]);
    await assert.rejects(readShellBundle(sb), ShellBusyError);
  });

  it("base injoignable (fetch failed) : même règle", async () => {
    const { sb } = fakeSb([{ error: { code: "", message: "TypeError: fetch failed" } }]);
    await assert.rejects(readShellBundle(sb), ShellBusyError);
  });

  it("autre erreur SQL (défaut de la fonction) : l'ancien chemin reste le filet", async () => {
    const { sb, calls } = fakeSb([{ error: { code: "22P02", message: "invalid input syntax for type uuid" } }]);
    assert.equal(await readShellBundle(sb), null);
    assert.equal(calls.filter((c) => c === "rpc:shell_bundle").length, 1);
  });

  it("jeton refusé : lève comme avant (réessais et purge de l'appelant)", async () => {
    const { sb } = fakeSb([{ error: { code: "PGRST303", message: "JWT issued at future" } }]);
    await assert.rejects(readShellBundle(sb), (err: unknown) => err instanceof Error && !(err instanceof ShellBusyError));
  });

  // En dernier : « absente » est mémorisé 10 min pour tout le module.
  it("fonction absente (avant la 190) : l'ancien chemin, comme avant", async () => {
    const { sb, calls } = fakeSb([{ error: { code: "PGRST202", message: "Could not find the function public.shell_bundle" } }]);
    assert.equal(await readShellBundle(sb), null);
    assert.equal(calls.filter((c) => c === "rpc:shell_bundle").length, 1);
  });
});
