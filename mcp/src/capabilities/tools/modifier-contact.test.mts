import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { KairoError } from "../../core/errors.js";
import { InputRequiredSignal } from "../../core/interaction.js";
import { confirm, DECLINE, leakedReseau, P, people, RESEAU_SENTINELS, reseauCtx, reseauDb } from "../../testing/reseau-db.js";
import modifier from "./modifier-contact.js";

type W = ReturnType<typeof reseauDb>;
type Args = Parameters<typeof modifier.run>[1];
const run = (w: W, args: Args, answers: Record<string, unknown> = {}) => modifier.run(reseauCtx(w, answers), args);
async function message(w: W, args: Args): Promise<string> {
  try {
    await run(w, args);
  } catch (e) {
    if (e instanceof InputRequiredSignal)
      return (JSON.parse(JSON.stringify(e)) as { request: { params: { message: string } } }).request.params.message;
    throw e;
  }
  throw new Error("aucune question posée");
}
const person = (w: W, id: string) => people(w).find((x) => x.id === id) as Record<string, unknown>;

describe("outil modifier_contact", () => {
  it("complète un champ vide et corrige le poste : la correction est montrée avant, puis écrite", async () => {
    const w = reseauDb();
    const args: Args = {
      contact_id: P.tom,
      note: "Tom est senior trader maintenant, il vit à Genève",
      poste: "Senior Trader",
      ville: "Genève",
    };
    const q = await message(w, args);
    assert.match(q, /poste : « Trader » → « Senior Trader »/);
    assert.match(q, /ville : « Genève »/);
    assert.match(q, /Une correction remplace la valeur actuelle/);
    assert.equal(person(w, P.tom).title, "Trader", "rien avant la confirmation");
    const out = await run(w, args, { confirmer: confirm() });
    assert.equal(out.statut, "modifie");
    assert.deepEqual(out.ecrit, ["poste corrigé", "ville ajoutée"]);
    assert.equal(person(w, P.tom).title, "Senior Trader");
    assert.equal(person(w, P.tom).location, "Genève");
    assert.match(out.message, /lier_contact/, "un poste changé : l'organisation passe par lier_contact");
  });

  it("refus : la fiche est inchangée", async () => {
    const w = reseauDb();
    const before = JSON.stringify(w.db);
    const out = await run(w, { contact_id: P.tom, note: "Tom vit à Genève", ville: "Genève" }, { confirmer: DECLINE });
    assert.equal(out.statut, "refusee");
    assert.equal(JSON.stringify(w.db), before);
  });

  it("coordonnées : écrites seulement si données, jamais montrées (ni l'ancienne, ni la nouvelle)", async () => {
    const w = reseauDb();
    const mail = "alice.new@example.org";
    const args: Args = {
      contact_id: P.alice,
      note: `nouveau mail d'Alice : ${mail}, tel +41 79 111 22 33`,
      email: mail,
      telephone: "+41 79 111 22 33",
    };
    const q = await message(w, args);
    assert.match(q, /e-mail corrigé \(l'ancien est remplacé\)/);
    assert.match(q, /téléphone corrigé \(indicatif \+41\)/);
    assert.deepEqual(leakedReseau(q, [mail, "791112233"]), []);
    const out = await run(w, args, { confirmer: confirm() });
    assert.equal(person(w, P.alice).email, mail);
    assert.equal(person(w, P.alice).phone, "+41791112233");
    assert.deepEqual(leakedReseau(out, [mail, "791112233"]), []);
    assert.deepEqual(leakedReseau(modifier.render(out), [mail, "791112233"]), []);
  });

  it("jamais une valeur vide : un champ vide est refusé par le schéma, un champ absent n'est pas touché", async () => {
    assert.equal(modifier.input.safeParse({ contact_id: P.tom, note: "x", poste: "   " }).success, false);
    assert.equal(modifier.input.safeParse({ contact_id: P.tom, note: "x", email: "" }).success, false);
    const w = reseauDb();
    await run(w, { contact_id: P.alice, note: "Alice vit à Lausanne", ville: "Lausanne" }, { confirmer: confirm() });
    const alice = person(w, P.alice);
    assert.equal(alice.email, RESEAU_SENTINELS.email);
    assert.equal(alice.title, "Quant Researcher");
    assert.equal(alice.summary, RESEAU_SENTINELS.summary);
  });

  it("ce qui n'est pas dans les mots de la personne est écarté ; rien à changer = aucune question", async () => {
    const w = reseauDb();
    const out = await run(w, { contact_id: P.tom, note: "Tom, toujours trader", poste: "Trader", ville: "Zurich", prenom: "Thomas" });
    assert.equal(out.statut, "rien_a_changer");
    assert.ok(out.ecartes.includes("ville (absente de tes mots)"));
    assert.ok(out.ecartes.includes("prénom (absent de tes mots)"));
  });

  it("le nom de famille seul se corrige (s'il est dans la note)", async () => {
    const w = reseauDb();
    await run(w, { contact_id: P.tom, note: "son nom c'est Keller-Muller en fait", nom: "Keller-Muller" }, { confirmer: confirm() });
    assert.equal(person(w, P.tom).last_name, "Keller-Muller");
    assert.equal(person(w, P.tom).first_name, "Tom");
  });

  it("« Pour toi » : posé s'il est vide ; « connu·e de nom » déjà dit n'est jamais contredit", async () => {
    const w = reseauDb();
    await run(
      w,
      { contact_id: P.sam, note: "Sam c'est un camarade de promo", pour_toi: "camarade", pour_toi_mots: "promo SC" },
      { confirmer: confirm() },
    );
    assert.equal(person(w, P.sam).tie_kind, "camarade");
    assert.equal(person(w, P.sam).tie_label, "promo SC");
    const out = await run(w, { contact_id: P.lea, note: "Léa, une amie", pour_toi: "ami" });
    assert.equal(out.statut, "rien_a_changer");
    assert.equal(person(w, P.lea).tie_kind, "de_nom");
    assert.ok(out.ecartes.some((e) => /connu·e de nom/.test(e)));
  });

  it("contact d'un autre compte ou inconnu : introuvable ; paywall avant la question", async () => {
    await assert.rejects(
      run(reseauDb(), { contact_id: "d1000000-0000-4000-8000-0000000000ff", note: "x", ville: "x" }),
      (e) => e instanceof KairoError && e.code === "introuvable",
    );
    await assert.rejects(
      run(reseauDb({ access: false }), { contact_id: P.tom, note: "Tom vit à Genève", ville: "Genève" }),
      (e) => e instanceof KairoError && e.code === "abonnement_requis",
    );
  });

  it("annotations : une correction remplace une valeur (destructif), rejouable", () => {
    assert.deepEqual(modifier.annotations, { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false });
  });
});
