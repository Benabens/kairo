import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "tests",
  testMatch: /.*\.spec\.ts$/,
  globalSetup: "./tests/support/build.ts",
  fullyParallel: true,
  reporter: [["list"]],
  timeout: 30_000,
  use: { viewport: { width: 1280, height: 900 }, locale: "en-US" },
  projects: [
    // Modules du script de page, dans un monde isolé d'une page ordinaire (rapide).
    { name: "page", testDir: "tests/page" },
    // La vraie extension chargée dans Chromium, face à un faux Kairo local (un port : en série).
    { name: "e2e", testDir: "tests/e2e", fullyParallel: false, workers: 1 },
    // Banc de formulaires témoins : de vrais formulaires enregistrés, rejoués hors ligne (bench/README.md).
    { name: "bench", testDir: "bench", testMatch: /.*\.spec\.ts$/ },
    // Captures de la fiche du Chrome Web Store (ignorées sans KAIRO_STORE_SHOTS : `npm run store:shots`).
    { name: "store", testDir: "store", fullyParallel: false, workers: 1 },
  ],
});
