/**
 * Témoin de la copie du moteur d'entraînement (`generated/training.ts`, `npm run sync:training`) :
 * elle est à jour (empreinte du regroupement), la CI la rejoue quand l'un de ses fichiers de l'app
 * change (filtre de chemins de ci-mcp), et la façade rend ce que rend l'app.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { companyMatchKey, nextPassage, REAL_QUESTIONS, trainingDay } from "./entrainement.js";
import * as gen from "./generated/training.js";
import { citedSkills } from "./veille.js";

const MCP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const absent = !existsSync(path.resolve(MCP, "..", "app", "src", "lib", "training"));
const load = (f: string) => import(pathToFileURL(path.join(MCP, "scripts", f)).href);

describe("moteur d'entraînement (copie de l'app)", () => {
  it("la copie est à jour (sinon : npm run sync:training)", { skip: absent }, async () => {
    const sync = (await load("sync-training.mts")) as { bundleTraining: () => Promise<string>; TRAINING_OUT: string };
    const { fingerprint, FINGERPRINT_RE } = (await load("sync-link.mts")) as {
      fingerprint: (s: string) => string;
      FINGERPRINT_RE: RegExp;
    };
    const header = readFileSync(sync.TRAINING_OUT, "utf8").match(FINGERPRINT_RE)?.[1];
    assert.equal(header, fingerprint(await sync.bundleTraining()), "generated/training.ts est périmé : npm run sync:training");
  });

  it("ci-mcp se lance quand l'un des fichiers copiés change", { skip: absent }, async () => {
    const { trainingInputs } = (await load("sync-training.mts")) as { trainingInputs: () => Promise<string[]> };
    const workflow = readFileSync(path.resolve(MCP, "..", ".github", "workflows", "ci-mcp.yml"), "utf8");
    const patterns = [...workflow.matchAll(/^\s*-\s*"(app\/[^"]+)"/gm)].map((m) => m[1]);
    const covered = (f: string) => patterns.some((p) => (p.endsWith("/**") ? f.startsWith(p.slice(0, -2)) : f === p));
    const inputs = await trainingInputs();
    assert.ok(inputs.includes("app/src/lib/training/fsrs.ts"));
    assert.deepEqual(
      inputs.filter((f) => !covered(f)),
      [],
    );
  });

  it("le catalogue des questions vues en vrai est valide (sources https, citations ≤ 25 mots)", () => {
    const validate = gen.validateRealQuestions as (list: unknown, today?: string) => string[];
    assert.deepEqual(validate(REAL_QUESTIONS), []);
    assert.ok(REAL_QUESTIONS.length >= 50);
  });

  it("le jour est celui de Lausanne ; les firmes se reconnaissent sous leurs noms", () => {
    assert.equal(trainingDay(new Date("2026-03-01T23:30:00Z")), "2026-03-02");
    assert.equal(companyMatchKey("Optiver B.V."), companyMatchKey("Optiver"));
    assert.equal(companyMatchKey("Millennium Management LLC"), companyMatchKey("Millennium"));
    const first = nextPassage(null, 3, "2026-01-10");
    assert.equal(first.reviewed_on, "2026-01-10");
    assert.equal(first.elapsed_days, 0);
    assert.ok(first.interval_days >= 1 && first.due_on > "2026-01-10");
    const vs = citedSkills([
      {
        id: "a",
        summary: "x",
        skills: ["PostgreSQL"],
        author: null,
        sourceUrl: null,
        postedOn: null,
        savedOn: "2026-01-01",
        origin: "app",
        role: "Data Engineer",
        priority: { PostgreSQL: "core" },
        projects: [],
        sources: [],
        notes: null,
        imagePath: null,
      },
    ]);
    assert.equal(vs[0]?.label, "SQL");
    assert.equal(vs[0]?.core, 1, "dite indispensable par la fiche");
  });
});
