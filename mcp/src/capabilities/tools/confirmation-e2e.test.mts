/**
 * Critère de fin du chantier mcp-confirme (décision de Ben du 04/11, mcp/docs/confirmation.md) :
 * depuis un client SANS élicitation (Cowork), après accord dans la conversation, l'IA passe une
 * candidature en « Candidaté », retire une candidature jamais envoyée, ajoute une offre par son
 * adresse — et chaque écriture s'annule. Prouvé de bout en bout sur le VRAI moteur (registre
 * découvert) : aperçu → `confirme: true` → `annuler`, en 2026-07-28 (`_meta` sans élicitation) et
 * en 2025-11-25 (client du SDK sans capacité : il valide `structuredContent` contre l'outputSchema
 * publié). Puis un client AVEC élicitation : comportement inchangé, `confirme` ignoré.
 */
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { type CallToolResult, ElicitRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { ARGUMENT_MODE_NOTE, CONFIRME } from "../../core/confirmation.js";
import { discoverRegistry } from "../../core/registry.js";
import { connectedClient, envelope, modernMeta, testAuth, testEngine } from "../../testing/context.js";
import { APP_IDS, IDS } from "../../testing/fixtures.js";
import { trainingDb } from "../../testing/training-db.js";
import { type WriteDb, writeDb } from "../../testing/write-db.js";

const TODAY = "2026-01-10";
const GOOGLE = "Google — Software Engineering Intern";
type R = Record<string, unknown>;

/** Un client moderne sans élicitation : `_meta.clientCapabilities = {}`. Aucune erreur attendue. */
async function sansElicitation(w: WriteDb) {
  const engine = await testEngine();
  const auth = testAuth(w.client);
  return async (name: string, args: R): Promise<R> => {
    const r = await engine.handle(envelope("tools/call", { name, arguments: args, _meta: modernMeta({}) }, { auth }));
    assert.equal(r.resultType, "complete", `${name} : ${JSON.stringify(r)}`);
    assert.notEqual(r.isError, true, `${name} : ${JSON.stringify(r.content)}`);
    assert.equal(r.inputRequests, undefined);
    return r.structuredContent as R;
  };
}

const appOf = (w: WriteDb, id: string) => w.db.application.find((a) => a.id === id);
const jetonOf = (out: R) => (out.annulation as { jeton: string }).jeton;

// Kairo ne lit JAMAIS une adresse : tout appel réseau fait échouer le test.
let realFetch: typeof fetch;
beforeEach(() => {
  realFetch = globalThis.fetch;
  globalThis.fetch = (() => {
    throw new Error("réseau interdit : Kairo ne lit jamais une adresse");
  }) as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

describe("sans élicitation (2026-07-28) — aperçu → confirme → annuler", () => {
  it("passer une candidature en Candidaté, puis l'annuler", async () => {
    const w = writeDb(TODAY);
    const call = await sansElicitation(w);
    const added = await call("ajouter_wishlist", { offre_id: IDS.googleStage, confirme: true });
    assert.equal(added.statut, "ajoutee");
    const appId = (added.candidature as R).id as string;
    assert.equal(w.db.activity.length, 1);

    const preview = await call("changer_etape", { candidature_id: appId, etape: "Candidaté" });
    assert.equal(preview.statut, "apercu");
    assert.equal(preview.outil, "changer_etape");
    assert.deepEqual(preview.changements, [{ objet: GOOGLE, avant: "Repéré", apres: "Candidaté" }]);
    assert.match(String(preview.pour_continuer), /confirme: true/);
    assert.equal(appOf(w, appId)?.status, "saved");
    assert.equal(w.db.activity.length, 1);

    const done = await call("changer_etape", { candidature_id: appId, etape: "Candidaté", confirme: true });
    assert.equal(done.statut, "deplacee");
    assert.equal(appOf(w, appId)?.status, "applied");
    assert.notEqual(appOf(w, appId)?.applied_at, null);
    assert.equal(w.db.activity.length, 2);
    const jeton = jetonOf(done);
    assert.equal(w.db.mcp_undo.length, 2); // wishlist + étape

    // Annuler : aperçu d'abord (Candidaté → Repéré), rien de remis.
    const undoPreview = await call("annuler", { jeton });
    assert.equal(undoPreview.statut, "apercu");
    assert.deepEqual(undoPreview.changements, [{ objet: GOOGLE, avant: "Candidaté", apres: "Repéré" }]);
    assert.equal(appOf(w, appId)?.status, "applied");

    const undone = await call("annuler", { jeton, confirme: true });
    assert.equal(undone.statut, "annulee");
    assert.equal(appOf(w, appId)?.status, "saved");
    assert.equal(appOf(w, appId)?.applied_at, null);
    assert.equal(w.db.activity.length, 1, "seule la ligne de timeline de l'étape part");
    assert.notEqual(w.db.mcp_undo.find((u) => u.id === jeton)?.undone_at, null);

    // Rejouer : rien de plus.
    const again = await call("annuler", { jeton, confirme: true });
    assert.equal(again.statut, "deja_annulee");
    assert.equal(appOf(w, appId)?.status, "saved");
  });

  it("une candidature modifiée depuis (dans l'app) n'est pas annulée : signalée, laissée telle quelle", async () => {
    const w = writeDb(TODAY);
    const call = await sansElicitation(w);
    const done = await call("changer_etape", { candidature_id: APP_IDS.interview, etape: "offer", confirme: true });
    const app = appOf(w, APP_IDS.interview) as R;
    // L'app la déplace ensuite (son `updated_at` bouge).
    Object.assign(app, { status: "rejected", updated_at: "2099-01-01T00:00:00.000Z" });
    const r = await call("annuler", { jeton: jetonOf(done), confirme: true });
    assert.equal(r.statut, "rien_a_faire");
    assert.equal((r.unites as R[])[0].issue, "a_bouge");
    assert.equal(app.status, "rejected");
  });

  it("retirer une candidature jamais envoyée, puis l'annuler (remise à l'identique)", async () => {
    const w = writeDb(TODAY);
    const call = await sansElicitation(w);
    const added = await call("ajouter_wishlist", { offre_id: IDS.googleStage, confirme: true });
    const appId = (added.candidature as R).id as string;
    const before = structuredClone(appOf(w, appId));
    const beforeActs = structuredClone(w.db.activity);

    const preview = await call("retirer_du_pipeline", { candidature_id: appId });
    assert.equal(preview.statut, "apercu");
    assert.equal((preview.changements as R[])[0].avant, "Repéré");
    assert.ok(appOf(w, appId));

    const done = await call("retirer_du_pipeline", { candidature_id: appId, confirme: true });
    assert.equal(done.statut, "retiree");
    assert.equal(appOf(w, appId), undefined);
    assert.equal(w.db.activity.length, 0, "la timeline part avec la carte (cascade)");

    const undone = await call("annuler", { jeton: jetonOf(done), confirme: true });
    assert.equal(undone.statut, "annulee");
    const back = appOf(w, appId) as R;
    assert.equal(back.status, "saved");
    assert.equal(back.opportunity_id, before?.opportunity_id);
    assert.equal(back.created_at, before?.created_at);
    assert.deepEqual(
      w.db.activity.map((a) => [a.id, a.type, a.content, a.created_at]),
      beforeActs.map((a) => [a.id, a.type, a.content, a.created_at]),
    );
  });

  it("retirer une candidature qui a vécu : refus clair avec la raison, rien d'écrit, aucune confirmation demandée", async () => {
    const w = writeDb(TODAY);
    const call = await sansElicitation(w);
    const r = await call("retirer_du_pipeline", { candidature_id: APP_IDS.interview, confirme: true });
    assert.equal(r.statut, "impossible");
    assert.match(String(r.raison), /Repéré/);
    assert.ok(appOf(w, APP_IDS.interview));

    // Une carte Repéré qui porte une note : refusée aussi.
    const added = await call("ajouter_wishlist", { offre_id: IDS.googleStage, confirme: true });
    const appId = (added.candidature as R).id as string;
    await call("noter_candidature", { candidature_id: appId, note: "Relancer Léa", confirme: true });
    const noted = await call("retirer_du_pipeline", { candidature_id: appId, confirme: true });
    assert.equal(noted.statut, "impossible");
    assert.match(String(noted.raison), /note/);
    assert.ok(appOf(w, appId));
  });

  it("ajouter une offre par son adresse : offre privée + Wishlist, sans jamais lire l'adresse ; puis l'annuler", async () => {
    const w = writeDb(TODAY);
    const call = await sansElicitation(w);
    const url = "https://www.linkedin.com/jobs/view/4012345678/";
    // Inconnue et sans titre ni entreprise : Kairo ne devine pas, il les demande (erreur métier lisible).
    const engine = await testEngine();
    const bare = await engine.handle(
      envelope("tools/call", { name: "ajouter_offre", arguments: { url }, _meta: modernMeta({}) }, { auth: testAuth(w.client) }),
    );
    assert.equal(bare.isError, true);
    assert.match(JSON.stringify(bare.content), /titre du poste et l'entreprise/);

    const args = { url, titre: "Quant Research Intern", entreprise: "Optiver", lieu: "Amsterdam" };
    const preview = await call("ajouter_offre", args);
    assert.equal(preview.statut, "apercu");
    assert.equal((w.db.opportunity ?? []).length, 0);
    assert.equal(w.db.application.length, 3);

    const done = await call("ajouter_offre", { ...args, confirme: true });
    assert.equal(done.statut, "ajoutee");
    const offre = done.offre as R;
    assert.equal(offre.privee, true);
    const row = (w.db.opportunity ?? []).find((o) => o.id === offre.id) as R;
    assert.equal(row.source, "custom:manual");
    assert.equal(row.added_by, "00000000-0000-4000-8000-0000000000aa");
    assert.match(String(row.dedupe_hash), /^manual:00000000-0000-4000-8000-0000000000aa:[0-9a-f]{64}$/);
    assert.equal(row.space, "internship");
    assert.equal(row.description, undefined, "aucune description inventée : la passe enrich du worker la donnera, ou rien");
    const appId = (done.candidature as R).id as string;
    assert.equal(appOf(w, appId)?.status, "saved");

    // Rejouer la même demande : déjà suivie, rien en double.
    const again = await call("ajouter_offre", { ...args, confirme: true });
    assert.equal(again.statut, "deja_suivie");
    assert.equal((w.db.opportunity ?? []).length, 1);

    const undone = await call("annuler", { jeton: jetonOf(done), confirme: true });
    assert.equal(undone.statut, "annulee");
    assert.equal(appOf(w, appId), undefined);
    assert.equal((w.db.opportunity ?? []).length, 0, "l'offre privée part avec sa carte");
    assert.equal(
      w.db.my_opportunity.some((o) => o.id === offre.id),
      false,
    );
  });

  it("ajouter une offre que Kairo connaît déjà (autre adresse de la même annonce) : rattachée, jamais dupliquée", async () => {
    const w = writeDb(TODAY);
    const call = await sansElicitation(w);
    const done = await call("ajouter_offre", { url: "https://www.example.com/beta-stage/?utm_source=linkedin", confirme: true });
    assert.equal(done.statut, "rattachee");
    assert.equal((done.offre as R).id, IDS.unscored);
    assert.equal((w.db.opportunity ?? []).length, 0);
    assert.equal(w.db.application.find((a) => a.opportunity_id === IDS.unscored)?.status, "saved");
  });

  it("changer_etape_lot : un aperçu groupé, une confirmation, le résultat ligne par ligne, UN jeton pour tout le lot", async () => {
    const w = writeDb(TODAY);
    const call = await sansElicitation(w);
    const a = (await call("ajouter_wishlist", { offre_id: IDS.googleStage, confirme: true })).candidature as R;
    const b = (await call("ajouter_wishlist", { offre_id: IDS.unscored, confirme: true })).candidature as R;
    const unknown = "deadbeef-dead-4bee-8bee-deadbeefdead";
    const ids = [a.id, b.id, APP_IDS.orphan, unknown];

    const preview = await call("changer_etape_lot", { candidature_ids: ids, etape: "applied" });
    assert.equal(preview.statut, "apercu");
    assert.equal((preview.changements as R[]).length, 2, "déjà Candidaté et introuvable ne sont pas dans l'aperçu");
    assert.equal(appOf(w, a.id as string)?.status, "saved");

    const done = await call("changer_etape_lot", { candidature_ids: ids, etape: "applied", confirme: true });
    assert.equal(done.statut, "fait");
    const lignes = done.lignes as R[];
    assert.deepEqual(
      lignes.map((l) => [l.candidature_id, l.statut]),
      [
        [a.id, "deplacee"],
        [b.id, "deplacee"],
        [APP_IDS.orphan, "deja_a_cette_etape"],
        [unknown, "introuvable"],
      ],
    );
    assert.equal(appOf(w, a.id as string)?.status, "applied");
    assert.equal(appOf(w, b.id as string)?.status, "applied");

    const undone = await call("annuler", { jeton: jetonOf(done), confirme: true });
    assert.equal(undone.statut, "annulee");
    assert.equal((undone.unites as R[]).length, 2);
    assert.equal(appOf(w, a.id as string)?.status, "saved");
    assert.equal(appOf(w, b.id as string)?.status, "saved");
    assert.equal(appOf(w, APP_IDS.orphan)?.status, "applied", "une ligne que le lot n'a pas touchée reste telle quelle");
  });

  it("changer_etape_lot sur une offre hors Pipeline (carte créée en Candidaté) : l'annulation retire la carte (phase 9)", async () => {
    const w = writeDb(TODAY);
    const call = await sansElicitation(w);
    const done = await call("changer_etape_lot", { lignes: [{ offre_id: IDS.googleStage, etape: "applied" }], confirme: true });
    assert.equal(done.statut, "fait");
    assert.equal(w.db.application.find((a) => a.opportunity_id === IDS.googleStage)?.status, "applied");
    const undone = await call("annuler", { jeton: jetonOf(done), confirme: true });
    assert.equal(undone.statut, "annulee", JSON.stringify(undone));
    assert.equal(
      w.db.application.some((a) => a.opportunity_id === IDS.googleStage),
      false,
    );
  });

  it("base sans la 201 : les écritures se font (annulation: null) et `annuler` répond qu'il n'y a rien", async () => {
    const w = writeDb(TODAY, { withoutUndoTable: true });
    const call = await sansElicitation(w);
    const done = await call("changer_etape", { candidature_id: APP_IDS.interview, etape: "offer", confirme: true });
    assert.equal(done.statut, "deplacee");
    assert.equal(done.annulation, null);
    const r = await call("annuler", { jeton: "deadbeef-dead-4bee-8bee-deadbeefdead", confirme: true });
    assert.equal(r.statut, "inconnu");
  });

  it("un jeton d'un autre compte n'existe pas pour lui (RLS : il ne le lit pas)", async () => {
    const w = writeDb(TODAY);
    const call = await sansElicitation(w);
    const done = await call("changer_etape", { candidature_id: APP_IDS.interview, etape: "offer", confirme: true });
    // Ce que la RLS ferait pour un autre compte : la ligne n'est pas lisible.
    const stolen = jetonOf(done);
    w.db.mcp_undo = [];
    const r = await call("annuler", { jeton: stolen, confirme: true });
    assert.equal(r.statut, "inconnu");
    assert.equal(appOf(w, APP_IDS.interview)?.status, "offer");
  });
});

describe("sans élicitation (2025-11-25, client du SDK) — le client valide l'aperçu contre l'outputSchema publié", () => {
  it("tools/list publie `confirme` et l'aperçu ; aperçu → confirme → annuler passent la validation du client", async () => {
    const w = writeDb(TODAY);
    const client = await connectedClient(await testEngine(), { auth: testAuth(w.client) });
    const { tools } = await client.listTools();
    const changer = tools.find((t) => t.name === "changer_etape") as R;
    assert.ok(CONFIRME in ((changer.inputSchema as R).properties as R));
    assert.ok(String(changer.description).endsWith(ARGUMENT_MODE_NOTE));
    assert.ok(Array.isArray((changer.outputSchema as R).anyOf));
    const lecture = tools.find((t) => t.name === "suivi") as R;
    assert.equal(CONFIRME in ((lecture.inputSchema as R).properties as R), false, "un outil de lecture ne publie pas `confirme`");

    const args = { candidature_id: APP_IDS.interview, etape: "offer" };
    const preview = (await client.callTool({ name: "changer_etape", arguments: args })) as CallToolResult;
    assert.notEqual(preview.isError, true);
    assert.equal((preview.structuredContent as R).statut, "apercu");
    assert.match(String((preview.content[0] as { text: string }).text), /^APERÇU \(rien n'a été écrit\)/);
    assert.equal(appOf(w, APP_IDS.interview)?.status, "interview");

    const done = (await client.callTool({ name: "changer_etape", arguments: { ...args, confirme: true } })) as CallToolResult;
    assert.equal((done.structuredContent as R).statut, "deplacee");
    const jeton = jetonOf(done.structuredContent as R);
    const undone = (await client.callTool({ name: "annuler", arguments: { jeton, confirme: true } })) as CallToolResult;
    assert.equal((undone.structuredContent as R).statut, "annulee");
    assert.equal(appOf(w, APP_IDS.interview)?.status, "interview");
  });
});

describe("AVEC élicitation — comportement inchangé", () => {
  it("tools/list sans `confirme` ; la question est posée par le client, même si l'appel porte `confirme: true`", async () => {
    const w = writeDb(TODAY);
    const client = await connectedClient(await testEngine(), { auth: testAuth(w.client), capabilities: { elicitation: {} } });
    const { tools } = await client.listTools();
    for (const t of tools) {
      assert.equal(CONFIRME in (((t.inputSchema as R).properties as R | undefined) ?? {}), false, t.name);
      assert.equal(String(t.description).includes(ARGUMENT_MODE_NOTE), false, t.name);
    }
    const asked: string[] = [];
    client.setRequestHandler(ElicitRequestSchema, async (req) => {
      asked.push(req.params.message);
      return { action: "decline" };
    });
    // `confirme: true` n'est pas un raccourci : le client sait demander, c'est lui qui demande.
    const r = (await client.callTool({
      name: "changer_etape",
      arguments: { candidature_id: APP_IDS.interview, etape: "offer", confirme: true },
    })) as CallToolResult;
    assert.equal(asked.length, 1);
    assert.equal((r.structuredContent as R).statut, "refusee");
    assert.equal(appOf(w, APP_IDS.interview)?.status, "interview");
  });

  it("oui par élicitation → écrit, et rend aussi son jeton d'annulation", async () => {
    const w = writeDb(TODAY);
    const client = await connectedClient(await testEngine(), { auth: testAuth(w.client), capabilities: { elicitation: {} } });
    client.setRequestHandler(ElicitRequestSchema, async () => ({ action: "accept", content: { confirmer: true } }));
    const r = (await client.callTool({
      name: "changer_etape",
      arguments: { candidature_id: APP_IDS.interview, etape: "offer" },
    })) as CallToolResult;
    assert.equal((r.structuredContent as R).statut, "deplacee");
    assert.equal(typeof ((r.structuredContent as R).annulation as R).jeton, "string");
  });
});

/**
 * Les écritures sans jeton, chacune avec sa raison (`docs/confirmation.md` § 4). Un nouvel outil
 * d'écriture sans `annulation` casse ce test tant qu'il n'est pas ajouté ici, raison écrite.
 */
const SANS_JETON: Record<string, string> = {
  annuler: "c'est l'annulation",
  appliquer_corrections_cv: "son inverse est `annuler_corrections_cv` (règle de l'app : une ligne changée depuis reste)",
  annuler_corrections_cv: "c'est déjà le retour arrière d'`appliquer_corrections_cv`",
  lancer_jury: "lance une passe d'IA (quota consommé, décisions précédentes effacées par la base)",
  demande_jury: "lance une passe d'IA sur la demande (deux par passe)",
  ajouter_a_la_ligne: "la fiche de la ligne s'en sert aussitôt : retirer la source laisserait la fiche citer un absent",
  pdf_cv_adapte: "remplace le PDF par la version actuelle, toujours recomposable",
};

describe("registre — règles du chantier", () => {
  it("chaque outil d'écriture rend `annulation`, sauf ceux de SANS_JETON ; aucun ne déclare `confirme`", async () => {
    const registry = await discoverRegistry();
    const writes = registry.tools.filter((t) => !t.annotations.readOnlyHint);
    assert.ok(writes.length >= 20);
    const missing = writes.filter((t) => !("annulation" in t.output.shape)).map((t) => t.name);
    assert.deepEqual(missing.sort(), Object.keys(SANS_JETON).sort());
    for (const t of writes) assert.equal(CONFIRME in t.input.shape, false, t.name);
  });

  it("les écritures `solo` (jamais confirmées) : une liste fermée, chacune avec sa raison et son jeton", async () => {
    const registry = await discoverRegistry();
    const solo = registry.tools.filter((t) => t.solo);
    assert.deepEqual(
      solo.map((t) => t.name),
      ["ajouter_au_cours", "ajouter_veille", "ecrire_cours", "modifier_veille", "noter_reponse", "retirer_veille"],
      "un nouvel outil solo se décide (docs/confirmation.md), il ne s'ajoute pas en passant",
    );
    for (const t of solo) {
      assert.equal(t.annotations.readOnlyHint, false, t.name);
      assert.ok("annulation" in t.output.shape, t.name);
      assert.ok((t.solo ?? "").length >= 20, t.name);
    }
  });
});

describe("écriture solo (`noter_reponse`) — ni `confirme` publié, ni question posée", () => {
  it("sans élicitation : pas d'argument `confirme`, l'appel écrit aussitôt", async () => {
    const w = trainingDb();
    const client = await connectedClient(await testEngine(), { auth: testAuth(w.client) });
    const { tools } = await client.listTools();
    const noter = tools.find((t) => t.name === "noter_reponse") as R;
    assert.equal(CONFIRME in ((noter.inputSchema as R).properties as R), false);
    assert.equal(String(noter.description).includes(ARGUMENT_MODE_NOTE), false);
    const r = (await client.callTool({
      name: "noter_reponse",
      arguments: { cle: "shuffle-an-array", note: 3, retour: "Fisher-Yates juste." },
    })) as CallToolResult;
    assert.notEqual(r.isError, true);
    assert.equal((r.structuredContent as R).statut, "notee");
    assert.equal(w.db.training_review.length, 1);
  });

  it("avec élicitation : aucune question posée", async () => {
    const w = trainingDb();
    const client = await connectedClient(await testEngine(), { auth: testAuth(w.client), capabilities: { elicitation: {} } });
    const asked: string[] = [];
    client.setRequestHandler(ElicitRequestSchema, async (req) => {
      asked.push(req.params.message);
      return { action: "decline" };
    });
    const r = (await client.callTool({
      name: "noter_reponse",
      arguments: { cle: "shuffle-an-array", note: 2, retour: "Preuve d'uniformité manquante." },
    })) as CallToolResult;
    assert.equal((r.structuredContent as R).statut, "notee");
    assert.deepEqual(asked, []);
  });
});
