/**
 * Listes « maison » des formulaires Greenhouse personnalisés (Jane Street) : réplique relevée
 * le 28/09 (scraper/tests/fixtures/custom_dropdown.html) — options préchargées, Échap et Tab
 * ne referment pas la liste, un clic ailleurs si.
 */
import { expect, test } from "../support/kit";

const COLLEGE = "input[name=college]";

test.beforeEach(async ({ kit }) => {
  await kit.open("custom_dropdown.html");
});

test("la liste « maison » se lit par son champ caché et rend toutes ses options sans s'ouvrir", async ({ kit }) => {
  expect(await kit.call("widget", COLLEGE)).toBe("dropdown_custom");
  expect(await kit.call("read", COLLEGE)).toBe("");
  expect(await kit.call("options", COLLEGE)).toEqual(["Ecole Polytechnique", "Ecole Polytechnique Fédérale de Lausanne", "ETH Zurich"]);
});

test("l'option exacte est retenue, la liste refermée ; jamais une école voisine", async ({ kit, page }) => {
  expect(await kit.call("write", COLLEGE, "EPFL", { variants: ["École Polytechnique Fédérale de Lausanne"] })).toEqual({
    status: "ok", shown: "Ecole Polytechnique Fédérale de Lausanne", changed: true,
  });
  await expect(page.locator(COLLEGE)).toHaveValue("Ecole Polytechnique Fédérale de Lausanne");
  await expect(page.locator(".standard-dropdown.open")).toHaveCount(0);
  expect(await kit.call("write", "input[name=major]", "Underwater Basket Weaving")).toMatchObject({ status: "failed", reason: "no_option" });
  await expect(page.locator(".standard-dropdown.open")).toHaveCount(0);
});

test("le relevé la voit comme une liste, avec ses options", async ({ kit }) => {
  const survey = await kit.call<{ questions: { key: string; widget: string; type: string; options?: string[]; label: string }[] }>("survey", "#application-form");
  const college = survey.questions.find((q) => q.key === "college");
  expect(college).toMatchObject({ widget: "dropdown_custom", type: "multi_value_single_select", options: ["Ecole Polytechnique", "Ecole Polytechnique Fédérale de Lausanne", "ETH Zurich"] });
});
