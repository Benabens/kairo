/**
 * Connexion de l'extension par appairage (décision du 09/10), de bout en bout avec la vraie
 * extension : le panneau demande le code que Kairo affiche, l'échange contre SA session, et
 * tout appel part ensuite avec le jeton reçu. Le faux Kairo joue `/api/copilot/auth/*` ; la
 * vérification du code elle-même est prouvée en base (scraper/tests/test_copilot_pairing_db.py).
 */
import type { Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { OFFLINE_ARGS } from "../../bench/replay";
import { OUT, ROOT } from "../support/build";
import { unnamedControls, weakText } from "./a11y";
import { expect, FAKE_PORT, test, type Ext } from "./extension";
import { PAIRED, startFakeKairo, type FakeKairo } from "./fake-kairo";

const FORM = "https://boards.greenhouse.io/embed/job_app?for=acme&token=4012345";
test.use({ extArgs: OFFLINE_ARGS.map((a) => `${a} , EXCLUDE 127.0.0.1`) });

const DOSSIER = {
  version: 2,
  job: { provider: "greenhouse", board: "acme", gh_id: "4012345", title: "Software Engineering Intern", company: "Acme", location: "Zurich, CH", url: FORM, employment_type: null, duration: null, apply_urls: [FORM] },
  eligibility: { verdict: "ok", reasons: [], forced: false },
  fields: [{ key: "first_name", label: "First Name", field_name: "first_name", type: "input_text", required: true, kind: "known", value: "Ada", source: "profile:identity.first_name", confidence: "high", flag: null, survey_key: "first_name", step: 0, widget: "text", class: "plain" }],
  empty: [], profile_missing: [], generated_at: "2026-10-07T10:00:00+00:00", profile_fingerprint: "fp", hash: "0123456789abcdef01234567", runner: null,
};

let kairo: FakeKairo;
test.beforeEach(async ({ ext }) => {
  kairo = await startFakeKairo({ port: FAKE_PORT, openUrl: FORM, jobRef: "acme/4012345", job: { title: "Software Engineering Intern", company: "Acme", location: "Zurich, CH" }, brain: () => structuredClone(DOSSIER) });
  await ext.context.route("https://boards.greenhouse.io/**", (route) => {
    const url = new URL(route.request().url());
    const file = url.pathname === "/embed/job_app" ? path.join(ROOT, "tests/fixtures/react-form.html") : path.join(OUT, url.pathname.slice(1));
    return fs.existsSync(file) ? route.fulfill({ status: 200, contentType: file.endsWith(".js") ? "text/javascript" : "text/html; charset=utf-8", body: fs.readFileSync(file) }) : route.fulfill({ status: 404, body: "" });
  });
});
test.afterEach(async () => {
  await kairo.close();
});

/** Une extension qui vient d'être installée : aucune session. */
const signedOut = (ext: Ext) =>
  ext.sw.evaluate(async () => {
    await chrome.storage.session.remove(["access_token", "expires_at"]);
    await chrome.storage.local.remove(["refresh_token", "email"]);
  });
const stored = (ext: Ext) => ext.sw.evaluate(async () => ({ ...(await chrome.storage.session.get(["access_token"])), ...(await chrome.storage.local.get(["refresh_token", "email"])) }));

async function openPanel(ext: Ext): Promise<{ page: Page; panel: Page }> {
  const page = await ext.context.newPage();
  await page.goto(FORM);
  return { page, panel: await ext.panel(page) };
}

test("extension non connectée : le panneau demande le code affiché dans Kairo, et l'échange contre sa session", async ({ ext }) => {
  await signedOut(ext);
  const { page, panel } = await openPanel(ext);
  await expect(panel.getByRole("heading", { name: "Connecte l'extension à ton compte" })).toBeVisible();
  const code = panel.getByLabel("Code affiché dans Kairo");
  const connect = panel.getByRole("button", { name: "Connecter", exact: true });
  await expect(connect).toBeDisabled();
  // Rien n'a été demandé à Kairo, rien n'est écrit dans la page tant que personne n'est connecté.
  expect(kairo.calls).toEqual([]);
  expect(await page.evaluate(() => (window as any).__state)).toEqual({});
  // L'écran tient à 360 px, se lit, et chaque contrôle a un nom.
  expect(await weakText(panel)).toEqual([]);
  expect(await unnamedControls(panel)).toBe(0);
  expect(await panel.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  // Un code faux : dit en clair, et quoi faire.
  await code.fill("zzzzzzzz");
  await expect(code).toHaveValue("ZZZZ-ZZZZ");
  await connect.click();
  await expect(panel.getByRole("alert")).toHaveText("Ce code n'est pas le bon, ou il a expiré. Demande-en un nouveau dans Kairo.");
  // L'erreur se distingue du texte courant (et reste lisible : mesuré juste après).
  expect(await panel.evaluate(() => getComputedStyle(document.querySelector("[role=alert]")!).color !== getComputedStyle(document.querySelector(".steps")!).color)).toBe(true);
  expect(await weakText(panel)).toEqual([]);
  // Pour relire l'écran à l'œil : KAIRO_SHOTS=<dossier hors dépôt> (jamais de capture commitée).
  if (process.env.KAIRO_SHOTS) await panel.screenshot({ path: path.join(process.env.KAIRO_SHOTS, "panneau-appairage.png") });
  expect((await stored(ext)).refresh_token).toBeUndefined();

  // Le bon, tapé comme il vient (minuscules, sans tiret) : au clavier, Entrée suffit.
  await code.fill("k7qf2m0w");
  await expect(code).toHaveValue("K7QF-2M0W");
  await code.press("Enter");
  await expect(panel.getByRole("heading", { name: "Connecte l'extension à ton compte" })).toBeHidden();
  expect(kairo.authCalls.filter((c) => c.path === "/auth/pair").map((c) => [c.body, c.token])).toEqual([[{ code: "ZZZZ-ZZZZ" }, undefined], [{ code: "K7QF-2M0W" }, undefined]]);
  expect(await stored(ext)).toEqual({ access_token: PAIRED.access_token, refresh_token: PAIRED.refresh_token, email: PAIRED.email });

  // La session reçue sert tout de suite : la page de l'onglet, rechargée, se remplit avec elle.
  await page.reload();
  await expect.poll(() => kairo.state(), { timeout: 20_000 }).toBe("review");
  expect(new Set(kairo.calls.map((c) => c.token))).toEqual(new Set([PAIRED.access_token]));
  expect((await page.evaluate(() => (window as any).__state)).first_name).toBe("Ada");
});

test("« Se déconnecter » : la session est fermée côté Kairo, et le panneau redemande un code", async ({ ext }) => {
  const { panel } = await openPanel(ext);
  await expect.poll(() => kairo.state(), { timeout: 20_000 }).toBe("review");
  await panel.getByRole("button", { name: "Se déconnecter" }).click();
  await expect(panel.getByRole("heading", { name: "Connecte l'extension à ton compte" })).toBeVisible();
  expect(kairo.authCalls.filter((c) => c.path === "/auth/logout").map((c) => c.token)).toEqual(["jeton-banc"]);
  expect(await stored(ext)).toEqual({});
});

test("extension déconnectée depuis Kairo : au premier refus, le panneau le dit et redemande un code", async ({ ext }) => {
  const { panel } = await openPanel(ext);
  await expect.poll(() => kairo.state(), { timeout: 20_000 }).toBe("review");
  kairo.revoke();
  await expect(panel.getByRole("heading", { name: "Connecte l'extension à ton compte" })).toBeVisible({ timeout: 10_000 });
  await expect(panel.getByRole("status")).toHaveText("Cette extension a été déconnectée depuis Kairo. Reconnecte-la avec un nouveau code.");
  expect(await stored(ext)).toEqual({});
  expect(await weakText(panel)).toEqual([]);
});
