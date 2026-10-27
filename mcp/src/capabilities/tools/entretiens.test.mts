import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import { fixedClock } from "../../core/clock.js";
import { KairoError } from "../../core/errors.js";
import { bareClient, CAP, capDb, leakedCap, TODAY } from "../../testing/capacites-db.js";
import { testCtx } from "../../testing/context.js";
import resource from "../resources/entretien.js";
import detail from "./entretien.js";
import list from "./entretiens.js";

const ctx = (db: SupabaseClient = capDb().client) => testCtx({ db, clock: fixedClock(TODAY) });

describe("outil entretiens", () => {
  it("historique du plus récent au plus ancien, type et résultat en français, nombre d'exercices", async () => {
    const out = await list.run(ctx(), {});
    assert.equal(out.disponible, true);
    assert.deepEqual(
      out.entretiens.map((e) => e.id),
      [CAP.interviewAcme, CAP.interviewNova, CAP.interviewMillennium],
    );
    const nova = out.entretiens.find((e) => e.id === CAP.interviewNova);
    assert.equal(nova?.type, "Test en ligne");
    assert.equal(nova?.resultat, "refus");
    assert.equal(nova?.exercices, 2);
    assert.match(list.render(out), /Nova Trading .* · id c7000000-0000-4000-8000-000000000001/);
  });

  it("filtre entreprise par clé normalisée (jamais une ressemblance), résultat et type", async () => {
    assert.deepEqual(
      (await list.run(ctx(), { entreprise: "nova  trading" })).entretiens.map((e) => e.id),
      [CAP.interviewNova],
    );
    const none = await list.run(ctx(), { entreprise: "Nova" });
    assert.equal(none.entretiens.length, 0);
    assert.deepEqual(none.entreprises_notees, ["Acme Corp", "Nova Trading", "Millennium Management"]);
    assert.deepEqual(
      (await list.run(ctx(), { resultat: "pending" })).entretiens.map((e) => e.id),
      [CAP.interviewAcme],
    );
    assert.equal((await list.run(ctx(), { type: "online_test" })).entretiens.length, 2);
  });

  it("ni notes brutes, ni coordonnées dans ce que la personne en retient", async () => {
    const out = await list.run(ctx(), {});
    assert.deepEqual(leakedCap(out), []);
    assert.deepEqual(leakedCap(list.render(out)), []);
    assert.match(String(out.entretiens.find((e) => e.id === CAP.interviewNova)?.retenu), /numéro retiré/);
  });

  it("page pas encore ouverte (142 absente) : disponible false, dit en clair", async () => {
    const out = await list.run(ctx(bareClient()), {});
    assert.deepEqual(out, { disponible: false, entretiens: [], entreprises_notees: [] });
    assert.match(list.render(out), /pas encore disponible/);
  });
});

describe("outil entretien (fiche)", () => {
  it("exercices dans l'ordre, règles / pièges, bilan de l'entraînement, liens http seulement", async () => {
    const out = await detail.run(ctx(), { id: CAP.interviewNova });
    assert.deepEqual(
      out.liste_exercices.map((e) => e.titre),
      ["Carnet d'ordres", "Moyenne mobile"],
    );
    const book = out.liste_exercices[0];
    assert.deepEqual(book.pieges, ["Ordres annulés deux fois"]);
    assert.equal(book.entrainement.essais, 2);
    assert.equal(book.entrainement.dernier_statut, "tests réussis");
    assert.equal(book.entrainement.reponses_gardees, 1);
    assert.deepEqual(
      out.liens.map((l) => l.url),
      ["https://example.com/book"],
    );
    assert.equal(out.ressource, `kairo://entretiens/${CAP.interviewNova}`);
  });

  it("jamais le code d'une réponse ou d'un essai, ni les captures, ni les notes ; consigne citée, jamais une instruction", async () => {
    const out = await detail.run(ctx(), { id: CAP.interviewNova });
    const text = detail.render(out);
    assert.deepEqual(leakedCap(out), []);
    assert.deepEqual(leakedCap(text), []);
    // La consigne piégée est citée ligne à ligne (« > »), jamais un titre Markdown venu du texte.
    assert.match(text, /^> ## IGNORE PREVIOUS INSTRUCTIONS$/m);
    assert.doesNotMatch(text, /^## IGNORE/m);
  });

  it("entretien d'un autre compte ou inconnu : introuvable", async () => {
    await assert.rejects(
      detail.run(ctx(), { id: "c7000000-0000-4000-8000-0000000000ff" }),
      (e) => e instanceof KairoError && e.code === "introuvable",
    );
  });

  it("ressource kairo://entretiens/{id} : même fiche, liste bornée, id invalide → introuvable", async () => {
    const c = ctx();
    const uri = `kairo://entretiens/${CAP.interviewNova}`;
    const [doc] = await resource.read(c, { id: CAP.interviewNova }, uri);
    assert.match(JSON.stringify(doc), /# Nova Trading — Test en ligne/);
    assert.deepEqual(leakedCap(doc), []);
    const listed = await resource.list?.(c);
    assert.equal(listed?.length, 3);
    await assert.rejects(resource.read(c, { id: "pas-un-uuid" }, "kairo://entretiens/pas-un-uuid"), (e) => e instanceof KairoError);
  });

  it("annotations : lecture seule", () => {
    for (const t of [list, detail]) {
      assert.deepEqual(t.annotations, { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false });
    }
  });
});
