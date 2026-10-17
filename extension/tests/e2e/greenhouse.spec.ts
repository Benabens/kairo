/**
 * De bout en bout, avec la vraie extension : un formulaire React bâti comme celui de
 * Greenhouse (fixture `react-form`), servi à une adresse Greenhouse ; le script de page
 * injecté par le manifeste, le service worker, le calque de marques, le panneau. « Ben » est
 * joué par Playwright. C'est la répétition de ce qu'il fera sur ses vraies candidatures.
 */
import type { Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { OFFLINE_ARGS } from "../../bench/replay";
import { OUT, ROOT } from "../support/build";
import { unnamedControls, weakText } from "./a11y";
import { expect, FAKE_PORT, test } from "./extension";
import { startFakeKairo, type FakeKairo } from "./fake-kairo";

const FORM = "https://boards.greenhouse.io/embed/job_app?for=acme&token=4012345";

// Aucune requête ne sort : ce que les routes ne servent pas ne se résout pas (sauf le faux Kairo local).
test.use({ extArgs: OFFLINE_ARGS.map((a) => `${a} , EXCLUDE 127.0.0.1`) });

function raw(over: Record<string, unknown>): Record<string, unknown> {
  const key = String(over.key);
  return { key, label: key, field_name: key, type: "input_text", required: true, kind: "known", value: "", source: "profile:identity.first_name", confidence: "high", flag: null, survey_key: key, step: 0, widget: "text", class: "plain", ...over };
}

/** Le dossier que le cerveau rendrait pour ce formulaire, avec le profil fictif « Ada Martin ». */
const DOSSIER = {
  version: 2,
  job: { provider: "greenhouse", board: "acme", gh_id: "4012345", title: "Software Engineering Intern", company: "Acme", location: "Zurich, CH", url: FORM, employment_type: null, duration: null, apply_urls: [FORM] },
  eligibility: { verdict: null, reasons: [], forced: false },
  fields: [
    raw({ key: "first_name", label: "First Name", value: "Ada" }),
    raw({ key: "phone", label: "Phone", value: "+33 7 69 95 30 33", source: "profile:identity.phone", widget: "phone_intl" }),
    raw({ key: "location", label: "Location (City)", survey_key: "candidate-location", value: "Lausanne", source: "profile:identity.city", type: "multi_value_single_select", widget: "combobox_remote", hints: { country_names: ["Switzerland"] } }),
    raw({ key: "question_state", label: "Which U.S. state do you live in?", type: "multi_value_single_select", kind: "choice", value: "N/A - I do not reside in the above states", options: ["Alaska", "Arkansas", "California", "Kansas", "N/A - I do not reside in the above states"], widget: "react_select" }),
    raw({ key: "question_auth", label: "Are you legally authorized to work in the United States?", type: "multi_value_single_select", kind: "sensitive", value: "Yes", options: ["Yes", "No"], source: "profile:(local)", flag: "sensitive", answered: true, profile_key: "work_authorization.US.authorized", widget: "react_select", class: "work_auth" }),
    raw({ key: "school--0", label: "School", required: false, type: "multi_value_single_select", kind: "choice", value: "EPFL", source: "profile:education.school", confidence: "medium", flag: "a_valider", widget: "react_select", hints: { variants: ["École Polytechnique Fédérale de Lausanne"] } }),
    raw({ key: "question_1", label: "Why Pinterest?", required: false, type: "textarea", kind: "free_text", value: "I build tools people use every day.", source: "answers:why_company", confidence: "medium", flag: "a_valider", widget: "textarea", class: "free_text" }),
    raw({ key: "question_teams", label: "Which teams interest you?", required: false, type: "multi_value_multi_select", kind: "unknown", value: [], source: "(aucune source)", confidence: "low", flag: "optionnel", options: ["Mobile", "Security", "Backend", "Full Stack", "Web"], widget: "react_select" }),
    raw({ key: "resume", label: "Resume/CV", type: "input_file", kind: "file", value: "/Users/ada/cv.pdf", filename: "ada-martin-cv.pdf", source: "profile:documents.cv_general", widget: "file" }),
    raw({ key: "page:gdpr_demographic_data_consent_given", label: "I consent to the processing of my data", survey_key: "gdpr_demographic_data_consent_given", type: "checkbox", kind: "attestation", value: "", source: "page", flag: "attestation", widget: "checkbox", class: "attestation" }),
  ],
  empty: ["question_teams"], profile_missing: [], generated_at: "2026-10-07T10:00:00+00:00", hash: "0".repeat(24),
};
// Rang de chaque question dans la page (le worker le lit dans le relevé).
const PAGE_ORDER = ["first_name", "question_1", "phone", "candidate-location", "question_state", "question_auth", "school--0", "question_teams", "resume", "gdpr_demographic_data_consent_given"];
for (const f of DOSSIER.fields) Object.assign(f, { rank: PAGE_ORDER.indexOf(String(f.survey_key)) });


const react = (page: Page) => page.evaluate(() => (window as any).__state);
const finalEvents = (page: Page) => page.evaluate(() => (window as any).__final as { type: string; trusted: boolean }[]);

let kairo: FakeKairo;
test.beforeEach(async () => {
  kairo = await startFakeKairo({ port: FAKE_PORT, openUrl: FORM, jobRef: "acme/4012345", job: { title: "Software Engineering Intern", company: "Acme", location: "Zurich, CH" }, brain: () => structuredClone(DOSSIER) });
});
test.afterEach(async () => {
  await kairo.close();
});

/** Le formulaire est servi à son adresse Greenhouse, et la personne a déjà choisi son CV. */
async function serveForm(ext: import("./extension").Ext): Promise<void> {
  // Le CV, comme la personne l'a choisi une fois dans le panneau : gardé sur l'appareil.
  await ext.sw.evaluate(async () => {
    await chrome.storage.local.set({ "file:cv": { name: "ada-martin-cv.pdf", type: "application/pdf", data: btoa("%PDF-1.4 banc") } });
  });
  await ext.context.route("https://boards.greenhouse.io/**", (route) => {
    const url = new URL(route.request().url());
    const file = url.pathname === "/embed/job_app" ? path.join(ROOT, "tests/fixtures/react-form.html") : path.join(OUT, url.pathname.slice(1));
    return fs.existsSync(file) ? route.fulfill({ status: 200, contentType: file.endsWith(".js") ? "text/javascript" : "text/html; charset=utf-8", body: fs.readFileSync(file) }) : route.fulfill({ status: 404, body: "" });
  });
}

async function openForm(ext: import("./extension").Ext): Promise<Page> {
  await serveForm(ext);
  const page = await ext.context.newPage();
  await page.goto(FORM);
  return page;
}

test("le formulaire est rempli, relu dans la page, marqué ; rien ne touche au bouton final", async ({ ext }) => {
  const page = await openForm(ext);
  await expect.poll(() => kairo.state(), { timeout: 20_000 }).toBe("review");
  const s = await react(page);
  expect(s).toMatchObject({ first_name: "Ada", phone: "7 69 95 30 33", question_1: "I build tools people use every day.", resume: { name: "ada-martin-cv.pdf" } });
  expect(s.country.label).toBe("France +33");
  expect(s["candidate-location"].label).toBe("Lausanne, Vaud, Switzerland");
  expect(s.question_state.label).toBe("N/A - I do not reside in the above states");
  expect(s.question_auth.label).toBe("Yes");
  expect(s["school--0"].label).toBe("Ecole Polytechnique Fédérale de Lausanne");
  // Jamais cochée par le copilote ; un champ sans réponse n'est pas touché.
  expect(s.consent).toBeFalsy();
  expect(s.question_teams ?? []).toEqual([]);

  const fields = Object.fromEntries(kairo.view().fields.map((f) => [f.key, f]));
  for (const key of ["first_name", "phone", "location", "question_state", "question_auth", "school--0", "question_1", "resume"]) {
    expect([key, fields[key].write]).toEqual([key, "ok"]);
  }
  // Les deux incertains ont été écrits : leur marque « à vérifier » était donc posée (invariant du choix 3).
  expect(kairo.view().run.counts).toMatchObject({ unreviewed: 2 });
  // Le relevé parti chez Kairo : la structure, aucune valeur.
  expect(kairo.survey()!.questions.map((q) => q.key)).toContain("question_state");
  expect(JSON.stringify(kairo.calls.filter((c) => c.path.endsWith("/survey")))).not.toMatch(/Ada|769|Lausanne/);
  // Aucun appel n'est une correction : ses propres écritures n'en sont pas.
  expect(kairo.calls.filter((c) => c.method === "PUT")).toEqual([]);
  expect(await finalEvents(page)).toEqual([]);
  // Les marques sont un calque : rien n'est ajouté au formulaire, rien ne capte un clic.
  expect(await page.evaluate(() => document.querySelector("#application-form")!.outerHTML.includes("kairo"))).toBe(false);
  await page.locator("#question_1").click();
  expect(await page.evaluate(() => document.activeElement?.id)).toBe("question_1");
});

test("« Ouvrir dans le copilote » : le site dit qu'un lot existe, l'extension ouvre le formulaire et le remplit", async ({ ext }) => {
  await serveForm(ext);
  // La fiche de l'app (même origine que l'API de Kairo : la seule que l'extension écoute).
  const site = `http://127.0.0.1:${FAKE_PORT}/fiche`;
  await ext.context.route(site, (route) => route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: "<!doctype html><title>Kairo</title><h1>Fiche</h1>" }));
  const fiche = await ext.context.newPage();
  await fiche.goto(site);
  const say = (message: unknown) => fiche.evaluate(([id, m]) => new Promise((done) => chrome.runtime.sendMessage(id as string, m, done)), [ext.id, message] as const);
  expect(await say({ type: "kairo:ping" })).toMatchObject({ ok: true });
  const opening = ext.context.waitForEvent("page");
  expect(await say({ type: "kairo:batch", batchId: "33333333-3333-4333-8333-333333333333" })).toEqual({ ok: true, opened: 1 });
  const page = await opening;
  // L'onglet est rattaché au remplissage et à SON annonce dès l'ouverture, à aucun document encore.
  const bound = await ext.sw.evaluate(async () => Object.entries(await chrome.storage.local.get(null)).filter(([key]) => key.startsWith("tab:")).map(([, value]) => value));
  expect(bound).toEqual([{ runId: kairo.view().run.id, jobRef: "acme/4012345" }]);
  // Playwright ne sert pas la PREMIÈRE navigation d'un onglet ouvert par l'extension (hors
  // ligne : page d'erreur). On y charge l'adresse que l'extension a demandée.
  await page.goto(FORM);
  await expect.poll(() => kairo.state(), { timeout: 20_000 }).toBe("review");
  expect(await react(page)).toMatchObject({ first_name: "Ada", resume: { name: "ada-martin-cv.pdf" } });
  expect(await finalEvents(page)).toEqual([]);
  // Un identifiant qui n'en est pas un : rien ne s'ouvre, rien ne répond.
  const pages = ext.context.pages().length;
  await fiche.evaluate(([id]) => void chrome.runtime.sendMessage(id, { type: "kairo:batch", batchId: "../../auth/verify" }), [ext.id] as const);
  await fiche.waitForTimeout(800);
  expect(ext.context.pages().length).toBe(pages);
});

test("« Ouvrir dans le copilote » sur un remplissage encore vivant : son onglet revient devant ; onglet fermé, le formulaire est rouvert et repris", async ({ ext }) => {
  await serveForm(ext);
  const site = `http://127.0.0.1:${FAKE_PORT}/fiche`;
  await ext.context.route(site, (route) => route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: "<!doctype html><title>Kairo</title><h1>Fiche</h1>" }));
  const fiche = await ext.context.newPage();
  await fiche.goto(site);
  const say = (message: unknown) => fiche.evaluate(([id, m]) => new Promise((done) => chrome.runtime.sendMessage(id as string, m, done)), [ext.id, message] as const);
  const opening = ext.context.waitForEvent("page");
  expect(await say({ type: "kairo:batch", batchId: "33333333-3333-4333-8333-333333333333" })).toEqual({ ok: true, opened: 1 });
  const page = await opening;
  await page.goto(FORM);
  await expect.poll(() => kairo.state(), { timeout: 20_000 }).toBe("review");

  // L'onglet du remplissage est encore ouvert : il revient au premier plan, aucun second onglet.
  await fiche.bringToFront();
  const before = ext.context.pages().length;
  expect(await say({ type: "kairo:run", runId: kairo.runId })).toEqual({ ok: true, opened: 1 });
  await expect.poll(() => page.evaluate(() => document.visibilityState)).toBe("visible");
  expect(ext.context.pages().length).toBe(before);
  expect(kairo.state()).toBe("review");

  // Un lot qui reprend ce remplissage parmi d'autres (il a rejoint le nouveau lot côté Kairo) :
  // le même onglet revient devant — jamais un second onglet sur le même formulaire.
  await fiche.bringToFront();
  expect(await say({ type: "kairo:batch", batchId: "33333333-3333-4333-8333-333333333333" })).toEqual({ ok: true, opened: 1 });
  await expect.poll(() => page.evaluate(() => document.visibilityState)).toBe("visible");
  await fiche.waitForTimeout(600); // un onglet ouvert à tort aurait le temps d'apparaître
  expect(ext.context.pages().length).toBe(before);
  expect(kairo.state()).toBe("review");

  // Onglet fermé en route (constat du 09/10) : interrompu — et plus aucune page pour le reprendre.
  await page.close();
  await expect.poll(() => kairo.state(), { timeout: 10_000 }).toBe("interrupted");
  const reopening = ext.context.waitForEvent("page");
  expect(await say({ type: "kairo:run", runId: kairo.runId })).toEqual({ ok: true, opened: 1 });
  const again = await reopening;
  const bound = await ext.sw.evaluate(async () => Object.entries(await chrome.storage.local.get(null)).filter(([key]) => key.startsWith("tab:")).map(([, value]) => value));
  expect(bound).toEqual([{ runId: kairo.runId, jobRef: "acme/4012345" }]);
  await again.goto(FORM);
  await expect.poll(() => kairo.state(), { timeout: 20_000 }).toBe("review");
  expect(await react(again)).toMatchObject({ first_name: "Ada" });
  expect(await finalEvents(again)).toEqual([]);

  // Un identifiant qui n'en est pas un : rien ne s'ouvre, rien ne répond. Un remplissage fermé : rien à rouvrir.
  const pages = ext.context.pages().length;
  await fiche.evaluate(([id]) => void chrome.runtime.sendMessage(id, { type: "kairo:run", runId: "../../auth/verify" }), [ext.id] as const);
  await fiche.evaluate(([id]) => void chrome.runtime.sendMessage(id, { type: "kairo:run", runId: 42 }), [ext.id] as const);
  await fiche.waitForTimeout(800);
  expect(ext.context.pages().length).toBe(pages);
});

test("le script de page posé une seconde fois (clic sur l'icône) ne crée pas un second agent", async ({ ext }) => {
  const page = await openForm(ext);
  await expect.poll(() => kairo.state(), { timeout: 20_000 }).toBe("review");
  const before = kairo.calls.length;
  // Ce que fait le service worker au clic sur l'icône, quand la page n'est pas d'un domaine déclaré.
  const injected = await ext.sw.evaluate(async (url) => {
    const tab = (await chrome.tabs.query({})).find((t) => t.url === url);
    const results = await chrome.scripting.executeScript({ target: { tabId: tab!.id!, allFrames: true }, files: ["content.js"] });
    return results.length;
  }, page.url());
  expect(injected).toBeGreaterThan(0);
  await page.waitForTimeout(2500);
  // Ni second relevé, ni retour en arrière de l'état, ni même un appel : l'agent en place suffit.
  expect(kairo.calls.filter((c) => c.path.endsWith("/survey"))).toHaveLength(1);
  expect(kairo.state()).toBe("review");
  expect(kairo.calls.slice(before)).toEqual([]);
  expect((await react(page)).first_name).toBe("Ada");
  expect(await finalEvents(page)).toEqual([]);
});

test("le panneau : états, « ok », correction écrite dans la page, compteur — au clavier, à 360 px", async ({ ext }) => {
  const page = await openForm(ext);
  await expect.poll(() => kairo.state(), { timeout: 20_000 }).toBe("review");
  const panel = await ext.panel(page);
  await expect(panel.getByRole("heading", { level: 1 })).toHaveText("Acme · Software Engineering Intern");
  // (Le choix multiple facultatif laissé vide n'est pas « à toi » : replié à part.)
  await expect(panel.locator(".summary")).toHaveText("1 à toi · 2 à vérifier · 6 sûrs");
  await expect(panel.getByRole("button", { name: "1 facultatif laissé vide" })).toHaveAttribute("aria-expanded", "false");
  await expect(panel.getByRole("button", { name: /Which teams interest you/ })).toHaveCount(0);
  // Un champ à vérifier dit pourquoi il l'est, sans rien déplier.
  await expect(panel.locator('li[data-key="school--0"] .why')).toHaveText("Tiré de ton profil, mais la question ne le demande pas mot pour mot : vérifie.");
  await expect(panel.locator('li[data-key="question_1"] .why')).toHaveText("Texte rédigé depuis ta banque de réponses : relis-le.");
  await expect(panel.locator(".counter")).toHaveText("2 champs à vérifier, pas encore relus");
  await expect(panel.getByText("Relis, puis clique sur « Submit » dans la page. Le captcha est pour toi.")).toBeVisible();
  // Jamais de bouton qui envoie dans le panneau.
  await expect(panel.getByRole("button", { name: /envoyer|submit|postuler/i })).toHaveCount(0);
  await expect(panel.getByText("Case de consentement", { exact: false })).toBeVisible();

  // « ok » au clavier : le champ est relu, le compteur baisse.
  const ok = panel.getByRole("button", { name: "Marquer « School » comme relu" });
  await ok.focus();
  await panel.keyboard.press("Enter");
  await expect(panel.locator(".counter")).toHaveText("1 champ à vérifier, pas encore relu");
  await expect(panel.locator('li[data-key="school--0"] .badge.done')).toHaveText("RELU");

  // Les champs sûrs sont repliés en une ligne, sans aucun signal ; on les déplie pour en corriger un.
  await expect(panel.getByRole("button", { name: /Which U\.S\. state/ })).toHaveCount(0);
  await panel.getByRole("button", { name: "6 champs sûrs" }).click();
  // Correction dans le panneau : écrite dans la page par le pilote, et relue.
  await panel.getByRole("button", { name: /Which U\.S\. state/ }).click();
  await panel.getByLabel("Réponse à « Which U.S. state do you live in? »").selectOption("Kansas");
  await expect.poll(async () => (await react(page)).question_state.label).toBe("Kansas");
  expect(kairo.calls.filter((c) => c.method === "PUT").map((c) => c.body)).toEqual([{ value: "Kansas", where: "panel" }]);

  // Bascule « ordre de la page » : mêmes champs, dans l'ordre du relevé, l'état sur chacun.
  await panel.getByRole("button", { name: "ordre de la page" }).click();
  const order = await panel.locator("ul.fields > li").evaluateAll((items) => items.map((li) => li.getAttribute("data-key")));
  expect(order).toEqual(["first_name", "question_1", "phone", "location", "question_state", "question_auth", "school--0", "question_teams", "resume", "page:gdpr_demographic_data_consent_given"]);

  // Lisible : chaque texte du panneau fait au moins 4,5:1 sur son fond, et au moins 11 px.
  expect(await weakText(panel)).toEqual([]);
  // Tout contrôle du panneau a un nom accessible.
  expect(await unnamedControls(panel)).toBe(0);
  // Pas de défilement horizontal à 360 px.
  expect(await panel.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("un champ à vérifier explique pourquoi et propose ses solutions : un clic écrit la réponse ET ce qui va avec dans la page", async ({ ext }) => {
  // Le cerveau a choisi un État et dit pourquoi ; son autre proposition change aussi l'école
  // (comme la tranche d'une moyenne va avec son échelle).
  const WHY = "Ton profil dit Kansas ; ce formulaire propose aussi « N/A » pour qui n'y habite pas.";
  const OTHER = { label: "N/A, et l'école ETH Zurich", value: "N/A - I do not reside in the above states", also: { "school--0": "ETH Zurich" } };
  const advised = structuredClone(DOSSIER);
  Object.assign(advised.fields.find((f) => f.key === "question_state")!, {
    value: "Kansas", confidence: "medium", flag: "a_valider", source: "llm:choice",
    advice: { why: WHY, choices: [OTHER, { label: "Hors liste", value: "Texas" }] },
  });
  Object.assign(advised.fields.find((f) => f.key === "school--0")!, { value: "Ecole Polytechnique Fédérale de Lausanne", options: ["Ecole Polytechnique", "Ecole Polytechnique Fédérale de Lausanne", "ETH Zurich"], hints: undefined });
  await kairo.close();
  kairo = await startFakeKairo({ port: FAKE_PORT, openUrl: FORM, jobRef: "acme/4012345", job: { title: "Software Engineering Intern", company: "Acme", location: "Zurich, CH" }, brain: () => structuredClone(advised) });

  const page = await openForm(ext);
  await expect.poll(() => kairo.state(), { timeout: 20_000 }).toBe("review");
  expect((await react(page)).question_state.label).toBe("Kansas");
  const panel = await ext.panel(page);
  const row = panel.locator('li[data-key="question_state"]');
  await expect(row.locator(".why")).toHaveText(WHY);
  const group = panel.getByRole("group", { name: "Réponses possibles pour « Which U.S. state do you live in? »" });
  // Les solutions : garder, l'autre proposition (jamais celle qui n'est pas une option), choisir soi-même.
  await expect(group.getByRole("button")).toHaveText(["Garder", OTHER.label, "Choisir moi-même"]);
  await expect(row.getByRole("button", { name: /comme relu/ })).toHaveCount(0);
  expect(await weakText(panel)).toEqual([]);
  expect(await unnamedControls(panel)).toBe(0);
  expect(await panel.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await panel.screenshot({ path: path.join(ROOT, "test-results", "panneau-raison-solutions.png"), fullPage: true });

  // « Choisir moi-même » : la liste du champ s'ouvre sous la main, rien n'est écrit.
  await group.getByRole("button", { name: /Choisir moi-même/ }).click();
  await expect(panel.getByLabel("Réponse à « Which U.S. state do you live in? »", { exact: true })).toBeFocused();
  expect(kairo.calls.filter((c) => c.method === "PUT")).toEqual([]);

  // Un clic sur l'autre proposition, au clavier : la réponse et le champ lié sont écrits dans la page.
  await group.getByRole("button", { name: OTHER.label }).focus();
  await panel.keyboard.press("Enter");
  await expect.poll(async () => (await react(page)).question_state.label).toBe(OTHER.value);
  await expect.poll(async () => (await react(page))["school--0"].label).toBe("ETH Zurich");
  expect(kairo.calls.filter((c) => c.method === "PUT").map((c) => [c.path.split("/").pop(), c.body])).toEqual([
    ["question_state", { value: OTHER.value, where: "panel" }],
    ["school--0", { value: "ETH Zurich", where: "panel" }],
  ]);
  // Les deux champs sont maintenant les siens : plus de raison, plus de solutions, plus rien à relire pour eux.
  // Ils restent sous ses yeux (« Tes réponses », 13/10) avec le geste pour les retenir.
  await expect(panel.locator("section[aria-labelledby=g-answered]").locator('li[data-key="question_state"]')).toBeVisible();
  await expect(row.locator(".why")).toHaveCount(0);
  await expect(row.locator(".choices")).toHaveCount(0);
  await expect(row.getByRole("button", { name: /^Retenir pour mes prochaines candidatures/ })).toBeVisible();
  const view = kairo.view();
  expect(view.fields.filter((f) => ["question_state", "school--0"].includes(f.key)).map((f) => [f.state, f.source, f.why ?? null, f.choices ?? null])).toEqual([
    ["sure", "user", null, null], ["sure", "user", null, null],
  ]);
  expect(await finalEvents(page)).toEqual([]);
});

test("« Garder » marque le champ relu, sans rien réécrire", async ({ ext }) => {
  const advised = structuredClone(DOSSIER);
  Object.assign(advised.fields.find((f) => f.key === "question_state")!, {
    value: "Kansas", confidence: "medium", flag: "a_valider", source: "llm:choice",
    advice: { why: "Choisi d'après ton profil.", choices: [{ label: "Alaska", value: "Alaska" }] },
  });
  await kairo.close();
  kairo = await startFakeKairo({ port: FAKE_PORT, openUrl: FORM, jobRef: "acme/4012345", job: { title: "Software Engineering Intern", company: "Acme", location: "Zurich, CH" }, brain: () => structuredClone(advised) });
  const page = await openForm(ext);
  await expect.poll(() => kairo.state(), { timeout: 20_000 }).toBe("review");
  const panel = await ext.panel(page);
  await expect(panel.locator(".counter")).toHaveText("3 champs à vérifier, pas encore relus");
  await panel.getByRole("button", { name: "Garder « Kansas » pour « Which U.S. state do you live in? »" }).click();
  await expect(panel.locator('li[data-key="question_state"] .badge.done')).toHaveText("RELU");
  await expect(panel.locator(".counter")).toHaveText("2 champs à vérifier, pas encore relus");
  // Relu : ni raison ni solutions affichées, et la page garde sa valeur.
  await expect(panel.locator('li[data-key="question_state"] .why')).toHaveCount(0);
  await expect(panel.locator('li[data-key="question_state"] .choices')).toHaveCount(0);
  expect((await react(page)).question_state.label).toBe("Kansas");
  expect(kairo.calls.filter((c) => c.method === "PUT")).toEqual([]);
});

test("Ben corrige dans la page, coche la case, clique sur le bouton final : la candidature est marquée envoyée", async ({ ext }) => {
  const page = await openForm(ext);
  await expect.poll(() => kairo.state(), { timeout: 20_000 }).toBe("review");
  const panel = await ext.panel(page);
  await page.bringToFront();
  await page.locator("#question_1").fill("I ship tools people use every day.");
  await expect.poll(() => kairo.calls.filter((c) => c.method === "PUT").map((c) => c.body)).toEqual([{ value: "I ship tools people use every day.", where: "page" }]);
  await page.locator("#gdpr_demographic_data_consent_given").check();
  await page.getByRole("button", { name: "Submit application" }).click();
  await expect.poll(() => kairo.state(), { timeout: 15_000 }).toBe("submitted");
  // La case de consentement n'est jamais partie chez Kairo.
  expect(JSON.stringify(kairo.calls)).not.toContain("gdpr_demographic_data_consent_given\",\"value\":true");
  const sent = kairo.submitted()!;
  expect(sent.confirmation!.text).toContain("Thank you for applying");
  const outcome = Object.fromEntries(sent.outcomes.map((o) => [o.key, o]));
  expect(outcome.first_name).toMatchObject({ written: true, verified: true, finalSame: true, correctedIn: null });
  expect(outcome.question_1).toMatchObject({ written: true, finalSame: false, correctedIn: "page" });
  expect(JSON.stringify(sent.outcomes)).not.toMatch(/Ada|ship|769/);
  // Le bouton final n'a reçu que ses gestes à lui.
  const events = await finalEvents(page).catch(() => [] as { trusted: boolean }[]);
  expect(events.every((e) => e.trusted)).toBe(true);
  // Le panneau le dit, et nomme ce qui est parti sans relecture (l'école, jamais relue).
  await panel.bringToFront();
  await expect(panel.getByText("Envoyée. 1 champ à vérifier est parti sans relecture : School — rien n'a été retenu pour lui.")).toBeVisible();
});

test("une correction dans la page d'un champ qui en décide d'autres fait relire le formulaire (point 37)", async ({ ext }) => {
  await kairo.close();
  const deciding = structuredClone(DOSSIER);
  Object.assign(deciding.fields.find((f) => f.key === "question_1")!, { decides: true });
  kairo = await startFakeKairo({ port: FAKE_PORT, openUrl: FORM, jobRef: "acme/4012345", job: { title: "Software Engineering Intern", company: "Acme", location: "Zurich, CH" }, brain: () => structuredClone(deciding) });
  const page = await openForm(ext);
  await expect.poll(() => kairo.state(), { timeout: 20_000 }).toBe("review");
  const surveys = (): number => kairo.calls.filter((c) => c.path.endsWith("/survey")).length;
  const puts = (): number => kairo.calls.filter((c) => c.method === "PUT").length;
  expect(surveys()).toBe(1);
  // Une correction ordinaire part dans le dossier, sans nouveau relevé.
  await page.locator("#first_name").fill("Adeline");
  await expect.poll(puts).toBe(1);
  await page.waitForTimeout(1500);
  expect(surveys()).toBe(1);
  // Celle d'un champ qui en décide d'autres : le cerveau relit le formulaire.
  await page.locator("#question_1").fill("Paris");
  await expect.poll(puts).toBe(2);
  await expect.poll(surveys, { timeout: 15_000 }).toBe(2);
});

test("une réponse que le cerveau retire (lieux en désaccord) quitte aussi la page, si elle y est encore telle quelle (point 37)", async ({ ext }) => {
  await kairo.close();
  const first = structuredClone(DOSSIER);
  Object.assign(first.fields.find((f) => f.key === "question_1")!, { decides: true });
  const later = structuredClone(first);
  Object.assign(later.fields.find((f) => f.key === "first_name")!, { value: "", withdrawn: true, kind: "unknown", flag: "a_remplir", confidence: "low" });
  let calls = 0;
  kairo = await startFakeKairo({ port: FAKE_PORT, openUrl: FORM, jobRef: "acme/4012345", job: { title: "Software Engineering Intern", company: "Acme", location: "Zurich, CH" }, brain: () => structuredClone(calls++ === 0 ? first : later) });
  const page = await openForm(ext);
  await expect.poll(() => kairo.state(), { timeout: 20_000 }).toBe("review");
  await expect(page.locator("#first_name")).toHaveValue("Ada");
  await page.locator("#question_1").fill("Paris, London");
  await expect.poll(() => kairo.calls.filter((c) => c.path.endsWith("/survey")).length, { timeout: 15_000 }).toBe(2);
  await expect(page.locator("#first_name")).toHaveValue("", { timeout: 15_000 });
});

test("l'extension rechargée pendant que le formulaire est ouvert : l'envoi est quand même vu (point 28)", async ({ ext }) => {
  const page = await openForm(ext);
  await expect.poll(() => kairo.state(), { timeout: 20_000 }).toBe("review");
  // Ce qu'un rechargement de l'extension (mise à jour, « Recharger » de chrome://extensions) fait
  // au service worker : sa mémoire de session est vidée. (Le rechargement lui-même fait
  // disparaître, dans ce Chromium de banc, une extension chargée en ligne de commande.)
  await ext.sw.evaluate(async () => {
    const keep = await chrome.storage.session.get(["access_token", "expires_at"]);
    await chrome.storage.session.clear();
    await chrome.storage.session.set(keep);
  });
  await page.bringToFront();
  await page.locator("#gdpr_demographic_data_consent_given").check();
  await page.getByRole("button", { name: "Submit application" }).click();
  await expect(page.getByText("Thank you for applying.")).toBeVisible();
  await expect.poll(() => kairo.state(), { timeout: 20_000 }).toBe("submitted");
});

test("mise à jour depuis une version d'avant : le script réinjecté prend la place de l'ancien, même avec ses drapeaux d'avant (point 28)", async ({ ext }) => {
  const page = await openForm(ext);
  await expect.poll(() => kairo.state(), { timeout: 20_000 }).toBe("review");
  const surveys = (): number => kairo.calls.filter((c) => c.path.endsWith("/survey")).length;
  const before = surveys();
  // Ce qu'un script de page de la 0.4.2 (ou avant) laisse dans le monde isolé de l'extension.
  await ext.sw.evaluate(async (url) => {
    const [tab] = (await chrome.tabs.query({})).filter((t) => t.url === url);
    await chrome.scripting.executeScript({ target: { tabId: tab.id! }, world: "ISOLATED", func: () => { Object.assign(globalThis, { __kairoAgent: true, __kairoListens: true }); } });
    // La réinjection que fait `onInstalled` après une mise à jour.
    await chrome.scripting.executeScript({ target: { tabId: tab.id! }, files: ["content.js"] });
  }, page.url());
  // Le nouvel agent s'est branché : il relève le formulaire à son tour.
  await expect.poll(surveys, { timeout: 15_000 }).toBeGreaterThan(before);
});
