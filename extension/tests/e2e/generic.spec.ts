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
async function openFromKairo(ext: Ext, fixture = "unknown-form.html"): Promise<Page> {
  await ext.sw.evaluate(async (data) => {
    await chrome.storage.local.set({ "file:cv": { name: "ada-martin-cv.pdf", type: "application/pdf", data } });
  }, fs.readFileSync(path.join(ADA, "ada-martin-cv.pdf")).toString("base64"));
  const html = fs.readFileSync(path.join(ROOT, "tests/fixtures", fixture));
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

  // Elle complète elle-même : ce qu'elle tape dans un champ que Kairo ne remplit pas ici (réponse
  // rédigée, liste, droit au travail) reste dans la page ; la correction d'un champ écrit par le
  // copilote, elle, rejoint son dossier.
  await page.locator("#why").pressSequentially("Marque-espionne : parce que.", { delay: 5 });
  await page.locator("#src").selectOption("Friend");
  await page.locator("input[name=auth][value=yes]").check();
  await page.locator("#un").fill("ETH Zurich");
  await page.locator("#un").blur();
  await expect.poll(() => kairo.calls.filter((c) => c.method === "PUT").map((c) => c.body?.value), { timeout: 10_000 }).toEqual(["ETH Zurich"]);
  await page.waitForTimeout(1500);
  // (« Friend » est une option de la liste : le relevé la porte comme option, jamais comme réponse.)
  expect(JSON.stringify(kairo.calls)).not.toMatch(/Marque-espionne/);
  expect(kairo.calls.filter((c) => c.method !== "GET" && JSON.stringify(c.body ?? "").includes("Friend") && !c.path.endsWith("/survey"))).toEqual([]);
  expect(kairo.calls.filter((c) => c.method === "PUT")).toHaveLength(1);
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

test("plusieurs étapes dans la même page : le copilote remplit chaque étape quand la personne avance, ne clique jamais « Next », s'arrête avant le bouton final", async ({ ext }) => {
  const page = await openFromKairo(ext, "unknown-steps.html");
  await page.waitForTimeout(1500);
  const panel = await ext.panel(page);
  await panel.getByRole("button", { name: "Remplir cette page" }).click();
  const value = (id: string) => page.evaluate((i) => (document.getElementById(i) as HTMLInputElement | null)?.value ?? null, id);
  const untrusted = () => page.evaluate(() => (window as unknown as { __buttons: { text: string; type: string; trusted: boolean }[] }).__buttons.filter((b) => !b.trusted));

  // Étape 1 : identité et coordonnées.
  await expect.poll(() => value("fn"), { timeout: 30_000 }).toBe("Ada");
  await expect.poll(() => value("em")).toContain("@");
  expect(await page.evaluate(() => (window as unknown as { __step: number }).__step)).toBe(0);
  expect(await untrusted(), "le copilote n'a touché aucun bouton").toEqual([]);

  // La PERSONNE avance (« Save and continue » est un bouton d'envoi du formulaire : ce n'est pas l'envoi).
  await page.getByRole("button", { name: "Save and continue" }).click();
  await expect.poll(() => value("un"), { timeout: 30_000 }).not.toBe("");
  await expect.poll(() => page.evaluate(() => (document.getElementById("cv") as HTMLInputElement).files?.[0]?.name ?? "")).toBe("ada-martin-cv.pdf");
  expect(["unconfirmed", "submitted"]).not.toContain(kairo.state());

  // Dernière étape : rien n'est coché, rien n'est envoyé, le bouton final n'a reçu que… rien.
  await page.getByRole("button", { name: "Next" }).click();
  await expect(page.getByRole("button", { name: "Submit application" })).toBeVisible();
  await page.waitForTimeout(2500);
  expect(await page.evaluate(() => document.querySelector<HTMLInputElement>("input[name=consent]")!.checked)).toBe(false);
  expect(await page.evaluate(() => (window as unknown as { __sent: boolean }).__sent)).toBe(false);
  expect(await untrusted(), "aucun événement du copilote sur un bouton, à aucune étape").toEqual([]);
  expect(["unconfirmed", "submitted"]).not.toContain(kairo.state());
  // Un relevé par étape, pas plus (pas de boucle). « Email for updates » n'est pas « Email » : un
  // libellé que Kairo ne reconnaît pas avec certitude reste à la personne.
  await expect.poll(() => surveys(), { timeout: 20_000 }).toBe(3);
  await page.waitForTimeout(1500);
  expect(await value("mail3")).toBe("");
  expect(surveys()).toBe(3);

  // Elle envoie : c'est SON clic, la page remercie, Kairo le constate.
  await page.getByRole("button", { name: "Submit application" }).click();
  await expect.poll(() => kairo.state(), { timeout: 20_000 }).toBe("submitted");
});

test("arrivée sur Workday en route (le « Postuler » d'un agrégateur) : pas de « Remplir cette page », mais « pas encore pris en charge » (point 31)", async ({ ext }) => {
  const page = await openFromKairo(ext);
  const workday = "https://acme.wd5.myworkdayjobs.com/en-US/External/job/Zurich/Intern_JR1/apply";
  await ext.context.route("https://acme.wd5.myworkdayjobs.com/**", (route) => route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: "<!doctype html><title>Workday</title><h1>Sign in</h1>" }));
  await page.goto(workday);
  await page.waitForTimeout(1500);
  const panel = await ext.panel(page);
  await expect.poll(() => kairo.state(), { timeout: 10_000 }).toBe("blocked");
  await expect(panel.getByText("Workday n'est pas encore pris en charge par le copilote.", { exact: false })).toBeVisible();
  await expect(panel.getByRole("button", { name: "Remplir cette page" })).toHaveCount(0);
});

test("un onglet Workday que rien ne rattache (ouvert à part par un agrégateur) : le panneau dit « pas encore pris en charge », pas « aucune candidature » (point 31)", async ({ ext }) => {
  await ext.context.route("https://acme.wd5.myworkdayjobs.com/**", (route) => route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: "<!doctype html><title>Workday</title><h1>Sign in</h1>" }));
  const page = await ext.context.newPage();
  await page.goto("https://acme.wd5.myworkdayjobs.com/en-US/External/job/Zurich/Intern_JR1/apply");
  await page.waitForTimeout(1000);
  const panel = await ext.panel(page);
  await expect(panel.getByText("Workday n'est pas encore pris en charge par le copilote.", { exact: false })).toBeVisible({ timeout: 10_000 });
  await expect(panel.getByText("Aucune candidature Kairo sur cette page")).toHaveCount(0);
});
