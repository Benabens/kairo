import { test } from "node:test";
import assert from "node:assert/strict";
import { citedSkills, cleanPriority, cleanProjects, cleanSkills, cleanSourceUrl, cleanSources, priorityOf, projectProgress, type SkillPost } from "../leviers/veille.ts";

const post = (id: string, skills: string[], over: Partial<SkillPost> = {}): SkillPost => ({
  id,
  summary: "Résumé",
  skills,
  author: null,
  sourceUrl: null,
  postedOn: null,
  savedOn: "2026-11-10",
  origin: "app",
  role: null,
  priority: {},
  projects: [],
  sources: [],
  notes: null,
  imagePath: null,
  ...over,
});

test("une compétence citée est comptée une fois par fiche, sous un seul nom", () => {
  const list = citedSkills([
    post("a", ["Python", "PostgreSQL", "Kubernetes"], { postedOn: "2026-11-01" }),
    post("b", ["python", "SQL", "Postgres"], { savedOn: "2026-11-12" }),
    post("c", ["Kubernetes"]),
  ]);
  // Plus citée d'abord, puis la plus récente, puis l'ordre alphabétique.
  assert.deepEqual(
    list.map((s) => [s.label, s.count]),
    [
      ["Python", 2],
      ["SQL", 2],
      ["Kubernetes", 2],
    ],
  );
  // « PostgreSQL » et « SQL » dans la même fiche = une citation.
  const sql = list.find((s) => s.key === "sql")!;
  assert.deepEqual(sql.posts, ["a", "b"]);
  assert.equal(sql.lastOn, "2026-11-12");
});

test("les compétences saisies sont nettoyées : espaces, doublons, longueur", () => {
  assert.deepEqual(cleanSkills(["  Python ", "python", "", "Retrieval   Augmented  Generation", "x".repeat(80)]), [
    "Python",
    "Retrieval Augmented Generation",
    "x".repeat(60),
  ]);
});

test("une cible : la priorité ne vaut que pour une compétence citée, sous son libellé", () => {
  const skills = ["Python", "Kubernetes", "PostgreSQL"];
  assert.deepEqual(cleanPriority(skills, { python: "core", Kubernetes: "useful", Rust: "core", SQL: "bonus", PostgreSQL: "urgent" }), {
    Python: "core",
    Kubernetes: "useful",
    PostgreSQL: "bonus",
  });
  assert.equal(priorityOf({ priority: { Python: "core" } }, "python"), "core");
  assert.equal(priorityOf({ priority: {} }, "Python"), null);
});

test("une cible : projets et sources nettoyés, sans doublon ni adresse non https", () => {
  assert.deepEqual(
    cleanProjects([{ title: "  Déployer   un agent " }, { title: "déployer un agent", done: true }, { title: "" }, { title: "RAG", detail: "  sur tes notes ", done: true }]),
    [
      { title: "Déployer un agent", done: false },
      { title: "RAG", detail: "sur tes notes", done: true },
    ],
  );
  assert.equal(cleanProjects(Array.from({ length: 40 }, (_, i) => ({ title: `P${i}` }))).length, 30);
  assert.deepEqual(
    cleanSources([
      { url: "https://www.linkedin.com/posts/x?utm_source=share&trk=a#c", author: " A. Martin " },
      { url: "https://www.linkedin.com/posts/x" },
      { url: "http://insecure.example" },
      { url: "pas une adresse" },
    ]),
    [{ url: "https://www.linkedin.com/posts/x", author: "A. Martin" }],
  );
  assert.equal(cleanSourceUrl("javascript:alert(1)"), null);
  // La base (222) refuse une clé à null : un champ vide n'est jamais écrit (bug vu en prod le 18/11).
  const json = JSON.stringify([
    cleanProjects([{ title: "Sans détail", detail: "  " }, { title: "Avec", detail: null }]),
    cleanSources([{ url: "https://example.com/a", title: "", author: null }]),
  ]);
  assert.equal(json.includes("null"), false, json);
  assert.equal(projectProgress({ projects: [{ title: "a", detail: null, done: true }, { title: "b", detail: null, done: false }] }).done, 1);
});

test("les plus demandées : à compte égal, la plus souvent indispensable d'abord ; les rôles qui la citent", () => {
  const list = citedSkills([
    post("a", ["Go", "Python"], { role: "Forward Deployed Engineer", priority: { Python: "core" } }),
    post("b", ["Go", "Python"], { role: "ML engineer", priority: { python: "core" } }),
  ]);
  assert.deepEqual(
    list.map((s) => [s.label, s.count, s.core]),
    [
      ["Python", 2, 2],
      ["Go", 2, 0],
    ],
  );
  assert.deepEqual(list[0].roles, ["Forward Deployed Engineer", "ML engineer"]);
});
