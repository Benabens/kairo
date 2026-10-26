/**
 * Hôte MCP Apps simulé pour les tests de rendu (jsdom) : charge le HTML d'une vue dans une fenêtre
 * dont le `parent` est la fenêtre de l'hôte, répond à `ui/initialize`, relaie `tools/call` (au
 * vrai moteur Kairo sur les fixtures, au choix du test), enregistre `ui/open-link`, et pousse
 * `tool-input` / `tool-result` comme le ferait Claude. Hors `dist/` (extension `.mts`).
 */
import { JSDOM } from "jsdom";

type Json = Record<string, unknown>;

export interface FakeHostOptions {
  hostContext?: Json;
  hostCapabilities?: Json;
  /** Relais `tools/call` (résultat MCP brut). Sans lui, l'hôte répond par une erreur. */
  callTool?(name: string, args: Json): Promise<Json>;
  /** Ne répond pas à `ui/initialize` (page ouverte hors hôte). */
  silent?: boolean;
}

export interface FakeHost {
  window: JSDOM["window"];
  document: Document;
  /** Tous les messages reçus de la vue, dans l'ordre. */
  received: Json[];
  notify(method: string, params?: Json): void;
  request(method: string, params?: Json): Promise<Json>;
  /** Attend qu'une condition devienne vraie (sondage court). */
  until<T>(fn: () => T | undefined | null | false, what: string, timeoutMs?: number): Promise<T>;
  /** Requêtes / notifications de la vue d'une méthode donnée. */
  messages(method: string): Json[];
  close(): void;
}

export const DEFAULT_CAPS: Json = { openLinks: {}, serverTools: {}, logging: {} };

export async function openView(html: string, opts: FakeHostOptions = {}): Promise<FakeHost> {
  const host = new JSDOM("<!doctype html><title>hôte</title>");
  const received: Json[] = [];
  let hostId = 1000;
  const waiting = new Map<number, (v: Json) => void>();

  const view = new JSDOM(html, {
    runScripts: "dangerously",
    pretendToBeVisual: true,
    url: "https://sandbox.example/",
    beforeParse(w) {
      Object.defineProperty(w, "parent", { value: host.window, configurable: true });
    },
  });

  const toView = (data: Json) => view.window.dispatchEvent(new view.window.MessageEvent("message", { data, source: host.window as never }));
  const reply = (id: unknown, result: Json) => toView({ jsonrpc: "2.0", id, result });
  const fail = (id: unknown, message: string) => toView({ jsonrpc: "2.0", id, error: { code: -32000, message } });

  host.window.addEventListener("message", (e: MessageEvent) => {
    // Clone structuré comme un vrai postMessage (les objets de la vue viennent d'un autre royaume).
    const m = JSON.parse(JSON.stringify(e.data)) as Json;
    received.push(m);
    if (typeof m.method !== "string") {
      // Réponse de la vue à une requête de l'hôte.
      const done = waiting.get(m.id as number);
      if (done) {
        waiting.delete(m.id as number);
        done(m);
      }
      return;
    }
    if (m.id === undefined) return;
    const params = (m.params ?? {}) as Json;
    switch (m.method) {
      case "ui/initialize":
        if (!opts.silent) {
          reply(m.id, {
            protocolVersion: "2026-01-26",
            hostInfo: { name: "fake-host", version: "0.0.0" },
            hostCapabilities: opts.hostCapabilities ?? DEFAULT_CAPS,
            hostContext: { theme: "dark", timeZone: "UTC", locale: "fr-FR", displayMode: "inline", ...opts.hostContext },
          });
        }
        break;
      case "tools/call":
        if (!opts.callTool) fail(m.id, "tools/call non relayé");
        else
          void opts
            .callTool(String(params.name), (params.arguments ?? {}) as Json)
            .then((r) => reply(m.id, r))
            .catch((err: Error) => fail(m.id, err.message));
        break;
      case "ui/open-link":
        reply(m.id, {});
        break;
      case "ui/request-display-mode":
        reply(m.id, { mode: params.mode });
        break;
      default:
        fail(m.id, `non géré : ${m.method}`);
    }
  });

  const fh: FakeHost = {
    window: view.window,
    document: view.window.document,
    received,
    notify: (method, params = {}) => toView({ jsonrpc: "2.0", method, params }),
    request(method, params = {}) {
      const id = hostId++;
      return new Promise((resolve) => {
        waiting.set(id, resolve);
        toView({ jsonrpc: "2.0", id, method, params });
      });
    },
    async until(fn, what, timeoutMs = 2000) {
      const start = Date.now();
      for (;;) {
        const v = fn();
        if (v) return v;
        if (Date.now() - start > timeoutMs) throw new Error(`Délai dépassé : ${what}`);
        await new Promise((r) => setTimeout(r, 5));
      }
    },
    messages: (method) => received.filter((m) => m.method === method),
    close() {
      view.window.close();
      host.window.close();
    },
  };
  if (!opts.silent) await fh.until(() => fh.messages("ui/notifications/initialized").length > 0, "ui/notifications/initialized");
  return fh;
}

/** Ouvre la vue et lui donne le résultat d'un outil, comme l'hôte après `tools/call`. */
export async function showResult(html: string, args: Json, result: Json, opts: FakeHostOptions = {}): Promise<FakeHost> {
  const fh = await openView(html, opts);
  fh.notify("ui/notifications/tool-input", { arguments: args });
  fh.notify("ui/notifications/tool-result", result);
  return fh;
}
