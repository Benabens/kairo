/*
 * Kairo — le moteur Python du mode « S'entraîner » (Entretiens).
 *
 * Un Web Worker : le code de la personne tourne ICI, dans son navigateur, hors de la page
 * (pas d'accès au DOM ni aux cookies), et jamais sur un serveur de Kairo. Pyodide est chargé à
 * la demande depuis jsDelivr, version épinglée ; ses paquets (numpy, pandas) sont vérifiés par
 * Pyodide contre les empreintes de son fichier de verrouillage. La CSP de ce fichier (et d'elle
 * seule) autorise jsDelivr et la compilation WebAssembly : next.config.ts.
 *
 * Messages : { type: "init", harness } → { type: "ready", versions } | { type: "failed", error }
 *            { type: "run", id, code, tests } → { type: "result", id, raw }   (raw = JSON du harnais)
 * Une boucle sans fin : la page arrête ce worker (terminate) et en relance un.
 */
const PYODIDE_VERSION = "0.29.5";
const INDEX_URL = "https://cdn.jsdelivr.net/pyodide/v" + PYODIDE_VERSION + "/full/";
const MAX_OUTPUT = 10000;

let ready = null;

function boot(harness) {
  return (async () => {
    importScripts(INDEX_URL + "pyodide.js");
    // eslint-disable-next-line no-undef
    const pyodide = await loadPyodide({ indexURL: INDEX_URL, stdout: () => {}, stderr: () => {} });
    await pyodide.loadPackage(["numpy", "pandas"], { messageCallback: () => {}, errorCallback: () => {} });
    pyodide.runPython(harness);
    const versions = pyodide.runPython(
      "import sys as _s, numpy as _np, pandas as _pd\n" +
        "f'{_s.version_info.major}.{_s.version_info.minor}|{_pd.__version__}|{_np.__version__}'",
    );
    return { pyodide, versions };
  })();
}

self.onmessage = async (event) => {
  const msg = event.data || {};
  if (msg.type === "init") {
    if (!ready) ready = boot(String(msg.harness || ""));
    try {
      const { versions } = await ready;
      const [python, pandas, numpy] = String(versions).split("|");
      self.postMessage({ type: "ready", versions: { python, pandas, numpy } });
    } catch (err) {
      ready = null;
      self.postMessage({ type: "failed", error: String((err && err.message) || err) });
    }
    return;
  }
  if (msg.type === "run") {
    let raw;
    try {
      const { pyodide } = await ready;
      const run = pyodide.globals.get("kairo_run");
      try {
        raw = run(String(msg.code || ""), String(msg.tests || ""), MAX_OUTPUT);
      } finally {
        run.destroy();
      }
    } catch (err) {
      raw = JSON.stringify({
        status: "error", results: [], passed: 0, failed: 0, output: "",
        error: String((err && err.message) || err).slice(0, 2000), durationMs: 0,
      });
    }
    self.postMessage({ type: "result", id: msg.id, raw: String(raw) });
  }
};
