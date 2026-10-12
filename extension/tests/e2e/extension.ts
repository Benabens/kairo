/**
 * Banc de bout en bout : la VRAIE extension (build `dist-bench/`) chargée dans le Chromium de
 * Playwright (contexte persistant, `--load-extension` — Chrome de marque a retiré ce drapeau,
 * Chromium le garde), face à un faux Kairo local. Le formulaire est servi à une vraie adresse
 * d'ATS : c'est le manifeste qui injecte le script de page, comme chez la personne.
 */
import { test as base, chromium, expect, type BrowserContext, type Page, type Worker } from "@playwright/test";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { ROOT } from "../support/build";

export const FAKE_PORT = 4319;
const DIST = path.join(ROOT, "dist-bench");

export interface Ext {
  context: BrowserContext;
  sw: Worker;
  id: string;
  /** Ouvre le panneau de cet onglet (comme page d'extension : même code, même origine). */
  panel(of: Page): Promise<Page>;
}

export const test = base.extend<{ ext: Ext; extArgs: string[] }, { built: void }>({
  /** Drapeaux de Chromium en plus (banc hors ligne : aucune résolution de noms). */
  extArgs: [[], { option: true }],
  built: [
    async ({}, use) => {
      execFileSync("node", ["build.mjs", "--bench"], { cwd: ROOT, env: { ...process.env, KAIRO_API_BASE: `http://127.0.0.1:${FAKE_PORT}` }, stdio: "pipe" });
      await use();
    },
    { scope: "worker", auto: true },
  ],
  ext: async ({ extArgs }, use) => {
    const profile = fs.mkdtempSync(path.join(os.tmpdir(), "kairo-ext-"));
    const context = await chromium.launchPersistentContext(profile, {
      channel: "chromium",
      headless: true,
      viewport: { width: 1280, height: 900 },
      locale: "en-US",
      args: [`--disable-extensions-except=${DIST}`, `--load-extension=${DIST}`, ...extArgs],
    });
    const sw = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
    // Session déjà ouverte : la connexion par code est éprouvée côté routes, pas ici.
    await sw.evaluate(async () => {
      await chrome.storage.session.set({ access_token: "jeton-banc", expires_at: Math.floor(Date.now() / 1000) + 3600 });
      await chrome.storage.local.set({ refresh_token: "rafraichissement-banc", email: "ada.martin@example.org" });
    });
    const id = new URL(sw.url()).host;
    await use({
      context,
      sw,
      id,
      panel: async (of) => {
        const tabId = await sw.evaluate(async (url) => (await chrome.tabs.query({})).find((t) => t.url === url)?.id ?? null, of.url());
        const panel = await context.newPage();
        await panel.setViewportSize({ width: 360, height: 800 });
        await panel.goto(`chrome-extension://${id}/panel.html?tab=${tabId}`);
        return panel;
      },
    });
    await context.close();
    fs.rmSync(profile, { recursive: true, force: true });
  },
});

export { expect };
