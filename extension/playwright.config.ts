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
  ],
});
