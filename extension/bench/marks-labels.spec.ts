/**
 * Les étiquettes des marques (« À VÉRIFIER », « À TOI ») ne recouvrent JAMAIS le texte de la
 * page (test réel du 13/10, point 24 : posée sur la fin d'un libellé long, on ne lisait plus la
 * question). Éprouvé sur de vrais formulaires rejoués hors ligne — Greenhouse (gabarit React et
 * formulaire « maison »), Lever, Ashby — et sur un formulaire inconnu (mode générique), à quatre
 * largeurs. Chaque question visible est marquée là où l'agent la marquerait (`marks.markForm`),
 * puis on relit ce que chaque étiquette recouvre du texte affiché (`marks.covered`) : rien.
 *
 * `KAIRO_MARK_SHOTS=<dossier>` : garde une capture par formulaire et par largeur (preuve avant / après).
 */
import { expect, test, type Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { OFFLINE_ARGS, replay, witnesses } from "./replay";

test.use({ launchOptions: { args: OFFLINE_ARGS }, serviceWorkers: "block" });

const OUT = path.join(process.cwd(), "dist-test");
const SHOTS = process.env.KAIRO_MARK_SHOTS;
const WIDTHS = [1440, 1280, 768, 390];
/** Un formulaire inconnu, sur un site fictif : le mode générique. */
const GENERIC = { name: "generique", url: "https://careers.example.org/apply/42", file: path.join(process.cwd(), "tests/fixtures/unknown-form.html") };

interface Cover { key: string; text: string; tag: { x: number; y: number; width: number; height: number } }

async function kitOf(page: Page): Promise<<T>(fn: string, ...args: unknown[]) => Promise<T>> {
  const cdp = await page.context().newCDPSession(page);
  const { frameTree } = await cdp.send("Page.getFrameTree");
  const { executionContextId } = await cdp.send("Page.createIsolatedWorld", { frameId: frameTree.frame.id, worldName: "kairo" });
  for (const bundle of ["kit.js", "kit-marks.js"]) {
    await cdp.send("Runtime.evaluate", { expression: fs.readFileSync(path.join(OUT, bundle), "utf8"), contextId: executionContextId });
  }
  return async <T,>(fn: string, ...args: unknown[]): Promise<T> => {
    const r = await cdp.send("Runtime.evaluate", { expression: `__kairo.${fn}(...${JSON.stringify(args)})`, contextId: executionContextId, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value as T;
  };
}

async function check(page: Page, name: string, width: number): Promise<void> {
  const call = await kitOf(page);
  const keys = await call<string[] | null>("marks.markForm", "check");
  expect(keys, "la page est reconnue, son formulaire relevé").not.toBeNull();
  expect(keys!.length, "questions marquées").toBeGreaterThan(5);
  // « Aucune étiquette sur le texte » ne vaut que si les étiquettes sont LÀ : une marque qui ne trouve
  // aucune place libre garde son liseré et tait son étiquette, et ce doit rester l'exception.
  // Mesuré le 13/10/2026 sur les 20 témoins (416 questions) : 414 à 415 étiquettes posées de 768 à
  // 1440 px (pire formulaire : 14 sur 16), 379 à 390 px (pire : 23 sur 34, libellés et aides serrés).
  const tags = await call<number>("marks.tags");
  expect(tags / keys!.length, `étiquettes posées : ${tags} sur ${keys!.length}`).toBeGreaterThanOrEqual(width >= 768 ? 0.85 : 0.6);
  if (SHOTS) {
    fs.mkdirSync(SHOTS, { recursive: true });
    await page.screenshot({ path: path.join(SHOTS, `${name}-${width}.png`), fullPage: true });
  }
  const covered = await call<Cover[]>("marks.covered");
  expect(covered.map((c) => `${c.key} : l'étiquette recouvre « ${c.text} »`), `${name} à ${width} px`).toEqual([]);
}

for (const width of WIDTHS) {
  test.describe(`à ${width} px`, () => {
    test.use({ viewport: { width, height: 900 } });

    for (const witness of witnesses()) {
      test(`${witness.ats}/${witness.name} : aucune étiquette sur le texte de la page`, async ({ page }) => {
        const live = await replay(page.context(), witness.name);
        await page.goto(live.url);
        await page.waitForLoadState("networkidle");
        await check(page, `${witness.ats}-${witness.name}`, width);
      });
    }

    test("générique : aucune étiquette sur le texte de la page", async ({ page }) => {
      await page.route("**/*", (route) => (route.request().url() === GENERIC.url ? route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: fs.readFileSync(GENERIC.file) }) : route.abort()));
      await page.goto(GENERIC.url);
      await check(page, GENERIC.name, width);
    });
  });
}
