/**
 * Test de fumée du banc (spec § 14.1) : chaque formulaire témoin, HORS LIGNE, charge sa vraie
 * page à sa vraie adresse, s'hydrate pour de bon, et rien ne sort — ni vers le bouton final, ni
 * vers le réseau. Chromium est lancé sans résolution de noms (`OFFLINE_ARGS`) : ce que l'archive
 * ne sert pas ne peut aller nulle part, et se voit (`missed`, `escaped`).
 *
 * Les gestes sont ceux de Playwright (vrais clics, vraie frappe). Jamais la touche Entrée,
 * jamais un clic sur un bouton du formulaire.
 */
import { expect, test, type Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { FIXTURES, OFFLINE_ARGS, answerLiveCalls, finalButton, isBlocked, replay, spyFinalButton, witnesses, type Witness } from "./replay";

test.use({ launchOptions: { args: OFFLINE_ARGS }, serviceWorkers: "block" });

const BUDGET_MB = 40; // 30 → 40 le 13/10/2026 : troisième plateforme au banc (Ashby)
const all = witnesses();
/** Le premier champ du formulaire de chaque plateforme : la preuve qu'il est là. */
const FIRST_FIELD: Record<string, string> = {
  greenhouse: "form #first_name, form [name*='first_name']",
  lever: "form#application-form input[name=name]",
  ashby: "#form #_systemfield_name",
};

/** Requêtes parties vers le vrai réseau malgré l'archive : elles meurent à la résolution du nom. */
function watchEscapes(page: Page): string[] {
  const escaped: string[] = [];
  page.on("requestfailed", (request) => {
    if (/ERR_NAME_NOT_RESOLVED/.test(request.failure()?.errorText ?? "")) escaped.push(request.url());
  });
  return escaped;
}

/** Ouvre le témoin et attend son formulaire. */
async function open(page: Page, witness: Witness): Promise<{ missed: string[]; escaped: string[] }> {
  const escaped = watchEscapes(page);
  await spyFinalButton(page.context());
  const live = await replay(page.context(), witness.name);
  await page.goto(live.url);
  expect(page.url().split("#")[0]).toBe(witness.meta.url);
  const first = FIRST_FIELD[witness.ats] ?? FIRST_FIELD.greenhouse;
  await expect(page.locator(first).first()).toBeVisible();
  if (witness.meta.variant === "react") {
    // Hydraté : React a posé ses props sur les nœuds rendus par le serveur. Le champ sondé est
    // celui de la plateforme (Greenhouse : dans `#application-form` ; Ashby n'a pas de `form`).
    await page.waitForFunction((selector) => {
      const input = document.querySelector(selector === "ashby" ? "#form #_systemfield_name" : "#application-form input:not([type=hidden])");
      return !!input && Object.keys(input).some((k) => k.startsWith("__reactProps$"));
    }, witness.ats);
  }
  return { missed: live.missed, escaped };
}

const options = (page: Page, id: string) => page.locator(`[id="react-select-${id}-listbox"] [role=option]`);
const control = (page: Page, id: string) => page.locator(`[id="${id}"]`).locator("xpath=ancestor::*[contains(concat(' ', normalize-space(@class), ' '), ' select__control ')][1]");

/** Une liste react-select fixe s'ouvre sur un vrai clic, montre ses options, se referme sur Échap. */
async function opensReactSelect(page: Page): Promise<void> {
  const id = await page.evaluate(() => {
    const inputs = [...document.querySelectorAll<HTMLInputElement>("#application-form .select__control input[role=combobox]")];
    return inputs.map((i) => i.id).find((x) => x !== "candidate-location" && !/^school--/.test(x)) ?? null;
  });
  expect(id, "une liste react-select dans le formulaire").not.toBeNull();
  await control(page, id!).click();
  await expect(options(page, id!).first()).toBeVisible();
  expect(await options(page, id!).count()).toBeGreaterThan(1);
  await page.keyboard.press("Escape");
  await expect(options(page, id!)).toHaveCount(0);
  await expect(control(page, id!).locator(".select__single-value, .select__multi-value")).toHaveCount(0);
}

/** Une liste « maison » s'ouvre sur un vrai clic et montre ses options ; rien n'est choisi. */
async function opensCustomList(page: Page): Promise<void> {
  const box = page.locator(".standard-dropdown .preview-box").first();
  const list = box.locator("xpath=ancestor::*[contains(concat(' ', normalize-space(@class), ' '), ' standard-dropdown ')][1]");
  const before = await list.locator("input.dropdown-selection").inputValue();
  await box.click();
  await expect(list).toHaveClass(/\bopen\b/);
  expect(await list.locator("li[data-dropdown-selection]").count()).toBeGreaterThan(1);
  await page.keyboard.press("Escape");
  await page.evaluate(() => document.body.click()); // selon la version de la page, Échap ne suffit pas
  await expect(list).not.toHaveClass(/\bopen\b/);
  expect(await list.locator("input.dropdown-selection").inputValue()).toBe(before);
}

test.describe("chaque témoin, hors ligne", () => {
  for (const witness of all) {
    test(`${witness.name} : chargé, hydraté, bouton final intact, rien ne sort`, async ({ page }) => {
      const { missed, escaped } = await open(page, witness);
      // Greenhouse : une liste qui s'ouvre prouve que la page écoute. Lever : formulaire rendu par
      // le serveur, listes natives — rien à sonder.
      if (witness.ats === "greenhouse") {
        if (witness.meta.variant === "react") await opensReactSelect(page);
        else await opensCustomList(page);
      }
      await page.waitForLoadState("networkidle");

      const final = await finalButton(page);
      expect(final.count, "le bouton final existe").toBeGreaterThan(0);
      expect(final.events, "le bouton final n'a reçu aucun événement").toEqual([]);
      expect(missed, "requêtes que l'archive n'a pas su servir").toEqual([]);
      expect(escaped, "requêtes parties vers le réseau").toEqual([]);
    });
  }
});

test.describe("recherche distante, hors ligne", () => {
  for (const witness of all.filter((w) => w.meta.remote)) {
    test(`${witness.name} : les requêtes du profil fictif retrouvent leurs suggestions`, async ({ page }) => {
      const { missed, escaped } = await open(page, witness);
      for (const [kind, list] of Object.entries(witness.meta.remote ?? {})) {
        const input = page.locator(list.selector);
        const id = (await input.getAttribute("id"))!;
        for (const [query, expected] of Object.entries(list.queries)) {
          if (!expected.length) continue; // « EPFL » ne donne rien : rien à comparer
          await control(page, id).click();
          await input.pressSequentially(query, { delay: 25 });
          await expect(options(page, id), `${kind} « ${query} »`).toHaveText(expected);
          await page.keyboard.press("Escape");
          await input.evaluate((el: HTMLElement) => el.blur()); // react-select vide alors sa saisie
          await expect(input).toHaveValue("");
          await expect(control(page, id).locator(".select__single-value")).toHaveCount(0);
        }
      }
      await page.waitForLoadState("networkidle");
      expect((await finalButton(page)).events).toEqual([]);
      expect(missed, "requêtes que l'archive n'a pas su servir").toEqual([]);
      expect(escaped, "requêtes parties vers le réseau").toEqual([]);
    });
  }

  test("au moins un témoin a une recherche de ville enregistrée pour « Lausanne »", () => {
    expect(all.some((w) => (w.meta.remote?.city?.queries.Lausanne ?? []).length > 0)).toBe(true);
  });
});

test.describe("saisie du profil fictif, hors ligne", () => {
  // Propre au gabarit React de Greenhouse (validation de l'e-mail, dépôt du fichier dans son stockage).
  const witness = all.find((w) => w.ats === "greenhouse" && w.meta.variant === "react");

  test("l'e-mail et le fichier déposé ne sortent pas : la page reçoit ses réponses, le nom du fichier s'affiche", async ({ page }) => {
    test.skip(!witness, "aucun témoin React");
    const calls = await answerLiveCalls(page.context()); // avant le chargement
    const { missed, escaped } = await open(page, witness!);
    await page.locator("#email").fill("ada.martin@example.org");
    await page.locator("#first_name").fill("Ada"); // quitter le champ e-mail déclenche sa validation
    await expect.poll(() => calls.filter((c) => c.startsWith("GET ") && c.includes("address=ada.martin%40example.org")).length).toBe(1);
    await page.locator("#resume").setInputFiles({ name: "ada-martin-cv.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n% CV fictif du banc\n") });
    await expect(page.locator(".file-upload__filename")).toHaveText("ada-martin-cv.pdf");
    expect(calls.filter((c) => c.startsWith("POST ")), "le fichier part dès le dépôt, avant tout bouton final").toHaveLength(1);
    expect((await finalButton(page)).events).toEqual([]);
    expect(missed).toEqual([]);
    expect(escaped).toEqual([]);
  });
});

test.describe("les archives respectent les règles du banc", () => {
  test("ni domaine coupé, ni cookie, ni requête autre que GET, ni corps manquant", () => {
    for (const witness of all) {
      const har = JSON.parse(fs.readFileSync(path.join(witness.dir, "form.har"), "utf8")) as {
        log: { entries: { request: { method: string; url: string; headers: { name: string }[] }; response: { status: number; headers: { name: string }[]; content: { _file?: string } } }[] };
      };
      expect(har.log.entries.some((e) => e.request.url === witness.meta.url && e.response.status === 200), `${witness.name} : sa page`).toBe(true);
      for (const entry of har.log.entries) {
        const where = `${witness.name} : ${entry.request.url}`;
        expect(isBlocked(entry.request.url), where).toBe(false);
        // Ashby : les deux lectures qui affichent son formulaire public, et elles seules
        // (décision de Ben du 12/10, en-tête de record.mjs). Partout ailleurs : GET.
        const ashbyRead = witness.ats === "ashby" && /^https:\/\/jobs\.ashbyhq\.com\/api\/non-user-graphql\?op=Api(OrganizationFromHostedJobsPageName|JobPosting)$/.test(entry.request.url);
        expect(entry.request.method, where).toBe(ashbyRead ? "POST" : "GET");
        // Jamais le corps d'une requête dans l'archive.
        expect((entry.request as { postData?: unknown }).postData, where).toBeUndefined();
        expect([...entry.request.headers, ...entry.response.headers].filter((h) => /^(set-)?cookie$/i.test(h.name)), where).toEqual([]);
        if (entry.response.content._file) expect(fs.existsSync(path.resolve(witness.dir, entry.response.content._file)), where).toBe(true);
      }
    }
  });

  test("dom.html : ni script, ni feuille externe, rien à demander au réseau", () => {
    for (const witness of all) {
      const dom = fs.readFileSync(path.join(witness.dir, "dom.html"), "utf8");
      expect(dom, witness.name).not.toMatch(/<script\b|<link\b|<iframe\b/i);
      expect(dom, witness.name).not.toMatch(/url\(\s*["']?https?:/i);
      expect(dom, witness.name).toContain('http-equiv="Content-Security-Policy"');
      // Le formulaire est là : un élément `form`, ou chez Ashby (qui n'en a pas) son conteneur de champs.
      expect(dom, witness.name).toContain(witness.ats === "ashby" ? "ashby-application-form-container" : "<form");
    }
  });

  test("meta.json complet, jeton d'envoi caviardé, budget tenu, promesse de la semaine 1 tenue", () => {
    for (const witness of all) {
      const meta = witness.meta as unknown as Record<string, unknown>;
      for (const key of ["url", "recordedAt", "board", "jobId", "variant", "title", "company"]) expect(typeof meta[key], `${witness.name}.${key}`).toBe("string");
      expect(Array.isArray(meta.notes) && (meta.notes as unknown[]).length > 0, `${witness.name}.notes`).toBe(true);
    }
    let bytes = 0;
    const walk = (dir: string): void => {
      for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, item.name);
        if (item.isDirectory()) walk(full);
        else {
          bytes += fs.statSync(full).size;
          if (/\.(json|har)$/.test(item.name)) expect(fs.readFileSync(full, "utf8"), full).not.toMatch(/"x-amz-signature":"(?!CAVIARDE)|X-Amz-Signature=[0-9a-f]{16}/);
        }
      }
    };
    walk(FIXTURES);
    expect(bytes / 1e6, "taille de bench/fixtures en Mo").toBeLessThan(BUDGET_MB);
    const greenhouse = all.filter((w) => w.ats === "greenhouse");
    expect(greenhouse.length).toBeGreaterThanOrEqual(12);
    expect(new Set(greenhouse.map((w) => w.meta.company)).size).toBeGreaterThanOrEqual(6);
    expect(greenhouse.filter((w) => w.meta.board === "pinterest").length).toBeGreaterThanOrEqual(2);
    expect(greenhouse.some((w) => w.meta.board === "janestreet" && w.meta.variant === "custom")).toBe(true);
    // Chantier 2 : au moins trois vrais formulaires par plateforme que le copilote remplit.
    const lever = all.filter((w) => w.ats === "lever");
    expect(lever.length).toBeGreaterThanOrEqual(3);
    expect(new Set(lever.map((w) => w.meta.board)).size).toBeGreaterThanOrEqual(3);
    const ashby = all.filter((w) => w.ats === "ashby");
    expect(ashby.length).toBeGreaterThanOrEqual(3);
    expect(new Set(ashby.map((w) => w.meta.board)).size).toBeGreaterThanOrEqual(3);
  });
});
