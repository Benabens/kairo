/**
 * Le harnais Python du mode « S'entraîner » : il exécute le code de la personne, puis SES tests
 * (chaque fonction `test…` qu'elle écrit, dans l'ordre), et rend un résultat JSON. Il tourne dans
 * Pyodide, dans un Web Worker du navigateur de la personne (`public/practice/python-worker.js`) :
 * aucun serveur n'exécute jamais ce code. Le même source est testé avec un vrai Python
 * (`__tests__/interviews-harness.test.mts`).
 *
 * Le minuteur d'arrêt (boucle infinie) vit côté navigateur : le worker est arrêté puis relancé.
 */
import type { AttemptStatus, TestResult } from "./model";

export const HARNESS_PY = String.raw`
import inspect as _k_inspect
import io as _k_io
import json as _k_json
import linecache as _k_linecache
import sys as _k_sys
import time as _k_time
import traceback as _k_traceback

_K_FILES = ("solution.py", "tests.py")
_K_MESSAGE_MAX = 2000


def _k_register(name, source):
    _k_linecache.cache[name] = (len(source), None, source.splitlines(True), name)


def _k_where(exc):
    if isinstance(exc, SyntaxError) and exc.filename in _K_FILES:
        return f" ({exc.filename}, ligne {exc.lineno})"
    frames = [f for f in _k_traceback.extract_tb(exc.__traceback__) if f.filename in _K_FILES]
    if not frames:
        return ""
    last = frames[-1]
    return f" ({last.filename}, ligne {last.lineno})"


def _k_error(exc):
    head = f"{type(exc).__name__}: {exc}" if str(exc) else type(exc).__name__
    if isinstance(exc, SyntaxError):
        head = f"SyntaxError: {exc.msg}"
    return (head + _k_where(exc))[:_K_MESSAGE_MAX]


def _k_assertion(exc):
    if str(exc):
        return str(exc)[:_K_MESSAGE_MAX]
    frames = [f for f in _k_traceback.extract_tb(exc.__traceback__) if f.filename in _K_FILES]
    if frames and frames[-1].line:
        return (frames[-1].line.strip() + _k_where(exc))[:_K_MESSAGE_MAX]
    return "Assertion fausse" + _k_where(exc)


def kairo_run(code, tests, max_output=10000):
    started = _k_time.perf_counter()
    out = _k_io.StringIO()
    saved = (_k_sys.stdout, _k_sys.stderr, _k_sys.stdin)
    _k_sys.stdout = _k_sys.stderr = out
    _k_sys.stdin = _k_io.StringIO("")
    _k_register("solution.py", code or "")
    _k_register("tests.py", tests or "")
    namespace = {"__name__": "__main__"}
    results = []
    status = None
    error = None
    try:
        try:
            exec(compile(code or "", "solution.py", "exec"), namespace)
        except BaseException as exc:
            status, error = "error", _k_error(exc)
        if status is None:
            before = set(namespace)
            try:
                exec(compile(tests or "", "tests.py", "exec"), namespace)
            except BaseException as exc:
                status, error = "error", _k_error(exc)
        if status is None:
            names = [n for n, v in namespace.items()
                     if n.startswith("test") and n not in before and _k_inspect.isfunction(v)]
            for name in names[:200]:
                try:
                    namespace[name]()
                    results.append({"name": name, "status": "passed", "message": None})
                except AssertionError as exc:
                    results.append({"name": name, "status": "failed", "message": _k_assertion(exc)})
                except BaseException as exc:
                    results.append({"name": name, "status": "error", "message": _k_error(exc)})
            if not results:
                status = "no_tests"
            elif all(r["status"] == "passed" for r in results):
                status = "passed"
            else:
                status = "failed"
    finally:
        _k_sys.stdout, _k_sys.stderr, _k_sys.stdin = saved
    output = out.getvalue()
    if len(output) > max_output:
        output = output[:max_output] + "\n… (sortie coupée)"
    passed = sum(1 for r in results if r["status"] == "passed")
    return _k_json.dumps({
        "status": status,
        "results": results,
        "passed": passed,
        "failed": len(results) - passed,
        "output": output,
        "error": error,
        "durationMs": round((_k_time.perf_counter() - started) * 1000),
    })
`;

export interface RunResult {
  status: AttemptStatus;
  results: TestResult[];
  passed: number;
  failed: number;
  output: string;
  /** L'erreur qui a empêché les tests (solution ou fichier de tests qui ne se lit pas). */
  error: string | null;
  durationMs: number;
}

const UNREADABLE: RunResult = {
  status: "error", results: [], passed: 0, failed: 0, output: "", error: "Le moteur Python a rendu une réponse illisible.", durationMs: 0,
};

/** Lit la réponse du harnais ; tout ce qui n'a pas sa forme est une erreur, jamais un succès. */
export function parseRun(raw: string): RunResult {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return UNREADABLE;
  }
  const d = (data ?? {}) as Record<string, unknown>;
  const status = d.status;
  if (status !== "passed" && status !== "failed" && status !== "error" && status !== "no_tests") return UNREADABLE;
  const results: TestResult[] = Array.isArray(d.results)
    ? d.results.flatMap((r) => {
        const x = (r ?? {}) as Record<string, unknown>;
        if (typeof x.name !== "string" || (x.status !== "passed" && x.status !== "failed" && x.status !== "error")) return [];
        return [{ name: x.name, status: x.status, message: typeof x.message === "string" ? x.message : null }];
      })
    : [];
  const passed = results.filter((r) => r.status === "passed").length;
  return {
    status,
    results,
    passed,
    failed: results.length - passed,
    output: typeof d.output === "string" ? d.output : "",
    error: typeof d.error === "string" ? d.error : null,
    durationMs: typeof d.durationMs === "number" ? d.durationMs : 0,
  };
}
