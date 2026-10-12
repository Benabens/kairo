/**
 * Paire de boutons bascule « Oui / Non » (gabarit d'Ashby) — la SEULE forme où le copilote
 * actionne un bouton : deux bascules `aria-pressed` qui ne peuvent rien envoyer. Tout le reste
 * (trois boutons, boutons ordinaires, boutons d'un formulaire) n'est jamais cliqué.
 * Fixture : tests/fixtures/toggle-pair.html.
 */
import { expect, test } from "../support/kit";

const clicks = (page: import("@playwright/test").Page) => page.evaluate(() => (window as any).__clicks as string[]);

test.beforeEach(async ({ kit }) => {
  await kit.open("toggle-pair.html");
});

test("une paire Oui / Non se lit et s'écrit comme un choix unique", async ({ kit, page }) => {
  const control = "#auth input";
  expect(await kit.call("widget", control)).toBe("radio_group");
  expect(await kit.call("options", control)).toEqual(["Yes", "No"]);
  expect(await kit.call("read", control)).toBe("");
  expect(await kit.call("write", control, "No")).toEqual({ status: "ok", shown: "No", changed: true });
  await expect(page.locator("#auth button", { hasText: "No" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#auth button", { hasText: "Yes" })).toHaveAttribute("aria-pressed", "false");
  // Réécrire la même réponse ne touche à rien ; en changer ne clique que l'autre bascule.
  expect(await kit.call("write", control, "No")).toEqual({ status: "ok", shown: "No", changed: false });
  expect(await kit.call("write", control, "Yes")).toEqual({ status: "ok", shown: "Yes", changed: true });
  expect(await clicks(page)).toEqual(["auth:No (synthétique)", "auth:Yes (synthétique)"]);
});

test("une réponse qui n'est aucune des deux bascules n'en enfonce aucune", async ({ kit, page }) => {
  expect(await kit.call("write", "#auth input", "Maybe")).toEqual({ status: "failed", reason: "no_option", options: ["Yes", "No"] });
  expect(await clicks(page)).toEqual([]);
});

test("trois boutons, des boutons ordinaires, des boutons d'un formulaire : jamais cliqués", async ({ kit, page }) => {
  for (const control of ["#three input", "#plain input", "#trapped input"]) {
    // Pas une paire de bascules : la case cachée reste une case, que le copilote n'ouvre pas en liste.
    expect(await kit.call("widget", control), control).toBe("checkbox");
    expect(await kit.call("options", control), control).toBeNull();
  }
  // Même en demandant « Yes » : aucun bouton n'est actionné, rien n'est envoyé.
  for (const control of ["#three input", "#plain input", "#trapped input"]) await kit.call("write", control, "Yes");
  expect(await clicks(page)).toEqual([]);
  expect(await page.evaluate(() => (window as any).__submits)).toBe(0);
});
