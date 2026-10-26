/**
 * Conformance 2025-11-25 (ère legacy) avec le CLIENT OFFICIEL du SDK (`@modelcontextprotocol/sdk`
 * 1.32.1), de bout en bout, sur les deux transports réels : stdio (processus enfant) et Streamable
 * HTTP (serveur Node sur un port libre, jeton signé localement). Chaque résultat est validé par les
 * schémas Zod du client (et `structuredContent` par l'`outputSchema` publié) : une réponse hors
 * spec fait échouer l'appel du client lui-même.
 *
 * Une section (`describe`) = une exigence, avec sa référence dans la spec 2025-11-25
 * (modelcontextprotocol.io/specification/2025-11-25/…). Matrice : mcp/docs/conformance.md.
 */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { type CallToolResult, EmptyResultSchema, McpError } from "@modelcontextprotocol/sdk/types.js";
import Ajv2020Module from "ajv/dist/2020.js";
import { MCP_APP_MIME } from "../core/capability.js";
import { IDS } from "../testing/fixtures.js";
import { YES } from "../testing/write-db.js";
import { type Json, type LegacyEnd, modernKeysIn, openLegacy, TRANSPORTS } from "./_wire.mjs";

const Ajv2020 = Ajv2020Module.default ?? Ajv2020Module;
const UNKNOWN_ID = "00000000-0000-4000-8000-000000000000";
const APP_LINKS: Record<string, string> = {
  chercher: "ui://kairo/offres",
  meilleures_offres: "ui://kairo/offres",
  echeances: "ui://kairo/echeances",
  offre: "ui://kairo/offre",
  suivi: "ui://kairo/pipeline",
};
/** Code JSON-RPC attendu pour chaque erreur Kairo hors `tools/call` (ARCHITECTURE.md § 9), en legacy. */
const RPC_CODES: Record<string, number> = {
  entree_invalide: -32602,
  introuvable: -32002,
  non_autorise: -32010,
  abonnement_requis: -32011,
  quota_depasse: -32012,
  conflit: -32013,
  indisponible: -32014,
  client_incompatible: -32021,
  sortie_invalide: -32603,
  interne: -32603,
};

async function rpcError(p: Promise<unknown>): Promise<McpError> {
  try {
    await p;
  } catch (e) {
    if (e instanceof McpError) return e;
    throw e;
  }
  throw new Error("une erreur JSON-RPC était attendue");
}

for (const kind of TRANSPORTS) {
  describe(`conformance 2025-11-25 — ${kind} — client officiel du SDK`, () => {
    let end: LegacyEnd;
    before(async () => {
      end = await openLegacy(kind);
    });
    after(() => end.close());

    describe("basic/lifecycle — initialize : version négociée, capacités, informations", () => {
      it("capacités tools / resources / prompts / completions / extensions (tasks, ui) ; serverInfo ; instructions", () => {
        const caps = end.client.getServerCapabilities() as Json;
        assert.deepEqual(caps.tools, { listChanged: false });
        assert.deepEqual(caps.resources, { listChanged: false, subscribe: false });
        assert.deepEqual(caps.prompts, { listChanged: false });
        assert.deepEqual(caps.completions, {});
        assert.equal(caps.logging, undefined, "logging non annoncé (jamais émis)");
        const ext = caps.extensions as Json;
        assert.deepEqual(ext["io.modelcontextprotocol/tasks"], {});
        assert.deepEqual(ext["io.modelcontextprotocol/ui"], { mimeTypes: [MCP_APP_MIME] });
        assert.equal(end.client.getServerVersion()?.name, "kairo");
        assert.ok((end.client.getInstructions() ?? "").length > 0);
      });
    });

    describe("basic/utilities/ping", () => {
      it("ping → résultat vide", async () => {
        assert.deepEqual(await end.client.ping(), {});
      });
    });

    describe("server/tools — tools/list : schémas, outputSchema, annotations, apps", () => {
      it("chaque outil : inputSchema / outputSchema objets JSON Schema 2020-12 valides (ajv), 4 annotations, titre", async () => {
        const { tools } = await end.client.listTools();
        assert.ok(tools.length >= 10);
        assert.deepEqual(
          tools.map((t) => t.name),
          tools.map((t) => t.name).sort(),
          "ordre déterministe",
        );
        const ajv = new Ajv2020({ strict: false, validateFormats: false });
        for (const t of tools) {
          for (const schema of [t.inputSchema, t.outputSchema]) {
            assert.ok(schema, t.name);
            assert.equal(schema.type, "object", t.name);
            assert.equal((schema as Json).$schema, "https://json-schema.org/draft/2020-12/schema", t.name);
            assert.ok(ajv.validateSchema(schema), `${t.name} : ${ajv.errorsText()}`);
            ajv.compile(schema);
          }
          const a = t.annotations ?? {};
          for (const k of ["readOnlyHint", "destructiveHint", "idempotentHint", "openWorldHint"] as const) {
            assert.equal(typeof a[k], "boolean", `${t.name}.${k}`);
          }
          assert.ok(t.title, t.name);
          assert.equal((t as Json).execution, undefined, `${t.name} : execution est un champ Tasks 2026`);
        }
      });

      it("les outils liés à une vue portent _meta.ui.resourceUri vers une ressource ui:// listée (MCP Apps)", async () => {
        const { tools } = await end.client.listTools();
        const { resources } = await end.client.listResources();
        for (const [name, uri] of Object.entries(APP_LINKS)) {
          const t = tools.find((x) => x.name === name);
          assert.equal(((t?._meta as Json | undefined)?.ui as Json | undefined)?.resourceUri, uri, name);
          assert.equal(resources.find((r) => r.uri === uri)?.mimeType, MCP_APP_MIME, uri);
        }
      });
    });

    describe("server/tools — tools/call d'un outil de lecture (structuredContent validé par le client)", () => {
      it("meilleures_offres, echeances, suivi, chercher, offre : content texte + structuredContent conforme", async () => {
        await end.client.listTools(); // le client met en cache les outputSchema puis valide chaque appel
        for (const [name, args] of [
          ["meilleures_offres", { limite: 2 }],
          ["echeances", { jours: 365 }],
          ["suivi", {}],
          ["chercher", { texte: "acme" }],
          ["offre", { id: IDS.googleStage }],
        ] as const) {
          const r = (await end.client.callTool({ name, arguments: args })) as CallToolResult;
          assert.notEqual(r.isError, true, name);
          assert.ok(r.structuredContent, name);
          assert.equal(r.content[0]?.type, "text", name);
        }
      });
    });

    describe("client/elicitation — outil d'écriture : elicitation/create refusée puis acceptée", () => {
      it("refus → « refusee », rien d'écrit ; oui → écrit ; rappel → « deja_suivie » sans question", async () => {
        const call = async () =>
          (await end.client.callTool({ name: "ajouter_wishlist", arguments: { offre_id: IDS.googleStage } })) as CallToolResult;
        const rows = () => end.http?.banc.w.db.application.length;
        const before = rows();

        end.asked.length = 0;
        end.answer = () => ({ action: "decline" });
        const refused = await call();
        assert.equal((refused.structuredContent as Json).statut, "refusee");
        assert.equal(end.asked.length, 1, "une question posée par elicitation/create");
        assert.equal(rows(), before, "rien d'écrit");

        end.answer = () => YES;
        const accepted = await call();
        assert.equal((accepted.structuredContent as Json).statut, "ajoutee", "le refus n'avait rien écrit");
        assert.equal(end.asked.length, 2);
        if (before !== undefined) assert.equal(rows(), before + 1);

        const again = await call();
        assert.equal((again.structuredContent as Json).statut, "deja_suivie");
        assert.equal(end.asked.length, 2, "aucune question pour une offre déjà suivie");
      });
    });

    describe("server/resources — list, templates/list, read (dont une vue MCP App)", () => {
      it("resources/list : ressources fixes et vues ui:// ; resources/templates/list : modèles RFC 6570", async () => {
        const { resources } = await end.client.listResources();
        const uris = resources.map((r) => r.uri);
        assert.ok(uris.includes("kairo://profil"));
        for (const uri of new Set(Object.values(APP_LINKS))) assert.ok(uris.includes(uri), uri);
        const { resourceTemplates } = await end.client.listResourceTemplates();
        const tpls = resourceTemplates.map((t) => t.uriTemplate);
        for (const t of ["kairo://offres/{id}", "kairo://candidatures/{id}", "kairo://entreprises/{nom}"]) assert.ok(tpls.includes(t), t);
      });

      it("resources/read : ressource fixe, modèle, et vue text/html;profile=mcp-app", async () => {
        const profil = await end.client.readResource({ uri: "kairo://profil" });
        assert.equal(profil.contents[0]?.uri, "kairo://profil");
        assert.ok("text" in profil.contents[0]);

        const offre = await end.client.readResource({ uri: `kairo://offres/${IDS.googleStage}` });
        assert.match(String((offre.contents[0] as { text: string }).text), /Google/);

        const vue = await end.client.readResource({ uri: "ui://kairo/offres" });
        assert.equal(vue.contents[0]?.mimeType, MCP_APP_MIME);
        assert.match(String((vue.contents[0] as { text: string }).text), /^<!doctype html>/i);
      });
    });

    describe("server/prompts — prompts/list, prompts/get", () => {
      it("liste les trois prompts avec leurs arguments ; get rend des messages", async () => {
        const { prompts } = await end.client.listPrompts();
        const names = prompts.map((p) => p.name);
        for (const n of ["lettre_motivation", "preparer_entretien", "revue_semaine"]) assert.ok(names.includes(n), n);
        const lettre = prompts.find((p) => p.name === "lettre_motivation");
        assert.equal(lettre?.arguments?.find((a) => a.name === "offre")?.required, true);

        const semaine = await end.client.getPrompt({ name: "revue_semaine", arguments: {} });
        assert.ok(semaine.messages.length > 0);
        const l = await end.client.getPrompt({ name: "lettre_motivation", arguments: { offre: IDS.googleStage } });
        assert.ok(
          l.messages.some((m) => m.content.type === "resource"),
          "fiche de l'offre embarquée",
        );
      });
    });

    describe("server/utilities/completion — completion/complete", () => {
      it("argument de prompt et variable de modèle de ressource", async () => {
        const r = await end.client.complete({
          ref: { type: "ref/prompt", name: "lettre_motivation" },
          argument: { name: "langue", value: "e" },
        });
        assert.deepEqual(r.completion.values, ["en", "es"]);
        const ids = await end.client.complete({
          ref: { type: "ref/resource", uri: "kairo://offres/{id}" },
          argument: { name: "id", value: "" },
        });
        assert.ok(Array.isArray(ids.completion.values));
        assert.ok(ids.completion.values.length <= 100);
      });
    });

    describe("erreurs — basic (JSON-RPC) et server/resources § Error Handling", () => {
      it("outil inconnu → -32602 ; méthode inconnue → -32601 ; ressource introuvable → -32002 avec data.uri", async () => {
        assert.equal((await rpcError(end.client.callTool({ name: "nimporte_quoi", arguments: {} }))).code, -32602);
        assert.equal((await rpcError(end.client.request({ method: "nimporte/quoi", params: {} }, EmptyResultSchema))).code, -32601);
        const uri = `kairo://offres/${UNKNOWN_ID}`;
        const nf = await rpcError(end.client.readResource({ uri }));
        assert.equal(nf.code, -32002);
        assert.equal((nf.data as Json).uri, uri);
      });

      it("tools/call en échec : résultat isError + _meta app.kairocareer/error (jamais une erreur JSON-RPC)", async () => {
        const r = (await end.client.callTool({ name: "banc_erreur", arguments: { code: "quota_depasse" } })) as CallToolResult;
        assert.equal(r.isError, true);
        assert.deepEqual((r._meta as Json)["app.kairocareer/error"], { code: "quota_depasse", retryable: true, retryAfterMs: 1500 });
        const bad = (await end.client.callTool({ name: "meilleures_offres", arguments: { type: "licorne" } })) as CallToolResult;
        assert.equal(bad.isError, true);
        assert.equal(((bad._meta as Json)["app.kairocareer/error"] as Json).code, "entree_invalide");
      });

      it("hors tools/call : chaque erreur Kairo a son code JSON-RPC (-32010…-32014, -32002 en legacy)", async () => {
        for (const [code, expected] of Object.entries(RPC_CODES)) {
          const e = await rpcError(end.client.readResource({ uri: `banc://erreur/${code}` }));
          assert.equal(e.code, expected, code);
          assert.equal(((e.data as Json).kairo as Json).code, code);
        }
      });
    });

    describe("ères — aucun champ 2026 dans une réponse legacy", () => {
      it("resultType, ttlMs, cacheScope, serverInfo en _meta, requestState, inputRequests, execution : absents de tout résultat reçu", () => {
        const results = end.raw.filter((m) => "result" in m);
        assert.ok(results.length >= 20, `${results.length} résultats inspectés`);
        const found = results.flatMap((m) => modernKeysIn(m.result, `#${String(m.id)}`));
        assert.deepEqual(found, []);
      });
    });
  });
}
