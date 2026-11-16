/**
 * Conformance 2026-07-28 (ère moderne, sans état) de bout en bout, sur les deux transports réels :
 * stdio (processus enfant, JSON-RPC ligne par ligne) et Streamable HTTP (POST + en-têtes). Le SDK
 * 1.32 ne parle pas 2026-07-28 : client maison minimal (`_wire.mts`), formes vérifiées contre
 * `schema/2026-07-28/schema.ts` et `docs/specification/2026-07-28/**` du dépôt
 * modelcontextprotocol/modelcontextprotocol, et `ext-tasks` (`specification/2026-07-28/tasks.md`).
 *
 * Une section (`describe`) = une exigence, avec sa référence. Matrice : mcp/docs/conformance.md.
 */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { MCP_APP_MIME } from "../core/capability.js";
import { META } from "../core/protocol.js";
import { OTHER_USER } from "../testing/context.js";
import { APP_IDS, IDS } from "../testing/fixtures.js";
import { NO, YES } from "../testing/write-db.js";
import { type Json, MODERN, type ModernEnd, modernMeta, openModern, TRANSPORTS, type WireResponse } from "./_wire.mjs";

const TASKS = "io.modelcontextprotocol/tasks";
const FORM_ONLY = { elicitation: { form: {} } };

function ok(r: WireResponse, what: string): Json {
  assert.equal(r.error, undefined, `${what} : ${JSON.stringify(r.error)}`);
  assert.ok(r.result, what);
  if (r.status !== undefined) assert.equal(r.status, 200, what);
  return r.result as Json;
}

function rpcError(r: WireResponse, code: number, httpStatus: number | undefined, what: string): NonNullable<WireResponse["error"]> {
  assert.equal(r.result, undefined, `${what} : résultat inattendu`);
  assert.equal(r.error?.code, code, `${what} : ${JSON.stringify(r.error)}`);
  if (r.status !== undefined && httpStatus !== undefined) assert.equal(r.status, httpStatus, `${what} : statut HTTP`);
  return r.error as NonNullable<WireResponse["error"]>;
}

function serverInfoOf(result: Json): Json {
  return (result._meta as Json)[META.serverInfo] as Json;
}

for (const kind of TRANSPORTS) {
  describe(`conformance 2026-07-28 — ${kind} — sans initialize`, () => {
    let end: ModernEnd;
    before(async () => {
      end = await openModern(kind);
    });
    after(() => end.close());

    describe("server/discover — première requête, sans initialize", () => {
      it("versions, capacités, instructions ; resultType ; cache public 1 h ; serverInfo en _meta", async () => {
        const d = ok(await end.send("server/discover"), "server/discover");
        assert.equal(d.resultType, "complete");
        const versions = d.supportedVersions as string[];
        assert.equal(versions[0], MODERN);
        assert.ok(versions.includes("2025-11-25"));
        const caps = d.capabilities as Json;
        for (const c of ["tools", "resources", "prompts", "completions"]) assert.ok(caps[c], c);
        assert.deepEqual((caps.extensions as Json)[TASKS], {});
        assert.ok(typeof d.instructions === "string" && d.instructions.length > 0);
        assert.equal(d.ttlMs, 3_600_000);
        assert.equal(d.cacheScope, "public");
        assert.equal(serverInfoOf(d).name, "kairo");
      });

      if (kind === "http") {
        it("HTTP : servi sans jeton (sonde de version) ; tout le reste exige un jeton (401)", async () => {
          ok(await end.send("server/discover", {}, { headers: { authorization: null } }), "discover anonyme");
          const r = await end.send("tools/list", {}, { headers: { authorization: null } });
          assert.equal(r.status, 401);
          assert.equal(r.error?.code, -32010);
        });
      }
    });

    describe("basic/versioning — version inconnue ou legacy en _meta → UnsupportedProtocolVersionError", () => {
      for (const version of ["2099-01-01", "2025-11-25"]) {
        it(`_meta protocolVersion ${version} → -32022 { supported, requested } (HTTP 400)`, async () => {
          const meta = { ...modernMeta(), [META.protocolVersion]: version };
          const r = await end.send("tools/list", {}, { meta, headers: { "mcp-protocol-version": version } });
          const e = rpcError(r, -32022, 400, version);
          assert.ok((e.data?.supported as string[]).includes(MODERN));
          assert.equal(e.data?.requested, version);
        });
      }
    });

    describe("basic › Per-request protocol fields — champs _meta requis", () => {
      it("clientCapabilities absent → -32602 (HTTP 400)", async () => {
        const { [META.clientCapabilities]: _drop, ...meta } = modernMeta();
        rpcError(await end.send("tools/list", {}, { meta }), -32602, 400, "sans clientCapabilities");
      });

      if (kind === "http") {
        it("HTTP : MCP-Protocol-Version 2026 sur un corps sans _meta protocolVersion → -32602 (400)", async () => {
          rpcError(await end.send("tools/list", {}, { meta: {} }), -32602, 400, "sans _meta");
        });
      }
    });

    if (kind === "http") {
      describe("basic/transports/streamable-http › Server Validation — en-têtes vs corps → HeaderMismatch", () => {
        it("Mcp-Method incohérent, Mcp-Name incohérent ou absent, MCP-Protocol-Version absent → 400 -32020", async () => {
          const call = { name: "suivi", arguments: {} };
          for (const headers of [
            { "mcp-method": "tools/list" } as Record<string, string | null>,
            { "mcp-name": "chercher" },
            { "mcp-name": null },
            { "mcp-protocol-version": null },
          ]) {
            rpcError(await end.send("tools/call", call, { headers }), -32020, 400, JSON.stringify(headers));
          }
        });

        it("Mcp-Name en sentinelle base64 décodée puis comparée ; tasks/* : Mcp-Name = taskId (ext-tasks)", async () => {
          const b64 = `=?base64?${Buffer.from("suivi").toString("base64")}?=`;
          ok(await end.send("tools/call", { name: "suivi", arguments: {} }, { headers: { "mcp-name": b64 } }), "base64");
          const taskId = "00000000-0000-4000-8000-000000000000";
          rpcError(await end.send("tasks/get", { taskId }, { headers: { "mcp-name": "autre" } }), -32020, 400, "tasks/get");
        });

        it("méthode inconnue → 404 -32601 ; ping n'existe plus en 2026-07-28 → -32601", async () => {
          rpcError(await end.send("nimporte/quoi"), -32601, 404, "inconnue");
          rpcError(await end.send("ping"), -32601, 404, "ping");
        });
      });
    }

    describe("basic › Result — resultType et serverInfo sur chaque résultat", () => {
      it("listes, appel, lecture, prompt, complétion : resultType « complete », _meta serverInfo", async () => {
        const calls: [string, Json][] = [
          ["tools/list", {}],
          ["tools/call", { name: "meilleures_offres", arguments: { limite: 1 } }],
          ["resources/list", {}],
          ["resources/templates/list", {}],
          ["resources/read", { uri: "kairo://profil" }],
          ["prompts/list", {}],
          ["prompts/get", { name: "revue_semaine", arguments: {} }],
          ["completion/complete", { ref: { type: "ref/prompt", name: "lettre_motivation" }, argument: { name: "langue", value: "e" } }],
        ];
        for (const [method, params] of calls) {
          const r = ok(await end.send(method, params), method);
          assert.equal(r.resultType, "complete", method);
          assert.equal(serverInfoOf(r).name, "kairo", method);
        }
      });

      it("tools/list moderne : outputSchema, annotations, _meta.ui des apps ; execution.taskSupport pour preparer_candidature", async () => {
        const { tools } = ok(await end.send("tools/list"), "tools/list") as { tools: Json[] };
        const byName = new Map(tools.map((t) => [t.name as string, t]));
        assert.ok(byName.get("meilleures_offres")?.outputSchema);
        assert.equal(((byName.get("suivi")?._meta as Json).ui as Json).resourceUri, "ui://kairo/pipeline");
        assert.deepEqual(byName.get("preparer_candidature")?.execution, { taskSupport: "optional" });
      });
    });

    describe("server/utilities/caching — ttlMs / cacheScope", () => {
      it("listes : 300 000 ms (tools/list : 60 000, il suit le réglage du compte), private ; resources/read : cache de la définition (donnée du compte : private) ; tools/call : aucun", async () => {
        for (const m of ["tools/list", "prompts/list", "resources/list", "resources/templates/list"]) {
          const r = ok(await end.send(m), m);
          assert.equal(r.ttlMs, m === "tools/list" ? 60_000 : 300_000, m);
          assert.equal(r.cacheScope, "private", m);
        }
        const offre = ok(await end.send("resources/read", { uri: `kairo://offres/${IDS.googleStage}` }), "read offre");
        assert.equal(offre.ttlMs, 300_000);
        assert.equal(offre.cacheScope, "private");
        const vue = ok(await end.send("resources/read", { uri: "ui://kairo/offres" }), "read vue");
        assert.equal((vue.contents as Json[])[0].mimeType, MCP_APP_MIME);
        // Vue MCP App : HTML statique, aucune donnée du compte → partageable (public, 1 h, apps/define.ts).
        assert.equal(vue.ttlMs, 3_600_000);
        assert.equal(vue.cacheScope, "public");
        const call = ok(await end.send("tools/call", { name: "suivi", arguments: {} }), "call");
        assert.equal(call.ttlMs, undefined);
        assert.equal(call.cacheScope, undefined);
      });
    });

    describe("basic/patterns/mrtr — InputRequiredResult, requestState, retour", () => {
      const params = { name: "ajouter_wishlist", arguments: { offre_id: IDS.googleStage } };

      it("1er appel : input_required + inputRequests (elicitation/create, formulaire) + requestState, sans cache", async () => {
        const r = ok(await end.send("tools/call", params, { caps: FORM_ONLY }), "1er appel");
        assert.equal(r.resultType, "input_required");
        const req = (r.inputRequests as Json).confirmer as { method: string; params: Json };
        assert.equal(req.method, "elicitation/create");
        assert.equal(req.params.mode, "form");
        assert.equal((req.params.requestedSchema as Json).type, "object");
        assert.equal(typeof r.requestState, "string");
        assert.equal(r.ttlMs, undefined);
      });

      it("requestState altéré, autres arguments (et, en HTTP, autre compte) → erreur JSON-RPC -32602, rien d'écrit", async () => {
        const first = ok(await end.send("tools/call", params, { caps: FORM_ONLY }), "1er appel");
        const state = first.requestState as string;
        const flipped = `${state.slice(0, -2)}${state.at(-2) === "A" ? "B" : "A"}${state.at(-1)}`;
        const retry = (p: Json, extra = {}) =>
          end.send("tools/call", { ...p, inputResponses: { confirmer: YES } }, { caps: FORM_ONLY, ...extra });
        rpcError(await retry({ ...params, requestState: flipped }), -32602, 200, "altéré");
        rpcError(await retry({ ...params, requestState: `${state}-TAMPERED` }), -32602, 200, "suffixé");
        rpcError(await retry({ ...params, arguments: { offre_id: IDS.noDeadline }, requestState: state }), -32602, 200, "autres args");
        if (end.http) {
          const other = await end.http.token({ sub: OTHER_USER });
          rpcError(
            await retry({ ...params, requestState: state }, { headers: { authorization: `Bearer ${other}` } }),
            -32602,
            200,
            "autre compte",
          );
          assert.equal(end.http.banc.w.db.application.filter((a) => a.opportunity_id === IDS.googleStage).length, 0);
        }
      });

      it("retour sans la réponse attendue → la question est reposée ; avec la réponse → complete, écrit", async () => {
        const first = ok(await end.send("tools/call", params, { caps: FORM_ONLY }), "1er appel");
        const again = ok(
          await end.send(
            "tools/call",
            { ...params, requestState: first.requestState, inputResponses: { autre: YES } },
            { caps: FORM_ONLY },
          ),
          "sans réponse",
        );
        assert.equal(again.resultType, "input_required");
        const done = ok(
          await end.send(
            "tools/call",
            { ...params, requestState: again.requestState, inputResponses: { confirmer: YES } },
            { caps: FORM_ONLY },
          ),
          "avec réponse",
        );
        assert.equal(done.resultType, "complete");
        assert.equal((done.structuredContent as Json).statut, "ajoutee");
      });

      it("client sans élicitation → résultat complet « aperçu » (pas d'erreur, pas d'inputRequests), rien d'écrit", async () => {
        const r = ok(
          await end.send("tools/call", { name: "ajouter_wishlist", arguments: { offre_id: IDS.noDeadline } }, { caps: {} }),
          "sans élicitation",
        );
        assert.equal(r.resultType, "complete");
        assert.notEqual(r.isError, true);
        assert.equal(r.inputRequests, undefined);
        assert.equal((r.structuredContent as Json).statut, "apercu");
      });
    });

    describe("ext-tasks (io.modelcontextprotocol/tasks) — création, get, update, cancel", () => {
      const prep = { name: "preparer_candidature", arguments: { candidature_id: APP_IDS.interview } };
      const create = async () => {
        const t = ok(await end.send("tools/call", prep), "création");
        assert.equal(t.resultType, "task");
        assert.equal(t.status, "input_required");
        assert.equal(typeof t.taskId, "string");
        for (const k of ["createdAt", "lastUpdatedAt"]) assert.ok(!Number.isNaN(Date.parse(String(t[k]))), k);
        assert.equal(typeof t.ttlMs, "number");
        assert.equal(t.cacheScope, undefined);
        return t.taskId as string;
      };
      const get = async (taskId: string) => ok(await end.send("tasks/get", { taskId }), "tasks/get");

      it("création (CreateTaskResult à plat) → tasks/get input_required + inputRequests → tasks/cancel → cancelled", async () => {
        const taskId = await create();
        const g = await get(taskId);
        assert.equal(g.resultType, "complete");
        assert.equal(g.status, "input_required");
        assert.equal((((g.inputRequests as Json).confirmer as Json).params as Json).mode, "form");
        const ack = ok(await end.send("tasks/cancel", { taskId }), "cancel");
        assert.equal(ack.resultType, "complete");
        assert.equal((await get(taskId)).status, "cancelled");
      });

      it("tasks/update refus → completed avec le résultat « refusee »", async () => {
        const taskId = await create();
        ok(await end.send("tasks/update", { taskId, inputResponses: { confirmer: NO } }), "update");
        const g = await get(taskId);
        assert.equal(g.status, "completed");
        assert.equal(((g.result as Json).structuredContent as Json).statut, "refusee");
      });

      it("tasks/update oui → working → (exécuteur) → completed avec le CallToolResult de l'outil", async () => {
        const taskId = await create();
        ok(await end.send("tasks/update", { taskId, inputResponses: { confirmer: YES } }), "update");
        assert.equal((await get(taskId)).status, "working");
        ok(await end.send("tools/call", { name: "banc_executeur", arguments: {} }), "exécuteur");
        const g = await get(taskId);
        assert.equal(g.status, "completed");
        const result = g.result as Json;
        assert.equal(result.isError, undefined);
        assert.equal((result.structuredContent as Json).statut, "pret");
      });

      it("tasks/* sans l'extension déclarée → -32021 (HTTP 400) ; taskId inconnu → -32602", async () => {
        const taskId = "00000000-0000-4000-8000-000000000000";
        const e = rpcError(await end.send("tasks/get", { taskId }, { caps: FORM_ONLY }), -32021, 400, "sans extension");
        assert.deepEqual(e.data?.requiredCapabilities, { extensions: { [TASKS]: {} } });
        rpcError(await end.send("tasks/get", { taskId }), -32602, 200, "inconnu");
      });

      it("client sans l'extension : jamais de tâche, MRTR synchrone à la place", async () => {
        const r = ok(await end.send("tools/call", prep, { caps: FORM_ONLY }), "sans extension");
        assert.equal(r.resultType, "input_required");
      });
    });

    describe("ARCHITECTURE § 9 — erreurs Kairo : -32010…-32014 et _meta app.kairocareer/error", () => {
      const CODES: Record<string, number> = {
        non_autorise: -32010,
        abonnement_requis: -32011,
        quota_depasse: -32012,
        conflit: -32013,
        indisponible: -32014,
        entree_invalide: -32602,
        introuvable: -32602, // 2026-07-28 : ressource introuvable = -32602 (SEP-2164)
      };

      it("tools/call : résultat isError + _meta[app.kairocareer/error] { code, retryable }, resultType complete", async () => {
        for (const code of Object.keys(CODES)) {
          const r = ok(await end.send("tools/call", { name: "banc_erreur", arguments: { code } }), code);
          assert.equal(r.isError, true, code);
          assert.equal(r.resultType, "complete", code);
          const meta = (r._meta as Json)["app.kairocareer/error"] as Json;
          assert.equal(meta.code, code);
          assert.equal(meta.retryable, ["quota_depasse", "conflit", "indisponible"].includes(code));
        }
      });

      it("hors tools/call : code JSON-RPC stable, data.kairo.code ; ressource introuvable → -32602 avec data.uri", async () => {
        for (const [code, expected] of Object.entries(CODES)) {
          const e = rpcError(await end.send("resources/read", { uri: `banc://erreur/${code}` }), expected, undefined, code);
          assert.equal((e.data?.kairo as Json).code, code);
        }
        const uri = "kairo://offres/00000000-0000-4000-8000-000000000000";
        assert.equal(rpcError(await end.send("resources/read", { uri }), -32602, 200, "introuvable").data?.uri, uri);
      });
    });
  });
}
