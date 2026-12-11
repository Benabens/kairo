/**
 * Le point d'entrée HTTP démarre en processus réel (même commande que l'image Docker, à tsx
 * près : `node dist/http-server.js`) et refuse de démarrer sans ses garde-fous. Aucun appel à
 * Supabase : seuls /healthz, les métadonnées RFC 9728 et `server/discover` (anonyme) sont sondés.
 */
import assert from "node:assert/strict";
import { type ChildProcess, spawn } from "node:child_process";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { darkOpaque, readPng } from "./testing/png.js";
import { PUBLIC_FILES } from "./transport/http/icons.js";

const entry = path.join(path.dirname(fileURLToPath(import.meta.url)), "http-server.ts");

const ENV = {
  KAIRO_SUPABASE_URL: "https://ref-test.supabase.co",
  KAIRO_SUPABASE_ANON_KEY: "sb_publishable_test",
  KAIRO_MCP_STATE_KEY: Buffer.alloc(32, 3).toString("base64"),
  KAIRO_MCP_DB_PROOF: Buffer.alloc(32, 9).toString("base64"),
  KAIRO_MCP_PUBLIC_URL: "http://localhost/mcp",
  KAIRO_MCP_ALLOWED_HOSTS: "127.0.0.1",
  PORT: "0",
};

function start(env: Record<string, string | undefined>): {
  child: ChildProcess;
  ready: Promise<string>;
  exit: Promise<number | null>;
  stderr: () => string;
} {
  const child = spawn(process.execPath, ["--import", "tsx", entry], {
    env: { PATH: process.env.PATH, HOME: process.env.HOME, ...env },
    stdio: ["ignore", "ignore", "pipe"],
  });
  let err = "";
  const ready = new Promise<string>((resolve, reject) => {
    child.stderr?.on("data", (d: Buffer) => {
      err += d.toString();
      const m = /"address":"(http:\/\/[^"]+)"/.exec(err);
      if (m) resolve(m[1]);
    });
    child.on("exit", () => reject(new Error(`sorti avant d'être prêt : ${err}`)));
  });
  ready.catch(() => {});
  const exit = new Promise<number | null>((resolve) => child.on("exit", (code) => resolve(code)));
  return { child, ready, exit, stderr: () => err };
}

describe("entrée HTTP (dist/http-server.js)", () => {
  it("démarre, répond à /healthz, aux métadonnées et à server/discover ; s'arrête sur SIGTERM", async () => {
    const p = start(ENV);
    try {
      const base = await p.ready;
      const port = new URL(base).port;
      const health = await fetch(`http://127.0.0.1:${port}/healthz`);
      assert.equal(health.status, 200);
      const prm = (await (await fetch(`http://127.0.0.1:${port}/.well-known/oauth-protected-resource/mcp`)).json()) as Record<
        string,
        unknown
      >;
      assert.deepEqual(prm.authorization_servers, ["https://ref-test.supabase.co/auth/v1"]);
      assert.equal(prm.resource, "http://localhost/mcp");
      assert.equal(prm.resource_documentation, "https://app.kairocareer.app/mcp");
      // Accueil et logo (mcp/public/) : servis sans compte, cache court, type exact, PNG à coins pleins.
      for (const [path, [, type]] of Object.entries(PUBLIC_FILES)) {
        const r = await fetch(`http://127.0.0.1:${port}${path}`);
        assert.equal(r.status, 200, path);
        assert.equal(r.headers.get("content-type"), type, path);
        assert.equal(r.headers.get("cache-control"), "public, max-age=3600", path);
        const body = Buffer.from(await r.arrayBuffer());
        assert.ok(body.byteLength > 100, path);
        if (type === "image/png") {
          const png = readPng(body);
          assert.equal(png.width, png.height, path);
          assert.ok(png.corners.every(darkOpaque), path);
        }
      }
      const body = {
        jsonrpc: "2.0",
        id: 1,
        method: "server/discover",
        params: { _meta: { "io.modelcontextprotocol/protocolVersion": "2026-07-28", "io.modelcontextprotocol/clientCapabilities": {} } },
      };
      const disc = await fetch(`http://127.0.0.1:${port}/mcp`, {
        method: "POST",
        headers: { "content-type": "application/json", "mcp-protocol-version": "2026-07-28", "mcp-method": "server/discover" },
        body: JSON.stringify(body),
      });
      assert.equal(disc.status, 200);
      const result = ((await disc.json()) as { result: { capabilities: { tools?: unknown } } }).result;
      assert.ok(result.capabilities.tools);
      p.child.kill("SIGTERM");
      assert.equal(await p.exit, 0);
      assert.doesNotMatch(p.stderr(), /sb_publishable_test/, "la clé n'apparaît jamais au journal");
      assert.equal(p.stderr().includes(ENV.KAIRO_MCP_DB_PROOF), false, "la preuve n'apparaît jamais au journal");
    } finally {
      p.child.kill("SIGKILL");
    }
  });

  it("refuse de démarrer sans KAIRO_MCP_STATE_KEY, ou avec une clé service_role", async () => {
    const noKey = start({ ...ENV, KAIRO_MCP_STATE_KEY: undefined });
    assert.equal(await noKey.exit, 1);
    assert.match(noKey.stderr(), /KAIRO_MCP_STATE_KEY/);
    const svc = `h.${Buffer.from(JSON.stringify({ role: "service_role" })).toString("base64url")}.s`;
    const privileged = start({ ...ENV, KAIRO_SUPABASE_ANON_KEY: svc });
    assert.equal(await privileged.exit, 1);
    assert.match(privileged.stderr(), /service_role/);
    const noProof = start({ ...ENV, KAIRO_MCP_DB_PROOF: undefined });
    assert.equal(await noProof.exit, 1);
    assert.match(noProof.stderr(), /KAIRO_MCP_DB_PROOF/);
  });
});
