/**
 * Pont vue ↔ hôte des MCP Apps (SEP-1865, `io.modelcontextprotocol/ui`, spec stable 2026-01-26) :
 * JSON-RPC 2.0 sur `postMessage`, écrit à la main plutôt que le SDK `@modelcontextprotocol/ext-apps`
 * (qui embarque le client MCP et Zod : dix fois le poids d'une vue). Formes reprises de la source :
 * `specification/2026-01-26/apps.mdx` et `src/app.ts` / `src/spec.types.ts` du dépôt ext-apps.
 *
 *   vue → hôte  : ui/initialize (puis ui/notifications/initialized), tools/call, ui/open-link,
 *                 ui/request-display-mode, ui/notifications/size-changed
 *   hôte → vue  : ui/notifications/tool-input(-partial), tool-result, tool-cancelled,
 *                 host-context-changed ; requêtes ui/resource-teardown, ping
 *
 * Seuls les messages venant de la fenêtre parente sont lus (`event.source`), jamais d'ailleurs.
 */

export const UI_PROTOCOL_VERSION = "2026-01-26";

export type Theme = "light" | "dark";
export type DisplayMode = "inline" | "fullscreen" | "pip";

export interface HostContext {
  toolInfo?: { id?: string | number; tool?: { name?: string } };
  theme?: Theme;
  styles?: { variables?: Record<string, string | undefined>; css?: { fonts?: string } };
  displayMode?: DisplayMode;
  availableDisplayModes?: string[];
  containerDimensions?: { height?: number; maxHeight?: number; width?: number; maxWidth?: number };
  locale?: string;
  timeZone?: string;
  platform?: "web" | "desktop" | "mobile";
  safeAreaInsets?: { top: number; right: number; bottom: number; left: number };
}

export interface HostCapabilities {
  openLinks?: object;
  serverTools?: object;
  serverResources?: object;
}

export interface ToolResult {
  content?: { type: string; text?: string }[];
  structuredContent?: unknown;
  isError?: boolean;
  _meta?: Record<string, unknown>;
}

export interface BridgeEvents {
  /** Arguments de l'appel d'outil (`partial` : en cours de streaming, à ne pas croire). */
  toolInput?(args: Record<string, unknown>, partial: boolean): void;
  toolResult?(result: ToolResult): void;
  toolCancelled?(reason: string): void;
  /** Contexte de l'hôte, déjà fusionné avec les changements reçus. */
  context?(ctx: HostContext): void;
  teardown?(): void;
}

type Json = Record<string, unknown>;
type Pending = { resolve(v: Json): void; reject(e: Error): void; timer: ReturnType<typeof setTimeout> };

export class HostError extends Error {
  constructor(
    message: string,
    readonly code?: number,
  ) {
    super(message);
  }
}

function isObject(v: unknown): v is Json {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

export class Bridge {
  private nextId = 1;
  private readonly pending = new Map<number, Pending>();
  private ctx: HostContext = {};
  private caps: HostCapabilities = {};
  private connected = false;

  constructor(
    private readonly host: Window,
    private readonly events: BridgeEvents,
    private readonly self: Window = window,
  ) {
    self.addEventListener("message", (e) => this.receive(e));
  }

  get context(): HostContext {
    return this.ctx;
  }

  get capabilities(): HostCapabilities {
    return this.caps;
  }

  get isConnected(): boolean {
    return this.connected;
  }

  /**
   * Poignée de main `ui/initialize`. Sans réponse dans `timeoutMs` (page ouverte hors d'un hôte),
   * rend `false` : la vue dit alors qu'il lui faut un client compatible.
   */
  async connect(appInfo: { name: string; version: string }, timeoutMs = 4000): Promise<boolean> {
    try {
      const r = await this.request(
        "ui/initialize",
        { appInfo, appCapabilities: { availableDisplayModes: ["inline", "fullscreen"] }, protocolVersion: UI_PROTOCOL_VERSION },
        timeoutMs,
      );
      this.caps = isObject(r.hostCapabilities) ? (r.hostCapabilities as HostCapabilities) : {};
      this.mergeContext(isObject(r.hostContext) ? (r.hostContext as HostContext) : {});
      this.notify("ui/notifications/initialized", {});
      this.connected = true;
      return true;
    } catch {
      return false;
    }
  }

  request(method: string, params: Json, timeoutMs = 30_000): Promise<Json> {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new HostError(`Pas de réponse de l'hôte (${method}).`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      this.host.postMessage({ jsonrpc: "2.0", id, method, params }, "*");
    });
  }

  notify(method: string, params: Json): void {
    this.host.postMessage({ jsonrpc: "2.0", method, params }, "*");
  }

  /** Rappelle un outil du serveur Kairo par l'hôte (capacité `serverTools`). */
  async callTool(name: string, args: Json): Promise<ToolResult> {
    if (!this.caps.serverTools) throw new HostError("Cet hôte ne relaie pas les appels d'outil.");
    return (await this.request("tools/call", { name, arguments: args })) as ToolResult;
  }

  /** Ouvre une adresse par l'hôte ; `false` si l'hôte ne sait pas (le lien natif prend le relais). */
  async openLink(url: string): Promise<boolean> {
    if (!this.caps.openLinks) return false;
    await this.request("ui/open-link", { url });
    return true;
  }

  canDisplay(mode: DisplayMode): boolean {
    return this.connected && (this.ctx.availableDisplayModes ?? []).includes(mode);
  }

  async requestDisplayMode(mode: DisplayMode): Promise<DisplayMode> {
    const r = await this.request("ui/request-display-mode", { mode });
    const actual = (typeof r.mode === "string" ? r.mode : (this.ctx.displayMode ?? "inline")) as DisplayMode;
    this.mergeContext({ displayMode: actual });
    return actual;
  }

  /**
   * `ui/notifications/size-changed` à chaque changement de taille du contenu (même mesure que le
   * SDK : hauteur `max-content` du document, largeur de la fenêtre), regroupé par image.
   */
  observeSize(): void {
    const doc = this.self.document.documentElement;
    let last = "";
    let scheduled = false;
    const send = () => {
      scheduled = false;
      const before = doc.style.height;
      doc.style.height = "max-content";
      const height = Math.ceil(doc.getBoundingClientRect().height);
      doc.style.height = before;
      const width = Math.ceil(this.self.innerWidth);
      const key = `${width}x${height}`;
      if (key === last) return;
      last = key;
      this.notify("ui/notifications/size-changed", { width, height });
    };
    const schedule = () => {
      if (scheduled) return;
      scheduled = true;
      if (typeof this.self.requestAnimationFrame === "function") this.self.requestAnimationFrame(send);
      else setTimeout(send, 16);
    };
    schedule();
    if (typeof ResizeObserver !== "undefined") {
      const ro = new ResizeObserver(schedule);
      ro.observe(doc);
      ro.observe(this.self.document.body);
    }
  }

  private mergeContext(patch: HostContext): void {
    this.ctx = { ...this.ctx, ...patch };
    this.events.context?.(this.ctx);
  }

  private reply(id: unknown, result: Json | null, error?: { code: number; message: string }): void {
    this.host.postMessage({ jsonrpc: "2.0", id, ...(error ? { error } : { result: result ?? {} }) }, "*");
  }

  private receive(e: MessageEvent): void {
    if (e.source !== this.host) return;
    const m: unknown = e.data;
    if (!isObject(m) || m.jsonrpc !== "2.0") return;
    const params = isObject(m.params) ? m.params : {};

    // Réponse à une de nos requêtes.
    if (typeof m.id === "number" && typeof m.method !== "string") {
      const p = this.pending.get(m.id);
      if (!p) return;
      this.pending.delete(m.id);
      clearTimeout(p.timer);
      if (isObject(m.error)) p.reject(new HostError(String(m.error.message ?? "Erreur de l'hôte."), Number(m.error.code)));
      else p.resolve(isObject(m.result) ? m.result : {});
      return;
    }
    if (typeof m.method !== "string") return;

    // Requête de l'hôte.
    if (m.id !== undefined && m.id !== null) {
      if (m.method === "ui/resource-teardown") {
        this.events.teardown?.();
        this.reply(m.id, {});
      } else if (m.method === "ping") this.reply(m.id, {});
      else this.reply(m.id, null, { code: -32601, message: `Method not found: ${m.method}` });
      return;
    }

    // Notification de l'hôte.
    switch (m.method) {
      case "ui/notifications/tool-input":
      case "ui/notifications/tool-input-partial":
        this.events.toolInput?.(isObject(params.arguments) ? params.arguments : {}, m.method.endsWith("partial"));
        break;
      case "ui/notifications/tool-result":
        this.events.toolResult?.(params as ToolResult);
        break;
      case "ui/notifications/tool-cancelled":
        this.events.toolCancelled?.(typeof params.reason === "string" ? params.reason : "");
        break;
      case "ui/notifications/host-context-changed":
        this.mergeContext(params as HostContext);
        break;
    }
  }
}
