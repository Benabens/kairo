/**
 * Interrupteur « mcp_write » (migration 236, docs/SWITCHES.md) sur le VRAI moteur : coupé, toute
 * écriture est refusée avant d'avoir rien lu ou écrit, la lecture reste ouverte ; le lecteur garde
 * la valeur 60 s et tient l'interrupteur pour allumé si la base ne répond pas.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { envelope, modernMeta, testAuth, testEngine } from "../testing/context.js";
import { APP_IDS } from "../testing/fixtures.js";
import { writeDb, YES } from "../testing/write-db.js";
import { MCP_WRITE_OFF, writesEnabledReader } from "./switches.js";

type R = Record<string, unknown>;
const TODAY = "2026-01-10";
const textOf = (r: R) => (r.content as { text: string }[]).map((c) => c.text).join("\n");

describe("interrupteur mcp_write", () => {
  it("coupé : une écriture est refusée, rien n'est écrit ; une lecture passe", async () => {
    const w = writeDb(TODAY);
    const engine = await testEngine({ confirmWrites: false, writesEnabled: false });
    const auth = testAuth(w.client);
    const call = (name: string, args: R) =>
      engine.handle(envelope("tools/call", { name, arguments: args, _meta: modernMeta({}) }, { auth }));

    const refused = await call("changer_etape", { candidature_id: APP_IDS.interview, etape: "offer" });
    assert.equal(refused.isError, true);
    assert.match(textOf(refused), new RegExp(MCP_WRITE_OFF.slice(0, 30)));
    assert.equal(w.db.application.find((a) => a.id === APP_IDS.interview)?.status, "interview");

    const read = await call("suivi", {});
    assert.notEqual(read.isError, true, textOf(read));
  });

  it("allumé : l'écriture se fait comme avant", async () => {
    const w = writeDb(TODAY);
    const engine = await testEngine({ confirmWrites: false, writesEnabled: true });
    const done = await engine.handle(
      envelope(
        "tools/call",
        { name: "changer_etape", arguments: { candidature_id: APP_IDS.interview, etape: "offer" }, _meta: modernMeta({}) },
        { auth: testAuth(w.client) },
      ),
    );
    assert.notEqual(done.isError, true, textOf(done));
  });

  it("coupé entre la tâche et sa confirmation : rien n'est lancé, la question reste posée", async () => {
    let on = true;
    const w = writeDb(TODAY);
    const engine = await testEngine({ writesEnabled: () => on });
    const caps = { elicitation: { form: {} }, extensions: { "io.modelcontextprotocol/tasks": {} } };
    const send = (method: string, params: R) =>
      engine.handle(envelope(method, { ...params, _meta: modernMeta(caps) }, { auth: testAuth(w.client) }));
    const created = await send("tools/call", { name: "preparer_candidature", arguments: { candidature_id: APP_IDS.interview } });
    assert.equal(created.status, "input_required");

    on = false;
    await assert.rejects(send("tasks/update", { taskId: created.taskId, inputResponses: { confirmer: YES } }));
    assert.equal(w.db.apply_job.length, 0);
    assert.equal((await send("tasks/get", { taskId: created.taskId })).status, "input_required");

    on = true;
    await send("tasks/update", { taskId: created.taskId, inputResponses: { confirmer: YES } });
    assert.equal(w.db.apply_job.length, 1);
  });

  it("lecteur : une lecture par minute pour tout le serveur, allumé si la base ne répond pas", async () => {
    let calls = 0;
    let t = 0;
    let answer: unknown = { mcp_write: false };
    const db = {
      rpc: async () => {
        calls += 1;
        if (answer instanceof Error) throw answer;
        return { data: answer, error: null };
      },
    };
    const auth = { db } as never;
    const read = writesEnabledReader({ now: () => t });
    assert.equal(await read(auth), false);
    t = 59_000;
    assert.equal(await read(auth), false);
    assert.equal(calls, 1);
    t = 61_000;
    answer = new Error("fetch failed");
    assert.equal(await read(auth), true);
    t = 65_000;
    answer = { mcp_write: false };
    assert.equal(await read(auth), true, "panne : nouvel essai au bout de 10 s seulement");
    t = 72_000;
    assert.equal(await read(auth), false);
  });
});
