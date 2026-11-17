/**
 * Leviers › Veille compétences (`ajouter_veille`, `veille_competences`) et ajouts privés de
 * préparation (`noter_preparation`, `mes_ajouts` de `preparation_entretien`) — migration 221.
 * Officiel seulement sur un domaine officiel de la fiche ; le catalogue public n'est jamais touché.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { KairoError } from "../../core/errors.js";
import { InputRequiredSignal } from "../../core/interaction.js";
import { PREP_CATALOGUE } from "../../kairo/generated/prep-catalogue.js";
import { trainingCtx, trainingDb } from "../../testing/training-db.js";
import { NO, YES } from "../../testing/write-db.js";
import ajouterVeille from "./ajouter-veille.js";
import annuler from "./annuler.js";
import noterPrep from "./noter-preparation.js";
import preparation from "./preparation-entretien.js";
import veille from "./veille-competences.js";

type W = ReturnType<typeof trainingDb>;
const POST = {
  resume: "Les équipes data cherchent du SQL solide et des pipelines Python testés, plus que des notebooks.",
  competences: ["Python", "PostgreSQL", "python", "dbt"],
  auteur: "Une ingénieure data",
  lien: "https://www.linkedin.com/posts/une-ingenieure_data-activity-1?utm_source=share&utm_medium=member_desktop",
  date_post: "2026-01-08",
};
const add = (w: W, args: Parameters<typeof ajouterVeille.run>[1], answers: Record<string, unknown> = { confirmer: YES }) =>
  ajouterVeille.run(trainingCtx(w, answers), args);
const prep = (w: W, args: Parameters<typeof noterPrep.run>[1], answers: Record<string, unknown> = { confirmer: YES }) =>
  noterPrep.run(trainingCtx(w, answers), args);

describe("outil ajouter_veille", () => {
  it("demande la confirmation, garde les compétences citées sans doublon et l'adresse sans suivi", async () => {
    const w = trainingDb();
    await assert.rejects(add(w, POST, {}), (e) => e instanceof InputRequiredSignal);
    assert.equal(w.db.skill_post.length, 0);
    const out = await add(w, POST);
    assert.equal(out.statut, "ajoutee");
    const [row] = w.db.skill_post;
    assert.deepEqual(row?.skills, ["Python", "PostgreSQL", "dbt"]);
    assert.equal(row?.source_url, "https://www.linkedin.com/posts/une-ingenieure_data-activity-1");
    assert.equal(row?.origin, "mcp");
    assert.equal(row?.posted_on, "2026-01-08");
    assert.ok(out.annulation);
  });

  it("le même post (même adresse) : rien en double, aucune question ; refus : rien ; http : refusé", async () => {
    const w = trainingDb();
    await add(w, POST);
    const again = await add(w, { ...POST, lien: "https://www.linkedin.com/posts/une-ingenieure_data-activity-1#comments" }, {});
    assert.equal(again.statut, "deja_la");
    assert.equal(w.db.skill_post.length, 1);
    assert.equal((await add(w, { ...POST, lien: "https://example.org/autre" }, { confirmer: NO })).statut, "refusee");
    assert.equal(w.db.skill_post.length, 1);
    await assert.rejects(
      add(w, { ...POST, lien: "http://example.org/post" }),
      (e) => e instanceof KairoError && e.code === "entree_invalide",
    );
  });

  it("annuler retire la fiche", async () => {
    const w = trainingDb();
    const out = await add(w, POST);
    assert.ok(out.annulation);
    await annuler.run(trainingCtx(w, { confirmer: YES }), { jeton: out.annulation.jeton });
    assert.equal(w.db.skill_post.length, 0);
  });
});

describe("outil veille_competences", () => {
  it("les plus citées, une fois par fiche, sous un seul nom ; filtre par compétence", async () => {
    const w = trainingDb();
    await add(w, POST);
    await add(w, {
      resume: "Retour d'entretien : on m'a demandé du SQL et de la conception de système.",
      competences: ["SQL", "System design"],
      lien: "https://www.linkedin.com/posts/autre-activity-2",
    });
    const out = await veille.run(trainingCtx(w), {});
    assert.equal(out.total, 2);
    assert.deepEqual(out.plus_citees[0], { competence: "SQL", fiches: 2, derniere_fois: "2026-01-10" });
    const sql = await veille.run(trainingCtx(w), { competence: "postgres" });
    assert.equal(sql.total, 2, "« postgres » = SQL dans le vocabulaire");
    const dbt = await veille.run(trainingCtx(w), { competence: "dbt" });
    assert.equal(dbt.total, 1);
    assert.match(veille.render(out), /SQL \(2\)/);
  });

  it("base sans la 221 : indisponible", async () => {
    const w = trainingDb({ withoutTables: ["skill_post"] });
    await assert.rejects(veille.run(trainingCtx(w), {}), (e) => e instanceof KairoError && e.code === "indisponible");
  });
});

describe("outil noter_preparation", () => {
  const optiver = PREP_CATALOGUE.companies.find((c) => c.key === "optiver");
  const round = optiver?.rounds[0];

  it("source sur le domaine officiel de la fiche : officiel ; complète un tour du catalogue", async () => {
    const w = trainingDb();
    const out = await prep(w, {
      entreprise: "Optiver",
      tour: round?.title ?? "",
      resume: "Le test en ligne mêle calcul mental et séquences, à faire d'une traite.",
      source_url: "https://optiver.com/working-at-optiver/career-opportunities/",
      source_libelle: "Page carrières",
      citation: "online assessment",
    });
    assert.equal(out.statut, "ajoute");
    assert.equal(out.fiabilite, "officiel");
    assert.equal(out.tour_du_catalogue, true);
    const [row] = w.db.prep_entry;
    assert.equal(row?.company_key, "optiver");
    assert.equal(row?.round_slug, round?.slug);
    assert.equal(row?.reliability, "official");
    assert.equal(row?.checked_on, "2026-01-10", "lu aujourd'hui par défaut");
  });

  it("autre domaine, ou pas de fiche : retours de candidats, avec la raison", async () => {
    const w = trainingDb();
    const reddit = await prep(w, {
      entreprise: "Optiver",
      tour: "Entretien avec un trader",
      resume: "Un candidat dit qu'on lui a fait estimer le nombre de stations-service en Suisse.",
      source_url: "https://www.reddit.com/r/quant/comments/abc",
    });
    assert.equal(reddit.fiabilite, "retours de candidats");
    assert.equal(reddit.tour_du_catalogue, false);
    assert.match(reddit.pourquoi, /reddit\.com n'est pas un domaine officiel/);
    assert.equal(w.db.prep_entry[0]?.round_slug, "entretien-avec-un-trader");
    const nova = await prep(w, {
      entreprise: "Nova Trading",
      tour: "Test en ligne",
      resume: "HackerRank de 90 minutes, deux exercices.",
      source_url: "https://novatrading.example/careers",
    });
    assert.equal(nova.fiabilite, "retours de candidats");
    assert.match(nova.pourquoi, /pas de fiche/);
    assert.equal(w.db.prep_entry[1]?.company_key, "nova-trading");
  });

  it("même tour : mis à jour, pas doublé ; identique : rien ; annuler remet comme avant", async () => {
    const w = trainingDb();
    const base = { entreprise: "Jane Street", tour: "Final", resume: "Trois entretiens d'affilée, dont un de probas." } as const;
    await prep(w, base);
    const up = await prep(w, { ...base, resume: "Trois entretiens d'affilée : probas, code, et un de mise en situation." });
    assert.equal(up.statut, "mis_a_jour");
    assert.equal(w.db.prep_entry.length, 1);
    assert.equal(
      (await prep(w, { ...base, resume: "Trois entretiens d'affilée : probas, code, et un de mise en situation." }, {})).statut,
      "deja_la",
    );
    assert.ok(up.annulation);
    await annuler.run(trainingCtx(w, { confirmer: YES }), { jeton: up.annulation.jeton });
    assert.equal(w.db.prep_entry[0]?.summary, base.resume);
  });

  it("preparation_entretien rend tes ajouts à part du catalogue", async () => {
    const w = trainingDb();
    await prep(w, { entreprise: "Jane Street", tour: "Final", resume: "Trois entretiens d'affilée, dont un de probas." });
    const out = await preparation.run(trainingCtx(w), { entreprise: "Jane Street" });
    assert.equal(out.mes_ajouts.length, 1);
    assert.equal(out.mes_ajouts[0]?.fiabilite, "retours de candidats");
    assert.equal(out.mes_ajouts[0]?.tour_du_catalogue, true);
    assert.match(preparation.render(out), /## Tes ajouts \(privés, pas le catalogue de Kairo\)/);
    const other = await preparation.run(trainingCtx(w), { entreprise: "Optiver" });
    assert.equal(other.mes_ajouts.length, 0);
  });

  it("citation de plus de 25 mots : refusée", async () => {
    const w = trainingDb();
    await assert.rejects(
      prep(w, { entreprise: "Optiver", tour: "Test", resume: "Un résumé assez long.", citation: Array(30).fill("mot").join(" ") }),
      (e) => e instanceof KairoError && e.code === "entree_invalide",
    );
  });
});
