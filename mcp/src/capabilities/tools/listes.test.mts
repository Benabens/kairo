/**
 * Champs liste de la veille, reçus en texte (18/11) : le connecteur claude.ai au schéma en cache
 * envoie une liste comme une chaîne ; un modèle écrit des puces. Même résultat qu'un tableau.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { toJsonSchema } from "../../core/schema.js";
import { trainingCtx, trainingDb } from "../../testing/training-db.js";
import { elements, prioritesDe, projetDe, sourceDe } from "./_listes.js";
import ajouterVeille from "./ajouter-veille.js";
import modifierVeille from "./modifier-veille.js";

const BASE = { resume: "Ce qu'on viserait pour devenir Forward Deployed Engineer en 2026." };

describe("listes de la veille : tableau, JSON ou texte", () => {
  it("le texte : JSON d'abord, sinon une ligne par élément, puces et numéros retirés", () => {
    assert.deepEqual(elements('["Python", "SQL"]'), ["Python", "SQL"]);
    assert.deepEqual(elements('{"titre":"A"}'), [{ titre: "A" }]);
    assert.deepEqual(elements("- Python\n* SQL\n• RAG\n1. Docker\n2) AWS\n\n"), ["Python", "SQL", "RAG", "Docker", "AWS"]);
    assert.deepEqual(elements("[pas du json"), ["[pas du json"]);
  });

  it("une ligne de priorité, de projet, de source", () => {
    assert.deepEqual(prioritesDe("Python : indispensable"), [{ competence: "Python", niveau: "indispensable" }]);
    assert.deepEqual(prioritesDe("Kubernetes (bonus)"), [{ competence: "Kubernetes", niveau: "bonus" }]);
    assert.deepEqual(prioritesDe("Utile — Docker, AWS"), [
      { competence: "Docker", niveau: "utile" },
      { competence: "AWS", niveau: "utile" },
    ]);
    assert.deepEqual(prioritesDe("Python"), ["Python"], "sans niveau : laissé tel quel, refusé par la validation");
    assert.deepEqual(projetDe("[x] Déployer un agent RAG — avec ses évals"), {
      titre: "Déployer un agent RAG",
      detail: "avec ses évals",
      fait: true,
    });
    assert.deepEqual(projetDe("Conteneuriser une API"), { titre: "Conteneuriser une API" });
    assert.deepEqual(sourceDe("Roadmap FDE — https://example.org/fde?x=1. (par A. Martin)"), {
      url: "https://example.org/fde?x=1",
      titre: "Roadmap FDE",
      auteur: "A. Martin",
    });
    assert.deepEqual(sourceDe("https://example.org/a"), { url: "https://example.org/a" });
  });

  it("ajouter_veille : des listes en texte écrivent la même fiche qu'en tableaux", async () => {
    const texte = ajouterVeille.input.parse({
      ...BASE,
      competences: "Python, SQL\nRAG",
      role: "Forward Deployed Engineer",
      priorites: "- Python : indispensable\n- RAG : indispensable\n- Kubernetes : bonus",
      projets: "- Déployer un agent RAG — avec ses évals\n- [x] Un tableau de bord SQL",
      sources: "- La roadmap — https://example.org/roadmap-fde (A. Martin)",
    });
    const tableaux = ajouterVeille.input.parse({
      ...BASE,
      competences: ["Python", "SQL", "RAG"],
      role: "Forward Deployed Engineer",
      priorites: [
        { competence: "Python", niveau: "indispensable" },
        { competence: "RAG", niveau: "indispensable" },
        { competence: "Kubernetes", niveau: "bonus" },
      ],
      projets: [
        { titre: "Déployer un agent RAG", detail: "avec ses évals" },
        { titre: "Un tableau de bord SQL", fait: true },
      ],
      sources: [{ url: "https://example.org/roadmap-fde", titre: "La roadmap", auteur: "A. Martin" }],
    });
    assert.deepEqual(texte, tableaux);

    // Les tableaux sérialisés en JSON (ce que fait un client au schéma en cache) : idem.
    const json = ajouterVeille.input.parse({
      ...BASE,
      competences: JSON.stringify(tableaux.competences),
      role: "Forward Deployed Engineer",
      priorites: JSON.stringify(tableaux.priorites),
      projets: JSON.stringify(tableaux.projets),
      sources: JSON.stringify(tableaux.sources),
    });
    assert.deepEqual(json, tableaux);

    const w = trainingDb();
    const out = await ajouterVeille.run(trainingCtx(w), texte);
    assert.equal(out.statut, "ajoutee");
    const [row] = w.db.skill_post;
    assert.deepEqual(row?.skills, ["Python", "SQL", "RAG", "Kubernetes"]);
    assert.deepEqual(row?.skill_priority, { Python: "core", RAG: "core", Kubernetes: "bonus" });
    assert.deepEqual(row?.projects, [
      { title: "Déployer un agent RAG", detail: "avec ses évals", done: false },
      { title: "Un tableau de bord SQL", done: true },
    ]);
    assert.deepEqual(row?.sources, [{ url: "https://example.org/roadmap-fde", title: "La roadmap", author: "A. Martin" }]);
  });

  it("un texte illisible est refusé comme un tableau faux (jamais écrit à moitié)", () => {
    assert.equal(ajouterVeille.input.safeParse({ ...BASE, competences: "Python", priorites: "Python" }).success, false);
    assert.equal(ajouterVeille.input.safeParse({ ...BASE, competences: "Python", sources: "pas d'adresse" }).success, false);
    assert.equal(ajouterVeille.input.safeParse({ ...BASE, competences: "" }).success, false, "au moins une compétence");
    assert.equal(ajouterVeille.input.safeParse({ ...BASE, competences: "Python", projets: "- \n- " }).success, true);
  });

  it("schéma publié : chaque liste dit « tableau ou texte » (anyOf), pour tous les clients", () => {
    for (const tool of [ajouterVeille, modifierVeille]) {
      const props = toJsonSchema(tool.input, "input").properties as Record<string, { anyOf?: { type: string }[] }>;
      for (const k of ["competences", "priorites", "projets", "sources"]) {
        assert.deepEqual(
          props[k]?.anyOf?.map((s) => s.type),
          ["array", "string"],
          `${tool.name}.${k}`,
        );
      }
    }
  });
});
