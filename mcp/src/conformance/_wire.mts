/**
 * Les deux transports RÉELS vus par un client, pour les suites de conformance :
 *
 * - legacy (2025-11-25) : le `Client` officiel du SDK, sur `StdioClientTransport` (processus
 *   enfant `_stdio-server.mts`) ou `StreamableHTTPClientTransport` (serveur HTTP du banc, jeton
 *   signé localement). Le client valide chaque résultat avec ses schémas Zod : c'est le cœur du test ;
 * - moderne (2026-07-28) : le SDK ne le parle pas → JSON-RPC brut, une ligne par message (stdio)
 *   ou un POST par requête avec les en-têtes `MCP-Protocol-Version` / `Mcp-Method` / `Mcp-Name`.
 *
 * Toute attente a un délai (`TIMEOUT_MS`) : un serveur enfant qui plante au démarrage fait échouer
 * le test au lieu de le laisser pendre (demande du module B, docs/ecriture.md § 5.6).
 */
import { type ChildProcessWithoutNullStreams, spawn } from "node:child_process";
import path from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { Transport } from "@modelcontextprotocol/sdk/shared/transport.js";
import { ElicitRequestSchema, type ElicitResult } from "@modelcontextprotocol/sdk/types.js";
import { META } from "../core/protocol.js";
import { type BancHttp, startBancHttp } from "./_http.mjs";

export type Json = Record<string, unknown>;
export type TransportKind = "stdio" | "http";
export const TRANSPORTS: TransportKind[] = ["stdio", "http"];
export const MODERN = "2026-07-28";
export const TIMEOUT_MS = 10_000;

const here = path.dirname(fileURLToPath(import.meta.url));
const STDIO_ARGS = ["--import", "tsx", path.join(here, "_stdio-server.mts")];

function withTimeout<T>(p: Promise<T>, what: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const t = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`délai dépassé (${TIMEOUT_MS} ms) : ${what}`)), TIMEOUT_MS);
  });
  return Promise.race([p, t]).finally(() => clearTimeout(timer));
}

// ---------------------------------------------------------------- legacy (client officiel du SDK)

export interface LegacyEnd {
  client: Client;
  /** Réponse du client à la prochaine `elicitation/create` (défaut : refus). */
  answer: (message: string) => ElicitResult;
  asked: string[];
  /** Messages bruts reçus du serveur depuis la connexion (après `initialize`). */
  raw: Json[];
  /** Banc HTTP (même processus) : accès direct à la base, pour vérifier « rien d'écrit ». */
  http?: BancHttp;
  close(): Promise<void>;
}

export async function openLegacy(kind: TransportKind): Promise<LegacyEnd> {
  const client = new Client({ name: "conformance-legacy", version: "0" }, { capabilities: { elicitation: { form: {} } } });
  const end: LegacyEnd = {
    client,
    answer: () => ({ action: "decline" }),
    asked: [],
    raw: [],
    close: async () => {},
  };
  client.setRequestHandler(ElicitRequestSchema, async (req) => {
    end.asked.push(req.params.message);
    return end.answer(req.params.message);
  });
  const tap = (transport: Transport) => {
    // Messages BRUTS reçus du serveur (avant les schémas du client), pour l'inventaire des champs 2026.
    const original = transport.onmessage;
    transport.onmessage = (msg, extra) => {
      end.raw.push(msg as Json);
      original?.(msg, extra);
    };
  };
  if (kind === "stdio") {
    const transport = new StdioClientTransport({ command: process.execPath, args: STDIO_ARGS, stderr: "ignore" });
    await withTimeout(client.connect(transport), "stdio");
    tap(transport);
    end.close = () => client.close();
  } else {
    const http = await startBancHttp();
    const token = await http.token();
    const transport = new StreamableHTTPClientTransport(new URL(http.url), {
      requestInit: { headers: { authorization: `Bearer ${token}` } },
    });
    await withTimeout(client.connect(transport), "http");
    tap(transport);
    end.http = http;
    end.close = async () => {
      await client.close();
      await http.close();
    };
  }
  return end;
}

// ---------------------------------------------------------------- moderne (JSON-RPC brut)

export interface WireResponse {
  /** Statut HTTP (absent en stdio). */
  status?: number;
  result?: Json;
  error?: { code: number; message: string; data?: Json };
}

export interface SendOptions {
  /** Capacités client déclarées dans `_meta` (défaut : élicitation formulaire + Tasks). */
  caps?: Json;
  /** `_meta` complet à la place de celui par défaut (champs manquants, version legacy…). */
  meta?: Json;
  /** HTTP : en-têtes remplacés / ajoutés (`null` = retiré). */
  headers?: Record<string, string | null>;
}

export const FULL_CAPS: Json = { elicitation: { form: {} }, extensions: { "io.modelcontextprotocol/tasks": {} } };

export function modernMeta(caps: Json = FULL_CAPS): Json {
  return {
    [META.protocolVersion]: MODERN,
    [META.clientCapabilities]: caps,
    [META.clientInfo]: { name: "conformance-moderne", version: "0" },
  };
}

export interface ModernEnd {
  kind: TransportKind;
  send(method: string, params?: Json, opts?: SendOptions): Promise<WireResponse>;
  http?: BancHttp;
  close(): Promise<void>;
}

let nextId = 1;

function requestOf(method: string, params: Json, opts: SendOptions): { id: number; body: Json } {
  const id = nextId++;
  const meta = opts.meta ?? { ...modernMeta(opts.caps), ...((params._meta as Json | undefined) ?? {}) };
  return { id, body: { jsonrpc: "2.0", id, method, params: { ...params, _meta: meta } } };
}

export async function openModern(kind: TransportKind): Promise<ModernEnd> {
  if (kind === "stdio") return openModernStdio();
  const http = await startBancHttp();
  const token = await http.token();
  return {
    kind,
    http,
    async send(method, params = {}, opts = {}) {
      const { body } = requestOf(method, params, opts);
      const p = (body.params ?? {}) as Json;
      const name =
        method === "resources/read"
          ? p.uri
          : method === "tools/call" || method === "prompts/get"
            ? p.name
            : method.startsWith("tasks/")
              ? p.taskId
              : undefined;
      const headers: Record<string, string> = {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        "mcp-protocol-version": MODERN,
        "mcp-method": method,
        ...(typeof name === "string" && { "mcp-name": name }),
        authorization: `Bearer ${token}`,
      };
      for (const [k, v] of Object.entries(opts.headers ?? {})) {
        if (v === null) delete headers[k];
        else headers[k] = v;
      }
      const r = await withTimeout(fetch(http.url, { method: "POST", headers, body: JSON.stringify(body) }), `${method} (http)`);
      const text = await r.text();
      const msg = (text ? JSON.parse(text) : {}) as WireResponse;
      return { status: r.status, result: msg.result, error: msg.error };
    },
    close: () => http.close(),
  };
}

async function openModernStdio(): Promise<ModernEnd> {
  const child: ChildProcessWithoutNullStreams = spawn(process.execPath, STDIO_ARGS, { stdio: ["pipe", "pipe", "pipe"] });
  child.stderr.resume();
  const waiters = new Map<number, (v: WireResponse) => void>();
  createInterface({ input: child.stdout }).on("line", (line) => {
    const msg = JSON.parse(line) as { id?: number } & WireResponse;
    if (typeof msg.id === "number") waiters.get(msg.id)?.({ result: msg.result, error: msg.error });
  });
  const exited = new Promise<never>((_, reject) => child.once("exit", (code) => reject(new Error(`serveur stdio arrêté (code ${code})`))));
  exited.catch(() => {});
  return {
    kind: "stdio",
    async send(method, params = {}, opts = {}) {
      const { id, body } = requestOf(method, params, opts);
      const answer = new Promise<WireResponse>((resolve) => waiters.set(id, resolve));
      child.stdin.write(`${JSON.stringify(body)}\n`);
      try {
        return await withTimeout(Promise.race([answer, exited]), `${method} (stdio)`);
      } finally {
        waiters.delete(id);
      }
    },
    async close() {
      child.stdin.end();
      child.kill();
    },
  };
}

/** Clés 2026 qui ne doivent JAMAIS apparaître dans une réponse legacy (à quelque profondeur que ce soit du résultat). */
export const MODERN_ONLY_KEYS = ["resultType", "ttlMs", "cacheScope", META.serverInfo, "requestState", "inputRequests", "execution"];

export function modernKeysIn(value: unknown, at = "$"): string[] {
  if (Array.isArray(value)) return value.flatMap((v, i) => modernKeysIn(v, `${at}[${i}]`));
  if (!value || typeof value !== "object") return [];
  return Object.entries(value as Json).flatMap(([k, v]) => [
    ...(MODERN_ONLY_KEYS.includes(k) ? [`${at}.${k}`] : []),
    // Le texte d'une ressource / d'un prompt n'est pas une structure du protocole.
    ...(k === "text" || k === "blob" || k === "inputSchema" || k === "outputSchema" ? [] : modernKeysIn(v, `${at}.${k}`)),
  ]);
}
