import { test } from "node:test";
import assert from "node:assert/strict";
import { citedSkills, cleanSkills, type SkillPost } from "../leviers/veille.ts";

const post = (id: string, skills: string[], over: Partial<SkillPost> = {}): SkillPost => ({
  id,
  summary: "Résumé",
  skills,
  author: null,
  sourceUrl: null,
  postedOn: null,
  savedOn: "2026-11-10",
  origin: "app",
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
