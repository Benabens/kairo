/**
 * Entrée de TEST de l'agent de page : une fausse API de Kairo (en mémoire, dans la page) à
 * la couture du transport, et un faux calque de marques qui note ce qu'on lui demande.
 * Jamais livré dans l'extension.
 */
import type { FieldOutcome, FieldValue, PanelField, RunView } from "@kairo/lib/copilot";
import { createGreenhouseAdapter } from "./adapters/greenhouse";
import { createAgent, type AgentCommand, type AgentNotice, type MarkState, type Transport } from "./agent";

interface Call { method: string; path: string; body?: unknown }

interface FakeOptions {
  fields: PanelField[];
  state?: RunView["run"]["state"];
  /** Nombre d'interrogations pendant lesquelles le cerveau « réfléchit ». */
  thinking?: number;
  /** Clés dont la marque ne peut pas être posée. */
  unmarkable?: string[];
  /** Champs que le cerveau ajoute au relevé suivant (question conditionnelle). */
  later?: PanelField[];
  cv?: { name: string; text: string } | null;
  /** Délai de chaque appel à Kairo (ms) : le réseau, tel que la personne le vit. */
  latencyMs?: number;
  /** Le relevé gardé au clic final d'un document précédent (la personne A cliqué). */
  stash?: FieldOutcome[];
}

const world = {
  calls: [] as Call[],
  notices: [] as AgentNotice[],
  marks: {} as Record<string, MarkState>,
  cleared: 0,
  view: null as RunView | null,
  command: null as ((c: AgentCommand) => void) | null,
  stash: null as FieldOutcome[] | null,
  /** Chaque dépôt ou effacement du relevé gardé au clic, avec le nombre d'appels d'API déjà partis. */
  stashLog: [] as { op: "set" | "clear"; afterCalls: number }[],
};

function start(options: FakeOptions): Promise<void> {
  let thinking = 0;
  let surveys = 0;
  const later = options.later ?? [];
  world.calls = [];
  world.notices = [];
  world.marks = {};
  world.view = {
    run: {
      id: "run-1", applicationId: "app-1", batchId: null, position: 0, state: options.state ?? "queued", blockedReason: null,
      provider: null, openUrl: null, formUrl: null, jobRef: null, stepIndex: 0, stepCount: null, counts: null,
      job: { title: "Software Engineering Intern", company: "Acme", location: "Zurich, CH" }, createdAt: "2026-10-07T10:00:00Z",
    },
    version: "1", brain: "idle", fields: options.fields,
  };
  const view = world.view;
  world.stash = options.stash ?? null;
  world.stashLog = [];
  const transport: Transport = {
    hello: async () => ({ runId: "run-1" }),
    api: async <T,>(method: string, path: string, body?: unknown): Promise<T> => {
      if (options.latencyMs) await new Promise((r) => setTimeout(r, options.latencyMs));
      world.calls.push({ method, path, ...(body === undefined ? {} : { body: JSON.parse(JSON.stringify(body)) }) });
      if (method === "GET") {
        view.brain = thinking > 0 ? "pending" : "idle";
        thinking -= 1;
      } else if (method === "POST" && path === "/survey") {
        thinking = options.thinking ?? 0;
        surveys += 1;
        if (surveys > 1) for (const f of later.splice(0)) view.fields.push(f);
        view.run.state = "resolving";
      } else if (method === "PATCH") {
        const p = body as { state?: RunView["run"]["state"]; writes?: Record<string, { write: PanelField["write"]; reason?: PanelField["writeReason"] }> };
        if (p.state) view.run.state = p.state;
        for (const [key, w] of Object.entries(p.writes ?? {})) {
          const f = view.fields.find((x) => x.key === key);
          if (f) Object.assign(f, { write: w.write, writeReason: w.reason ?? null });
        }
      } else if (method === "PUT") {
        const f = view.fields.find((x) => `/fields/${encodeURIComponent(x.key)}` === path);
        if (f) Object.assign(f, { value: (body as { value: FieldValue }).value, state: "sure", reviewedAt: "2026-10-07T10:05:00Z" });
        // Une case que la personne décoche n'est plus « cochée par sa règle ».
        if (f) delete f.uncheck;
      } else if (method === "POST" && path === "/submitted") {
        view.run.state = "submitted";
      }
      return JSON.parse(JSON.stringify(view)) as T;
    },
    file: async () => (options.cv ? new File([options.cv.text], options.cv.name, { type: "application/pdf" }) : null),
    stash: async (value) => {
      if (value !== undefined) {
        world.stash = value;
        world.stashLog.push({ op: value === null ? "clear" : "set", afterCalls: world.calls.length });
      }
      return world.stash;
    },
    notify: (n) => void world.notices.push(n),
    onCommand: (handler) => {
      world.command = handler;
      return () => void (world.command = null);
    },
  };
  const marks = {
    mark: (key: string, _anchor: Element, state: MarkState): boolean => {
      if (options.unmarkable?.includes(key)) return false;
      world.marks[key] = state;
      return true;
    },
    has: (key: string) => key in world.marks,
    unmark: (key: string) => void delete world.marks[key],
    clear: () => {
      world.marks = {};
      world.cleared += 1;
    },
  };
  const adapter = createGreenhouseAdapter({ url: new URL(location.href), doc: document });
  return createAgent(adapter, transport, marks, { pollMs: 150, settleMs: 200 }).start().then(() => undefined);
}

const agentKit = {
  start,
  calls: () => world.calls,
  marks: () => world.marks,
  cleared: () => world.cleared,
  notices: () => world.notices,
  stash: () => world.stash,
  stashLog: () => world.stashLog,
  state: () => world.view?.run.state ?? null,
  /** Le panneau corrige un champ : le dossier change, puis « sync ». */
  panelCorrects: (key: string, value: FieldValue) => {
    const f = world.view?.fields.find((x) => x.key === key);
    if (f) Object.assign(f, { value, state: "sure", reviewedAt: "2026-10-07T10:06:00Z" });
    world.command?.({ type: "sync" });
  },
  /** Le panneau décoche une case que la règle de la personne avait cochée, puis « sync ». */
  panelUnticks: (key: string) => {
    const f = world.view?.fields.find((x) => x.key === key);
    if (f) {
      Object.assign(f, { value: false, state: "sure", reviewedAt: "2026-10-07T10:06:00Z" });
      delete f.uncheck;
    }
    world.command?.({ type: "sync" });
  },
  /** « ok » dans le panneau : le champ est relu, puis « sync ». */
  panelReviews: (key: string) => {
    const f = world.view?.fields.find((x) => x.key === key);
    if (f) f.reviewedAt = "2026-10-07T10:06:00Z";
    world.command?.({ type: "sync" });
  },
};

const root = globalThis as unknown as { __kairo?: Record<string, unknown> };
root.__kairo = Object.assign(root.__kairo ?? {}, { agent: agentKit });
