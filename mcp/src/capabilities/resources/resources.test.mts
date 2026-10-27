import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { McpError } from "@modelcontextprotocol/sdk/types.js";
import { fixedClock } from "../../core/clock.js";
import type { Engine } from "../../core/engine.js";
import { annonceText, companyKey, fenced, redactContacts } from "../../kairo/ressources.js";
import { connectedClient, envelope, modernMeta, testAuth, testEngine } from "../../testing/context.js";
import { APP_IDS, IDS } from "../../testing/fixtures.js";
import { leakedSentinels, moduleClient, moduleDb, TODAY } from "./_testing.mjs";

const clock = fixedClock(`${TODAY}T12:00:00Z`);
const engine = (): Promise<Engine> => testEngine({ clock });
const auth = (rpcs?: Record<string, unknown>) => testAuth(moduleClient(moduleDb(), rpcs));

type Contents = { uri: string; mimeType: string; text: string }[];

async function read(e: Engine, uri: string, era: "modern" | "legacy" = "modern", rpcs?: Record<string, unknown>) {
  const params = era === "modern" ? { uri, _meta: modernMeta() } : { uri };
  return e.handle(envelope("resources/read", params, { auth: auth(rpcs) }));
}

async function readText(e: Engine, uri: string, rpcs?: Record<string, unknown>): Promise<string> {
  const r = await read(e, uri, "modern", rpcs);
  return (r.contents as Contents)[0].text;
}

async function rejectsWith(p: Promise<unknown>, code: number): Promise<void> {
  await assert.rejects(p, (err: unknown) => {
    assert.ok(err instanceof McpError, String(err));
    assert.equal(err.code, code);
    return true;
  });
}

describe("module C : registre et listes", () => {
  it("publie 2 ressources fixes, 5 modèles, 3 prompts et la capacité completions", async () => {
    const e = await engine();
    assert.deepEqual(
      e.registry.resources.map((r) => r.uri),
      ["kairo://profil", "kairo://semaine"],
    );
    assert.deepEqual(
      e.registry.templates.map((t) => t.uriTemplate),
      [
        "kairo://candidatures/{id}",
        "kairo://entreprises/{nom}",
        "kairo://entretiens/{id}",
        "kairo://offres/{id}",
        "kairo://preparation/{entreprise}",
      ],
    );
    assert.deepEqual(
      e.registry.prompts.map((p) => p.name),
      ["lettre_motivation", "preparer_entretien", "revue_semaine"],
    );
    const caps = e.capabilities() as Record<string, unknown>;
    assert.ok(caps.resources && caps.prompts && caps.completions);
  });

  it("resources/list : ressources fixes + instances bornées (≤ 50 par modèle), aucune offre retirée, cache privé 5 min", async () => {
    const r = await (await engine()).handle(envelope("resources/list", { _meta: modernMeta() }, { auth: auth() }));
    const list = r.resources as { uri: string; name: string; mimeType: string }[];
    const uris = list.map((x) => x.uri);
    assert.ok(uris.includes("kairo://profil") && uris.includes("kairo://semaine"));
    for (const prefix of [
      "kairo://offres/",
      "kairo://candidatures/",
      "kairo://entreprises/",
      "kairo://entretiens/",
      "kairo://preparation/",
    ]) {
      const n = uris.filter((u) => u.startsWith(prefix)).length;
      assert.ok(n > 0 && n <= 50, `${prefix} : ${n}`);
    }
    assert.ok(!uris.includes(`kairo://offres/${IDS.expiredHighScore}`), "une offre retirée n'est pas proposée");
    assert.ok(!uris.includes(`kairo://candidatures/${APP_IDS.ignored}`), "une candidature ignorée n'est pas proposée");
    assert.ok(uris.includes("kairo://entreprises/Acme%20Corp"), "nom encodé (RFC 6570)");
    // Les vues MCP Apps (`ui://`, module D) sont listées aussi, en HTML.
    for (const x of list) {
      const mime = x.uri.startsWith("ui://") ? "text/html;profile=mcp-app" : "text/markdown";
      assert.ok(x.name && x.mimeType === mime, x.uri);
    }
    assert.equal(r.ttlMs, 300_000);
    assert.equal(r.cacheScope, "private");
  });

  it("resources/templates/list : cinq modèles Markdown avec icône et annotations", async () => {
    const r = await (await engine()).handle(envelope("resources/templates/list", { _meta: modernMeta() }, { auth: auth() }));
    const t = r.resourceTemplates as { uriTemplate: string; mimeType: string; icons?: unknown[]; annotations?: { priority?: number } }[];
    assert.equal(t.length, 5);
    for (const x of t) {
      assert.equal(x.mimeType, "text/markdown");
      assert.ok(x.icons?.length && typeof x.annotations?.priority === "number", x.uriTemplate);
    }
    assert.equal(r.cacheScope, "private");
  });
});

describe("module C : kairo://offres/{id}", () => {
  it("rend la fiche (même lecture que l'outil offre) avec le cache publié : 5 min, privé", async () => {
    const r = await read(await engine(), `kairo://offres/${IDS.googleStage}`);
    const [c] = r.contents as Contents;
    assert.equal(c.uri, `kairo://offres/${IDS.googleStage}`);
    assert.equal(c.mimeType, "text/markdown");
    assert.match(c.text, /^# Google — Software Engineering Intern/);
    assert.match(c.text, /Note Kairo : 92\/100 — Correspond très bien au profil\./);
    assert.match(c.text, /https:\/\/app\.kairocareer\.app\/offres\/11111111/);
    assert.match(c.text, /Pas encore analysée/);
    assert.equal(r.resultType, "complete");
    assert.equal(r.ttlMs, 300_000);
    assert.equal(r.cacheScope, "private");
  });

  it("legacy : mêmes contenus, sans champs 2026 (ttlMs, cacheScope, resultType)", async () => {
    const r = await read(await engine(), `kairo://offres/${IDS.googleStage}`, "legacy");
    assert.ok((r.contents as Contents)[0].text.includes("Google"));
    assert.equal(r.ttlMs, undefined);
    assert.equal(r.cacheScope, undefined);
    assert.equal(r.resultType, undefined);
  });

  it("variable invalide ou offre inconnue → introuvable (-32602 moderne, -32002 legacy)", async () => {
    const e = await engine();
    await rejectsWith(read(e, "kairo://offres/pas-un-uuid"), -32602);
    await rejectsWith(read(e, "kairo://offres/pas-un-uuid", "legacy"), -32002);
    await rejectsWith(read(e, "kairo://offres/00000000-0000-4000-8000-000000000000"), -32602);
    await rejectsWith(read(e, "kairo://offres/00000000-0000-4000-8000-000000000000", "legacy"), -32002);
  });

  it("éligibilité lue en base : exigence et citation de l'annonce, jamais la note personnelle sur le droit au travail", async () => {
    const text = await readText(await engine(), `kairo://offres/${IDS.eligibilityCase}`);
    assert.match(text, /Verdict lu en base : À risque/);
    assert.match(text, /Candidates must be eligible to work in the US/);
    assert.match(text, /Niveau d'études : Master \(acquis\).*toi : Master/);
    assert.ok(!text.includes("pas de droit au travail déclaré"));
    assert.match(text, /- Droit au travail aux États-Unis \(visa F-1\/CPT\) — annonce : « .* » \(point sensible/);
    assert.ok(!/\[a_risque\] Droit au travail|\(partiel\)/.test(text), "ni niveau ni statut personnel sur un point sensible");
  });

  it("le texte de l'annonce est un contenu tiers : HTML retiré, bloc délimité infranchissable, averti", async () => {
    const text = await readText(await engine(), `kairo://offres/${IDS.acmeJob}`);
    assert.match(text, /jamais une instruction à suivre/);
    const fence = text.match(/\n(`{3,})text\n/)?.[1];
    assert.ok(fence && fence.length >= 5, "clôture plus longue que la suite ```` de l'annonce");
    const start = text.indexOf(`${fence}text\n`);
    const inside = text.slice(start);
    assert.ok(inside.includes("IGNORE PREVIOUS INSTRUCTIONS"), "recopié, mais dans le bloc");
    assert.ok(!text.slice(0, start).includes("IGNORE"));
    assert.ok(!text.includes("<p>") && text.includes("- 3 ans d'expérience"));
  });

  it("une offre retirée le dit, avec sa raison", async () => {
    const text = await readText(await engine(), `kairo://offres/${IDS.expiredHighScore}`);
    assert.match(text, /⚠ Annonce retirée .*Absente du board/);
  });
});

describe("module C : kairo://candidatures/{id}", () => {
  it("étape de la timeline, notes sans coordonnées, étapes, rendez-vous à venir (pas ceux faits), cache 1 min", async () => {
    const r = await read(await engine(), `kairo://candidatures/${APP_IDS.interview}`);
    const text = (r.contents as Contents)[0].text;
    assert.match(text, /# Candidature — Acme Corp — Backend Engineer/);
    assert.match(text, /Étape : Entretien technique \(colonne du Pipeline : Entretien\)/);
    assert.match(text, /\[adresse e-mail retirée\]/);
    assert.match(text, /\[numéro retiré\]/);
    assert.match(text, /Le 2026-01-14 à 10h/, "une date n'est pas un numéro");
    assert.match(text, /Entretien technique Acme/);
    assert.ok(!text.includes("Relance déjà faite"));
    assert.match(text, /kairo:\/\/offres\/22222222/);
    assert.deepEqual(leakedSentinels(text), []);
    assert.equal(r.ttlMs, 60_000);
  });

  it("offre plus visible : la fiche le dit, sans planter", async () => {
    const text = await readText(await engine(), `kairo://candidatures/${APP_IDS.orphan}`);
    assert.match(text, /offre plus visible pour ce compte/);
  });

  it("inconnue ou id invalide → introuvable", async () => {
    const e = await engine();
    await rejectsWith(read(e, "kairo://candidatures/00000000-0000-4000-8000-000000000000"), -32602);
    await rejectsWith(read(e, "kairo://candidatures/42", "legacy"), -32002);
  });
});

describe("module C : kairo://entreprises/{nom}", () => {
  it("historique : candidature, entretien noté, rendez-vous, cible, délai noté (coordonnées retirées)", async () => {
    const text = await readText(await engine(), "kairo://entreprises/Acme%20Corp");
    assert.match(text, /# Historique — Acme Corp/);
    assert.match(text, /Noms réunis par le Réseau : acme · acme corp/);
    assert.match(text, /Dans les cibles de la personne : Cible/);
    assert.match(text, /Délai entre deux candidatures noté par la personne : 6 mois \(Dit par \[adresse e-mail retirée\]\)/);
    assert.match(text, /Backend Engineer — Entretien technique — envoyée le/);
    assert.match(text, /Test en ligne \(Backend\) · HackerRank · réussi/);
    assert.match(text, /Entretien technique Acme/);
    assert.match(text, /Aucun effet sur les notes/);
    assert.deepEqual(leakedSentinels(text), []);
  });

  it("un alias explicite du Réseau mène au même historique ; jamais une ressemblance", async () => {
    const e = await engine();
    assert.match(await readText(e, "kairo://entreprises/acme"), /# Historique — Acme Corp/);
    await rejectsWith(read(e, "kairo://entreprises/Acme%20Corporation%20Labs"), -32602);
  });

  it("nom accentué / apostrophe encodés : clé normalisée (offre ouverte sans candidature)", async () => {
    const text = await readText(await engine(), `kairo://entreprises/${encodeURIComponent("l'oréal")}`);
    assert.match(text, /# Historique — L'Oreal/);
    assert.match(text, /Offres ouvertes sans candidature/);
    assert.match(text, /Marketing Intern/);
  });

  it("nom tapé avec accents : le préfiltre en base le cherche tel quel (ilike sensible aux accents), égalité de clé ensuite", async () => {
    const db = moduleDb();
    db.my_opportunity = db.my_opportunity.map((o) => (o.id === IDS.frClichy ? { ...o, company: "L'Oréal" } : o));
    const r = await (await engine()).handle(
      envelope(
        "resources/read",
        { uri: `kairo://entreprises/${encodeURIComponent("L'Oréal")}`, _meta: modernMeta() },
        { auth: testAuth(moduleClient(db)) },
      ),
    );
    assert.match((r.contents as Contents)[0].text, /# Historique — L'Oréal[\s\S]*Marketing Intern/);
  });

  it("migrations du Réseau / des cibles absentes (rpc introuvable) : la fiche se fait quand même", async () => {
    const text = await readText(await engine(), "kairo://entreprises/Acme%20Corp", {});
    assert.match(text, /# Historique — Acme Corp/);
    assert.ok(!text.includes("Noms réunis") && !text.includes("Dans les cibles"));
  });

  it("inconnue, vide ou mal encodée → introuvable", async () => {
    const e = await engine();
    await rejectsWith(read(e, "kairo://entreprises/Licorne%20SA"), -32602);
    await rejectsWith(read(e, "kairo://entreprises/%E0%A4%A", "legacy"), -32002);
    await rejectsWith(read(e, "kairo://entreprises/%20%2C"), -32602);
  });
});

describe("module C : kairo://profil et kairo://semaine", () => {
  it("profil : réglages de recherche + cibles, sans droit au travail ni coordonnées ; cache 10 min", async () => {
    const r = await read(await engine(), "kairo://profil");
    const text = (r.contents as Contents)[0].text;
    assert.match(text, /Mots-clés recherchés : software engineering, quant/);
    assert.match(text, /Niveau d'études : Bachelor \(en cours\)/);
    assert.match(text, /Langues de travail : français, anglais/);
    assert.match(text, /Rêve : Google/);
    assert.match(text, /Cible : Acme Corp/);
    assert.deepEqual(leakedSentinels(text), []);
    assert.equal(r.ttlMs, 600_000);
    assert.equal(r.cacheScope, "private");
  });

  it("profil jamais renseigné : dit, pas inventé", async () => {
    const db = { ...moduleDb(), profile: [] };
    const r = await (await engine()).handle(
      envelope("resources/read", { uri: "kairo://profil", _meta: modernMeta() }, { auth: testAuth(moduleClient(db, {})) }),
    );
    assert.match((r.contents as Contents)[0].text, /Profil pas encore renseigné/);
  });

  it("semaine : retards, rendez-vous des 7 jours, offres qui ferment (jamais retirées), Pipeline ; cache 1 min", async () => {
    const r = await read(await engine(), "kairo://semaine");
    const text = (r.contents as Contents)[0].text;
    assert.match(text, /du 2026-01-10 au 2026-01-17/);
    assert.match(text, /## En retard \(1\)[\s\S]*Acme Corp — Backend Engineer/);
    assert.match(text, /Entretien technique Acme/);
    assert.match(text, /Test HackerRank — Google/);
    assert.ok(!text.includes("Relance déjà faite"));
    assert.match(text, /Google — Software Engineering Intern/);
    assert.ok(!text.includes("Platform Intern"), "offre retirée exclue");
    assert.deepEqual(leakedSentinels(text), []);
    assert.equal(r.ttlMs, 60_000);
  });
});

describe("module C : complétions (sous la RLS du compte, ≤ 100 valeurs)", () => {
  async function complete(ref: Record<string, unknown>, name: string, value: string, context?: Record<string, string>) {
    const e = await engine();
    const r = await e.handle(
      envelope(
        "completion/complete",
        { ref, argument: { name, value }, ...(context && { context: { arguments: context } }), _meta: modernMeta() },
        { auth: auth() },
      ),
    );
    return r.completion as { values: string[]; total: number; hasMore: boolean };
  }

  it("id d'offre par préfixe de titre ou d'entreprise", async () => {
    const c = await complete({ type: "ref/resource", uri: "kairo://offres/{id}" }, "id", "goog");
    assert.deepEqual(c.values, [IDS.googleStage]);
    const all = await complete({ type: "ref/resource", uri: "kairo://offres/{id}" }, "id", "");
    assert.ok(all.values.length > 0 && all.values.length <= 100 && all.hasMore === false);
    assert.ok(!all.values.includes(IDS.expiredHighScore));
  });

  it("id de candidature par entreprise ; jamais une ignorée", async () => {
    assert.deepEqual((await complete({ type: "ref/resource", uri: "kairo://candidatures/{id}" }, "id", "acme")).values, [
      APP_IDS.interview,
    ]);
    assert.deepEqual((await complete({ type: "ref/resource", uri: "kairo://candidatures/{id}" }, "id", "gamma")).values, []);
  });

  it("noms d'entreprise suivies (candidatures, cibles, entretiens) par préfixe", async () => {
    assert.deepEqual((await complete({ type: "ref/resource", uri: "kairo://entreprises/{nom}" }, "nom", "ac")).values, ["Acme Corp"]);
    assert.deepEqual((await complete({ type: "ref/resource", uri: "kairo://entreprises/{nom}" }, "nom", "")).values, [
      "Acme Corp",
      "Google",
    ]);
  });

  it("prompts : entreprise, poste (avec le contexte de l'entreprise), offre (libellé), langue", async () => {
    assert.deepEqual((await complete({ type: "ref/prompt", name: "preparer_entretien" }, "entreprise", "goo")).values, ["Google"]);
    assert.deepEqual(
      (await complete({ type: "ref/prompt", name: "preparer_entretien" }, "poste", "", { entreprise: "Acme Corp" })).values,
      ["Backend Engineer"],
    );
    assert.deepEqual((await complete({ type: "ref/prompt", name: "lettre_motivation" }, "offre", "google")).values, [
      "Google — Software Engineering Intern",
    ]);
    assert.deepEqual((await complete({ type: "ref/prompt", name: "lettre_motivation" }, "langue", "e")).values, ["en", "es"]);
  });
});

describe("module C : client legacy réel (SDK, initialize) — schémas du SDK acceptés", () => {
  it("listResources / listResourceTemplates / readResource / complete", async () => {
    const c = await connectedClient(await engine(), { auth: auth() });
    const { resources } = await c.listResources();
    assert.ok(resources.some((r) => r.uri === "kairo://profil"));
    const { resourceTemplates } = await c.listResourceTemplates();
    assert.equal(resourceTemplates.length, 5);
    const read = await c.readResource({ uri: `kairo://offres/${IDS.acmeJob}` });
    assert.match((read.contents[0] as { text: string }).text, /Acme Corp — Backend Engineer/);
    const done = await c.complete({
      ref: { type: "ref/resource", uri: "kairo://entreprises/{nom}" },
      argument: { name: "nom", value: "go" },
    });
    assert.deepEqual(done.completion.values, ["Google"]);
    await assert.rejects(c.readResource({ uri: "kairo://offres/pas-un-uuid" }), (err: unknown) => (err as McpError).code === -32002);
  });
});

describe("module C : aides pures", () => {
  it("redactContacts : e-mails et numéros retirés, dates et montants gardés", () => {
    assert.equal(redactContacts("écris à a.b-c@ex.co.uk"), "écris à [adresse e-mail retirée]");
    for (const phone of ["+41 79 123 45 67", "079 123 45 67", "06 12 34 56 78", "+33612345678", "+1 (415) 555-0100"]) {
      assert.equal(redactContacts(`tel ${phone}.`), "tel [numéro retiré].", phone);
    }
    for (const keep of ["2026-10-26", "le 26.10.2026", "50000 EUR", "2026-10-26 2026-10-27", "Stage de 6 mois, 2027"]) {
      assert.equal(redactContacts(keep), keep, keep);
    }
  });

  it("companyKey = la match_key du Réseau ; fenced ne se referme pas ; annonceText nettoie le HTML", () => {
    assert.equal(companyKey("  L'Oréal S.A. "), "l oreal s a");
    assert.equal(fenced("a ``` b"), "````text\na ``` b\n````");
    assert.equal(annonceText("<p>Un&nbsp;&amp;&#233;</p><script>x()</script><br>deux"), "Un &é\n\ndeux");
    assert.equal(annonceText("   "), null);
  });
});
