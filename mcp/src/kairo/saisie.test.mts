/**
 * Saisie des Entretiens : la copie des règles de l'app (`generated/interview-input.ts`) est À JOUR
 * (empreinte du regroupement, sinon `npm run sync:interviews`) et rend EXACTEMENT ce que rendent les
 * fonctions de l'app sur une grille de saisies. Hors du monorepo (image `mcp/` seule), la source est
 * absente : ces tests le disent et passent.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { INTERVIEW_KINDS as READ_KINDS, INTERVIEW_OUTCOMES as READ_OUTCOMES } from "./entretiens.js";
import * as copy from "./generated/interview-input.js";
import { INTERVIEW_KINDS, interviewIdentity, mcpImportKey, OUTCOMES } from "./saisie.js";

const MCP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const APP_LIB = path.resolve(MCP, "..", "app", "src", "lib");
const absent = !existsSync(path.join(APP_LIB, "interviews", "input.ts")) && "source de l'app absente";
const OUT = path.join(MCP, "src", "kairo", "generated", "interview-input.ts");

type Fn = (input: unknown) => unknown;

const INTERVIEWS: unknown[] = [
  {},
  { company: "  Susquehanna   International ", heldOn: "2026-10-29", kind: "online_test", platform: " Code  Signal ", durationMinutes: 70 },
  { company: "Optiver", heldOn: "2026-02-30", kind: "superday" },
  { company: "Optiver", heldOn: "2026-10-29", outcome: "won", durationMinutes: 0 },
  { company: "A".repeat(300), heldOn: "2026-10-29", title: `  ${"T".repeat(250)} `, notes: `  ligne 1\n\n  ligne 2  ` },
  { company: "Jane Street", heldOn: "2026-10-29", durationMinutes: "45", language: "", role: "   " },
  { company: "Jane Street", heldOn: "2026-10-29", durationMinutes: 1441, outcome: "passed" },
];
const EXERCISES: unknown[] = [
  {},
  { title: "  Q1  — Bank  ", rules: ["  a ", "", "b"], pitfalls: "x\n\ny", starterCode: "def f():\n    pass\n\n\n", timeLimitMinutes: 30 },
  { title: "Q2", difficulty: "Hard", statement: "  s  ", timeLimitMinutes: 601, signature: "s".repeat(600) },
  { title: "Q3", rules: Array.from({ length: 80 }, (_, i) => `r${i}`), difficulty: "medium", format: "  code  " },
];
const ANSWERS: unknown[] = [
  {},
  { code: "   " },
  { code: "print(1)\n\n\n", label: "  Rendu  ", note: "  12/15  " },
  { code: "x".repeat(100_005) },
];

describe("saisie des Entretiens — copie des règles de l'app", () => {
  it("la copie est à jour (sinon : npm run sync:interviews)", { skip: absent }, async () => {
    const sync = (await import(pathToFileURL(path.join(MCP, "scripts", "sync-interviews.mts")).href)) as {
      bundleInterviewInput: () => Promise<string>;
    };
    const { fingerprint } = (await import(pathToFileURL(path.join(MCP, "scripts", "sync-link.mts")).href)) as {
      fingerprint: (s: string) => string;
    };
    const header = /^\/\/ Empreinte du regroupement : ([0-9a-f]{64})$/m.exec(readFileSync(OUT, "utf8"))?.[1];
    assert.equal(
      header,
      fingerprint(await sync.bundleInterviewInput()),
      "generated/interview-input.ts est périmé : npm run sync:interviews",
    );
  });

  it("rend exactement ce que rendent les fonctions de l'app, saisie par saisie", { skip: absent }, async () => {
    const app = (await import(pathToFileURL(path.join(APP_LIB, "interviews", "input.ts")).href)) as Record<string, Fn>;
    const model = (await import(pathToFileURL(path.join(APP_LIB, "interviews", "model.ts")).href)) as Record<string, unknown>;
    const c = copy as unknown as Record<string, Fn>;
    for (const x of INTERVIEWS) assert.deepEqual(c.parseInterviewInput?.(x), app.parseInterviewInput?.(x), JSON.stringify(x).slice(0, 80));
    for (const x of EXERCISES) assert.deepEqual(c.parseExerciseInput?.(x), app.parseExerciseInput?.(x), JSON.stringify(x).slice(0, 80));
    for (const x of ANSWERS) assert.deepEqual(c.parseAnswerInput?.(x), app.parseAnswerInput?.(x), JSON.stringify(x).slice(0, 80));
    for (const k of [
      "INTERVIEW_KINDS",
      "OUTCOMES",
      "DIFFICULTIES",
      "KIND_LABELS",
      "OUTCOME_LABELS",
      "DEFAULT_ANSWER_LANGUAGE",
      "PROSE_LANGUAGE",
    ]) {
      assert.deepEqual((copy as Record<string, unknown>)[k], model[k], k);
    }
  });

  it("captures : mêmes règles que l'app (type lu dans les octets, 5 Mo, chemin imposé)", { skip: absent }, async () => {
    const app = (await import(pathToFileURL(path.join(APP_LIB, "interviews", "captures.ts")).href)) as Record<string, Fn>;
    const model = (await import(pathToFileURL(path.join(APP_LIB, "interviews", "model.ts")).href)) as Record<string, unknown>;
    const c = copy as unknown as Record<string, (...a: unknown[]) => unknown>;
    const heads = [
      [0xff, 0xd8, 0xff, 0xe0],
      [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0],
      [0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50],
      [0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x41, 0x56, 0x49, 0x20],
      [0x3c, 0x73, 0x76, 0x67],
      [],
    ].map((h) => new Uint8Array(h));
    for (const head of heads) {
      assert.equal(c.sniffImage?.(head), app.sniffImage?.(head));
      for (const type of ["image/jpeg", "image/png", "image/webp", "image/gif", ""])
        for (const size of [1, 5 * 1024 * 1024, 5 * 1024 * 1024 + 1]) {
          const file = { name: "x.png", size, type };
          assert.equal(c.captureProblem?.(file, head), (app.captureProblem as (...a: unknown[]) => unknown)?.(file, head));
        }
    }
    for (const k of ["CAPTURE_MIMES", "CAPTURE_MAX_BYTES", "CAPTURE_BUCKET"])
      assert.deepEqual((copy as Record<string, unknown>)[k], model[k], k);
    for (const mime of ["image/jpeg", "image/png", "image/webp"]) {
      assert.equal(c.capturePath?.("u", "i", "c", mime), (model.capturePath as (...a: unknown[]) => unknown)("u", "i", "c", mime));
    }
  });

  it("les valeurs de lecture du MCP (`entretiens.ts`) sont celles de l'app", () => {
    assert.deepEqual([...READ_KINDS], [...INTERVIEW_KINDS]);
    assert.deepEqual([...READ_OUTCOMES], [...OUTCOMES]);
  });

  it("clés d'idempotence : stables, admises par la base, insensibles à la casse et aux accents", () => {
    const a = interviewIdentity("u", { company: "Société Générale", heldOn: "2026-10-29", title: "OA  Python" });
    const b = interviewIdentity("u", { company: "societe generale", heldOn: "2026-10-29", title: "oa python" });
    assert.deepEqual(a, b);
    assert.notEqual(a.id, interviewIdentity("u", { company: "Société Générale", heldOn: "2026-10-30", title: "OA Python" }).id);
    assert.notEqual(
      a.id,
      interviewIdentity("v", { company: "Société Générale", heldOn: "2026-10-29", title: "OA Python" }).id,
      "par compte",
    );
    assert.match(a.importKey, /^[A-Za-z0-9][A-Za-z0-9._:-]{0,159}$/, "interview_import_key_check");
    assert.match(mcpImportKey("x"), /^mcp:[0-9a-f]{40}$/);
  });
});
