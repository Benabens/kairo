import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createFakeClient } from "../testing/fake-supabase.js";
import { APP_IDS, buildFixtures, IDS } from "../testing/fixtures.js";
import { bestOpportunities, opportunityDetail, searchOpportunities, trackedApplications, upcomingDeadlines } from "./queries.js";

const TODAY = "2026-01-10";

function client() {
  return createFakeClient(buildFixtures(TODAY)) as unknown as SupabaseClient;
}

describe("bestOpportunities", () => {
  it("écarte par défaut les écartées (score 0) et les non notées (score null)", async () => {
    const rows = await bestOpportunities(client(), { scoreMin: 1, limite: 20 });
    const ids = rows.map((r) => r.id);
    assert.ok(!ids.includes(IDS.dropped));
    assert.ok(!ids.includes(IDS.unscored));
  });

  it("trie par score décroissant et respecte la limite", async () => {
    const rows = await bestOpportunities(client(), { scoreMin: 1, limite: 2 });
    assert.deepEqual(
      rows.map((r) => r.id),
      [IDS.googleStage, IDS.acmeJob],
    );
  });

  it("exclut les offres expirées même avec un très bon score", async () => {
    const rows = await bestOpportunities(client(), { scoreMin: 1, limite: 20 });
    assert.ok(!rows.map((r) => r.id).includes(IDS.expiredHighScore));
  });

  it("filtre par type, pays (texte libre sur le lieu) et entreprise", async () => {
    const byKind = await bestOpportunities(client(), { kind: "job", scoreMin: 1, limite: 20 });
    assert.deepEqual(byKind.map((r) => r.id).sort(), [IDS.acmeJob].sort());

    // « france » est désormais un pays résolu : il trouve aussi le multi-villes qui mentionne Paris
    // (docs/brief mcp-pays — un ilike brut sur « france » le ratait).
    const byPays = await bestOpportunities(client(), { pays: "france", scoreMin: 1, limite: 20 });
    assert.deepEqual(byPays.map((r) => r.id).sort(), [IDS.acmeJob, IDS.multiCityWithZurich].sort());

    const byEntreprise = await bestOpportunities(client(), { entreprise: "goo", scoreMin: 1, limite: 20 });
    assert.deepEqual(
      byEntreprise.map((r) => r.id),
      [IDS.googleStage],
    );
  });

  it("sans les offres suivies : lit le classement par fenêtres, jusqu'à en avoir assez (jamais 5 000 lignes d'un coup)", async () => {
    // 120 offres de notes toutes distinctes ; les 60 meilleures sont déjà suivies.
    const offers = Array.from({ length: 120 }, (_, i) => ({
      id: `o-${i}`,
      kind: "internship",
      title: `Poste ${i}`,
      company: "Acme",
      location: "Paris",
      score: 200 - i,
      scraped_at: "2026-01-01T00:00:00Z",
      expired_at: null,
    }));
    const applications = offers.slice(0, 60).map((o, i) => ({ id: `a-${i}`, opportunity_id: o.id, status: "applied" }));
    const fake = createFakeClient({ my_opportunity: offers, application: applications }) as unknown as SupabaseClient;
    const windows: [number, number][] = [];
    const spied = {
      from(table: string) {
        const q = fake.from(table) as unknown as { select: (c: string) => unknown };
        if (table !== "my_opportunity") return q;
        return new Proxy(q, {
          get(target, prop, receiver) {
            const value = Reflect.get(target, prop, receiver);
            if (prop !== "select" || typeof value !== "function") return value;
            return (cols: string) => {
              const built = value.call(target, cols) as Record<string, unknown>;
              const range = built.range as (a: number, b: number) => unknown;
              built.range = (a: number, b: number) => {
                windows.push([a, b]);
                return range.call(built, a, b);
              };
              return built;
            };
          },
        });
      },
    } as unknown as SupabaseClient;
    const rows = await bestOpportunities(spied, { scoreMin: 1, limite: 5, excludeTracked: true });
    assert.deepEqual(
      rows.map((r) => r.id),
      ["o-60", "o-61", "o-62", "o-63", "o-64"],
    );
    assert.deepEqual(windows, [
      [0, 49],
      [50, 99],
    ]);
  });

  it("score_min relève la barre", async () => {
    const rows = await bestOpportunities(client(), { scoreMin: 90, limite: 20 });
    assert.deepEqual(
      rows.map((r) => r.id),
      [IDS.googleStage],
    );
  });

  it("pays « Suisse »/« Switzerland »/« CH » trouvent les 5 formes de Zurich et le multi-villes, jamais Prague ni Clichy", async () => {
    const expected = [
      IDS.googleStage, // fixture préexistante, "Zurich, Switzerland" — légitimement suisse
      IDS.chBaarZug,
      IDS.chZurichUmlautCanton,
      IDS.chZurichCode,
      IDS.chZurichBare,
      IDS.chSwitzerlandZurich,
      IDS.multiCityWithZurich,
    ].sort();
    for (const pays of ["Suisse", "Switzerland", "CH", "Schweiz"]) {
      const rows = await bestOpportunities(client(), { pays, scoreMin: 1, limite: 20 });
      const ids = rows.map((r) => r.id).sort();
      assert.deepEqual(ids, expected, `pays=${pays}`);
      assert.ok(!ids.includes(IDS.czechPrague), `pays=${pays} ne doit pas inclure Prague`);
      assert.ok(!ids.includes(IDS.frClichy), `pays=${pays} ne doit pas inclure Clichy`);
    }
  });

  it("pays « Zurich » (ville seule, non reconnue comme pays) continue de marcher par repli ilike", async () => {
    const rows = await bestOpportunities(client(), { pays: "Zurich", scoreMin: 1, limite: 20 });
    const ids = rows.map((r) => r.id);
    assert.ok(ids.includes(IDS.chZurichBare));
    assert.ok(ids.includes(IDS.chZurichCode));
    assert.ok(!ids.includes(IDS.czechPrague));
  });

  it("une entrée pays inconnue retombe sur le texte libre existant (aucun résultat ici)", async () => {
    const rows = await bestOpportunities(client(), { pays: "Narnia", scoreMin: 1, limite: 20 });
    assert.deepEqual(rows, []);
  });
});

describe("opportunityDetail", () => {
  it("rend la ligne complète, éligibilité comprise", async () => {
    const row = await opportunityDetail(client(), IDS.eligibilityCase);
    assert.ok(row);
    assert.equal(row?.fit_verdict, "a_risque");
    assert.equal((row?.fit_gaps as unknown[]).length, 2);
  });

  it("rend null pour un id inconnu", async () => {
    const row = await opportunityDetail(client(), "00000000-0000-4000-8000-000000000000");
    assert.equal(row, null);
  });
});

describe("upcomingDeadlines", () => {
  it("ne garde que les échéances dans la fenêtre (score sans effet), triées, jamais une offre expirée ni sans échéance", async () => {
    const rows = await upcomingDeadlines(client(), { jours: 10, limite: 20, today: TODAY });
    // Ordre attendu (échéance croissante) : dropped (+3j), googleStage (+5j), unscored (+8j).
    assert.deepEqual(
      rows.map((r) => r.id),
      [IDS.dropped, IDS.googleStage, IDS.unscored],
    );
  });
});

describe("trackedApplications", () => {
  it("exclut les candidatures ignorées et joint l'offre", async () => {
    const rows = await trackedApplications(client(), 50);
    const ids = rows.map((r) => r.id);
    assert.ok(!ids.includes(APP_IDS.ignored));
    const interview = rows.find((r) => r.id === APP_IDS.interview);
    assert.equal(interview?.opportunity?.company, "Acme Corp");
  });

  it("rend une offre jointe nulle quand l'opportunité référencée est hors de portée", async () => {
    const rows = await trackedApplications(client(), 50);
    const orphan = rows.find((r) => r.id === APP_IDS.orphan);
    assert.equal(orphan?.opportunity, null);
  });
});

describe("searchOpportunities", () => {
  it("chaque mot doit être trouvé dans le titre ou l'entreprise", async () => {
    const rows = await searchOpportunities(client(), "google", 20);
    assert.deepEqual(
      rows.map((r) => r.id),
      [IDS.googleStage],
    );
  });

  it("plusieurs mots sont tous requis (ET), sur titre OU entreprise", async () => {
    const rows = await searchOpportunities(client(), "backend engineer", 20);
    assert.deepEqual(
      rows.map((r) => r.id),
      [IDS.acmeJob],
    );
  });

  it("aucun mot exploitable → aucune requête, liste vide", async () => {
    const rows = await searchOpportunities(client(), "   ", 20);
    assert.deepEqual(rows, []);
  });
});
