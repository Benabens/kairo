/**
 * Liste à choix MULTIPLE de Greenhouse (react-select) : écrire une réponse REMPLACE ce que la
 * liste montrait. Constat du premier vrai envoi (13/10, questions de genre et d'origine) : la
 * nouvelle réponse s'ajoutait à l'ancienne — « I don't wish to answer » ET « Man » partaient
 * ensemble.
 *
 * Sur un vrai formulaire enregistré (Monzo : ses six questions démographiques sont des listes
 * multiples), rejoué hors ligne avec son vrai JavaScript ; les pilotes tournent dans un monde
 * isolé, comme dans l'extension. Ce qu'on relit, c'est la page. Jamais la touche Entrée, jamais
 * un clic sur un bouton du formulaire.
 */
import { expect, test as base, type Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { OFFLINE_ARGS, answerLiveCalls, finalButton, replay, spyFinalButton } from "./replay";

const WITNESS = "monzo-software-engineer-intern";
/** « How would you describe your gender identity? » : liste multiple, « Prefer not to say » et « Man » parmi ses options. */
const GENDER = '[id="627"]';
const KIT = path.join(process.cwd(), "dist-test/kit.js");

interface Kit {
  call<T = unknown>(fn: string, ...args: unknown[]): Promise<T>;
}

const test = base.extend<{ kit: Kit }>({
  kit: async ({ page }, use) => {
    await spyFinalButton(page.context());
    await answerLiveCalls(page.context());
    const live = await replay(page.context(), WITNESS);
    await page.goto(live.url);
    await page.waitForFunction(() => {
      const input = document.querySelector("#application-form input:not([type=hidden])");
      return !!input && Object.keys(input).some((k) => k.startsWith("__reactProps$"));
    });
    const cdp = await page.context().newCDPSession(page);
    const { frameTree } = await cdp.send("Page.getFrameTree");
    const { executionContextId } = await cdp.send("Page.createIsolatedWorld", { frameId: frameTree.frame.id, worldName: "kairo" });
    await cdp.send("Runtime.evaluate", { expression: fs.readFileSync(KIT, "utf8"), contextId: executionContextId });
    await use({
      call: async <T,>(fn: string, ...args: unknown[]): Promise<T> => {
        const r = await cdp.send("Runtime.evaluate", { expression: `__kairo.${fn}(...${JSON.stringify(args)})`, contextId: executionContextId, awaitPromise: true, returnByValue: true });
        if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
        return r.result.value as T;
      },
    });
    // Quel que soit le test : rien n'a atteint le bouton final.
    expect((await finalButton(page)).events).toEqual([]);
  },
});

test.use({ launchOptions: { args: OFFLINE_ARGS }, serviceWorkers: "block" });

/** Les pastilles que la page montre pour cette liste. */
const chips = (page: Page, selector: string) =>
  page.locator(selector).locator("xpath=ancestor::*[contains(concat(' ', normalize-space(@class), ' '), ' select__control ')][1]").locator(".select__multi-value__label").allInnerTexts();

test("la liste est bien une liste multiple du vrai formulaire, avec ces deux options", async ({ kit }) => {
  expect(await kit.call("widget", GENDER)).toBe("react_select");
  expect(await kit.call("read", GENDER)).toEqual([]);
  expect(await kit.call<string[]>("listOptions", GENDER)).toEqual(expect.arrayContaining(["Prefer not to say", "Man"]));
});

test("écrire une autre réponse remplace celle qui était là", async ({ kit, page }) => {
  expect(await kit.call("write", GENDER, ["Prefer not to say"])).toMatchObject({ status: "ok", shown: ["Prefer not to say"] });
  expect(await chips(page, GENDER)).toEqual(["Prefer not to say"]);

  expect(await kit.call("write", GENDER, ["Man"])).toMatchObject({ status: "ok", shown: ["Man"], changed: true });
  expect(await chips(page, GENDER)).toEqual(["Man"]);
});

test("une réponse donnée comme un texte remplace aussi (correction dans le panneau)", async ({ kit, page }) => {
  await kit.call("write", GENDER, ["Prefer not to say"]);
  expect(await kit.call("write", GENDER, "Man")).toMatchObject({ status: "ok", shown: ["Man"] });
  expect(await chips(page, GENDER)).toEqual(["Man"]);
});

test("une réponse choisie à la main dans la page est remplacée de la même façon", async ({ kit, page }) => {
  // Le geste de la personne : un vrai clic sur la liste, puis sur l'option.
  const control = page.locator(GENDER).locator("xpath=ancestor::*[contains(concat(' ', normalize-space(@class), ' '), ' select__control ')][1]");
  await control.click();
  await page.locator('[id="react-select-627-listbox"] [role=option]', { hasText: /^Prefer not to say$/ }).click();
  await page.keyboard.press("Escape");
  expect(await chips(page, GENDER)).toEqual(["Prefer not to say"]);

  expect(await kit.call("write", GENDER, ["Man"])).toMatchObject({ status: "ok", shown: ["Man"] });
  expect(await chips(page, GENDER)).toEqual(["Man"]);
});

test("vider la liste retire toutes ses pastilles", async ({ kit, page }) => {
  await kit.call("write", GENDER, ["Prefer not to say"]);
  expect(await kit.call("write", GENDER, [])).toMatchObject({ status: "ok", shown: [] });
  expect(await chips(page, GENDER)).toEqual([]);
});
