/**
 * `competences_demandees` (242) : la réponse de `skill_demand` / `skill_demand_offers` rendue telle
 * quelle (nombres, prochaine compétence, offres avec leur id), la fiche choisie, l'absence de la 242.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { KairoError } from "../../core/errors.js";
import { trainingCtx, trainingDb } from "../../testing/training-db.js";
import tool from "./competences-demandees.js";

const FICHE = "5c11a000-0000-4000-8000-0000000000a1";
const AUTRE = "5c11a000-0000-4000-8000-0000000000a2";
const OFFRE = "7c0d2352-ce62-4bf6-8951-c6311a4b6cf7";

const DEMAND = {
  role: "AI Engineer 2026",
  words: ["AI", "Engineer"],
  offers: 48,
  skills: [
    { key: "python", label: "Python", offers: 40, priority: "core", held: "cv" },
    { key: "rag", label: "RAG", offers: 21, priority: "useful", held: null },
    { key: "docker", label: "Docker", offers: 21, priority: null, held: null },
  ],
  next: { key: "rag", label: "RAG", offers: 21, priority: "useful", basis: "offers" },
  held: { python: "cv" },
};

function post(id: string, role: string | null) {
  return {
    id,
    summary: "Ce que je viserais pour devenir AI Engineer en 2026.",
    skills: ["Python", "RAG"],
    author: null,
    source_url: null,
    posted_on: null,
    saved_on: "2026-12-08",
    origin: "mcp",
    role,
    skill_priority: { Python: "core", RAG: "useful" },
    projects: [],
    sources: [],
    notes: null,
    image_path: null,
    created_at: "2026-12-08T10:00:00Z",
  };
}

function bench(roles: (string | null)[] = ["AI Engineer 2026"], absent = false) {
  const calls: Record<string, unknown>[] = [];
  const w = trainingDb({
    rpc: absent
      ? {}
      : {
          skill_demand: (args) => {
            calls.push({ fn: "skill_demand", ...args });
            return { ...DEMAND, role: args.p_role };
          },
          skill_demand_offers: (args) => {
            calls.push({ fn: "skill_demand_offers", ...args });
            // Une clé que le dictionnaire ne connaît pas (ou qu'aucune offre ne cite) : rien.
            if (args.p_skill === "cobol") return { total: 0, offers: [] };
            return {
              total: args.p_skill ? 21 : 48,
              offers: [
                {
                  id: OFFRE,
                  title: "AI Engineer Intern",
                  company: "Mistral AI",
                  location: "Paris",
                  kind: "internship",
                  posted_at: "2026-12-01T00:00:00Z",
                },
              ],
            };
          },
        },
  });
  w.db.skill_post.push(...roles.map((r, i) => post(i ? AUTRE : FICHE, r)));
  return { w, calls };
}

describe("competences_demandees", () => {
  it("rend les nombres de la base tels quels, la prochaine compétence et son pourquoi", async () => {
    const { w, calls } = bench();
    const out = await tool.run(trainingCtx(w), {});
    assert.equal(out.role, "AI Engineer 2026");
    assert.equal(out.regle, "Offres ouvertes dont le titre contient « AI » et « Engineer »");
    assert.equal(out.offres, 48);
    assert.deepEqual(
      out.competences.map((c) => [c.competence, c.offres, c.priorite_fiche, c.acquise, c.acquise_dans]),
      [
        ["Python", 40, "indispensable", true, "cv"],
        ["RAG", 21, "utile", false, null],
        ["Docker", 21, null, false, null],
      ],
    );
    assert.deepEqual(out.prochaine, {
      cle: "rag",
      competence: "RAG",
      offres: 21,
      priorite_fiche: "utile",
      pourquoi: "Demandée dans 21 offres sur 48, utile dans ta fiche, absente de tes compétences et de ton CV.",
      selon: "offres",
    });
    // La seule cible est prise, ses priorités lues par la base (p_post), les offres du rôle listées.
    assert.deepEqual(calls[0], { fn: "skill_demand", p_role: "AI Engineer 2026", p_post: FICHE });
    assert.deepEqual(calls[1], { fn: "skill_demand_offers", p_role: "AI Engineer 2026", p_skill: null, p_limit: 10 });
    assert.equal(out.offres_listees.offres[0].id, OFFRE);
    assert.equal(out.offres_listees.offres[0].type, "Stage");
    assert.match(tool.render(out), /Prochaine compétence : RAG\. Demandée dans 21 offres sur 48/);
    assert.match(tool.render(out), new RegExp(`id ${OFFRE}`));
  });

  it("une compétence nommée liste ses offres ; une compétence que les offres ne citent pas est refusée en le disant", async () => {
    const { w, calls } = bench();
    const out = await tool.run(trainingCtx(w), { fiche: FICHE, competence: "rag", limite: 5 });
    assert.deepEqual(calls[1], { fn: "skill_demand_offers", p_role: "AI Engineer 2026", p_skill: "rag", p_limit: 5 });
    assert.equal(out.offres_listees.competence, "RAG");
    assert.equal(out.offres_listees.total, 21);
    // Hors des plus demandées rendues par `skill_demand`, une clé du dictionnaire se lit quand même.
    const rare = await tool.run(trainingCtx(w), { fiche: FICHE, competence: "PyTorch" });
    assert.deepEqual(calls.at(-1), { fn: "skill_demand_offers", p_role: "AI Engineer 2026", p_skill: "pytorch", p_limit: 10 });
    assert.equal(rare.offres_listees.competence, "PyTorch");
    assert.equal(rare.offres_listees.total, 21);
    await assert.rejects(
      () => tool.run(trainingCtx(w), { fiche: FICHE, competence: "Cobol" }),
      (e: unknown) => e instanceof KairoError && e.code === "entree_invalide" && /Python, RAG, Docker/.test(e.message),
    );
  });

  it("un rôle donné sans fiche se lit ; plusieurs cibles sans choix sont nommées", async () => {
    const { w, calls } = bench(["AI Engineer 2026", "Quant Researcher"]);
    await tool.run(trainingCtx(w), { role: "Software Engineer" });
    assert.deepEqual(calls[0], { fn: "skill_demand", p_role: "Software Engineer", p_post: null });
    await assert.rejects(
      () => tool.run(trainingCtx(w), {}),
      (e: unknown) => e instanceof KairoError && e.code === "entree_invalide" && /Quant Researcher/.test(e.message),
    );
    await assert.rejects(
      () => tool.run(trainingCtx(w), { fiche: "5c11a000-0000-4000-8000-0000000000ff" }),
      (e: unknown) => e instanceof KairoError && e.code === "introuvable",
    );
  });

  it("sans la 242, l'outil dit que ce n'est pas encore ouvert", async () => {
    const { w } = bench(["AI Engineer 2026"], true);
    await assert.rejects(
      () => tool.run(trainingCtx(w), {}),
      (e: unknown) => e instanceof KairoError && e.code === "indisponible" && /pas encore disponible/.test(e.message),
    );
  });
});
