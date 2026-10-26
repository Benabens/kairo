"use client";

/**
 * Le moteur Python de « S'entraîner », côté page : un Web Worker (Pyodide) démarré à l'arrivée
 * sur l'exercice, jamais avant. Un lancement qui dépasse 20 secondes (boucle sans fin) ou que la
 * personne arrête : le worker est arrêté net puis relancé — la page ne gèle jamais.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { HARNESS_PY, parseRun, type RunResult } from "@/lib/interviews/harness";

export const RUN_TIMEOUT_MS = 20_000;
const WORKER_URL = "/practice/python-worker.js";

export type Engine =
  | { status: "loading" }
  | { status: "ready"; versions: { python: string; pandas: string; numpy: string } }
  | { status: "failed" };

const stopped = (error: string, status: RunResult["status"]): RunResult => ({
  status, results: [], passed: 0, failed: 0, output: "", error, durationMs: 0,
});

export function usePython() {
  const worker = useRef<Worker | null>(null);
  const pending = useRef(new Map<number, (r: RunResult) => void>());
  const seq = useRef(0);
  const [engine, setEngine] = useState<Engine>({ status: "loading" });

  const start = useCallback(() => {
    worker.current?.terminate();
    setEngine({ status: "loading" });
    let w: Worker;
    try {
      w = new Worker(WORKER_URL);
    } catch {
      setEngine({ status: "failed" });
      return;
    }
    w.onmessage = (event: MessageEvent) => {
      const d = (event.data ?? {}) as { type?: string; id?: number; raw?: string; versions?: { python: string; pandas: string; numpy: string } };
      if (d.type === "ready" && d.versions) setEngine({ status: "ready", versions: d.versions });
      else if (d.type === "failed") setEngine({ status: "failed" });
      else if (d.type === "result" && typeof d.id === "number") {
        const done = pending.current.get(d.id);
        pending.current.delete(d.id);
        done?.(parseRun(String(d.raw ?? "")));
      }
    };
    w.onerror = () => setEngine({ status: "failed" });
    w.postMessage({ type: "init", harness: HARNESS_PY });
    worker.current = w;
  }, []);

  useEffect(() => {
    start();
    const waiting = pending.current;
    return () => {
      worker.current?.terminate();
      worker.current = null;
      waiting.clear();
    };
  }, [start]);

  /** Arrête ce qui tourne (et relance le moteur) : chaque lancement en attente reçoit `result`. */
  const interrupt = useCallback((result: RunResult) => {
    for (const done of pending.current.values()) done(result);
    pending.current.clear();
    start();
  }, [start]);

  const run = useCallback((code: string, tests: string): Promise<RunResult> => {
    const w = worker.current;
    if (!w) return Promise.resolve(stopped("Python n'est pas prêt.", "error"));
    return new Promise((resolve) => {
      const id = ++seq.current;
      const timer = window.setTimeout(() => {
        if (pending.current.has(id)) interrupt(stopped("Arrêté après 20 s : une boucle sans fin ?", "timeout"));
      }, RUN_TIMEOUT_MS);
      pending.current.set(id, (r) => {
        window.clearTimeout(timer);
        resolve(r);
      });
      w.postMessage({ type: "run", id, code, tests });
    });
  }, [interrupt]);

  const stop = useCallback(() => interrupt(stopped("Exécution arrêtée.", "error")), [interrupt]);

  return { engine, run, stop, retry: start };
}
