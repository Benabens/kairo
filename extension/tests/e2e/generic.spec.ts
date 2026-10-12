/**
 * Mode générique, de bout en bout (docs/COPILOT-PLATFORMS.md) : un formulaire de candidature
 * que Kairo ne connaît pas, sur un site fictif ; la vraie extension, le VRAI cerveau (profil
 * fictif « Ada Martin »). Ce que ces essais tiennent : rien n'est lu ni écrit avant le oui de
 * la personne pour CE site ; le oui ne vaut pas pour un autre site ; seul le périmètre réduit
 * est rempli, rien n'y est « sûr » ; jamais le bouton final ni une case.
 */
import type { Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { OFFLINE_ARGS } from "../../bench/replay";
import { ROOT } from "../support/build";
import { expect, FAKE_PORT, test, type Ext } from "./extension";
import { startFakeKairo, type FakeKairo } from "./fake-kairo";

test.use({ extArgs: OFFLINE_ARGS.map((a) => `${a} , EXCLUDE 127.0.0.1`) });
test.setTimeout(90_000);

const FORM = "https://careers.example.org/apply/42";
const ELSEWHERE = "https://other.example.net/apply/42";
const ADA = path.join(ROOT, "tests/e2e/ada");
const JOB = { title: "Software Engineering Intern", company: "Example Corp", location: "Zurich, CH" };

let kairo: FakeKairo;
test.beforeEach(async () => {
  kairo = await startFakeKairo({
    port: FAKE_PORT,
    openUrl: FORM,
    // Le serveur ne connaît aucune plateforme à cette offre : pas de référence d'annonce.
    jobRef: null,
    job: JOB,
    brain: (survey) =>
      JSON.parse(
        execFileSync("uv", ["run", "python", "copilot_bench.py"], {
          cwd: path.join(ROOT, "../scraper"),
          input: JSON.stringify({ survey, schema: null, token: "careers.example.org", job_id: "offre-42", url: FORM, profile: path.join(ADA, "profile.yaml"), provider: "generic", form_urls: [FORM] }),
          encoding: "utf8",
        }),
      ),
  });
});
test.afterEach(async () => {
  await kairo.close();
});

/** Les deux sites fictifs servent le même formulaire inconnu ; l'onglet est ouvert par l'extension, pour CE remplissage. */
async function openFromKairo(ext: Ext): Promise<Page> {
  await ext.sw.evaluate(async (data) => {
    await chrome.storage.local.set({ "file:cv": { name: "ada-martin-cv.pdf", type: "application/pdf", data } });
  }, fs.readFileSync(path.join(ADA, "ada-martin-cv.pdf")).toString("base64"));
  const html = fs.readFileSync(path.join(ROOT, "tests/fixtures/unknown-form.html"));
  for (const site of ["https://careers.example.org/**", "https://other.example.net/**"]) {
    await ext.context.route(site, (route) => route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: html }));
  }
  const fiche = `http://127.0.0.1:${FAKE_PORT}/fiche`;
  await ext.context.route(fiche, (route) => route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: "<!doctype html><title>Kairo</title>" }));
  const site = await ext.context.newPage();
  await site.goto(fiche);
  const opening = ext.context.waitForEvent("page");
  await site.evaluate(([id]) => new Promise((done) => chrome.runtime.sendMessage(id as string, { type: "kairo:batch", batchId: "33333333-3333-4333-8333-333333333333" }, done)), [ext.id] as const);
  const page = await opening;
  await page.waitForLoadState("load");
  return page;
}

const shown = (page: Page) =>
  page.evaluate(() => {
    const v = (id: string): string => (document.getElementById(id) as HTMLInputElement).value;
    return {
      first: v("fn"), last: v("ln"), email: v("em"), phone: v("ph"), university: v("un"), linkedin: v("li"),
      resume: (document.getElementById("cv") as HTMLInputElement).files?.[0]?.name ?? "",
      source: v("src"), why: v("why"), emergency: v("ec"),
      auth: [...document.querySelectorAll<HTMLInputElement>("input[name=auth]")].filter((r) => r.checked).map((r) => r.value),
      consent: document.querySelector<HTMLInputElement>("input[name=consent]")!.checked,
      final: (window as unknown as { __final: unknown[] }).__final,
    };
  });
const EMPTY = { first: "", last: "", email: "", phone: "", university: "", linkedin: "", resume: "", source: "", why: "", emergency: "", auth: [], consent: false, final: [] };
const surveys = (): number => kairo.calls.filter((c) => c.path.endsWith("/survey")).length;

test("rien n'est lu ni écrit avant le oui de la personne ; son oui remplit le périmètre réduit, rien de sûr, jamais le bouton final", async ({ ext }) => {
  const page = await openFromKairo(ext);
  // Le script de page est là, la page est un formulaire de candidature — et rien ne se passe.
  await page.waitForTimeout(2500);
  expect(await shown(page)).toEqual(EMPTY);
  expect(surveys(), "aucun relevé n'est parti chez Kairo").toBe(0);
  expect(kairo.state()).toBe("queued");

  // Le panneau nomme le site et la candidature, et attend.
  const panel = await ext.panel(page);
  const card = panel.getByRole("group", { name: "Remplir cette page ?" });
  await expect(card).toContainText("Kairo ne connaît pas ce site : careers.example.org.");
  await expect(card).toContainText("Example Corp · Software Engineering Intern");
  await expect(card).toContainText("identité, tes coordonnées, tes études, ton CV et tes liens");
  expect(await shown(page)).toEqual(EMPTY);

  await card.getByRole("button", { name: "Remplir cette page" }).click();
  await expect.poll(() => kairo.state(), { timeout: 30_000 }).toBe("review");
  const filled = await shown(page);
  expect(filled).toMatchObject({ first: "Ada", last: "Martin", resume: "ada-martin-cv.pdf" });
  expect(filled.email).toContain("@");
  expect(filled.university).not.toBe("");
  // Hors périmètre : le droit au travail, la liste au jugement, la réponse rédigée, la case — et un
  // champ dont le libellé tromperait (« Emergency contact name » n'est pas TON nom).
  expect(filled).toMatchObject({ auth: [], source: "", why: "", emergency: "", consent: false, final: [] });

  // Rien n'est « sûr » sur un formulaire inconnu ; ce qui n'est pas rempli dit pourquoi.
  const fields = kairo.view().fields.filter((f) => f.surveyKey);
  expect(fields.filter((f) => f.state === "sure").map((f) => [f.label, f.kind, f.source, f.value]), "rien de sûr").toEqual([]);
  expect(fields.filter((f) => f.state === "check").map((f) => f.label).sort()).toEqual(expect.arrayContaining(["Email", "First name", "Last name", "Resume"]));
  const auth = fields.find((f) => /authorized/.test(f.label))!;
  expect([auth.state, auth.value]).toEqual(["you", ""]);
  // Un champ « à toi » porte sa raison dans sa note (c'est elle que le panneau affiche).
  expect(auth.note).toContain("ne connaît pas ce formulaire");
  // L'extension dit à Kairo que ce formulaire lui est inconnu, et où il est (sans paramètres ni fragment).
  expect(kairo.calls.filter((c) => c.method === "PATCH" && c.body?.provider).map((c) => [c.body.provider, c.body.formUrl])).toEqual([["generic", FORM]]);
  // Le relevé ne porte aucune valeur de la page.
  expect(JSON.stringify(kairo.calls.filter((c) => c.path.endsWith("/survey")))).not.toMatch(/Ada|Martin/);
});

test("le oui vaut pour CE site : le même onglet sur un autre site redemande, et rien ne s'y écrit sans lui", async ({ ext }) => {
  const page = await openFromKairo(ext);
  await page.waitForTimeout(1500); // Chrome connaît l'adresse de l'onglet un instant après son chargement
  const panel = await ext.panel(page);
  await panel.getByRole("button", { name: "Remplir cette page" }).click();
  await expect.poll(() => kairo.state(), { timeout: 30_000 }).toBe("review");
  const before = surveys();

  await page.goto(ELSEWHERE);
  await page.waitForTimeout(2500);
  expect(await shown(page)).toEqual(EMPTY);
  expect(surveys(), "aucun relevé de l'autre site").toBe(before);
  await expect(panel.getByRole("group", { name: "Remplir cette page ?" })).toContainText("other.example.net", { timeout: 10_000 });
});
