/**
 * Entreprises suivies (migration 095) côté app — fonctions pures et accès aux données contre
 * un faux client : ce que le compte saisit, ce que l'écran des Réglages lui montre, ce qui
 * part en base. Le traitement d'une demande (détection de la plateforme, validation) est
 * fait par le worker Python (`scraper/registry_jobs.py`), jamais par Vercel.
 * Lancer : `npm test`.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

const { careersUrl, sourceRows, loadSources, requestSource, unfollowSource } = await import("../sources");

const NOW = new Date("2026-10-13T08:00:00Z");

type Call = { table: string; op: string; args: unknown[] };

/** Faux client PostgREST : rend `results[table]` et note ce qui est demandé. */
function fakeSb(results: Record<string, { data?: unknown; error?: { message: string; code?: string } }>) {
  const calls: Call[] = [];
  const sb = {
    from(table: string) {
      const builder: Record<string, unknown> = {};
      for (const op of ["select", "insert", "delete", "eq", "neq", "order", "limit"]) {
        builder[op] = (...args: unknown[]) => {
          calls.push({ table, op, args });
          return builder;
        };
      }
      builder.then = (resolve: (value: unknown) => void) =>
        resolve({ data: results[table]?.data ?? null, error: results[table]?.error ?? null });
      return builder;
    },
  };
  return { sb: sb as never, calls };
}

describe("careersUrl : l'adresse que le compte colle", () => {
  it("une adresse https passe telle quelle, sans espaces autour", () => {
    assert.deepEqual(careersUrl("  https://campusjobs.mlp.com/careers/job/755957962398 "), {
      ok: true,
      url: "https://campusjobs.mlp.com/careers/job/755957962398",
    });
  });
  it("sans schéma, c'est https", () => {
    assert.deepEqual(careersUrl("nvidia.wd5.myworkdayjobs.com/NVIDIAExternalCareerSite"), {
      ok: true,
      url: "https://nvidia.wd5.myworkdayjobs.com/NVIDIAExternalCareerSite",
    });
  });
  it("tout le reste est refusé avec une phrase lisible", () => {
    for (const raw of ["", "   ", "http://example.com/jobs", "ftp://example.com", "pas une adresse", "https://localhost/jobs", `https://example.com/${"a".repeat(2000)}`]) {
      const result = careersUrl(raw);
      assert.equal(result.ok, false, raw);
      assert.match((result as { error: string }).error, /adresse/i);
    }
  });
});

describe("sourceRows : ce que l'écran montre", () => {
  const follow = {
    registryId: "r1", company: "Millennium", provider: "eightfold", status: "active" as const,
    lastOkAt: "2026-10-13T06:10:00Z", lastCount: 45, followedAt: "2026-10-12T18:00:00Z",
  };
  it("une entreprise suivie dit sa plateforme et son dernier passage", () => {
    const [row] = sourceRows({ follows: [follow], requests: [] }, NOW);
    assert.equal(row.kind, "follow");
    assert.equal(row.title, "Millennium");
    assert.equal(row.detail, "45 offres au dernier passage");
    assert.match(row.meta, /^Eightfold · /);
    assert.equal(row.tone, "ok");
  });
  it("une entreprise pas encore collectée le dit, sans nombre inventé", () => {
    const [row] = sourceRows({ follows: [{ ...follow, lastOkAt: null, lastCount: null }], requests: [] }, NOW);
    assert.equal(row.detail, "Pas encore collectée : au prochain scan");
    assert.equal(row.tone, "idle");
  });
  it("une source en panne ou en pause n'est pas présentée comme vivante", () => {
    const rows = sourceRows({ follows: [{ ...follow, status: "broken" }, { ...follow, registryId: "r2", status: "paused" }], requests: [] }, NOW);
    assert.equal(rows[0].detail, "La source ne répond plus : la collecte est suspendue");
    assert.equal(rows[0].tone, "error");
    assert.equal(rows[1].detail, "Collecte en pause");
  });
  it("une demande en attente et une demande refusée s'affichent avec leur raison", () => {
    const rows = sourceRows({
      follows: [],
      requests: [
        { id: "q1", url: "https://careers.example.com/jobs", status: "pending", reason: null, createdAt: "2026-10-13T07:00:00Z" },
        { id: "q2", url: "https://www.citadel.com/careers/", status: "rejected", reason: "Plateforme non reconnue.", createdAt: "2026-10-12T07:00:00Z" },
      ],
    }, NOW);
    assert.deepEqual(rows.map((r) => [r.kind, r.title, r.detail, r.tone]), [
      ["request", "careers.example.com", "Vérification en cours : au prochain scan", "active"],
      ["request", "citadel.com", "Plateforme non reconnue.", "error"],
    ]);
  });
});

describe("sourceRows : une demande en vérification manuelle", () => {
  it("n'est ni refusée ni présentée comme en cours de traitement automatique", () => {
    const [row] = sourceRows({
      follows: [],
      requests: [{ id: "q3", url: "https://campusjobs.example.com/careers", status: "review", reason: "Ce site utilise sa plateforme de recrutement sur son propre domaine : Kairo le vérifie à la main.", createdAt: "2026-10-13T07:00:00Z" }],
    }, NOW);
    assert.equal(row.tone, "idle");
    assert.match(row.detail, /à la main/);
  });
});

describe("accès aux données", () => {
  it("loadSources lit les suivis du compte et ses demandes non abouties", async () => {
    const { sb, calls } = fakeSb({
      company_follow: { data: [{ created_at: "2026-10-12T18:00:00Z", source_registry: { id: "r1", company: "Millennium", provider: "eightfold", status: "active", last_ok_at: null, last_count: null } }] },
      source_request: { data: [{ id: "q1", url: "https://a.example/jobs", status: "pending", reason: null, created_at: "2026-10-13T07:00:00Z" }] },
    });
    const state = await loadSources(sb);
    assert.equal(state.available, true);
    assert.deepEqual(state.follows, [{ registryId: "r1", company: "Millennium", provider: "eightfold", status: "active", lastOkAt: null, lastCount: null, followedAt: "2026-10-12T18:00:00Z" }]);
    assert.equal(state.requests[0].status, "pending");
    // Les demandes acceptées ne reviennent pas : elles sont devenues des entreprises suivies.
    assert.ok(calls.some((c) => c.table === "source_request" && c.op === "neq" && c.args[1] === "accepted"));
  });
  it("tables absentes (migration 095 pas encore appliquée) : la section se retire, sans erreur", async () => {
    const { sb } = fakeSb({ company_follow: { error: { message: "Could not find the table 'public.company_follow' in the schema cache", code: "PGRST205" } } });
    assert.deepEqual(await loadSources(sb), { available: false, follows: [], requests: [] });
  });
  it("une autre panne remonte", async () => {
    const { sb } = fakeSb({ company_follow: { error: { message: "timeout" } } });
    await assert.rejects(() => loadSources(sb), /timeout/);
  });
  it("requestSource dépose l'adresse nettoyée et le nom saisi, rien d'autre", async () => {
    const { sb, calls } = fakeSb({ source_request: {} });
    await requestSource(sb, { url: " campusjobs.mlp.com/careers ", company: "  Millennium " });
    const insert = calls.find((c) => c.op === "insert");
    assert.deepEqual(insert?.args[0], { url: "https://campusjobs.mlp.com/careers", company: "Millennium" });
  });
  it("requestSource refuse une adresse invalide sans rien écrire, et dit le refus de la base", async () => {
    const { sb, calls } = fakeSb({ source_request: {} });
    await assert.rejects(() => requestSource(sb, { url: "http://example.com", company: "" }), /adresse/i);
    assert.equal(calls.length, 0);
    const capped = fakeSb({ source_request: { error: { message: "Tu as déjà dix pages carrières en cours de vérification. Réessaie quand elles sont traitées." } } });
    await assert.rejects(() => requestSource(capped.sb, { url: "https://a.example/jobs", company: "" }), /dix pages carrières/);
  });
  it("unfollowSource ne retire que le suivi de cette entreprise", async () => {
    const { sb, calls } = fakeSb({ company_follow: {} });
    await unfollowSource(sb, "r1");
    assert.deepEqual(calls.map((c) => [c.op, c.args]), [["delete", []], ["eq", ["registry_id", "r1"]]]);
  });
});
