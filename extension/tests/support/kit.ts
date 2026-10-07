/**
 * Banc des tests de page : une vraie page Chromium, les modules du script de page chargés
 * dans un MONDE ISOLÉ (créé par CDP) — les mêmes conditions qu'un script d'extension :
 * mêmes nœuds DOM, autres objets JavaScript que la page (React ne voit pas nos setters).
 * Les gestes de « Ben » sont ceux de Playwright (`page.click`, `page.keyboard`) : de
 * confiance (`isTrusted`), contrairement aux événements synthétiques des pilotes.
 */
import { test as base, expect, type CDPSession, type Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { OUT, ROOT } from "./build";

export const ORIGIN = "http://kairo.test";
const TYPES: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css" };

export interface Kit {
  /**
   * Ouvre une fixture (tests/fixtures/<nom>) et charge les modules dans un monde isolé.
   * `as` : la servir sous une autre adresse (celle d'un vrai formulaire d'ATS).
   */
  open(fixture: string, as?: string): Promise<void>;
  /** Appelle `__kairo.<fn>(…args)` dans le monde isolé (`fn` peut être un chemin : `marks.mark`). */
  call<T = unknown>(fn: string, ...args: unknown[]): Promise<T>;
  /** Évalue une expression dans le monde isolé (sondes de test). */
  evaluate<T = unknown>(expression: string): Promise<T>;
}

async function isolatedWorld(page: Page): Promise<{ cdp: CDPSession; contextId: number }> {
  const cdp = await page.context().newCDPSession(page);
  const { frameTree } = await cdp.send("Page.getFrameTree");
  const { executionContextId } = await cdp.send("Page.createIsolatedWorld", { frameId: frameTree.frame.id, worldName: "kairo-copilot" });
  for (const bundle of fs.readdirSync(OUT).filter((f) => /^kit(-.+)?\.js$/.test(f)).sort()) {
    await cdp.send("Runtime.evaluate", { expression: fs.readFileSync(path.join(OUT, bundle), "utf8"), contextId: executionContextId });
  }
  return { cdp, contextId: executionContextId };
}

export const test = base.extend<{ kit: Kit }>({
  kit: async ({ page }, use) => {
    let alias: { url: URL; fixture: string } | null = null;
    await page.route("**/*", async (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== ORIGIN && url.origin !== alias?.url.origin) return route.abort();
      const name = alias && url.pathname === alias.url.pathname ? alias.fixture : url.pathname.slice(1);
      // Fixtures du banc, fixtures construites, puis vrais formulaires relevés pour l'exécuteur (scraper/tests/fixtures).
      const file = [path.join(ROOT, "tests/fixtures", name), path.join(OUT, name), path.join(ROOT, "../scraper/tests/fixtures", name)].find((f) => fs.existsSync(f));
      if (!file) return route.fulfill({ status: 404, body: "" });
      return route.fulfill({ status: 200, contentType: TYPES[path.extname(file)] ?? "application/octet-stream", body: fs.readFileSync(file) });
    });
    let world: { cdp: CDPSession; contextId: number } | null = null;
    const evaluate = async <T>(expression: string): Promise<T> => {
      if (!world) throw new Error("kit.open() d'abord");
      const res = await world.cdp.send("Runtime.evaluate", { expression, contextId: world.contextId, awaitPromise: true, returnByValue: true });
      if (res.exceptionDetails) throw new Error(res.exceptionDetails.exception?.description ?? res.exceptionDetails.text);
      return res.result.value as T;
    };
    await use({
      open: async (fixture, as) => {
        alias = as ? { url: new URL(as), fixture } : null;
        await page.goto(as ?? `${ORIGIN}/${fixture}`);
        world = await isolatedWorld(page);
      },
      call: (fn, ...args) => evaluate(`__kairo.${fn}(...${JSON.stringify(args)})`),
      evaluate,
    });
  },
});

export { expect };
