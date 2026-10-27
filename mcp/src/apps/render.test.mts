/**
 * Rendu des vues (jsdom) nourries par la sortie RÉELLE de leurs outils sur les fixtures, au
 * travers d'un hôte simulé qui parle le protocole MCP Apps (ui/initialize, tool-input,
 * tool-result, tools/call relayé au moteur, ui/open-link, host-context-changed, teardown).
 */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type { Engine } from "../core/engine.js";
import { CAP, capDb } from "../testing/capacites-db.js";
import { envelope, testAuth, testEngine } from "../testing/context.js";
import { IDS } from "../testing/fixtures.js";
import { DEFAULT_CAPS, type FakeHost, openView, showResult } from "./fake-host.mjs";
import echeancesHtml from "./generated/echeances.js";
import entretiensHtml from "./generated/entretiens.js";
import offreHtml from "./generated/offre.js";
import offresHtml from "./generated/offres.js";
import pipelineHtml from "./generated/pipeline.js";

type Json = Record<string, unknown>;
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

let engine: Engine;
const open: FakeHost[] = [];

async function call(name: string, args: Json = {}): Promise<Json> {
  return engine.handle(envelope("tools/call", { name, arguments: args }));
}
const relay = (name: string, args: Json) => call(name, args);

async function view(html: string, tool: string, args: Json = {}, opts: Parameters<typeof showResult>[3] = {}): Promise<FakeHost> {
  const fh = await showResult(html, args, await call(tool, args), { callTool: relay, ...opts });
  open.push(fh);
  return fh;
}

const $ = (fh: FakeHost, sel: string) => fh.document.querySelector(sel);
const $$ = (fh: FakeHost, sel: string) => [...fh.document.querySelectorAll(sel)];
const text = (fh: FakeHost) => fh.document.getElementById("app")?.textContent ?? "";

before(async () => {
  engine = await testEngine();
});
after(() => {
  for (const fh of open) fh.close();
});

describe("vue offres (meilleures_offres, chercher)", () => {
  it("une rangée par offre, titre = lien vers la fiche de l'app, note telle quelle, jamais d'id à l'écran", async () => {
    const result = await call("meilleures_offres", {});
    const offres = (result.structuredContent as { offres: Json[] }).offres;
    const fh = await view(offresHtml, "meilleures_offres");
    await fh.until(() => $$(fh, ".row").length > 0, "rangées");
    assert.equal($$(fh, ".row").length, offres.length);
    assert.equal($(fh, ".view-title")?.textContent, "Meilleures offres");
    const first = $(fh, ".row .olink") as HTMLAnchorElement;
    assert.equal(first.textContent, offres[0].titre);
    assert.equal(first.getAttribute("href"), `https://app.kairocareer.app/offres/${offres[0].id}`);
    const pill = $(fh, ".row .score") as HTMLElement;
    assert.equal(pill.textContent, String(offres[0].score));
    assert.ok(pill.classList.contains("t-hi"));
    assert.doesNotMatch(text(fh), UUID, "aucun id brut dans le texte affiché");
  });

  it("clic sur une offre → ui/open-link par l'hôte (le lien natif reste un vrai href)", async () => {
    const fh = await view(offresHtml, "meilleures_offres");
    const link = await fh.until(() => $(fh, ".row .olink") as HTMLAnchorElement | null, "lien");
    const ev = new fh.window.MouseEvent("click", { bubbles: true, cancelable: true });
    link.dispatchEvent(ev);
    assert.ok(ev.defaultPrevented);
    const req = await fh.until(() => fh.messages("ui/open-link")[0], "ui/open-link");
    assert.deepEqual(req.params, { url: link.href });
  });

  it("« Détail » rappelle l'outil `offre` par l'hôte et déplie la fiche courte", async () => {
    const fh = await view(offresHtml, "meilleures_offres", { entreprise: "Epsilon" });
    const btn = await fh.until(() => $(fh, ".row-toggle") as HTMLButtonElement | null, "bouton Détail");
    btn.click();
    const callMsg = await fh.until(() => fh.messages("tools/call")[0], "tools/call");
    assert.deepEqual(callMsg.params, { name: "offre", arguments: { id: IDS.eligibilityCase } });
    await fh.until(() => $(fh, ".row-detail .fiche-compact"), "fiche dépliée");
    assert.equal(btn.getAttribute("aria-expanded"), "true");
    assert.match($(fh, ".row-detail")?.textContent ?? "", /À risque/);
    assert.ok($(fh, ".row-detail blockquote.quote"), "la citation de l'annonce est montrée");
  });

  it("sans `serverTools`, pas de bouton Détail (la vue n'appelle rien)", async () => {
    const fh = await view(offresHtml, "meilleures_offres", {}, { hostCapabilities: { openLinks: {} } });
    await fh.until(() => $$(fh, ".row").length > 0, "rangées");
    assert.equal($$(fh, ".row-toggle").length, 0);
  });

  it("recherche : titre tiré de l'appel, liste vide dite en phrase", async () => {
    const fh = await view(offresHtml, "chercher", { texte: "zzzz introuvable" });
    await fh.until(() => $(fh, ".empty"), "état vide");
    assert.equal($(fh, ".view-title")?.textContent, "Recherche : « zzzz introuvable »");
    assert.equal($(fh, ".empty")?.textContent, "Aucun résultat.");
  });

  it("une erreur de l'outil s'affiche telle que le serveur l'a écrite", async () => {
    const fh = await openView(offresHtml);
    open.push(fh);
    fh.notify("ui/notifications/tool-result", { content: [{ type: "text", text: "Type d'offre inconnu : « x »." }], isError: true });
    const alert = await fh.until(() => $(fh, "[role=alert]"), "alerte");
    assert.match(alert.textContent ?? "", /Type d'offre inconnu/);
  });

  it("le contenu d'une annonce n'est jamais interprété comme du HTML", async () => {
    const fh = await openView(offresHtml);
    open.push(fh);
    const evil = '<img src=x onerror="window.__pwned=1">Stage';
    fh.notify("ui/notifications/tool-result", {
      content: [{ type: "text", text: "…" }],
      structuredContent: {
        offres: [
          {
            id: IDS.googleStage,
            titre: evil,
            entreprise: "<b>Evil</b>",
            lieu: "Zurich",
            teletravail: false,
            type: "Stage",
            score: 80,
            raison_score: "<script>window.__pwned=2</script>",
            echeance: null,
            lien: "javascript:alert(1)",
          },
        ],
        total_renvoye: 1,
      },
    });
    await fh.until(() => $(fh, ".row"), "rangée");
    assert.equal($$(fh, "#app img, #app b, #app script").length, 0);
    assert.equal($(fh, ".row .olink")?.textContent, evil);
    assert.equal((fh.window as unknown as { __pwned?: number }).__pwned, undefined);
  });

  it("thème de l'hôte appliqué, suivi à chaud ; police de l'hôte reprise", async () => {
    const fh = await view(
      offresHtml,
      "meilleures_offres",
      {},
      {
        hostContext: { theme: "light", styles: { variables: { "--font-sans": "Host Sans, sans-serif" } } },
      },
    );
    const root = fh.document.documentElement;
    await fh.until(() => root.dataset.theme === "light", "thème clair");
    assert.equal(root.style.getPropertyValue("--font-ui"), "Host Sans, sans-serif");
    fh.notify("ui/notifications/host-context-changed", { theme: "dark" });
    await fh.until(() => root.dataset.theme === "dark", "retour au sombre");
  });
});

describe("vue échéances", () => {
  it("groupées par jour avec les jours restants du serveur ; le segment rappelle `echeances`", async () => {
    const result = await call("echeances", { jours: 14 });
    const items = (result.structuredContent as { echeances: Json[] }).echeances;
    const fh = await view(echeancesHtml, "echeances", { jours: 14 });
    await fh.until(() => $$(fh, ".day").length > 0, "jours");
    assert.equal($$(fh, ".day").length, new Set(items.map((i) => i.echeance)).size);
    assert.equal($$(fh, ".row").length, items.length);
    assert.match($(fh, ".view-meta")?.textContent ?? "", /14 prochains jours/);
    const pressed = $(fh, '.seg-btn[aria-pressed="true"]');
    assert.equal(pressed?.textContent, "14 j");

    ($$(fh, ".seg-btn").find((b) => b.textContent === "7 j") as HTMLButtonElement).click();
    const req = await fh.until(() => fh.messages("tools/call")[0], "tools/call");
    assert.deepEqual(req.params, { name: "echeances", arguments: { jours: 7 } });
    const seven = ((await call("echeances", { jours: 7 })).structuredContent as { echeances: Json[] }).echeances;
    await fh.until(() => $(fh, '.seg-btn[aria-pressed="true"]')?.textContent === "7 j", "segment 7 j");
    assert.equal($$(fh, ".row").length, seven.length);
    assert.match($(fh, ".view-meta")?.textContent ?? "", /7 prochains jours/);
  });
});

describe("vue offre (fiche)", () => {
  it("note, raison, éligibilité citée, liens app et annonce", async () => {
    const fh = await view(offreHtml, "offre", { id: IDS.eligibilityCase });
    await fh.until(() => $(fh, ".fiche"), "fiche");
    assert.equal($(fh, ".fiche-title")?.textContent, "Research Intern");
    assert.equal($(fh, ".score-lg")?.textContent, "70");
    assert.match($(fh, ".why")?.textContent ?? "", /sous réserve du visa/);
    assert.match($(fh, ".elig")?.textContent ?? "", /À risque/);
    assert.equal($$(fh, ".elig-point").length, 1, "seuls les points qui ne sont pas « ok »");
    assert.match($(fh, ".quote")?.textContent ?? "", /eligible to work in the US/);
    const links = $$(fh, ".fiche-actions a") as HTMLAnchorElement[];
    assert.deepEqual(
      links.map((a) => a.getAttribute("href")),
      [`https://app.kairocareer.app/offres/${IDS.eligibilityCase}`, "https://example.com/epsilon-stage"],
    );
    assert.doesNotMatch(text(fh), UUID);
  });

  it("annonce retirée : encadré hors de l'offre, avec sa raison", async () => {
    const fh = await view(offreHtml, "offre", { id: IDS.expiredHighScore });
    const retired = await fh.until(() => $(fh, ".retired"), "encadré retirée");
    assert.match(retired.textContent ?? "", /Annonce retirée.*Absente du board/);
  });

  it("plein écran proposé seulement si l'hôte le permet", async () => {
    const fh = await view(
      offreHtml,
      "offre",
      { id: IDS.googleStage },
      { hostContext: { availableDisplayModes: ["inline", "fullscreen"] } },
    );
    const btn = await fh.until(
      () => $$(fh, "button").find((b) => b.textContent?.includes("Plein écran")) as HTMLButtonElement | undefined,
      "bouton plein écran",
    );
    btn.click();
    const req = await fh.until(() => fh.messages("ui/request-display-mode")[0], "ui/request-display-mode");
    assert.deepEqual(req.params, { mode: "fullscreen" });
    await fh.until(() => fh.document.documentElement.dataset.display === "fullscreen", "mode plein écran");
    const plain = await view(offreHtml, "offre", { id: IDS.googleStage });
    await plain.until(() => $(plain, ".fiche"), "fiche");
    assert.ok(!$$(plain, "button").some((b) => b.textContent?.includes("Plein écran")));
  });
});

describe("vue pipeline (suivi)", () => {
  it("une colonne par étape, offre indisponible dite, filtre par réponse", async () => {
    const fh = await view(pipelineHtml, "suivi");
    await fh.until(() => $$(fh, ".col").length > 0, "colonnes");
    const heads = $$(fh, ".col-head").map((h) => h.childNodes[1]?.textContent);
    assert.deepEqual(heads, ["Candidaté", "Entretien"], "ordre du Pipeline, étapes vides tues, ignorées exclues par l'outil");
    assert.ok($(fh, ".card.st-interview .olink"));
    assert.match($(fh, ".card.st-applied")?.textContent ?? "", /Offre indisponible/);
    ($$(fh, ".seg-btn").find((b) => b.textContent?.startsWith("Non")) as HTMLButtonElement).click();
    await fh.until(() => $(fh, ".empty"), "filtre vide");
    assert.equal($(fh, ".empty")?.textContent, "Aucune candidature pour ce filtre.");
  });
});

describe("vue entretiens (entretiens)", () => {
  it("une carte par entretien, résultat filtrable, « Exercices » rappelle `entretien` et déplie la liste, aucun id à l'écran", async () => {
    const auth = testAuth(capDb(new Date().toISOString().slice(0, 10)).client);
    const callAs = (name: string, args: Json) => engine.handle(envelope("tools/call", { name, arguments: args }, { auth }));
    const fh = await showResult(entretiensHtml, {}, await callAs("entretiens", {}), { callTool: callAs });
    open.push(fh);
    await fh.until(() => $$(fh, ".card").length > 0, "cartes");
    assert.equal($$(fh, ".card").length, 3);
    assert.ok($(fh, ".card.st-archived"), "refus teinté archivé");
    assert.doesNotMatch(text(fh), UUID);
    const btn = $$(fh, ".row-toggle").find((b) => b.textContent?.includes("Exercices (2)")) as HTMLButtonElement;
    btn.click();
    await fh.until(() => $$(fh, ".ex").length === 2, "exercices dépliés");
    assert.match(text(fh), /Carnet d'ordres/);
    assert.match(text(fh), /Pièges : Ordres annulés deux fois/);
    assert.doesNotMatch(text(fh), new RegExp(CAP.interviewNova));
    ($$(fh, ".seg-btn").find((b) => b.textContent?.startsWith("Réussi")) as HTMLButtonElement).click();
    await fh.until(() => $$(fh, ".card").length === 1, "filtre réussi");
  });
});

describe("protocole", () => {
  it("poignée de main conforme, taille signalée, teardown et ping répondus", async () => {
    const fh = await view(pipelineHtml, "suivi");
    const init = fh.messages("ui/initialize")[0];
    assert.equal((init.params as Json).protocolVersion, "2026-01-26");
    assert.deepEqual((init.params as Json).appInfo, { name: "kairo-pipeline", version: "1.0.0" });
    await fh.until(() => fh.messages("ui/notifications/size-changed")[0], "size-changed");
    assert.deepEqual(await fh.request("ui/resource-teardown", { reason: "test" }), { jsonrpc: "2.0", id: 1000, result: {} });
    const ping = await fh.request("ping");
    assert.deepEqual(ping.result, {});
    const unknown = await fh.request("ui/inconnue");
    assert.equal((unknown.error as Json).code, -32601);
  });

  it("ignore un message qui ne vient pas de la fenêtre parente", async () => {
    const fh = await openView(offresHtml, { hostCapabilities: DEFAULT_CAPS });
    open.push(fh);
    fh.window.dispatchEvent(
      new fh.window.MessageEvent("message", {
        data: { jsonrpc: "2.0", method: "ui/notifications/tool-result", params: { content: [{ type: "text", text: "x" }], isError: true } },
        source: fh.window as never,
      }),
    );
    await new Promise((r) => setTimeout(r, 30));
    assert.equal($(fh, "[role=alert]"), null);
    assert.ok($(fh, ".waiting"), "toujours en attente du vrai résultat");
  });
});
