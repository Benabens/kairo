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
  const bound = await ext.sw.evaluate(async () => Object.entries(await chrome.storage.session.get(null)).filter(([key]) => key.startsWith("tab:")).map(([, value]) => value));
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
  await expect(panel.locator(".summary")).toHaveText("2 à toi · 2 à vérifier · 6 sûrs");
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
  const weak = await panel.evaluate(() => {
    const lum = (rgb: number[]) => {
      const [r, g, b] = rgb.map((v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const canvas = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
    const rgba = (color: string): number[] => { canvas.clearRect(0, 0, 1, 1); canvas.fillStyle = color; canvas.fillRect(0, 0, 1, 1); return [...canvas.getImageData(0, 0, 1, 1).data]; };
    const over = (top: number[], under: number[]) => { const a = top[3] / 255; return [0, 1, 2].map((i) => top[i] * a + under[i] * (1 - a)); };
    const background = (el: Element): number[] => {
      const chain: Element[] = [];
      for (let n: Element | null = el; n; n = n.parentElement) chain.unshift(n);
      return chain.reduce((acc, n) => over(rgba(getComputedStyle(n).backgroundColor), acc), [0, 0, 0]);
    };
    const out: string[] = [];
    for (const el of document.querySelectorAll("body *")) {
      const text = [...el.childNodes].filter((n) => n.nodeType === 3 && n.textContent!.trim()).map((n) => n.textContent!.trim()).join(" ");
      if (!text || !(el as HTMLElement).offsetParent || el.closest(".sr")) continue;
      const style = getComputedStyle(el);
      const bg = background(el), fg = over(rgba(style.color), bg);
      const [hi, lo] = [lum(fg), lum(bg)].sort((a, b) => b - a);
      const ratio = (hi + 0.05) / (lo + 0.05);
      if (ratio < 4.5 || parseFloat(style.fontSize) < 11) out.push(`${text.slice(0, 30)} : ${ratio.toFixed(2)}:1, ${style.fontSize}`);
    }
    return out;
  });
  expect(weak).toEqual([]);
  // Tout contrôle du panneau a un nom accessible.
  const unnamed = await panel.evaluate(() =>
    [...document.querySelectorAll("button, select, textarea, input:not([type=file])")].filter((el) => !(el.getAttribute("aria-label") || (el as HTMLElement).innerText?.trim() || (el as HTMLInputElement).labels?.length)).length,
  );
  expect(unnamed).toBe(0);
  // Pas de défilement horizontal à 360 px.
  expect(await panel.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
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
