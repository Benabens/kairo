import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { KairoError } from "../../core/errors.js";
import { InputRequiredSignal } from "../../core/interaction.js";
import { TEST_USER, testCtx } from "../../testing/context.js";
import { CVF, type CvDb, cvDb, HEADER_SECRET } from "../../testing/cv-db.js";
import { NO, YES } from "../../testing/write-db.js";
import ajouter from "./ajouter-a-la-ligne.js";
import annulerEcriture from "./annuler.js";
import annuler from "./annuler-corrections-cv.js";
import appliquer from "./appliquer-corrections-cv.js";
import decider from "./decider-jury.js";
import demande from "./demande-jury.js";
import fiche from "./fiche-ligne.js";
import lancer from "./lancer-jury.js";
import monCv from "./mon-cv.js";
import pdf from "./pdf-cv-adapte.js";
import resultat from "./resultat-jury.js";

const ctx = (w: CvDb, answers: Record<string, unknown> = {}, via: "stdio-session" | "http-bearer" = "stdio-session") => {
  const c = testCtx({ db: w.client, answers });
  return { ...c, user: { ...c.user, via } };
};
const rejectsWith = (code: string, re?: RegExp) => (e: unknown) =>
  e instanceof KairoError && e.code === code && (!re || re.test(e.message));
const asksFirst = (e: unknown) => e instanceof InputRequiredSignal;
const review = (w: CvDb) => w.db.cv_adaptation.find((a) => a.scope === "base")!;
const offerAdaptation = (w: CvDb) => w.db.cv_adaptation.find((a) => a.opportunity_id === CVF.offer)!;

describe("Mon CV depuis Claude : les lignes et leur fiche", () => {
  it("mon_cv liste les lignes dans l'ordre du CV, numérotées, avec l'état de leur fiche", async () => {
    const out = await monCv.run(ctx(cvDb()), {});
    assert.deepEqual(
      out.lignes.map((l) => [l.numero, l.type, l.texte.slice(0, 12)]),
      [
        [1, "Expérience", "NanoSynex — "],
        [2, "Puce", "Built the ac"],
        [3, "Projet", "Sneaker Resa"],
        [4, "Puce", "Bot that bou"],
        [5, "Compétences", "Languages: P"],
      ],
    );
    const b1 = out.lignes[1];
    assert.equal(b1.id, CVF.b1);
    assert.deepEqual(b1.fiche, { elements: 3, a_confirmer: 1, messages: 2 });
    assert.match(monCv.render(out), /2\. \[Puce\] Built the acquisition pipeline in Python/);
  });

  it("fiche_ligne rend la fiche par rubrique, ce qui est à confirmer et pourquoi, et la discussion", async () => {
    const out = await fiche.run(ctx(cvDb()), { numero: 2 });
    assert.equal(out.ligne.id, CVF.b1);
    const did = out.fiche.find((r) => r.rubrique === "Ce que j'ai fait");
    assert.equal(did?.elements[0].texte, "J'ai écrit seul le pipeline qui lit les CSV des capteurs.");
    assert.deepEqual(did?.elements[0].sources, ["Toi, dans la discussion"]);
    const results = out.fiche.find((r) => r.rubrique === "Résultats");
    assert.equal(results?.elements[0].a_confirmer, "Aucune source ne donne « 3 »");
    assert.equal(out.discussion.at(-1)?.auteur, "Toi, à la voix");
    assert.equal(out.sources_anciennes[0]?.libelle, "Tes notes (ancienne fiche)");
    assert.equal(out.etat, "pret");
    const text = fiche.render(out);
    assert.match(text, /Stack[\s\S]*FastAPI/);
    assert.match(text, /à confirmer/);
    await assert.rejects(fiche.run(ctx(cvDb()), { numero: 9 }), rejectsWith("introuvable", /5 lignes/));
    await assert.rejects(fiche.run(ctx(cvDb()), {}), rejectsWith("entree_invalide"));
  });

  it("ajouter_a_la_ligne demande la confirmation, puis le Matériau arrive comme source et la fiche se met à jour", async () => {
    const w = cvDb();
    const args = {
      ligne_id: CVF.b1,
      nature: "depot" as const,
      titre: "Dépôt nanosynex",
      contenu: "Pipeline Python, 14 modules, tests pytest.",
    };
    await assert.rejects(ajouter.run(ctx(w), args), asksFirst);
    assert.equal(w.db.cv_line_message.filter((m) => m.author === "claude").length, 0);
    const out = await ajouter.run(ctx(w, { confirmer: YES }), args);
    assert.equal(out.statut, "ajoute");
    const added = w.db.cv_line_message.find((m) => m.author === "claude");
    assert.deepEqual([added?.kind, added?.title, added?.via], ["repo", "Dépôt nanosynex", "mcp"]);
    assert.equal(w.db.cv_line_chat.find((c) => c.line_id === CVF.b1)?.status, "queued");
    assert.match(out.message, /fiche/);
  });

  it("ajouter_a_la_ligne : refus = rien ; sans abonnement = refusé ; ligne d'un autre = introuvable", async () => {
    const w = cvDb();
    const args = { numero: 2, nature: "texte" as const, contenu: "Une note." };
    assert.equal((await ajouter.run(ctx(w, { confirmer: NO }), args)).statut, "refusee");
    assert.equal(w.db.cv_line_message.length, 2);
    await assert.rejects(ajouter.run(ctx(cvDb({ access: false }), { confirmer: YES }), args), rejectsWith("acces_inactif"));
    await assert.rejects(
      ajouter.run(ctx(w, { confirmer: YES }), { ligne_id: "c7000000-0000-4000-8000-0000000000ff", nature: "texte", contenu: "x" }),
      rejectsWith("introuvable"),
    );
  });
});

describe("Le jury depuis Claude", () => {
  it("resultat_jury rend les verdicts, les objections sous chaque juge et l'ordre de bataille", async () => {
    const out = await resultat.run(ctx(cvDb()), {});
    assert.equal(out.statut, "pret");
    assert.equal(out.perimetre, "Tes cibles : Stage SWE ou quant · C++ · Jane Street");
    assert.deepEqual(
      out.juges.map((j) => [j.juge, j.verdict]),
      [
        ["Filtre ATS", "Passe, mais de justesse sur les mots-clés."],
        ["Recruteur, 10 secondes", "Rejet possible, pour une seule ligne."],
        ["Manager technique", "Intéressé, mais il va appuyer sur deux points."],
      ],
    );
    const recruiter = out.juges[1].objections[0];
    assert.deepEqual(
      [recruiter.id, recruiter.gravite, recruiter.ligne, recruiter.etat],
      ["o1", "bloquant", "Sneaker Resale Venture", "a_decider"],
    );
    assert.match(recruiter.correction, /Retirer la ligne/);
    // Le manager : une objection sans correction possible, une à décider (en conflit avec celle de l'ATS).
    assert.deepEqual(
      out.juges[2].objections.map((o) => [o.id, o.etat]),
      [
        ["o2", "a_decider"],
        ["o3", "sans_correction"],
      ],
    );
    assert.equal(out.juges[0].objections[0].etat, "a_confirmer");
    assert.deepEqual(
      out.ordre_de_bataille.map((b) => [b.rang, b.objection, b.portee]),
      [
        [1, "o1", "Tes cibles"],
        [2, "o2", "Toutes tes candidatures"],
      ],
    );
    const text = resultat.render(out);
    assert.match(text, /🔴 Bloquant/);
    assert.match(text, /Ordre de bataille/);
    assert.ok(!text.includes(HEADER_SECRET) && !JSON.stringify(out).includes(HEADER_SECRET), "l'en-tête du PDF ne sort jamais");
  });

  it("resultat_jury : une objection de deux juges apparaît sous chacun, avec SA gravité et SA raison", async () => {
    const w = cvDb();
    const o1 = (review(w).objections as Record<string, unknown>[])[0];
    o1.judges = ["ats", "recruiter"];
    o1.reasons = [
      { judge: "ats", reason: "Hors sujet pour une banque.", severity: "minor" },
      { judge: "recruiter", reason: "Ça se lit comme du scalping par bot.", severity: "blocking" },
    ];
    const out = await resultat.run(ctx(w), {});
    const ats = out.juges[0].objections.find((o) => o.id === "o1");
    const recruiter = out.juges[1].objections.find((o) => o.id === "o1");
    assert.deepEqual([ats?.gravite, ats?.pourquoi, ats?.aussi], ["mineur", ["Hors sujet pour une banque."], ["Recruteur, 10 secondes"]]);
    assert.deepEqual(
      [recruiter?.gravite, recruiter?.pourquoi, recruiter?.aussi],
      ["bloquant", ["Ça se lit comme du scalping par bot."], ["Filtre ATS"]],
    );
    assert.match(resultat.render(out), /o1 · 🟡 .*\(aussi : Recruteur, 10 secondes\)/);
  });

  it("une note scolaire ou une coordonnée ne sort jamais d'un outil, et ne se recopie pas", async () => {
    const w = cvDb();
    (w.db.cv_line as Record<string, unknown>[])[4].text = "Coursework: Algorithms (5.5/6) · tresor@echecs.example";
    (review(w).base as Record<string, unknown>[])[4].text = "Coursework: Algorithms (5.5/6) · tresor@echecs.example";
    const lines = await monCv.run(ctx(w), {});
    assert.equal(lines.lignes[4].texte, "Coursework: Algorithms ([note retirée]) · [coordonnée retirée]");
    const jury = JSON.stringify(await resultat.run(ctx(w), {}));
    assert.ok(!jury.includes("5.5/6") && !jury.includes("tresor@"), "ni note ni coordonnée dans le résultat du jury");
    await assert.rejects(
      decider.run(ctx(w, { confirmer: YES }), {
        decisions: [{ objection: "o2", choix: "modifier", texte: "Algorithms ([note retirée])" }],
      }),
      rejectsWith("entree_invalide", /masquée/),
    );
  });

  it("resultat_jury dit qu'un jury est en file, et qu'il n'y en a pas encore", async () => {
    const queued = await resultat.run(ctx(cvDb({ queued: true })), { offre_id: CVF.offer });
    assert.equal(queued.statut, "en_file");
    assert.match(resultat.render(queued), /lit ton CV/);
    const none = await resultat.run(ctx(cvDb({ empty: true })), {});
    assert.equal(none.statut, "pas_lance");
  });

  it("lancer_jury : sans offre, le Crible ; avec une offre ; par une recherche — toujours après confirmation", async () => {
    const w = cvDb({ empty: true });
    await assert.rejects(lancer.run(ctx(w), {}), asksFirst);
    assert.equal(w.db.llm_job.length, 0);
    const crible = await lancer.run(ctx(w, { confirmer: YES }), {});
    assert.deepEqual([crible.statut, crible.perimetre], ["lance", "Tes cibles"]);
    assert.equal(review(w).jury_status, "queued");
    const offer = await lancer.run(ctx(w, { confirmer: YES }), { offre_id: CVF.offer });
    assert.equal(offer.perimetre, "Technology Developer Intern · Nordlys Bank");
    const found = await lancer.run(ctx(w, { confirmer: YES }), { recherche: "harbor" });
    assert.equal(found.offre?.id, CVF.otherOffer);
    await assert.rejects(lancer.run(ctx(w, { confirmer: YES }), { recherche: "zzz introuvable" }), rejectsWith("introuvable"));
    assert.equal((await lancer.run(ctx(cvDb(), { confirmer: NO }), {})).statut, "refusee");
  });

  it("decider_jury applique les règles de l'app : un conflit se tranche, « Je confirme » ne se devine pas", async () => {
    const w = cvDb();
    // o4 ajoute « ETL », que rien ne prouve : la garder demande que la personne le confirme.
    await assert.rejects(
      decider.run(ctx(w, { confirmer: YES }), { decisions: [{ objection: "o4", choix: "garder" }] }),
      rejectsWith("entree_invalide", /Je confirme/),
    );
    const out = await decider.run(ctx(w, { confirmer: YES }), {
      decisions: [
        { objection: "o1", choix: "garder" },
        { objection: "o2", choix: "modifier", texte: "Designed the Python acquisition pipeline" },
      ],
    });
    assert.equal(out.statut, "enregistre");
    const d = review(w).decisions as Record<string, { choice: string; text?: string; replacedBy?: string }>;
    assert.equal(d.o1.choice, "keep");
    assert.deepEqual([d.o2.choice, d.o2.text], ["edit", "Designed the Python acquisition pipeline"]);
    // o2 et o4 tirent la même ligne en sens contraire (deux textes, deux juges) : garder l'une écarte l'autre.
    assert.equal(d.o4.choice, "dismiss");
    assert.equal(out.progression, "3 décidées sur 3");
    // Annuler une décision la retire.
    await decider.run(ctx(w, { confirmer: YES }), { decisions: [{ objection: "o1", choix: "annuler" }] });
    assert.equal((review(w).decisions as Record<string, unknown>).o1, undefined);
    await assert.rejects(
      decider.run(ctx(w, { confirmer: YES }), { decisions: [{ objection: "o9", choix: "garder" }] }),
      rejectsWith("introuvable"),
    );
    await assert.rejects(
      decider.run(ctx(cvDb({ access: false }), { confirmer: YES }), { decisions: [{ objection: "o1", choix: "garder" }] }),
      rejectsWith("acces_inactif"),
    );
  });

  it("decider_jury : la question d'abord (avant → après, sans texte du CV), puis un jeton qui remet les décisions d'avant", async () => {
    const w = cvDb();
    const args = { decisions: [{ objection: "o1", choix: "garder" as const }] };
    await assert.rejects(decider.run(ctx(w), args), asksFirst);
    assert.equal((await decider.run(ctx(w, { confirmer: NO }), args)).statut, "refusee");
    assert.deepEqual(review(w).decisions, {});
    const before = JSON.stringify({ decisions: review(w).decisions, manual: review(w).manual });
    const out = await decider.run(ctx(w, { confirmer: YES }), args);
    assert.equal(out.statut, "enregistre");
    assert.equal(typeof out.annulation?.jeton, "string");
    // Rien ne change : pas de question, pas de jeton.
    const same = await decider.run(ctx(w), args);
    assert.deepEqual([same.statut, same.annulation], ["enregistre", null]);
    const back = await annulerEcriture.run(ctx(w, { confirmer: YES }), { jeton: out.annulation!.jeton });
    assert.equal(back.statut, "annulee");
    assert.equal(JSON.stringify({ decisions: review(w).decisions, manual: review(w).manual }), before);
    // Une décision reprise dans l'app depuis : l'annulation ne l'écrase pas.
    const again = await decider.run(ctx(w, { confirmer: YES }), args);
    review(w).updated_at = "2026-11-05T10:00:00.000001Z";
    const moved = await annulerEcriture.run(ctx(w, { confirmer: YES }), { jeton: again.annulation!.jeton });
    assert.equal(moved.statut, "rien_a_faire");
    assert.equal((review(w).decisions as Record<string, { choice: string }>).o1.choice, "keep");
  });

  it("appliquer_corrections_cv et annuler_corrections_cv demandent d'abord ; un refus ne change rien", async () => {
    const w = cvDb();
    await decider.run(ctx(w, { confirmer: YES }), { decisions: [{ objection: "o1", choix: "garder" }] });
    await assert.rejects(appliquer.run(ctx(w), {}), asksFirst);
    assert.equal((await appliquer.run(ctx(w, { confirmer: NO }), {})).statut, "refusee");
    assert.equal(w.db.cv_line.find((l) => l.id === CVF.b1)?.text, "Built the acquisition pipeline in Python");
    await appliquer.run(ctx(w, { confirmer: YES }), {});
    await assert.rejects(annuler.run(ctx(w), {}), asksFirst);
    assert.equal((await annuler.run(ctx(w, { confirmer: NO }), {})).statut, "refusee");
  });

  it("demande_jury envoie la demande libre après confirmation", async () => {
    const w = cvDb();
    const args = { offre_id: CVF.offer, demande: "Mets BABOO en leadership, remonte ReCHor." };
    await assert.rejects(demande.run(ctx(w), args), asksFirst);
    const out = await demande.run(ctx(w, { confirmer: YES }), args);
    assert.equal(out.statut, "envoyee");
    assert.deepEqual([offerAdaptation(w).request, offerAdaptation(w).request_status], [args.demande, "queued"]);
  });

  it("pdf_cv_adapte compose le PDF d'une page, le range avec la candidature et rend un lien court", async () => {
    const w = cvDb();
    await assert.rejects(pdf.run(ctx(w), { offre_id: CVF.offer }), asksFirst);
    const out = await pdf.run(ctx(w, { confirmer: YES }), { offre_id: CVF.offer });
    assert.equal(out.statut, "compose");
    assert.match(out.lien ?? "", /expire=300/);
    const stored = w.uploads.get(`${TEST_USER}/${CVF.adaptation}.pdf`);
    assert.ok(stored && Buffer.from(stored.slice(0, 5)).toString() === "%PDF-");
    assert.ok(offerAdaptation(w).pdf_at && offerAdaptation(w).pdf_digest);
    assert.ok(!JSON.stringify(out).includes(HEADER_SECRET) && !pdf.render(out).includes(HEADER_SECRET));
    // Par le connecteur HTTP, le jeton n'a aucun droit sur le stockage : l'outil renvoie vers l'app.
    const http = await pdf.run(ctx(cvDb(), { confirmer: YES }, "http-bearer"), { offre_id: CVF.offer });
    assert.equal(http.statut, "dans_l_app");
    assert.match(http.message, /app\.kairocareer\.app\/cv\/offre\//);
  });

  it("appliquer_corrections_cv demande la confirmation, change le CV de base, et annuler_corrections_cv revient à l'avant", async () => {
    const w = cvDb();
    await decider.run(ctx(w, { confirmer: YES }), {
      decisions: [
        { objection: "o1", choix: "garder" },
        { objection: "o2", choix: "garder" },
      ],
    });
    const out = await appliquer.run(ctx(w, { confirmer: YES }), {});
    assert.equal(out.statut, "applique");
    assert.equal(w.db.cv_line.find((l) => l.id === CVF.b1)?.text, "Built the Python data-acquisition pipeline");
    assert.ok(w.db.cv_line.find((l) => l.id === CVF.pr)?.retired_at, "retirée, jamais supprimée");
    assert.ok(w.db.cv_line.some((l) => l.id === CVF.pr));
    const back = await annuler.run(ctx(w, { confirmer: YES }), {});
    assert.equal(back.statut, "annule");
    assert.equal(w.db.cv_line.find((l) => l.id === CVF.b1)?.text, "Built the acquisition pipeline in Python");
    assert.equal(w.db.cv_line.find((l) => l.id === CVF.pr)?.retired_at, null);
  });

  it("appliquer_corrections_cv : rien de gardé = rien à appliquer ; CV changé depuis = le dire", async () => {
    assert.equal((await appliquer.run(ctx(cvDb(), { confirmer: YES }), {})).statut, "rien_a_appliquer");
    const w = cvDb();
    await decider.run(ctx(w, { confirmer: YES }), { decisions: [{ objection: "o1", choix: "garder" }] });
    w.db.cv_line.find((l) => l.id === CVF.sk)!.text = "Languages: Python";
    await assert.rejects(appliquer.run(ctx(w, { confirmer: YES }), {}), rejectsWith("conflit", /a changé/));
  });
});
