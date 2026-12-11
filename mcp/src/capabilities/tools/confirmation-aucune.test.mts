/**
 * Mode « écritures sans confirmation » (brief A du 16/11, migration 220, core/confirmation.ts) sur le
 * VRAI moteur (registre découvert) : les trois modes, la règle « ce qui ne s'annule pas se confirme
 * toujours », la question à choix toujours posée, le schéma publié cohérent avec le mode, et le
 * lecteur du réglage (absent / faux / erreur / cache).
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type CallToolResult, ElicitRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { fixedClock } from "../../core/clock.js";
import { ARGUMENT_MODE_NOTE, AUCUNE_MODE_NOTE, CONFIRME, confirmationMode, isUndoable } from "../../core/confirmation.js";
import { type ClientView, KAIRO_META } from "../../core/protocol.js";
import { discoverRegistry } from "../../core/registry.js";
import { confirmWritesReader } from "../../kairo/preference.js";
import { TODAY as SAISIE_TODAY } from "../../testing/capacites-db.js";
import { connectedClient, envelope, modernMeta, testAuth, testEngine } from "../../testing/context.js";
import { createFakeClient } from "../../testing/fake-supabase.js";
import { APP_IDS, buildFixtures, IDS } from "../../testing/fixtures.js";
import { saisieDb } from "../../testing/saisie-db.js";
import { writeDb } from "../../testing/write-db.js";

const TODAY = "2026-01-10";
type R = Record<string, unknown>;
const props = (t: R) => ((t.inputSchema as R).properties as R | undefined) ?? {};
const textOf = (r: R) => (r.content as { text: string }[]).map((c) => c.text).join("\n");
const view = (caps: R): ClientView => ({ era: "modern", protocolVersion: "2026-07-28", capabilities: caps });

describe("confirmationMode — trois modes, par outil", async () => {
  const registry = await discoverRegistry();
  const tool = (n: string) => registry.tool(n) ?? assert.fail(n);
  const sans = view({});
  const avec = view({ elicitation: { form: {} } });

  it("réglage du compte : confirmer → mode du client ; sans confirmation → aucune", () => {
    assert.equal(confirmationMode(sans), "argument");
    assert.equal(confirmationMode(avec), "elicitation");
    assert.equal(confirmationMode(sans, true, tool("changer_etape")), "argument");
    assert.equal(confirmationMode(avec, true, tool("changer_etape")), "elicitation");
    assert.equal(confirmationMode(sans, false, tool("changer_etape")), "aucune");
    assert.equal(confirmationMode(avec, false, tool("changer_etape")), "aucune");
  });

  it("une écriture sans jeton d'annulation et une lecture ne passent jamais en aucune", () => {
    for (const n of ["annuler", "lancer_jury", "pdf_cv_adapte", "appliquer_corrections_cv"]) {
      assert.equal(isUndoable(tool(n)), false, n);
      assert.equal(confirmationMode(sans, false, tool(n)), "argument", n);
      assert.equal(confirmationMode(avec, false, tool(n)), "elicitation", n);
    }
    assert.equal(confirmationMode(sans, false, tool("suivi")), "argument");
  });
});

describe("mode aucune — client sans élicitation (2026-07-28)", () => {
  it("tools/list : pas de `confirme` sur une écriture annulable, la note le dit ; une écriture sans jeton le garde", async () => {
    const w = writeDb(TODAY);
    const engine = await testEngine({ confirmWrites: false });
    const r = await engine.handle(envelope("tools/list", { _meta: modernMeta({}) }, { auth: testAuth(w.client) }));
    const tools = r.tools as R[];
    const by = (n: string) => tools.find((t) => t.name === n) ?? assert.fail(n);
    const changer = by("changer_etape");
    assert.equal(CONFIRME in props(changer), false);
    assert.ok(String(changer.description).endsWith(AUCUNE_MODE_NOTE));
    for (const n of ["annuler", "lancer_jury"]) {
      assert.ok(CONFIRME in props(by(n)), n);
      assert.ok(String(by(n).description).endsWith(ARGUMENT_MODE_NOTE), n);
    }
    // Écriture « solo » (noter_reponse) : jamais de confirmation, donc ni `confirme` ni note de mode.
    const noter = by("noter_reponse");
    assert.equal(CONFIRME in props(noter), false);
    assert.ok(!String(noter.description).endsWith(AUCUNE_MODE_NOTE) && !String(noter.description).endsWith(ARGUMENT_MODE_NOTE));
    assert.equal(r.ttlMs, 60_000, "la liste suit le réglage : cache court");
  });

  it("une écriture annulable s'exécute au premier appel, dit ce qui a été écrit, et s'annule", async () => {
    const w = writeDb(TODAY);
    const engine = await testEngine({ confirmWrites: false });
    const auth = testAuth(w.client);
    const call = (name: string, args: R) =>
      engine.handle(envelope("tools/call", { name, arguments: args, _meta: modernMeta({}) }, { auth }));

    const done = await call("changer_etape", { candidature_id: APP_IDS.interview, etape: "offer" });
    assert.notEqual(done.isError, true, JSON.stringify(done.content));
    const out = done.structuredContent as R;
    assert.equal(out.statut, "deplacee");
    assert.equal(w.db.application.find((a) => a.id === APP_IDS.interview)?.status, "offer");
    const jeton = (out.annulation as { jeton: string }).jeton;
    const text = textOf(done);
    assert.match(text, /ÉCRIT SANS CONFIRMATION \(réglage du compte\) — annulable 7 jours : `annuler` jeton /);
    assert.ok(text.includes(jeton));
    assert.match(text, /Entretien → Offre|→ Offre/);
    assert.equal((done._meta as R)[KAIRO_META.confirmation], "aucune");

    // `confirme` envoyé quand même (schéma d'une autre conversation) : ignoré, même résultat.
    const again = await call("changer_etape", { candidature_id: APP_IDS.interview, etape: "interview", confirme: false });
    assert.equal((again.structuredContent as R).statut, "deplacee");
    const last = ((again.structuredContent as R).annulation as { jeton: string }).jeton;
    assert.notEqual(last, jeton);

    // `annuler` ne s'annule pas : il reste confirmé, même dans ce mode.
    const undoPreview = await call("annuler", { jeton: last });
    assert.equal((undoPreview.structuredContent as R).statut, "apercu");
    assert.equal(w.db.application.find((a) => a.id === APP_IDS.interview)?.status, "interview");
    const undone = await call("annuler", { jeton: last, confirme: true });
    assert.equal((undone.structuredContent as R).statut, "annulee");
    assert.equal(w.db.application.find((a) => a.id === APP_IDS.interview)?.status, "offer");
  });

  it("une question à choix reste posée (Kairo ne choisit jamais) ; le choix donné, l'écriture se fait sans confirmation", async () => {
    const w = saisieDb();
    const engine = await testEngine({ confirmWrites: false, clock: fixedClock(SAISIE_TODAY) });
    const auth = testAuth(w.client);
    const args = { entreprise: "Millennium Management", type: "online_test", date: "2026-01-12" };
    const call = (a: R) =>
      engine.handle(envelope("tools/call", { name: "ajouter_entretien", arguments: a, _meta: modernMeta({}) }, { auth }));
    const n0 = w.db.interview.length;
    const q = await call(args);
    const sc = q.structuredContent as R;
    assert.equal(sc.statut, "question");
    assert.equal(w.db.interview.length, n0, "rien d'écrit avant le choix");
    const choix = sc.choix as { arguments: R }[];
    assert.ok(choix.length >= 1);
    const done = await call({ ...args, ...choix[0].arguments });
    assert.equal((done.structuredContent as R).statut, "ajoute", JSON.stringify(done.content));
    assert.equal(w.db.interview.length, n0 + 1);
    assert.match(textOf(done), /ÉCRIT SANS CONFIRMATION/);
  });

  it("2025-11-25 (client du SDK, valide structuredContent) : liste sans `confirme`, écriture directe acceptée par le client", async () => {
    const w = writeDb(TODAY);
    const client = await connectedClient(await testEngine({ confirmWrites: false }), { auth: testAuth(w.client) });
    const { tools } = await client.listTools();
    const changer = tools.find((t) => t.name === "changer_etape") as R;
    assert.equal(CONFIRME in props(changer), false);
    assert.ok(Array.isArray((changer.outputSchema as R).anyOf), "une question à choix reste possible sans élicitation");
    const r = (await client.callTool({
      name: "changer_etape",
      arguments: { candidature_id: APP_IDS.interview, etape: "offer" },
    })) as CallToolResult;
    assert.equal((r.structuredContent as R).statut, "deplacee");
    assert.equal(w.db.application.find((a) => a.id === APP_IDS.interview)?.status, "offer");
  });
});

describe("mode aucune — client AVEC élicitation", () => {
  it("aucune question pour une écriture annulable ; une écriture sans jeton pose toujours la sienne", async () => {
    const w = writeDb(TODAY);
    const client = await connectedClient(await testEngine({ confirmWrites: false }), {
      auth: testAuth(w.client),
      capabilities: { elicitation: {} },
    });
    const asked: string[] = [];
    client.setRequestHandler(ElicitRequestSchema, async (req) => {
      asked.push(req.params.message);
      return { action: "decline" };
    });
    const { tools } = await client.listTools();
    for (const t of tools) assert.equal(CONFIRME in props(t as R), false, t.name);

    const added = (await client.callTool({ name: "ajouter_wishlist", arguments: { offre_id: IDS.googleStage } })) as CallToolResult;
    assert.equal((added.structuredContent as R).statut, "ajoutee");
    assert.equal(asked.length, 0, "pas de question");
    const jeton = ((added.structuredContent as R).annulation as { jeton: string }).jeton;

    const undo = (await client.callTool({ name: "annuler", arguments: { jeton } })) as CallToolResult;
    assert.equal(asked.length, 1, "annuler demande toujours");
    assert.notEqual((undo.structuredContent as R).statut, "annulee");
  });
});

describe("mode confirmer (défaut) — inchangé quand le réglage dit vrai", () => {
  it("sans élicitation : aperçu, rien d'écrit", async () => {
    const w = writeDb(TODAY);
    const engine = await testEngine({ confirmWrites: true });
    const r = await engine.handle(
      envelope(
        "tools/call",
        { name: "changer_etape", arguments: { candidature_id: APP_IDS.interview, etape: "offer" }, _meta: modernMeta({}) },
        { auth: testAuth(w.client) },
      ),
    );
    assert.equal((r.structuredContent as R).statut, "apercu");
    assert.equal(w.db.application.find((a) => a.id === APP_IDS.interview)?.status, "interview");
    assert.equal((r._meta as R | undefined)?.[KAIRO_META.confirmation], undefined);
  });

  it("un lecteur de réglage qui jette = confirmer", async () => {
    const w = writeDb(TODAY);
    const engine = await testEngine({
      confirmWrites: async () => {
        throw new Error("base muette");
      },
    });
    const r = await engine.handle(
      envelope(
        "tools/call",
        { name: "changer_etape", arguments: { candidature_id: APP_IDS.interview, etape: "offer" }, _meta: modernMeta({}) },
        { auth: testAuth(w.client) },
      ),
    );
    assert.equal((r.structuredContent as R).statut, "apercu");
  });
});

describe("lecteur du réglage (mcp_preference, 220)", () => {
  const authWith = (rows: R[] | undefined, fault?: { code: string; message: string }) => {
    const db = buildFixtures(TODAY);
    if (rows) db.mcp_preference = rows;
    let reads = 0;
    const client = createFakeClient(db, {
      fault(_op, table) {
        if (table !== "mcp_preference") return undefined;
        reads++;
        return fault ?? (rows ? undefined : { code: "PGRST205", message: "Could not find the table 'public.mcp_preference'" });
      },
    });
    return { auth: testAuth(client as never), reads: () => reads };
  };

  it("absent (base sans la 220), ligne absente, erreur → confirmer ; ligne à false → sans confirmation", async () => {
    assert.equal(await confirmWritesReader()(authWith(undefined).auth), true);
    assert.equal(await confirmWritesReader()(authWith([]).auth), true);
    assert.equal(await confirmWritesReader()(authWith([], { code: "PGRST301", message: "JWT expired" }).auth), true);
    assert.equal(await confirmWritesReader()(authWith([{ confirm_writes: true }]).auth), true);
    assert.equal(await confirmWritesReader()(authWith([{ confirm_writes: false }]).auth), false);
  });

  it("cache ≤ 60 s par compte", async () => {
    let t = 0;
    const read = confirmWritesReader({ now: () => t, ttlMs: 10 * 60_000 });
    const a = authWith([{ confirm_writes: false }]);
    assert.equal(await read(a.auth), false);
    t = 59_000;
    await read(a.auth);
    assert.equal(a.reads(), 1, "en cache");
    t = 60_001;
    await read(a.auth);
    assert.equal(a.reads(), 2, "ttl plafonné à 60 s même si on demande plus");
  });
});
