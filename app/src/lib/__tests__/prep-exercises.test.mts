/**
 * Les exercices INVENTÉS du catalogue sont jouables : la solution de référence (gardée ici,
 * jamais montrée dans l'app) fait passer leurs tests d'exemple, et le code de départ les fait
 * échouer. Exécutés par le harnais de « S'entraîner » dans un vrai Python ; ceux qui demandent
 * pandas / numpy sont sautés quand le Python de la machine ne les a pas (il les a dans le
 * scraper : KAIRO_PYTHON=../scraper/.venv/bin/python).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { HARNESS_PY, parseRun } from "../interviews/harness.ts";
import { CATALOG } from "../prep/catalog.ts";
import { catalogStarter } from "../prep/catalog.ts";
import { SOLUTIONS } from "./prep-solutions.mts";

const candidates = [process.env.KAIRO_PYTHON, "../scraper/.venv/bin/python", "python3", "python"].filter((b): b is string => Boolean(b));
const python = candidates.find((bin) => spawnSync(bin, ["--version"]).status === 0);
const has = (module: string) => Boolean(python) && spawnSync(python!, ["-c", `import ${module}`]).status === 0;
const scientific = has("pandas") && has("numpy");

function run(code: string, tests: string) {
  const driver = `${HARNESS_PY}\nimport sys, json\nargs = json.loads(sys.stdin.read())\nprint(kairo_run(args["code"], args["tests"], 10000))`;
  const res = spawnSync(python!, ["-c", driver], { input: JSON.stringify({ code, tests }), encoding: "utf8" });
  assert.equal(res.status, 0, res.stderr);
  return parseRun(res.stdout.trim());
}

test("chaque exercice inventé a sa solution de référence", () => {
  assert.deepEqual(CATALOG.exercises.map((e) => e.key).filter((k) => !SOLUTIONS[k]), []);
});

for (const ex of CATALOG.exercises) {
  const needsScience = /pandas|numpy/.test(ex.imports.join(" ") + ex.exampleTests);
  test(`« ${ex.title} » : la référence passe ses tests, le code de départ non`, { skip: !python || (needsScience && !scientific) }, () => {
    const good = run(SOLUTIONS[ex.key], ex.exampleTests);
    assert.equal(good.status, "passed", JSON.stringify(good));
    const starter = run(catalogStarter(ex), ex.exampleTests);
    assert.notEqual(starter.status, "passed");
    assert.ok(starter.results.length > 0, "les tests d'exemple se lancent contre le code de départ");
  });
}
