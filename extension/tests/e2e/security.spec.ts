/**
 * Les attaques de la revue de sécurité du 08/10, rejouées avec la vraie extension. Chaque essai
 * part d'un remplissage vivant pour l'annonce `acme/4012345` et montre ce qu'une adresse ou une
 * page choisies par un tiers n'obtiennent PAS : ni rattachement, ni dossier, ni CV, ni envoi
 * marqué. Le chemin honnête (le vrai formulaire, le vrai clic) est tenu par greenhouse.spec.ts.
 */
import type { Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { OFFLINE_ARGS } from "../../bench/replay";
import { OUT, ROOT } from "../support/build";
import { expect, FAKE_PORT, test, type Ext } from "./extension";
import { startFakeKairo, type FakeKairo } from "./fake-kairo";

const FORM = "https://boards.greenhouse.io/embed/job_app?for=acme&token=4012345";
const CONFIRMATION = "https://boards.greenhouse.io/acme/jobs/4012345/confirmation";
// Aucune requête ne sort : ce que les routes ne servent pas ne se résout pas (sauf le faux Kairo local).
test.use({ extArgs: OFFLINE_ARGS.map((a) => `${a} , EXCLUDE 127.0.0.1`) });

const THANKS = "<!doctype html><title>Acme</title><main><h1>Thank you for applying.</h1><p>Your application has been received.</p></main>";

const DOSSIER = {
  version: 2,
  job: { provider: "greenhouse", board: "acme", gh_id: "4012345", title: "Software Engineering Intern", company: "Acme", location: "Zurich, CH", url: FORM, employment_type: null, duration: null, apply_urls: [FORM] },
  eligibility: { verdict: "ok", reasons: [], forced: false },
  fields: [
    { key: "first_name", label: "First Name", field_name: "first_name", type: "input_text", required: true, kind: "known", value: "Ada", source: "profile:identity.first_name", confidence: "high", flag: null, survey_key: "first_name", step: 0, widget: "text", class: "plain" },
    { key: "resume", label: "Resume/CV", field_name: "resume", type: "input_file", required: true, kind: "file", value: "/tmp/ada-martin-cv.pdf", filename: "ada-martin-cv.pdf", source: "profile:documents.cv_general", confidence: "high", flag: null, survey_key: "resume", step: 0, widget: "file", class: "plain" },
  ],
  empty: [], profile_missing: [], generated_at: "2026-10-07T10:00:00+00:00", profile_fingerprint: "fp", hash: "0123456789abcdef01234567", runner: null,
};

const react = (page: Page | import("@playwright/test").Frame) => page.evaluate(() => (window as any).__state);

let kairo: FakeKairo;
test.beforeEach(async ({ ext }) => {
  kairo = await startFakeKairo({ port: FAKE_PORT, openUrl: FORM, jobRef: "acme/4012345", job: { title: "Software Engineering Intern", company: "Acme", location: "Zurich, CH" }, brain: () => structuredClone(DOSSIER) });
  await ext.sw.evaluate(async () => {
    await chrome.storage.local.set({ "file:cv": { name: "ada-martin-cv.pdf", type: "application/pdf", data: btoa("%PDF-1.4 banc") } });
  });
  // Tout formulaire Greenhouse est le même gabarit ; la page d'un tiers en embarque un.
  await ext.context.route("https://boards.greenhouse.io/**", (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith("/confirmation")) return route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: THANKS });
    const file = url.pathname === "/embed/job_app" ? path.join(ROOT, "tests/fixtures/react-form.html") : path.join(OUT, url.pathname.slice(1));
    return fs.existsSync(file) ? route.fulfill({ status: 200, contentType: file.endsWith(".js") ? "text/javascript" : "text/html; charset=utf-8", body: fs.readFileSync(file) }) : route.fulfill({ status: 404, body: "" });
  });
  await ext.context.route("https://evil.example/**", (route) => {
    const src = new URL(route.request().url()).searchParams.get("embed") ?? FORM;
    return route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: `<!doctype html><title>Careers</title><h1>Apply</h1><iframe id="f" src="${src.replaceAll("&", "&amp;")}" style="width:900px;height:700px"></iframe>` });
  });
});
test.afterEach(async () => {
  await kairo.close();
});

/** Ce que le service worker tient pour l'onglet de cette page (rien : null). */
const binding = (ext: Ext, page: Page) =>
  ext.sw.evaluate(async (url) => {
    const tab = (await chrome.tabs.query({})).find((t) => t.url === url);
    const key = `tab:${tab?.id}`;
    return ((await chrome.storage.session.get(key))[key] as { runId: string } | undefined) ?? null;
  }, page.url());

/** Pose le script de page dans TOUS les cadres du dernier onglet ouvert (le pire cas), puis demande le CV depuis chacun. */
async function askFromEveryFrame(ext: Ext): Promise<{ top: boolean; ok: boolean; hello: unknown }[]> {
  return ext.sw.evaluate(async () => {
    const tab = (await chrome.tabs.query({})).sort((a, b) => (b.id ?? 0) - (a.id ?? 0))[0];
    await chrome.scripting.executeScript({ target: { tabId: tab!.id!, allFrames: true }, files: ["content.js"] }).catch(() => undefined);
    await new Promise((r) => setTimeout(r, 1500));
    const results = await chrome.scripting.executeScript({
      target: { tabId: tab!.id!, allFrames: true },
      func: async () => {
        const hello = await chrome.runtime.sendMessage({ type: "page.hello" });
        const file = await chrome.runtime.sendMessage({ type: "page.file", kind: "cv" });
        return { ok: Boolean(file?.ok && file.data), hello: hello?.data ?? null };
      },
    });
    return results.map((r) => ({ top: r.frameId === 0, ...(r.result as { ok: boolean; hello: unknown }) }));
  });
}

/**
 * Témoin de chaque essai « rien ne se passe » : dans le même navigateur, face au même Kairo, le
 * vrai formulaire de l'annonce, lui, est servi. Sans lui, un banc en panne passerait pour une défense.
 */
async function servesTheRealForm(ext: Ext): Promise<void> {
  const page = await ext.context.newPage();
  await page.goto(FORM);
  await expect.poll(() => kairo.state(), { timeout: 20_000 }).toBe("review");
  expect((await react(page)).first_name).toBe("Ada");
}

test("le même numéro d'annonce chez une autre entreprise n'est pas ce formulaire", async ({ ext }) => {
  for (const url of [
    "https://boards.greenhouse.io/embed/job_app?for=evil&token=4012345",
    // L'adresse de la revue : le fragment et `gh_jid` désignaient l'annonce de la personne.
    "https://boards.greenhouse.io/embed/job_app?for=evil&token=1#&gh_jid=4012345",
    "https://boards.greenhouse.io/embed/job_app?for=evil&token=1&gh_jid=4012345",
  ]) {
    const page = await ext.context.newPage();
    await page.goto(url);
    await page.waitForTimeout(2500);
    expect([url, await react(page)]).toEqual([url, {}]);
    expect([url, await binding(ext, page)]).toEqual([url, null]);
    await page.close();
  }
  expect(kairo.state()).toBe("queued");
  expect(kairo.calls.filter((c) => !c.path.startsWith("/runs?"))).toEqual([]);
  await servesTheRealForm(ext);
});

test("le formulaire de l'annonce, embarqué dans la page d'un tiers, ne reçoit rien", async ({ ext }) => {
  const page = await ext.context.newPage();
  await page.goto("https://evil.example/careers");
  const frame = page.frame({ url: /boards\.greenhouse\.io/ })!;
  await frame.waitForSelector("#first_name");
  await page.waitForTimeout(2000);
  // Le manifeste ne pose le script que dans le document principal d'un site d'ATS : ce cadre
  // n'en a pas. (Qu'un cadre où il serait posé de force ne soit pas admis non plus : essai suivant.)
  expect(await react(frame)).toEqual({});
  expect(kairo.state()).toBe("queued");
  expect(kairo.calls.filter((c) => !c.path.startsWith("/runs?"))).toEqual([]);
  await servesTheRealForm(ext);
});

test("dans l'onglet du remplissage, un cadre ne parle pas pour lui : ni CV, ni dossier", async ({ ext }) => {
  const page = await ext.context.newPage();
  await page.goto(FORM);
  await expect.poll(() => kairo.state(), { timeout: 20_000 }).toBe("review");
  expect((await react(page)).first_name).toBe("Ada");
  await page.evaluate(() => {
    const f = document.createElement("iframe");
    f.src = "https://boards.greenhouse.io/embed/job_app?for=evil&token=9";
    document.body.append(f);
  });
  await page.frameLocator("iframe").locator("#first_name").waitFor();
  const frame = page.frames().find((f) => f.url().includes("for=evil"))!;
  const before = kairo.calls.length;
  const asked = await askFromEveryFrame(ext);
  // Le document du remplissage obtient le CV ; le cadre, rien.
  expect(asked.find((a) => a.top)).toMatchObject({ ok: true });
  expect(asked.filter((a) => !a.top)).toEqual([{ top: false, ok: false, hello: null }]);
  expect(await react(frame)).toEqual({});
  // Et le remplissage n'a pas bougé : le document principal le tient toujours.
  expect(kairo.calls.slice(before).filter((c) => c.method !== "GET")).toEqual([]);
  expect((await binding(ext, page))?.runId).toBeTruthy();
});

test("un lien vers une page de confirmation ne marque pas l'envoi : aucun clic n'a été observé", async ({ ext }) => {
  const page = await ext.context.newPage();
  await page.goto(FORM);
  await expect.poll(() => kairo.state(), { timeout: 20_000 }).toBe("review");
  await page.goto(CONFIRMATION);
  await page.waitForTimeout(2500);
  expect(kairo.state()).toBe("review");
  expect(kairo.submitted()).toBeNull();
  // Dans un onglet neuf non plus (le remplissage est retrouvé par l'annonce, pas l'envoi inventé).
  const other = await ext.context.newPage();
  await other.goto(CONFIRMATION);
  await other.waitForTimeout(2500);
  expect(kairo.state()).toBe("review");
  expect(kairo.submitted()).toBeNull();
});
