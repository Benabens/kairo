import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { KairoError } from "../../core/errors.js";
import { InputRequiredSignal } from "../../core/interaction.js";
import {
  confirm,
  DECLINE,
  interactions,
  leakedReseau,
  links,
  O,
  OPTIVER_APP,
  orgs,
  P,
  people,
  RESEAU_TODAY,
  reseauCtx,
  reseauDb,
} from "../../testing/reseau-db.js";
import lier from "./lier-contact.js";

type W = ReturnType<typeof reseauDb>;
type Args = Parameters<typeof lier.run>[1];
const run = (w: W, args: Args, answers: Record<string, unknown> = {}) => lier.run(reseauCtx(w, answers), args);
async function asked(w: W, args: Args): Promise<{ message: string; schema: string }> {
  try {
    await run(w, args);
  } catch (e) {
    if (e instanceof InputRequiredSignal) {
      const s = JSON.parse(JSON.stringify(e)) as { request: { params: { message: string; requestedSchema: unknown } } };
      return { message: s.request.params.message, schema: JSON.stringify(s.request.params.requestedSchema) };
    }
    throw e;
  }
  throw new Error("aucune question posée");
}
const linkOf = (w: W, person: string, org: string) => links(w).filter((l) => l.person_id === person && l.org_id === org);

describe("outil lier_contact", () => {
  it("lien prouvé par la citation : ajouté avec sa preuve (note_capture), la note gardée sur la fiche", async () => {
    const w = reseauDb();
    const args: Args = {
      contact_id: P.tom,
      note: "Tom m'a dit qu'il a fait son stage chez Jane Street en 2022",
      organisation: "Jane Street",
      lien: "intern",
      citation: "a fait son stage chez Jane Street en 2022",
      debut: "2022",
    };
    const q = await asked(w, args);
    assert.match(q.message, /Jane Street : y est ou y a été en stage — d'après « a fait son stage chez Jane Street en 2022 »/);
    assert.equal(linkOf(w, P.tom, O.jane).length, 0, "rien avant la confirmation");
    const out = await run(w, args, { confirmer: confirm() });
    assert.equal(out.statut, "lie");
    const [l] = linkOf(w, P.tom, O.jane);
    assert.equal(l?.relation_kind, "intern");
    assert.equal(l?.source_kind, "note_capture");
    assert.equal(l?.evidence, "a fait son stage chez Jane Street en 2022");
    assert.equal(l?.start_date, "2022-01-01");
    assert.equal(interactions(w).at(-1)?.title, "Capture · info");
    assert.equal(out.a_preciser, false);
  });

  it("lien sans preuve (pas de citation, ou citation absente de la note) : « à préciser », jamais deviné", async () => {
    for (const extra of [{}, { citation: "travaille chez Jane Street" }]) {
      const w = reseauDb();
      const out = await run(
        w,
        { contact_id: P.tom, note: "Tom connaît bien Jane Street", organisation: "Jane Street", lien: "current", ...extra },
        { confirmer: confirm() },
      );
      assert.equal(out.a_preciser, true);
      const [l] = linkOf(w, P.tom, O.jane);
      assert.equal(l?.relation_kind, null);
      assert.equal(l?.source_kind, "saisie");
      assert.equal(l?.is_primary, false);
      assert.equal(out.changements[0]?.apres, "lien à préciser");
      if ("citation" in extra) assert.ok(out.ecartes.some((e) => /citation n'est pas dans tes mots/.test(e)));
    }
  });

  it("un lien « à préciser » déjà enregistré est PRÉCISÉ (le même lien, jamais un second)", async () => {
    const w = reseauDb();
    const out = await run(
      w,
      {
        contact_id: P.sam,
        note: "Sam bosse chez Nova Trading",
        organisation: "Nova Trading BV",
        lien: "current",
        citation: "bosse chez Nova Trading",
      },
      { confirmer: confirm() },
    );
    const sam = linkOf(w, P.sam, O.nova);
    assert.equal(sam.length, 1);
    assert.equal(sam[0]?.relation_kind, "current");
    assert.equal(sam[0]?.evidence, "bosse chez Nova Trading");
    assert.equal(sam[0]?.is_primary, true);
    assert.deepEqual(out.changements, [
      { organisation: "Nova Trading BV", avant: "lien à préciser", apres: "y travaille", applique: true },
    ]);
  });

  it("déjà lié de la même façon : rien d'écrit, aucune question", async () => {
    const w = reseauDb();
    const before = JSON.stringify(w.db);
    const out = await run(w, {
      contact_id: P.alice,
      note: "Alice bosse chez Optiver",
      organisation: "Optiver",
      lien: "current",
      citation: "bosse chez Optiver",
    });
    assert.equal(out.statut, "deja_lie");
    assert.equal(JSON.stringify(w.db), before);
  });

  it("nouveau poste : l'ancien poste PROPOSÉ terminé — jamais appliqué sans la case cochée", async () => {
    const args: Args = {
      contact_id: P.tom,
      note: "Tom vient de rejoindre Optiver !",
      organisation: "Optiver",
      lien: "current",
      citation: "vient de rejoindre Optiver",
      nouveau_poste: true,
    };
    const q = await asked(reseauDb(), args);
    assert.match(q.schema, /Terminer son poste chez Acme Corp/);
    assert.match(q.message, /coche chaque poste à terminer \(Acme Corp\)/);

    const w = reseauDb();
    const out = await run(w, args, { confirmer: confirm() });
    assert.equal(linkOf(w, P.tom, O.acme)[0]?.relation_kind, "current", "case non cochée : le poste reste");
    assert.ok(out.changements.some((c) => c.organisation === "Acme Corp" && c.applique === false));

    const w2 = reseauDb();
    await run(w2, args, { confirmer: confirm({ terminer_1: true }) });
    const acme = linkOf(w2, P.tom, O.acme)[0] as Record<string, unknown>;
    assert.equal(acme.relation_kind, "past");
    assert.equal(acme.end_date, RESEAU_TODAY);
    assert.equal(linkOf(w2, P.tom, O.optiver)[0]?.is_primary, true);
    assert.equal(interactions(w2).at(-1)?.title, "Changement de poste");
  });

  it("par candidature : l'entreprise de l'offre (donnée de Kairo), le lien toujours prouvé par la note", async () => {
    const w = reseauDb();
    const out = await run(
      w,
      {
        contact_id: P.lea,
        note: "Léa m'a dit qu'elle connaît quelqu'un là-bas",
        candidature_id: OPTIVER_APP,
        lien: "knows_someone",
        citation: "connaît quelqu'un là-bas",
      },
      { confirmer: confirm() },
    );
    assert.equal(out.statut, "lie");
    assert.equal(linkOf(w, P.lea, O.optiver)[0]?.relation_kind, "knows_someone");
    assert.equal(people(w).find((p) => p.id === P.lea)?.tie_kind, "de_nom", "« connu·e de nom » n'est pas touché");
  });

  it("alias explicite (« QRT ») → l'organisation de la fiche ; une organisation absente de la note est refusée", async () => {
    const w = reseauDb();
    const n0 = orgs(w).length;
    await run(
      w,
      { contact_id: P.sam, note: "Sam a bossé chez QRT", organisation: "QRT", lien: "past", citation: "a bossé chez QRT" },
      { confirmer: confirm() },
    );
    assert.equal(orgs(w).length, n0);
    assert.equal(linkOf(w, P.sam, O.qrt)[0]?.relation_kind, "past");
    await assert.rejects(
      run(reseauDb(), { contact_id: P.sam, note: "Sam est sympa", organisation: "Citadel" }),
      (e) => e instanceof KairoError && e.code === "entree_invalide",
    );
  });

  it("refus : la fiche est inchangée ; organisation ET candidature, ou aucune : refusé", async () => {
    const w = reseauDb();
    const before = JSON.stringify(w.db);
    const out = await run(
      w,
      {
        contact_id: P.tom,
        note: "Tom bosse chez Jane Street",
        organisation: "Jane Street",
        lien: "current",
        citation: "bosse chez Jane Street",
      },
      { confirmer: DECLINE },
    );
    assert.equal(out.statut, "refusee");
    assert.equal(JSON.stringify(w.db), before);
    await assert.rejects(run(reseauDb(), { contact_id: P.tom, note: "x" }), (e) => e instanceof KairoError && e.code === "entree_invalide");
    await assert.rejects(
      run(reseauDb(), { contact_id: P.tom, note: "x", organisation: "Optiver", candidature_id: OPTIVER_APP }),
      (e) => e instanceof KairoError && e.code === "entree_invalide",
    );
  });

  it("aucune coordonnée en sortie ; base d'avant la 117 : dit, rien d'écrit", async () => {
    const w = reseauDb();
    const out = await run(
      w,
      {
        contact_id: P.alice,
        note: "Alice a fait un stage chez Jane Street",
        organisation: "Jane Street",
        lien: "intern",
        citation: "a fait un stage chez Jane Street",
      },
      { confirmer: confirm() },
    );
    assert.deepEqual(leakedReseau(out), []);
    assert.deepEqual(leakedReseau(lier.render(out)), []);
    const old = reseauDb({ before117: true });
    const l0 = links(old).length;
    await assert.rejects(
      run(old, { contact_id: P.tom, note: "Tom connaît Jane Street", organisation: "Jane Street" }, { confirmer: confirm() }),
      (e) => e instanceof KairoError && e.code === "indisponible" && /117/.test(e.message),
    );
    assert.equal(links(old).length, l0);
  });

  it("annotations : une requalification remplace un type (destructif), rejouable", () => {
    assert.deepEqual(lier.annotations, { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false });
  });
});
