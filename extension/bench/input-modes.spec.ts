/**
 * Essai comparé des deux modes d'entrée (spec § 5.1, point 4 ; question Q2) sur les formulaires
 * témoins, pour les trois familles de contrôles difficiles : liste react-select, liste distante
 * de ville, téléphone à indicatif.
 *
 *  - « synthétique » : les pilotes de l'extension, dans un monde isolé (événements `isTrusted = false`) ;
 *  - « CDP » : ce que ferait `chrome.debugger` — `Input.dispatchMouseEvent` / `Input.insertText`,
 *    ici par Playwright, qui envoie exactement ces commandes (clic aux coordonnées, frappe).
 *
 * Même page, même cible, même relecture (ce que la page affiche). Le résultat est écrit dans
 * `test-results/bench/input-modes.json` ; le rapport de S1 le reprend. Critère de la spec : si
 * le synthétique écrit juste ≥ 98 % de ces contrôles, `chrome.debugger` n'est pas construit.
 */
import { expect, test, type Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { OFFLINE_ARGS, answerLiveCalls, finalButton, replay, spyFinalButton, witnesses, type Witness } from "./replay";

test.use({ launchOptions: { args: OFFLINE_ARGS }, serviceWorkers: "block" });
test.setTimeout(120_000);

const OUT = path.join(process.cwd(), "test-results/bench");
const ROWS = path.join(OUT, "input-modes.jsonl");
const KIT = path.join(process.cwd(), "dist-test/kit.js");
const react = witnesses().filter((w) => w.ats === "greenhouse" && w.meta.variant === "react");

async function open(page: Page, witness: Witness): Promise<void> {
  await spyFinalButton(page.context());
  await answerLiveCalls(page.context());
  // Quels événements la page reçoit-elle, et sont-ils « de confiance » ?
  await page.addInitScript(() => {
    const seen: Record<string, { trusted: number; untrusted: number }> = {};
    (window as unknown as { __trust: typeof seen }).__trust = seen;
    for (const type of ["click", "mousedown", "keydown", "input", "change"]) {
      document.addEventListener(type, (e) => { const s = (seen[type] ??= { trusted: 0, untrusted: 0 }); if (e.isTrusted) s.trusted += 1; else s.untrusted += 1; }, true);
    }
  });
  const live = await replay(page.context(), witness.name);
  await page.goto(live.url);
  await page.waitForFunction(() => { const i = document.querySelector("#application-form input:not([type=hidden])"); return !!i && Object.keys(i).some((k) => k.startsWith("__reactProps$")); });
}

/** Les listes fixes du formulaire (ni téléphone, ni recherche distante), par l'id de leur champ. */
const staticLists = (page: Page) =>
  page.evaluate(() => [...document.querySelectorAll<HTMLInputElement>("#application-form input.select__input[role=combobox]")].filter((i) => !i.closest(".phone-input") && !/^(candidate-location|school--\d+|degree--\d+|discipline--\d+)$/.test(i.id)).map((i) => i.id));
const shown = (page: Page, id: string) =>
  page.evaluate((i) => { const c = document.getElementById(i)!.closest(".select__control")!; const many = [...c.querySelectorAll(".select__multi-value__label")].map((x) => (x as HTMLElement).innerText.trim()); return many.length ? many.join("|") : ((c.querySelector(".select__single-value") as HTMLElement | null)?.innerText.trim() ?? ""); }, id);
const control = (page: Page, id: string) => page.locator(`[id="${id}"]`).locator("xpath=ancestor::*[contains(concat(' ', normalize-space(@class), ' '), ' select__control ')][1]");
const options = (page: Page, id: string) => page.locator(`[id="react-select-${id}-listbox"] [role=option]`);

interface Row { witness: string; mode: "synthetic" | "cdp"; family: string; id: string; ok: boolean }

for (const witness of react) {
  for (const mode of ["synthetic", "cdp"] as const) {
    test(`${witness.name} — ${mode}`, async ({ page }) => {
      await open(page, witness);
      const rows: Row[] = [];
      const note = (family: string, id: string, ok: boolean): void => void rows.push({ witness: witness.name, mode, family, id, ok });
      const cdp = await page.context().newCDPSession(page);
      const { frameTree } = await cdp.send("Page.getFrameTree");
      const { executionContextId } = await cdp.send("Page.createIsolatedWorld", { frameId: frameTree.frame.id, worldName: "kairo" });
      const kit = async <T,>(fn: string, ...args: unknown[]): Promise<T> => {
        const r = await cdp.send("Runtime.evaluate", { expression: `__kairo.${fn}(...${JSON.stringify(args)})`, contextId: executionContextId, awaitPromise: true, returnByValue: true });
        if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
        return r.result.value as T;
      };
      await cdp.send("Runtime.evaluate", { expression: fs.readFileSync(KIT, "utf8"), contextId: executionContextId });

      // 1. Listes react-select fixes : la DERNIÈRE option (jamais la première, que « Entrée » prendrait aussi).
      for (const id of (await staticLists(page)).slice(0, 8)) {
        if (mode === "synthetic") {
          const all = await kit<string[] | null>("listOptions", `[id="${id}"]`);
          if (!all?.length) { note("react_select", id, false); continue; }
          const target = all[all.length - 1];
          const res = await kit<{ status: string }>("write", `[id="${id}"]`, target);
          note("react_select", id, res.status === "ok" && (await shown(page, id)).split("|").includes(target));
        } else {
          await control(page, id).click();
          const n = await options(page, id).count().catch(() => 0);
          if (!n) { await page.keyboard.press("Escape"); note("react_select", id, false); continue; }
          const target = (await options(page, id).nth(n - 1).innerText()).trim();
          await options(page, id).nth(n - 1).click();
          note("react_select", id, (await shown(page, id)).split("|").includes(target));
        }
      }
      // 2. Ville : liste à suggestions du réseau.
      if ((await page.locator("#candidate-location").count()) && witness.meta.remote?.city) {
        if (mode === "synthetic") {
          const res = await kit<{ status: string; shown?: string }>("write", "#candidate-location", "Lausanne", { countryNames: ["Switzerland", "Suisse"] });
          note("combobox_remote", "candidate-location", res.status === "ok" && /^Lausanne,/.test(await shown(page, "candidate-location")));
        } else {
          await control(page, "candidate-location").click();
          await page.keyboard.type("Lausanne", { delay: 30 });
          const hit = options(page, "candidate-location").filter({ hasText: /^Lausanne,.*(Switzerland|Suisse)/ }).first();
          const found = await hit.waitFor({ timeout: 8000 }).then(() => true, () => false);
          if (found) await hit.click();
          note("combobox_remote", "candidate-location", found && /^Lausanne,/.test(await shown(page, "candidate-location")));
        }
      }
      // 3. Téléphone à indicatif séparé.
      if (await page.locator(".phone-input #country").count()) {
        if (mode === "synthetic") {
          await kit("write", "#phone", "+33 7 69 95 30 33");
        } else {
          await control(page, "country").click();
          await options(page, "country").filter({ hasText: /^France\s*\+33$/ }).first().click();
          await page.locator("#phone").click();
          await page.keyboard.type("7 69 95 30 33", { delay: 10 });
        }
        const digits = `${await shown(page, "country")}${await page.locator("#phone").inputValue()}`.replace(/\D/g, "");
        note("phone_intl", "phone", digits === "33769953033");
      }
      const trust = await page.evaluate(() => (window as unknown as { __trust: Record<string, { trusted: number; untrusted: number }> }).__trust);
      fs.mkdirSync(OUT, { recursive: true });
      fs.appendFileSync(ROWS, rows.map((r) => JSON.stringify(r)).join("\n") + "\n" + JSON.stringify({ witness: witness.name, mode, trust }) + "\n");
      // Quel que soit le mode : rien n'atteint le bouton final.
      expect((await finalButton(page)).events).toEqual([]);
      expect(rows.length).toBeGreaterThan(0);
    });
  }
}
