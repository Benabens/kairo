/**
 * `annuler` sur les écritures des Entretiens et du Réseau (décision de Ben du 04/11,
 * mcp/docs/confirmation.md) : chaque écriture rend un jeton ; l'annuler défait CE qu'elle a écrit
 * — la ligne créée, la carte recalculée, l'échéance cochée, l'étape ajoutée, le lien posé, la fiche
 * complétée — et refuse dès qu'une ligne a bougé depuis ou que la personne y a rattaché autre chose.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { CAP } from "../../testing/capacites-db.js";
import { confirm, interactions, links, O, orgs, P, people, reseauCtx, reseauDb } from "../../testing/reseau-db.js";
import { IV, MLP, saisieCtx, saisieDb } from "../../testing/saisie-db.js";
import { YES } from "../../testing/write-db.js";
import ajouterCapture from "./ajouter-capture.js";
import ajouterContact from "./ajouter-contact.js";
import ajouterEntretien from "./ajouter-entretien.js";
import ajouterExercices from "./ajouter-exercices.js";
import ajouterReponse from "./ajouter-reponse.js";
import annuler from "./annuler.js";
import detacher from "./detacher-entretien.js";
import lierContact from "./lier-contact.js";
import majEntretien from "./mettre-a-jour-entretien.js";
import modifierContact from "./modifier-contact.js";
import noterEchange from "./noter-echange.js";
import rattacher from "./rattacher-entretien.js";

type S = ReturnType<typeof saisieDb>;
type R = ReturnType<typeof reseauDb>;
const CARD = ["status", "current_step", "next_action", "next_action_date", "next_due_at", "applied_at", "last_contact_at"];
const card = (w: S, id = MLP.app) => {
  const a = w.db.application.find((x) => x.id === id) as Record<string, unknown>;
  return Object.fromEntries(CARD.map((k) => [k, a[k] ?? null]));
};
const jeton = (out: { annulation: { jeton: string } | null }) => {
  assert.ok(out.annulation, "l'écriture rend un jeton");
  return out.annulation.jeton;
};
const undoS = (w: S, j: string) => annuler.run(saisieCtx(w, { confirmer: YES }), { jeton: j });
const undoR = (w: R, j: string) => annuler.run(reseauCtx(w, { confirmer: YES }), { jeton: j });

const ECH_TEST = "c8200000-0000-4000-8000-000000000001";

/** Une invitation à un test (avant le 12/01) et son échéance, comme le Courrier les écrit. */
function invited(w: S): void {
  w.db.echeance.push({
    id: ECH_TEST,
    application_id: MLP.app,
    kind: "test",
    title: "Test en ligne",
    company: "Millennium Management",
    timing: "before",
    precision: "day",
    due_day: "2026-01-12",
    done_at: null,
    source: "email",
    source_key: `email:${ECH_TEST}`,
    created_at: "2026-01-05T08:00:00Z",
  });
}

describe("annuler — Entretiens", () => {
  it("ajouter_entretien d'un test passé, rattaché : l'annuler retire l'entretien, l'étape, remet la carte et rouvre l'échéance", async () => {
    const w = saisieDb();
    invited(w);
    const before = { card: card(w), ech: JSON.stringify(w.db.echeance), events: w.db.application_event.length, ivs: w.db.interview.length };
    const out = await ajouterEntretien.run(saisieCtx(w, { confirmer: YES }), {
      entreprise: "Millennium Management",
      type: "online_test",
      date: "2026-01-08",
      intitule: "CodeSignal General Coding Assessment",
      candidature_id: MLP.app,
    });
    assert.equal(out.statut, "ajoute");
    assert.equal(out.test_clos?.echeances_closes, 1);
    assert.notDeepEqual(card(w), before.card);

    const u = await undoS(w, jeton(out));
    assert.equal(u.statut, "annulee", JSON.stringify(u));
    assert.equal(w.db.interview.length, before.ivs, "l'entretien est retiré");
    assert.equal(w.db.application_event.length, before.events, "ses étapes aussi");
    assert.deepEqual(card(w), before.card, "la carte est remise");
    assert.equal(JSON.stringify(w.db.echeance), before.ech, "l'échéance du test est rouverte");
  });

  it("un entretien auquel des exercices ont été ajoutés depuis : jamais emporté", async () => {
    const w = saisieDb();
    const out = await ajouterEntretien.run(saisieCtx(w, { confirmer: YES }), {
      entreprise: "Susquehanna",
      type: "technical",
      date: "2026-01-09",
      sans_candidature: true,
    });
    const id = out.entretien?.id as string;
    await ajouterExercices.run(saisieCtx(w, { confirmer: YES }), { entretien_id: id, exercices: [{ titre: "Two Sum" }] });
    const u = await undoS(w, jeton(out));
    assert.equal(u.statut, "rien_a_faire", JSON.stringify(u));
    assert.equal(u.unites[0]?.issue, "a_bouge");
    assert.ok(
      w.db.interview.some((i) => i.id === id),
      "l'entretien reste",
    );
  });

  it("rattacher puis annuler : le lien, l'étape et la carte reviennent ; détacher puis annuler : le lien revient", async () => {
    const w = saisieDb();
    const before = { card: card(w), events: w.db.application_event.length };
    const linked = await rattacher.run(saisieCtx(w, { confirmer: YES }), { entretien_id: IV.past, candidature_id: MLP.app });
    assert.equal(linked.statut, "rattache");
    const u = await undoS(w, jeton(linked));
    assert.equal(u.statut, "annulee", JSON.stringify(u));
    const iv = () => w.db.interview.find((i) => i.id === IV.past) as Record<string, unknown>;
    assert.equal(iv().application_id, null);
    assert.equal(w.db.application_event.length, before.events);
    assert.deepEqual(card(w), before.card);

    await rattacher.run(saisieCtx(w, { confirmer: YES }), { entretien_id: IV.past, candidature_id: MLP.app });
    const off = await detacher.run(saisieCtx(w, { confirmer: YES }), { entretien_id: IV.past });
    assert.equal(iv().application_id, null);
    assert.equal((await undoS(w, jeton(off))).statut, "annulee");
    assert.equal(iv().application_id, MLP.app);
  });

  it("mettre_a_jour_entretien puis annuler : résultat et notes d'avant ; retouché depuis → refusé", async () => {
    const w = saisieDb();
    const iv = () => w.db.interview.find((i) => i.id === IV.past) as Record<string, unknown>;
    const before = { outcome: iv().outcome, notes: iv().notes };
    const out = await majEntretien.run(saisieCtx(w, { confirmer: YES }), {
      entretien_id: IV.past,
      resultat: "passed",
      ajouter_aux_notes: "Bonne impression.",
    });
    assert.equal(iv().outcome, "passed");
    const u0 = await undoS(w, jeton(out));
    assert.equal(u0.statut, "annulee", JSON.stringify(u0));
    assert.deepEqual({ outcome: iv().outcome, notes: iv().notes }, before);

    const again = await majEntretien.run(saisieCtx(w, { confirmer: YES }), { entretien_id: IV.past, resultat: "rejected" });
    Object.assign(iv(), { takeaways: "écrit dans l'app", updated_at: "2026-01-10T13:00:00Z" });
    const u = await undoS(w, jeton(again));
    assert.equal(u.unites[0]?.issue, "a_bouge");
    assert.equal(iv().outcome, "rejected", "rien n'est écrasé");
  });

  it("ajouter_exercices : chaque exercice s'annule à part ; celui qui a reçu une réponse reste", async () => {
    const w = saisieDb();
    const n0 = w.db.interview_exercise.length;
    const out = await ajouterExercices.run(saisieCtx(w, { confirmer: YES }), {
      entretien_id: IV.past,
      exercices: [{ titre: "Sliding window" }, { titre: "LRU cache" }],
    });
    const [first, second] = out.ajoutes;
    assert.ok(first && second);
    const rep = await ajouterReponse.run(saisieCtx(w, { confirmer: YES }), { exercice_id: first.id, code: "def f(): pass" });
    const u = await undoS(w, jeton(out));
    assert.equal(u.statut, "partielle", JSON.stringify(u));
    assert.deepEqual(
      u.unites.map((x) => x.issue),
      ["a_bouge", "annulee"],
    );
    assert.ok(w.db.interview_exercise.some((e) => e.id === first.id));
    assert.ok(!w.db.interview_exercise.some((e) => e.id === second.id));
    assert.equal(w.db.interview_exercise.length, n0 + 1);

    const answers = () => (w.db.interview_answer ?? []).filter((a) => a.exercise_id === first.id);
    assert.equal(answers().length, 1);
    assert.equal((await undoS(w, jeton(rep))).statut, "annulee");
    assert.equal(answers().length, 0, "la réponse est retirée (son code n'a jamais été journalisé)");
    assert.ok(!JSON.stringify(w.db.mcp_undo).includes("def f()"));
  });

  it("ajouter_capture puis annuler : la ligne ET l'image partent", async () => {
    const w = saisieDb();
    const objects = new Map<string, Uint8Array>();
    (w.client as unknown as { storage: unknown }).storage = {
      from: () => ({
        upload: async (path: string, bytes: Uint8Array) => {
          objects.set(path, bytes);
          return { data: { path }, error: null };
        },
        remove: async (paths: string[]) => {
          for (const p of paths) objects.delete(p);
          return { data: [], error: null };
        },
      }),
    };
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from("IHDR-banc")]);
    const n0 = (w.db.interview_file ?? []).length;
    const out = await ajouterCapture.run(saisieCtx(w, { confirmer: YES }), {
      entretien_id: CAP.interviewNova,
      image_base64: png.toString("base64"),
    });
    assert.equal(out.statut, "ajoutee");
    assert.equal(objects.size, 1);
    assert.equal((await undoS(w, jeton(out))).statut, "annulee");
    assert.equal(objects.size, 0);
    assert.equal((w.db.interview_file ?? []).length, n0);
  });
});

describe("annuler — Réseau", () => {
  it("ajouter_contact (nouvelle fiche, organisation créée) puis annuler : fiche, liens, organisation et trace partent", async () => {
    const w = reseauDb();
    const n = { people: people(w).length, links: links(w).length, orgs: orgs(w).length, inter: interactions(w).length };
    const out = await ajouterContact.run(reseauCtx(w, { confirmer: confirm() }), {
      note: "Paul Durand, rencontré au forum aujourd'hui, bosse chez Citadel.",
      prenom: "Paul",
      nom: "Durand",
      echange: true,
      organisations: [{ nom: "Citadel", lien: "current", citation: "bosse chez Citadel" }],
    });
    assert.equal(out.statut, "ajoute");
    assert.equal(orgs(w).length, n.orgs + 1);
    const u = await undoR(w, jeton(out));
    assert.equal(u.statut, "annulee", JSON.stringify(u));
    assert.deepEqual({ people: people(w).length, links: links(w).length, orgs: orgs(w).length, inter: interactions(w).length }, n);
  });

  it("une fiche à laquelle un échange a été ajouté depuis : jamais emportée", async () => {
    const w = reseauDb();
    const out = await ajouterContact.run(reseauCtx(w, { confirmer: confirm() }), {
      note: "Paul Durand bosse chez Optiver.",
      prenom: "Paul",
      nom: "Durand",
      organisations: [{ nom: "Optiver", lien: "current", citation: "bosse chez Optiver" }],
    });
    const id = out.contact?.id as string;
    await noterEchange.run(reseauCtx(w, { confirmer: confirm() }), { contact_id: id, type: "call", date: "2026-01-10", contenu: "Appel" });
    const u = await undoR(w, jeton(out));
    assert.equal(u.unites[0]?.issue, "a_bouge", JSON.stringify(u));
    assert.ok(people(w).some((p) => p.id === id));
  });

  it("lier_contact, modifier_contact, noter_echange : chacun s'annule, la fiche revient à l'identique", async () => {
    const w = reseauDb();
    const snap = () => JSON.stringify({ p: people(w), l: links(w), i: interactions(w) }, (k, v) => (k === "updated_at" ? undefined : v));
    const before = snap();
    const lie = await lierContact.run(reseauCtx(w, { confirmer: confirm() }), {
      contact_id: P.sam,
      note: "Sam bosse chez Nova Trading",
      organisation: "Nova Trading BV",
      lien: "current",
      citation: "bosse chez Nova Trading",
    });
    assert.equal(lie.statut, "lie");
    const mod = await modifierContact.run(reseauCtx(w, { confirmer: confirm() }), {
      contact_id: P.tom,
      note: "Tom vit à Genève",
      ville: "Genève",
    });
    assert.equal(mod.statut, "modifie");
    const ech = await noterEchange.run(reseauCtx(w, { confirmer: confirm() }), {
      contact_id: P.tom,
      type: "message",
      date: "2026-01-09",
      contenu: "Referral demandé",
    });
    assert.equal(ech.statut, "note");
    assert.notEqual(snap(), before);
    for (const out of [ech, mod, lie]) {
      const u = await undoR(w, jeton(out));
      assert.equal(u.statut, "annulee", JSON.stringify(u));
    }
    assert.equal(snap(), before);
    assert.ok(orgs(w).some((o) => o.id === O.nova));
  });

  it("noter_echange puis la fiche retouchée ailleurs : l'annulation refuse, rien n'est défait", async () => {
    const w = reseauDb();
    const ech = await noterEchange.run(reseauCtx(w, { confirmer: confirm() }), {
      contact_id: P.tom,
      type: "message",
      date: "2026-01-09",
      contenu: "Referral demandé",
    });
    const tom = people(w).find((p) => p.id === P.tom) as Record<string, unknown>;
    Object.assign(tom, { last_contact_at: "2026-01-10", updated_at: "2026-01-10T15:00:00Z" });
    const u = await undoR(w, jeton(ech));
    assert.equal(u.unites[0]?.issue, "a_bouge");
    assert.equal(interactions(w).length, 1, "la trace reste");
    assert.equal(tom.last_contact_at, "2026-01-10");
  });
});
