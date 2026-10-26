import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { HARNESS_PY, parseRun } from "../interviews/harness.ts";

// Le harnais tourne dans Pyodide (navigateur) ; ici, dans un vrai Python : même langage, même code.
const python = ["python3", "python"].find((bin) => spawnSync(bin, ["--version"]).status === 0);

function run(code: string, tests: string, maxOutput = 10000) {
  const driver = `${HARNESS_PY}\nimport sys, json\nargs = json.loads(sys.stdin.read())\nprint(kairo_run(args["code"], args["tests"], args["max"]))`;
  const res = spawnSync(python!, ["-c", driver], { input: JSON.stringify({ code, tests, max: maxOutput }), encoding: "utf8" });
  assert.equal(res.status, 0, res.stderr);
  return parseRun(res.stdout.trim());
}

const SOLUTION = `
def best_bid(book):
    return max(book) if book else None
`;

test("mes tests sont lancés dans l'ordre où je les écris ; un échec dit la ligne qui a cédé", { skip: !python }, () => {
  const res = run(SOLUTION, `
def test_un_carnet():
    assert best_bid([1, 3, 2]) == 3

def test_carnet_vide():
    result = best_bid([])
    assert result == 0

def test_message():
    assert best_bid([5]) == 4, "le meilleur prix est 5"

def test_qui_plante():
    best_bid(None) + 1

helper_value = 3
class TestRien:
    pass
`);
  assert.equal(res.status, "failed");
  assert.deepEqual(res.results.map((r) => [r.name, r.status]), [
    ["test_un_carnet", "passed"],
    ["test_carnet_vide", "failed"],
    ["test_message", "failed"],
    ["test_qui_plante", "error"],
  ]);
  assert.match(res.results[1].message ?? "", /assert result == 0/);
  assert.match(res.results[1].message ?? "", /tests\.py, ligne 7/);
  assert.equal(res.results[2].message, "le meilleur prix est 5");
  assert.match(res.results[3].message ?? "", /^TypeError: /);
  assert.equal(res.passed, 1);
  assert.equal(res.failed, 3);
});

test("tout passe : « passed » ; aucun test écrit : « no_tests »", { skip: !python }, () => {
  assert.equal(run(SOLUTION, "def test_ok():\n    assert best_bid([2]) == 2\n").status, "passed");
  const none = run(SOLUTION, "# rien encore\n");
  assert.equal(none.status, "no_tests");
  assert.deepEqual(none.results, []);
});

test("une erreur dans ma solution est montrée avec sa ligne, sans lancer les tests", { skip: !python }, () => {
  const res = run("def best_bid(book):\n    return max(book\n", "def test_ok():\n    assert True\n");
  assert.equal(res.status, "error");
  assert.match(res.error ?? "", /^SyntaxError: /);
  assert.match(res.error ?? "", /solution\.py, ligne 2/);
  assert.deepEqual(res.results, []);
});

test("ce que le code affiche est rendu, coupé au-delà de la limite ; input() ne bloque pas", { skip: !python }, () => {
  const res = run("print('bonjour')\nprint('x' * 50)\n", "def test_lit():\n    input()\n", 20);
  assert.equal(res.output, "bonjour\nxxxxxxxxxxxx\n… (sortie coupée)");
  assert.equal(res.results[0].status, "error");
  assert.match(res.results[0].message ?? "", /^EOFError/);
});

test("une réponse illisible du moteur est une erreur, jamais un succès", () => {
  assert.deepEqual(parseRun("pas du json"), {
    status: "error", results: [], passed: 0, failed: 0, output: "", error: "Le moteur Python a rendu une réponse illisible.", durationMs: 0,
  });
});

test("le harnais du scraper (vérification des exercices inventés) est la copie exacte de celui de l'app", async () => {
  const { readFileSync } = await import("node:fs");
  const copy = readFileSync(new URL("../../../../scraper/practice_harness.py", import.meta.url), "utf8");
  const body = copy.slice(copy.indexOf("# fmt: off\n") + "# fmt: off\n".length);
  assert.equal(body.trim(), HARNESS_PY.trim());
});
