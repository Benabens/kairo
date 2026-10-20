"""Le harnais Python de « S'entraîner » — COPIE EXACTE de `app/src/lib/interviews/harness.ts`
(`HARNESS_PY`), tenue par le test témoin `app/src/lib/__tests__/interviews-harness.test.mts`.
Ici, il vérifie qu'un exercice inventé est jouable (`practice_variants.py`) ; là-bas, il tourne dans
Pyodide. Une règle changée là-bas se reporte ici.
"""

# fmt: off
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
