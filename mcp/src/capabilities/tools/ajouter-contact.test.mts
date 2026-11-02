import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fixedClock } from "../../core/clock.js";
import { KairoError } from "../../core/errors.js";
import { InputRequiredSignal } from "../../core/interaction.js";
import { envelope, modernMeta, testAuth, testEngine } from "../../testing/context.js";
import {
  choose,
  confirm,
  DECLINE,
  interactions,
  leakedReseau,
  links,
  O,
  orgs,
  P,
  people,
  RESEAU_SENTINELS,
  RESEAU_TODAY,
  reseauCtx,
  reseauDb,
} from "../../testing/reseau-db.js";
import ajouter from "./ajouter-contact.js";

type W = ReturnType<typeof reseauDb>;
type Args = Parameters<typeof ajouter.run>[1];
const run = (w: W, args: Args, answers: Record<string, unknown> = {}) => ajouter.run(reseauCtx(w, answers), args);
/** La question posée (ou l'échec si l'outil a écrit sans demander). */
async function question(
  w: W,
  args: Args,
  answers: Record<string, unknown> = {},
): Promise<{ key: string; message: string; schema: string }> {
  try {
    await run(w, args, answers);
  } catch (e) {
    if (e instanceof InputRequiredSignal) {
      const s = JSON.parse(JSON.stringify(e)) as { key: string; request: { params: { message: string; requestedSchema: unknown } } };
      return { key: s.key, message: s.request.params.message, schema: JSON.stringify(s.request.params.requestedSchema) };
    }
    throw e;
  }
  throw new Error("aucune question posée");
}

const PAUL_EMAIL = "paul.durand@example.org";
const PAUL_PHONE = "+33 6 12 34 56 78";
const PAUL: Args = {
  note: `Paul Durand, rencontré au forum EPFL aujourd'hui, bosse chez Optiver comme trader à Amsterdam. ${PAUL_EMAIL}, ${PAUL_PHONE}, linkedin.com/in/paul-durand`,
  prenom: "Paul",
  nom: "Durand",
  poste: "Trader",
  ville: "Amsterdam",
  rencontre: "forum EPFL",
  echange: true,
  email: PAUL_EMAIL,
  telephone: PAUL_PHONE,
  linkedin: "https://www.linkedin.com/in/paul-durand",
  organisations: [{ nom: "Optiver", lien: "current", citation: "bosse chez Optiver" }],
};
const PAUL_SECRETS = [PAUL_EMAIL, "612345678", "paul-durand"];

describe("outil ajouter_contact", () => {
  it("question d'abord (rien d'écrit) ; puis la fiche, le lien prouvé et la trace datée, comme la Capture", async () => {
    const w = reseauDb();
    const n0 = people(w).length;
    const q = await question(w, PAUL);
    assert.equal(q.key, "confirmer");
    assert.match(q.message, /Ajouter « Paul Durand »/);
    assert.match(q.message, /Optiver : y travaille — d'après « bosse chez Optiver »/);
    assert.match(q.message, /indicatif \+33/);
    assert.deepEqual(leakedReseau(q, PAUL_SECRETS), [], "aucune coordonnée dans la question");
    assert.equal(people(w).length, n0, "rien avant la confirmation");

    const out = await run(w, PAUL, { confirmer: confirm() });
    assert.equal(out.statut, "ajoute");
    const p = people(w).find((x) => x.id === out.contact?.id) as Record<string, unknown>;
    assert.equal(p.slug, "paul-durand");
    assert.equal(p.title, "Trader");
    assert.equal(p.location, "Amsterdam");
    assert.equal(p.met_context, "forum EPFL");
    assert.equal(p.met_on, RESEAU_TODAY);
    assert.equal(p.last_contact_at, RESEAU_TODAY);
    assert.equal(p.email, PAUL_EMAIL);
    assert.equal(p.phone, "+33612345678", "E.164, comme l'app");
    assert.equal(p.linkedin_url, "https://www.linkedin.com/in/paul-durand");
    assert.equal(p.owner_id, "00000000-0000-4000-8000-0000000000aa");
    const l = links(w).find((x) => x.person_id === p.id) as Record<string, unknown>;
    assert.equal(l.org_id, O.optiver, "organisation existante réutilisée");
    assert.equal(l.relation_kind, "current");
    assert.equal(l.evidence, "bosse chez Optiver");
    assert.equal(l.source_kind, "note_capture", "la preuve : la citation");
    assert.equal(l.is_primary, true);
    const i = interactions(w).find((x) => x.person_id === p.id) as Record<string, unknown>;
    assert.equal(i.kind, "rencontre");
    assert.equal(i.title, "Première rencontre");
    assert.deepEqual(out.contact?.organisations, [{ nom: "Optiver", lien: "y travaille", role: null, principale: true }]);
    assert.deepEqual(leakedReseau(out, PAUL_SECRETS), [], "aucune coordonnée en sortie");
    assert.deepEqual(leakedReseau(ajouter.render(out), PAUL_SECRETS), [], "ni dans le texte rendu");
  });

  it("refus (decline, ou case décochée) : rien n'est écrit", async () => {
    for (const answer of [DECLINE, { action: "accept", content: { confirmer: false } }, { action: "cancel" }]) {
      const w = reseauDb();
      const before = JSON.stringify(w.db);
      const out = await run(w, PAUL, { confirmer: answer });
      assert.equal(out.statut, "refusee");
      assert.equal(out.contact, null);
      assert.equal(JSON.stringify(w.db), before, "base intacte");
    }
  });

  it("un lien que la note ne prouve pas s'enregistre « à préciser » (jamais deviné)", async () => {
    const w = reseauDb();
    const out = await run(
      w,
      {
        note: "Inès Roy, croisée à un afterwork, chez Jane Street et passée par l'EPFL",
        prenom: "Inès",
        nom: "Roy",
        organisations: [
          { nom: "Jane Street", lien: "current" }, // pas de citation
          { nom: "EPFL", type: "école", lien: "past", citation: "diplômée de l'EPFL" }, // citation absente de la note
        ],
      },
      { confirmer: confirm() },
    );
    const mine = links(w).filter((x) => x.person_id === out.contact?.id);
    assert.equal(mine.length, 2);
    for (const l of mine) {
      assert.equal(l.relation_kind, null, "à préciser");
      assert.equal(l.evidence, null);
      assert.equal(l.source_kind, "saisie");
      assert.equal(l.is_primary, false, "un lien à préciser n'est jamais le poste principal");
    }
    assert.ok(out.ecartes.some((e) => /EPFL : ta citation n'est pas dans tes mots/.test(e)));
    assert.ok(out.contact?.organisations.every((o) => o.lien === "lien à préciser"));
    assert.ok(
      orgs(w).some((o) => o.name === "EPFL" && o.kind === "école"),
      "organisation créée, avec son type",
    );
  });

  it("rien qui ne soit dans les mots de la personne : poste, e-mail, ville, organisation inventés sont écartés", async () => {
    const w = reseauDb();
    const out = await run(
      w,
      {
        note: "Nora, rencontrée au salon, sympa",
        prenom: "Nora",
        poste: "Quant Researcher",
        email: "nora@example.org",
        ville: "Paris",
        organisations: [{ nom: "Citadel", lien: "current", citation: "chez Citadel" }],
      },
      { confirmer: confirm() },
    );
    const p = people(w).find((x) => x.id === out.contact?.id) as Record<string, unknown>;
    assert.equal(p.title, null);
    assert.equal(p.email, null);
    assert.equal(p.location, null);
    assert.equal(links(w).filter((x) => x.person_id === p.id).length, 0);
    assert.equal(out.ecartes.length, 4);
  });

  it("doublon strict (même e-mail) : aucune seconde fiche, la sienne est complétée là où elle est vide", async () => {
    const w = reseauDb();
    const n0 = people(w).length;
    const args: Args = {
      note: `Alice Martin (${RESEAU_SENTINELS.email}) est à Zurich maintenant, data scientist`,
      prenom: "Alice",
      nom: "Martin",
      email: RESEAU_SENTINELS.email,
      ville: "Zurich",
      poste: "Data Scientist",
    };
    const q = await question(w, args);
    assert.match(q.message, /déjà dans ton Réseau \(même e-mail\) : compléter sa fiche/);
    assert.deepEqual(leakedReseau(q, []), [], "aucune coordonnée ni résumé de la fiche dans la question");
    const out = await run(w, args, { confirmer: confirm() });
    assert.equal(out.statut, "complete");
    assert.equal(out.doublon?.raison, "même e-mail");
    assert.equal(people(w).length, n0, "aucune seconde fiche");
    const alice = people(w).find((x) => x.id === P.alice) as Record<string, unknown>;
    assert.equal(alice.location, "Zurich", "champ vide complété");
    assert.equal(alice.title, "Quant Researcher", "poste existant jamais remplacé (pas de nouveau poste)");
    assert.equal(alice.summary, RESEAU_SENTINELS.summary, "résumé existant gardé");
    assert.equal(
      interactions(w)
        .filter((i) => i.person_id === P.alice)
        .at(-1)?.title,
      "Capture · info",
    );
    assert.deepEqual(leakedReseau(out), []);
  });

  it("doublon strict (même nom ET même organisation) : la bonne Alice, pas son homonyme", async () => {
    const w = reseauDb();
    const out = await run(
      w,
      {
        note: "Alice Martin bosse chez Optiver, rencontrée hier",
        prenom: "Alice",
        nom: "Martin",
        organisations: [{ nom: "Optiver", lien: "current", citation: "bosse chez Optiver" }],
      },
      { confirmer: confirm() },
    );
    assert.equal(out.statut, "complete");
    assert.equal(out.contact?.id, P.alice);
    assert.equal(out.doublon?.raison, "même nom et même organisation");
    assert.equal(links(w).filter((l) => l.person_id === P.alice).length, 1, "même lien, même type : rien de plus");
  });

  it("même nom seulement : la personne choisit (jamais Kairo) ; « nouvelle fiche » ou « compléter »", async () => {
    const args: Args = { note: "Alice Martin, rencontrée au ski", prenom: "Alice", nom: "Martin", rencontre: "au ski" };
    const w0 = reseauDb();
    const q = await question(w0, args);
    assert.equal(q.key, "fiche");
    assert.match(q.message, /Est-ce la même personne \? Kairo ne choisit jamais à ta place/);
    assert.match(q.schema, /Quant Researcher · Optiver/);
    assert.match(q.schema, /Étudiante/);
    assert.match(q.schema, /créer une nouvelle fiche/);
    assert.deepEqual(leakedReseau(q), []);

    const w1 = reseauDb();
    const n0 = people(w1).length;
    const created = await run(w1, args, { fiche: choose("Une autre personne : créer une nouvelle fiche"), confirmer: confirm() });
    assert.equal(created.statut, "ajoute");
    assert.equal(people(w1).length, n0 + 1);
    assert.equal(people(w1).at(-1)?.slug, "alice-martin-3", "slug unique, comme l'app");

    const w2 = reseauDb();
    const done = await run(w2, args, { fiche: choose("C'est Alice Martin (Étudiante) : compléter sa fiche"), confirmer: confirm() });
    assert.equal(done.statut, "complete");
    assert.equal(done.contact?.id, P.alice2);
    assert.equal(done.doublon?.raison, "même nom");
    assert.equal(people(w2).find((x) => x.id === P.alice2)?.met_context, "au ski");

    const w3 = reseauDb();
    const before = JSON.stringify(w3.db);
    assert.equal((await run(w3, args, { fiche: DECLINE })).statut, "refusee");
    assert.equal(JSON.stringify(w3.db), before);
  });

  it("organisation désignée par un alias explicite (« QRT ») : la fiche de l'organisation, pas une nouvelle", async () => {
    const w = reseauDb();
    const n0 = orgs(w).length;
    const out = await run(
      w,
      {
        note: "Yann Leroy bosse chez QRT à Londres",
        prenom: "Yann",
        nom: "Leroy",
        organisations: [{ nom: "QRT", lien: "current", citation: "bosse chez QRT" }],
      },
      { confirmer: confirm() },
    );
    assert.equal(orgs(w).length, n0, "aucune organisation créée");
    assert.equal(links(w).find((l) => l.person_id === out.contact?.id)?.org_id, O.qrt);
    assert.equal(out.contact?.organisations[0]?.nom, "Qube Research & Technologies");
  });

  it("nouveau poste annoncé sur une fiche existante : l'ancien poste est PROPOSÉ terminé, case décochée = il reste", async () => {
    const args: Args = {
      note: "Tom Keller vient de rejoindre Optiver",
      prenom: "Tom",
      nom: "Keller",
      organisations: [{ nom: "Optiver", lien: "current", citation: "vient de rejoindre Optiver", nouveau_poste: true }],
    };
    const w = reseauDb();
    const q = await question(w, args, { fiche: choose("C'est Tom Keller (Trader · Acme Corp) : compléter sa fiche") });
    assert.match(q.schema, /terminer_1/);
    assert.match(q.schema, /Terminer son poste chez Acme Corp/);
    const kept = await run(w, args, { fiche: choose("C'est Tom Keller (Trader · Acme Corp) : compléter sa fiche"), confirmer: confirm() });
    assert.equal(kept.statut, "complete");
    assert.equal(links(w).find((l) => l.person_id === P.tom && l.org_id === O.acme)?.relation_kind, "current", "jamais terminé sans elle");

    const w2 = reseauDb();
    await run(w2, args, {
      fiche: choose("C'est Tom Keller (Trader · Acme Corp) : compléter sa fiche"),
      confirmer: confirm({ terminer_1: true }),
    });
    const acme = links(w2).find((l) => l.person_id === P.tom && l.org_id === O.acme) as Record<string, unknown>;
    assert.equal(acme.relation_kind, "past");
    assert.equal(acme.end_date, RESEAU_TODAY);
    assert.equal(acme.is_primary, false);
    assert.equal(
      links(w2).find((l) => l.person_id === P.tom && l.org_id === O.optiver)?.is_primary,
      true,
      "le nouveau poste devient principal",
    );
  });

  it("« Pour toi » déjà dit (« connu·e de nom ») : jamais contredit", async () => {
    const w = reseauDb();
    const out = await run(
      w,
      { note: "Léa Dubois, c'est une amie proche en fait", prenom: "Léa", nom: "Dubois", pour_toi: "ami" },
      { fiche: choose("C'est Léa Dubois : compléter sa fiche"), confirmer: confirm() },
    );
    assert.equal(out.statut, "complete");
    const lea = people(w).find((x) => x.id === P.lea) as Record<string, unknown>;
    assert.equal(lea.tie_kind, "de_nom");
    assert.equal(lea.tie_label, "amie d'une amie");
    assert.ok(out.ecartes.some((e) => /connu·e de nom.*ne le change pas/.test(e)));
  });

  it("profil LinkedIn absent des mots de la personne : écarté (jamais ouvert, jamais lu)", async () => {
    const w = reseauDb();
    const out = await run(
      w,
      { note: "Hugo Blanc, rencontré au meetup", prenom: "Hugo", nom: "Blanc", linkedin: "https://www.linkedin.com/in/hugo-blanc-42" },
      { confirmer: confirm() },
    );
    assert.equal(people(w).find((x) => x.id === out.contact?.id)?.linkedin_url, undefined);
    assert.ok(out.ecartes.some((e) => /LinkedIn/.test(e)));
  });

  it("tout ou rien : une écriture refusée défait la fiche et ses liens", async () => {
    const w = reseauDb({ failInteraction: true });
    const n0 = people(w).length;
    const l0 = links(w).length;
    await assert.rejects(run(w, PAUL, { confirmer: confirm() }), (e) => e instanceof KairoError);
    assert.equal(people(w).length, n0);
    assert.equal(links(w).length, l0);
  });

  it("paywall vérifié AVANT la question ; Réseau illisible dit tel quel", async () => {
    const w = reseauDb({ access: false });
    await assert.rejects(run(w, PAUL), (e) => e instanceof KairoError && e.code === "abonnement_requis");
    await assert.rejects(run(reseauDb({ withoutReseau: true }), PAUL), (e) => e instanceof KairoError && e.code === "indisponible");
  });

  it("par le moteur (MRTR 2026-07-28) : question, puis écriture ; requestState à usage unique", async () => {
    const engine = await testEngine({ clock: fixedClock(RESEAU_TODAY) });
    const w = reseauDb();
    const auth = testAuth(w.client);
    const params = { name: "ajouter_contact", arguments: PAUL, _meta: modernMeta({ elicitation: { form: {} } }) };
    const first = await engine.handle(envelope("tools/call", params, { auth }));
    assert.equal(first.resultType, "input_required");
    const n0 = people(w).length;
    const retry = { ...params, requestState: first.requestState, inputResponses: { confirmer: confirm() } };
    const second = await engine.handle(envelope("tools/call", retry, { auth }));
    assert.equal(second.resultType, "complete");
    assert.equal((second.structuredContent as Record<string, unknown>).statut, "ajoute");
    assert.equal(people(w).length, n0 + 1);
    assert.deepEqual(leakedReseau(second, PAUL_SECRETS), [], "ni dans structuredContent, ni dans le texte");
    await assert.rejects(engine.handle(envelope("tools/call", retry, { auth })), (e: { code: number }) => e.code === -32602);
  });

  it("entrée : une note vide ou un champ vide est refusé par le schéma", () => {
    assert.equal(ajouter.input.safeParse({ note: "   " }).success, false);
    assert.equal(ajouter.input.safeParse({ note: "x", poste: "  " }).success, false);
    assert.equal(ajouter.input.safeParse({ note: "x", telephone_pays: "France" }).success, false);
  });

  it("annotations : ajout seulement, jamais destructif", () => {
    assert.deepEqual(ajouter.annotations, { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false });
  });
});
