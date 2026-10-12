/**
 * Ajout à la main : retrouver l'offre que le compte voit déjà pour l'adresse collée, par
 * sa clé d'annonce (migration 096, `kairo_find_offer_by_url`) — la même annonce a plusieurs
 * adresses (titre dans le chemin, paramètres de suivi, langue). Sans la 096 : adresse exacte.
 * Lancer : `npm test`.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

const { findOpportunityByUrl } = await import("../data");

const PASTED = "https://campusjobs.mlp.com/careers/job/755957778850-2027-quantitative-researcher-intern-paris?domain=mlp.com";
const ROW = { id: "cat-1", title: "2027 Quantitative Researcher Intern, Paris", url: "https://campusjobs.mlp.com/careers/job/755957778850" };

type Call = { op: string; args: unknown[] };

function fakeSb(rpc: { data?: unknown; error?: { message: string } }, rows: unknown[]) {
  const calls: Call[] = [];
  const builder: Record<string, unknown> = {};
  for (const op of ["select", "eq", "in", "order", "limit"]) {
    builder[op] = (...args: unknown[]) => {
      calls.push({ op, args });
      return builder;
    };
  }
  builder.then = (resolve: (value: unknown) => void) => resolve({ data: rows, error: null });
  const sb = {
    rpc: async (name: string, params: unknown) => {
      calls.push({ op: `rpc:${name}`, args: [params] });
      return { data: rpc.data ?? null, error: rpc.error ?? null };
    },
    from: () => builder,
  };
  return { sb: sb as never, calls };
}

describe("findOpportunityByUrl", () => {
  it("retrouve l'offre du catalogue pour une adresse collée avec titre et paramètres", async () => {
    const { sb, calls } = fakeSb({ data: "cat-1" }, [ROW]);
    const found = await findOpportunityByUrl(sb, PASTED);
    assert.equal(found?.id, "cat-1");
    assert.deepEqual(calls[0], { op: "rpc:kairo_find_offer_by_url", args: [{ p_url: PASTED }] });
    assert.ok(calls.some((c) => c.op === "eq" && c.args[0] === "id" && c.args[1] === "cat-1"));
  });
  it("aucune offre connue pour cette adresse", async () => {
    const { sb, calls } = fakeSb({ data: null }, []);
    assert.equal(await findOpportunityByUrl(sb, PASTED), null);
    assert.equal(calls.length, 1); // pas de seconde lecture
  });
  it("migration 096 absente : on retombe sur l'adresse exacte, comme avant", async () => {
    const { sb, calls } = fakeSb({ error: { message: "Could not find the function public.kairo_find_offer_by_url" } }, [ROW]);
    const found = await findOpportunityByUrl(sb, ROW.url);
    assert.equal(found?.id, "cat-1");
    assert.ok(calls.some((c) => c.op === "in" && c.args[0] === "url"));
  });
});
