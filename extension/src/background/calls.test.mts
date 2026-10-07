import assert from "node:assert/strict";
import { test } from "node:test";
import { pageCall, panelPath } from "./calls.ts";

test("le script de page ne peut faire que les cinq appels de son remplissage", () => {
  for (const [method, path] of [["GET", ""], ["PATCH", ""], ["POST", "/survey"], ["POST", "/submitted"], ["PUT", "/fields/first_name"], ["PUT", `/fields/${encodeURIComponent("job_application[first_name]")}`], ["PUT", `/fields/${encodeURIComponent("page:ft_employment_start_month")}`]] as const) {
    assert.equal(pageCall(method, path), true, `${method} ${path}`);
  }
});

test("autre méthode, autre route, ou un chemin qui sortirait du remplissage : refusé", () => {
  for (const [method, path] of [
    ["POST", ""], ["PUT", ""], ["GET", "/survey"], ["PUT", "/submitted"], ["POST", "/abandon"], ["POST", "/fields/first_name/review"], ["GET", "/fields"],
    // Le moteur d'adresses lit « \ » comme « / » et « %2e%2e » comme « .. ».
    ["PUT", "/fields/..\\..\\..\\batches"], ["PUT", "/fields/.."], ["PUT", "/fields/%2e%2e"], ["PUT", "/fields/%2E%2e%5c..%5cbatches"], ["PUT", "/fields/."],
    ["PUT", "/fields/a/b"], ["PUT", "/fields/a?x=1"], ["PUT", "/fields/a#x"], ["PUT", "/fields/"], ["PUT", "/fields/%"], ["PUT", "//evil.example/x"],
  ] as const) {
    assert.equal(pageCall(method, path), false, `${method} ${path}`);
  }
});

test("le panneau ne sort pas de l'API du copilote", () => {
  for (const path of ["/runs?live=1", "/runs/0d0c0b0a-0000-4000-8000-000000000001", "/runs/0d0c0b0a-0000-4000-8000-000000000001/fields/q_school/review", "/config"]) assert.equal(panelPath(path), true, path);
  for (const path of ["", "runs", "//evil.example/x", "/runs/..", "/runs/%2e%2e/x", "/runs/a\\..\\..\\x", "/../auth/verify", "/runs/x#y"]) assert.equal(panelPath(path), false, path);
});
