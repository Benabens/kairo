import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ElicitRequestSchema, McpError } from "@modelcontextprotocol/sdk/types.js";
import { fixedClock } from "../../core/clock.js";
import type { Engine } from "../../core/engine.js";
import { connectedClient, envelope, modernMeta, testAuth, testEngine } from "../../testing/context.js";
import { IDS } from "../../testing/fixtures.js";
import { INTERVIEW_ID, leakedSentinels, moduleClient, moduleDb, TODAY } from "../resources/_testing.mjs";

const clock = fixedClock(`${TODAY}T12:00:00Z`);
const engine = (): Promise<Engine> => testEngine({ clock });
const auth = () => testAuth(moduleClient(moduleDb()));
const ELICIT = { elicitation: { form: {} } };

type Message = { role: string; content: { type: string; text?: string; resource?: { uri: string; mimeType: string; text: string } } };

async function get(
  e: Engine,
  name: string,
  args: Record<string, string>,
  caps: Record<string, unknown> = {},
  extra: Record<string, unknown> = {},
) {
  return e.handle(envelope("prompts/get", { name, arguments: args, _meta: modernMeta(caps), ...extra }, { auth: auth() }));
}

const uris = (r: Record<string, unknown>) =>
  (r.messages as Message[]).filter((m) => m.content.type === "resource").map((m) => m.content.resource?.uri);
const firstText = (r: Record<string, unknown>) => (r.messages as Message[])[0].content.text ?? "";

describe("module C : prompts/list", () => {
  it("trois prompts, arguments dérivés du schéma (requis / facultatifs), icône", async () => {
    const r = await (await engine()).handle(envelope("prompts/list", { _meta: modernMeta() }, { auth: auth() }));
    const prompts = r.prompts as { name: string; title: string; icons?: unknown[]; arguments: { name: string; required: boolean }[] }[];
    const byName = Object.fromEntries(prompts.map((p) => [p.name, p]));
    assert.deepEqual(
      byName.lettre_motivation.arguments.map((a) => [a.name, a.required]),
      [
        ["offre", true],
        ["langue", false],
      ],
    );
    assert.deepEqual(
      byName.preparer_entretien.arguments.map((a) => [a.name, a.required]),
      [
        ["entreprise", true],
        ["poste", false],
      ],
    );
    assert.deepEqual(byName.revue_semaine.arguments, []);
    for (const p of prompts) assert.ok(p.title && p.icons?.length, p.name);
    assert.equal(r.cacheScope, "private");
  });
});

describe("module C : lettre_motivation", () => {
  it("libellé de la complétion → consigne + fiche de l'offre + profil embarqués (ressources citées)", async () => {
    const r = await get(await engine(), "lettre_motivation", { offre: "Google — Software Engineering Intern", langue: "en" });
    assert.equal(r.resultType, "complete");
    assert.deepEqual(uris(r), [`kairo://offres/${IDS.googleStage}`, "kairo://profil"]);
    assert.match(firstText(r), /Langue : anglais/);
    assert.match(firstText(r), /\[à compléter : … \]/);
    assert.match(firstText(r), /Kairo n'envoie rien/);
  });

  it("plusieurs offres + client avec élicitation (2026-07-28) : MRTR, la personne choisit, puis la lettre", async () => {
    const e = await engine();
    const first = await get(e, "lettre_motivation", { offre: "intern" }, ELICIT);
    assert.equal(first.resultType, "input_required");
    const req = (
      first.inputRequests as Record<string, { method: string; params: { requestedSchema: { properties: { offre: { enum: string[] } } } } }>
    ).offre;
    assert.equal(req.method, "elicitation/create");
    const options = req.params.requestedSchema.properties.offre.enum;
    assert.ok(options.length > 1 && options.length <= 6);
    const google = options.find((o) => o.includes("Google"));
    assert.ok(google);
    const done = await get(e, "lettre_motivation", { offre: "intern" }, ELICIT, {
      requestState: first.requestState,
      inputResponses: { offre: { action: "accept", content: { offre: google } } },
    });
    assert.equal(done.resultType, "complete");
    assert.deepEqual(uris(done), [`kairo://offres/${IDS.googleStage}`, "kairo://profil"]);
  });

  it("la personne refuse de choisir → erreur lisible, rien préparé", async () => {
    const e = await engine();
    const first = await get(e, "lettre_motivation", { offre: "intern" }, ELICIT);
    await assert.rejects(
      get(e, "lettre_motivation", { offre: "intern" }, ELICIT, {
        requestState: first.requestState,
        inputResponses: { offre: { action: "decline" } },
      }),
      (err: unknown) => err instanceof McpError && err.code === -32602 && /Aucune offre choisie/.test(err.message),
    );
  });

  it("plusieurs offres + client SANS élicitation : jamais de question, la liste pour faire choisir (aucun choix à sa place)", async () => {
    const r = await get(await engine(), "lettre_motivation", { offre: "intern" });
    assert.equal(r.resultType, "complete");
    assert.deepEqual(uris(r), []);
    assert.match(firstText(r), /demande à la personne laquelle/);
    assert.match(firstText(r), /kairo:\/\/offres\//);
  });

  it("legacy : le moteur pose la question (elicitation/create) au vrai client du SDK, puis rend la lettre", async () => {
    const c = await connectedClient(await engine(), { auth: auth(), capabilities: ELICIT });
    let asked = "";
    c.setRequestHandler(ElicitRequestSchema, async (req) => {
      asked = req.params.message;
      assert.equal(req.params.mode ?? "form", "form");
      assert.ok("requestedSchema" in req.params);
      const options = (req.params.requestedSchema.properties.offre as { enum: string[] }).enum;
      return { action: "accept", content: { offre: options.find((o) => o.includes("Epsilon")) ?? options[0] } };
    });
    const r = await c.getPrompt({ name: "lettre_motivation", arguments: { offre: "intern" } });
    assert.match(asked, /Laquelle/);
    assert.ok(r.messages.some((m) => m.content.type === "resource" && m.content.resource.uri === `kairo://offres/${IDS.eligibilityCase}`));
  });

  it("aucune offre ne correspond → introuvable (-32602)", async () => {
    await assert.rejects(get(await engine(), "lettre_motivation", { offre: "licorne quantique" }), (err: unknown) => {
      assert.ok(err instanceof McpError);
      assert.equal(err.code, -32602);
      return true;
    });
  });

  it("argument manquant → -32602 (validé par le schéma avant tout appel)", async () => {
    await assert.rejects(get(await engine(), "lettre_motivation", {}), (err: unknown) => err instanceof McpError && err.code === -32602);
  });
});

describe("module C : preparer_entretien", () => {
  it("entreprise (alias) + poste : historique, candidature, offre et profil embarqués", async () => {
    const r = await get(await engine(), "preparer_entretien", { entreprise: "acme", poste: "backend" });
    assert.deepEqual(uris(r), [
      "kairo://entreprises/Acme%20Corp",
      "kairo://candidatures/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      `kairo://offres/${IDS.acmeJob}`,
      `kairo://entretiens/${INTERVIEW_ID}`,
      "kairo://profil",
    ]);
    assert.match(firstText(r), /chez Acme Corp pour le poste « backend »/);
    assert.match(firstText(r), /entretiens déjà passés chez eux/);
    assert.match(firstText(r), /« à vérifier »/);
  });

  it("entreprise inconnue de Kairo : le dit, ne fabrique rien, joint seulement le profil", async () => {
    const r = await get(await engine(), "preparer_entretien", { entreprise: "Licorne SA" });
    assert.deepEqual(uris(r), ["kairo://profil"]);
    assert.match(firstText(r), /Kairo ne connaît aucune candidature/);
  });
});

describe("module C : revue_semaine", () => {
  it("consigne datée + ressource kairo://semaine", async () => {
    const r = await get(await engine(), "revue_semaine", {});
    assert.deepEqual(uris(r), ["kairo://semaine"]);
    assert.match(firstText(r), /du 2026-01-10 au 2026-01-17/);
  });

  it("legacy (SDK) : getPrompt accepté par le schéma du client", async () => {
    const c = await connectedClient(await engine(), { auth: auth() });
    const r = await c.getPrompt({ name: "revue_semaine" });
    assert.equal(r.messages.length, 2);
  });
});

describe("module C : aucune donnée sensible ne sort (fixtures piégées)", () => {
  /** Arguments d'exemple par prompt : un prompt ajouté sans exemple fait échouer ce test (couverture forcée). */
  const SAMPLES: Record<string, Record<string, string>[]> = {
    lettre_motivation: [{ offre: "Acme Corp — Backend Engineer" }, { offre: IDS.eligibilityCase }, { offre: "intern" }],
    preparer_entretien: [{ entreprise: "Acme Corp" }, { entreprise: "acme", poste: "backend" }, { entreprise: "Google" }],
    revue_semaine: [{}],
  };

  it("chaque prompt, chaque jeu d'arguments : ni e-mail, ni téléphone, ni droit au travail, ni dossier, ni document", async () => {
    const e = await engine();
    for (const p of e.registry.prompts) {
      const samples = SAMPLES[p.name];
      assert.ok(samples, `prompt « ${p.name} » sans arguments d'exemple dans ce test`);
      for (const args of samples) {
        const r = await get(e, p.name, args);
        assert.deepEqual(leakedSentinels(r), [], `${p.name} ${JSON.stringify(args)}`);
      }
    }
  });

  it("chaque ressource listée, lue : aucune sentinelle", async () => {
    const e = await engine();
    const list = await e.handle(envelope("resources/list", { _meta: modernMeta() }, { auth: auth() }));
    const all = [...(list.resources as { uri: string }[]).map((r) => r.uri), `kairo://offres/${IDS.eligibilityCase}`];
    for (const uri of all) {
      const r = await e.handle(envelope("resources/read", { uri, _meta: modernMeta() }, { auth: auth() }));
      assert.deepEqual(leakedSentinels(r), [], uri);
    }
  });
});
