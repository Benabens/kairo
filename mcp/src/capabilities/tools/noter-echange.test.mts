import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { KairoError } from "../../core/errors.js";
import { InputRequiredSignal } from "../../core/interaction.js";
import { confirm, DECLINE, interactions, leakedReseau, P, people, RESEAU_TODAY, reseauCtx, reseauDb } from "../../testing/reseau-db.js";
import noter from "./noter-echange.js";

type W = ReturnType<typeof reseauDb>;
type Args = Parameters<typeof noter.run>[1];
const run = (w: W, args: Args, answers: Record<string, unknown> = {}) => noter.run(reseauCtx(w, answers), args);
const lastContact = (w: W, id: string) => people(w).find((p) => p.id === id)?.last_contact_at;

describe("outil noter_echange", () => {
  it("question d'abord ; puis l'interaction datée, et le dernier contact avance", async () => {
    const w = reseauDb();
    const args: Args = { contact_id: P.tom, type: "message", date: "2026-01-09", contenu: "Lui ai demandé un referral pour Optiver" };
    await assert.rejects(
      run(w, args),
      (e) => e instanceof InputRequiredSignal && /dernier contact passe au 2026-01-09/.test(JSON.stringify(e)),
    );
    assert.equal(interactions(w).length, 0);
    const out = await run(w, args, { confirmer: confirm() });
    assert.equal(out.statut, "note");
    const [i] = interactions(w);
    assert.equal(i?.kind, "message");
    assert.equal(i?.title, "Message", "titre de la fiche par défaut");
    assert.equal(i?.content, "Lui ai demandé un referral pour Optiver");
    assert.equal(i?.happened_at, "2026-01-09");
    assert.equal(lastContact(w, P.tom), "2026-01-09");
    assert.equal(out.dernier_contact_le, "2026-01-09");
  });

  it("une simple note n'est pas un contact ; un échange plus ancien ne fait pas reculer le dernier contact", async () => {
    const w = reseauDb();
    await run(w, { contact_id: P.alice, type: "note", contenu: "aime le trail" }, { confirmer: confirm() });
    assert.equal(lastContact(w, P.alice), "2025-12-29");
    await run(w, { contact_id: P.alice, type: "call", date: "2025-12-01", titre: "Appel" }, { confirmer: confirm() });
    assert.equal(lastContact(w, P.alice), "2025-12-29", "jamais en arrière");
    assert.equal(interactions(w).length, 2);
    assert.equal(interactions(w)[0]?.happened_at, RESEAU_TODAY, "sans date : aujourd'hui");
  });

  it("refus : rien n'est noté", async () => {
    const w = reseauDb();
    const before = JSON.stringify(w.db);
    assert.equal((await run(w, { contact_id: P.tom, type: "call" }, { confirmer: DECLINE })).statut, "refusee");
    assert.equal(JSON.stringify(w.db), before);
  });

  it("même échange redemandé : « déjà noté », aucune question, rien en double", async () => {
    const w = reseauDb();
    const args: Args = { contact_id: P.tom, type: "rencontre", date: "2026-01-08", titre: "Café au Rolex" };
    await run(w, args, { confirmer: confirm() });
    const again = await run(w, args);
    assert.equal(again.statut, "deja_note");
    assert.equal(interactions(w).length, 1);
  });

  it("un échange à venir est refusé (ce n'est pas un échange)", async () => {
    await assert.rejects(
      run(reseauDb(), { contact_id: P.tom, type: "call", date: "2026-01-11" }),
      (e) => e instanceof KairoError && e.code === "entree_invalide",
    );
  });

  it("« connu·e de nom » n'est jamais contredit par un échange ; aucune coordonnée en sortie", async () => {
    const w = reseauDb();
    const out = await run(w, { contact_id: P.lea, type: "message", contenu: "premier message" }, { confirmer: confirm() });
    assert.equal(people(w).find((p) => p.id === P.lea)?.tie_kind, "de_nom");
    const alice = await run(w, { contact_id: P.alice, type: "call" }, { confirmer: confirm() });
    for (const o of [out, alice]) {
      assert.deepEqual(leakedReseau(o), []);
      assert.deepEqual(leakedReseau(noter.render(o)), []);
    }
  });

  it("paywall avant la question ; contact inconnu : introuvable", async () => {
    await assert.rejects(
      run(reseauDb({ access: false }), { contact_id: P.tom, type: "call" }),
      (e) => e instanceof KairoError && e.code === "abonnement_requis",
    );
    await assert.rejects(
      run(reseauDb(), { contact_id: "d1000000-0000-4000-8000-0000000000ff", type: "call" }),
      (e) => e instanceof KairoError && e.code === "introuvable",
    );
  });

  it("annotations : ajout seulement, rejouable", () => {
    assert.deepEqual(noter.annotations, { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false });
  });
});
