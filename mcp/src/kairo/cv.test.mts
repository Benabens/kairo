/**
 * Témoin de la copie des règles de « Mon CV » (`npm run sync:cv`) : la copie versionnée du MCP est
 * celle du code de l'app, et `ci-mcp` se lance quand l'un de ses fichiers change. Puis quelques
 * cas rejoués des deux côtés (app et copie) : la même Fiche, le même plan du Crible.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { cvRules } from "./cv.js";

const MCP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const APP_LIB = path.resolve(MCP, "..", "app", "src", "lib");
// Le MCP livré seul (image `mcp/`) n'a pas l'app à côté : ces témoins ne tournent que dans le dépôt.
const absent = !existsSync(APP_LIB);

describe("règles de Mon CV (copie de l'app)", () => {
  it("la copie est à jour (sinon : npm run sync:cv)", { skip: absent }, async () => {
    const sync = (await import(pathToFileURL(path.join(MCP, "scripts", "sync-cv.mts")).href)) as {
      bundleCvRules: () => Promise<string>;
      fingerprint: (s: string) => string;
      FINGERPRINT_RE: RegExp;
      CV_RULES_OUT: string;
    };
    const header = readFileSync(sync.CV_RULES_OUT, "utf8").match(sync.FINGERPRINT_RE)?.[1];
    assert.equal(header, sync.fingerprint(await sync.bundleCvRules()), "generated/cv-rules.ts est périmé : npm run sync:cv");
  });

  it("ci-mcp se lance quand l'un des fichiers copiés change (filtre de chemins)", { skip: absent }, async () => {
    const { cvRulesInputs } = (await import(pathToFileURL(path.join(MCP, "scripts", "sync-cv.mts")).href)) as {
      cvRulesInputs: () => Promise<string[]>;
    };
    const workflow = readFileSync(path.resolve(MCP, "..", ".github", "workflows", "ci-mcp.yml"), "utf8");
    const patterns = [...workflow.matchAll(/^\s*-\s*"(app\/[^"]+)"/gm)].map((m) => m[1]);
    const covered = (f: string) => patterns.some((p) => (p.endsWith("/**") ? f.startsWith(p.slice(0, -2)) : f === p));
    const inputs = await cvRulesInputs();
    assert.ok(inputs.includes("app/src/lib/cv/fiche.ts") && inputs.includes("app/src/lib/cv/pdf.ts"));
    assert.deepEqual(
      inputs.filter((f) => !covered(f)),
      [],
      "ajoute ces fichiers aux `paths` de .github/workflows/ci-mcp.yml",
    );
  });

  it("la copie range la même Fiche et le même plan du Crible que l'app", { skip: absent }, async () => {
    const fiche = (await import(pathToFileURL(path.join(APP_LIB, "cv", "fiche.ts")).href)) as { ficheView: typeof cvRules.ficheView };
    const adapt = (await import(pathToFileURL(path.join(APP_LIB, "cv", "adapt.ts")).href)) as {
      basePlan: typeof cvRules.basePlan;
      parseAdaptation: typeof cvRules.parseAdaptation;
    };
    const sheet = {
      notes: "Les capteurs envoyaient des CSV.",
      story: {},
      figures: [],
      links: [],
      diagram: null,
      questions: [],
      pitfalls: [],
      dontClaim: [],
      seen: [],
      items: [],
    };
    const line = {
      id: "b1",
      kind: "bullet",
      section: "Experience",
      parentId: "xp",
      text: "Built the pipeline in Python, 40% faster",
      sheet,
    };
    const lines = [{ id: "xp", kind: "experience", section: "Experience", parentId: null, text: "NanoSynex — Intern", sheet }, line];
    const input = {
      line,
      lines,
      fiche: [
        {
          key: "results:1",
          part: "results",
          text: "Pipeline 40 % plus rapide, 3 fois moins de pannes.",
          sources: [{ ref: "msg:m1", quote: "pipeline" }],
        },
      ],
      messages: [
        {
          id: "m1",
          author: "person" as const,
          via: "keyboard",
          kind: null,
          title: null,
          body: "J'ai écrit le pipeline.",
          createdAt: "2026-11-02",
        },
      ],
    };
    assert.deepEqual(cvRules.ficheView(structuredClone(input)), fiche.ficheView(structuredClone(input)));
    const row = {
      id: "c1",
      scope: "base",
      base: lines.map((l, i) => ({ id: l.id, position: i, kind: l.kind, section: l.section, parent_id: l.parentId, text: l.text })),
      jury_status: "done",
      objections: [
        {
          id: "o1",
          line: "b1",
          severity: "important",
          judges: ["manager"],
          reasons: [{ judge: "manager", reason: "Flou." }],
          correction: { action: "clarify", text: "Built the Python pipeline", unsourced: [], from: {} },
        },
      ],
      decisions: { o1: { choice: "keep" } },
    };
    assert.deepEqual(cvRules.basePlan(cvRules.parseAdaptation(row)), adapt.basePlan(adapt.parseAdaptation(row)));
  });
});
