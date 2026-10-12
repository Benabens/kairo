/**
 * Pilotes des contrôles natifs, à leur interface : `write(contrôle, valeur)` puis ce que la
 * PAGE montre. Fixture : tests/fixtures/native.html.
 */
import { expect, test } from "../support/kit";

test.beforeEach(async ({ kit }) => {
  await kit.open("native.html");
});

test("une zone de texte reçoit la valeur, avec les événements qu'un formulaire écoute", async ({ kit, page }) => {
  expect(await kit.call("widget", "#first_name")).toBe("text");
  expect(await kit.call("write", "#first_name", "Ada")).toEqual({ status: "ok", shown: "Ada", changed: true });
  await expect(page.locator("#first_name")).toHaveValue("Ada");
  const events = await page.evaluate(() => (window as any).__events.first_name.map((e: any) => e.type));
  expect(events).toEqual(expect.arrayContaining(["input", "change"]));
  // Les écritures du copilote ne sont PAS « de confiance » : c'est ce qui les distingue des frappes de Ben.
  expect(await page.evaluate(() => (window as any).__events.first_name.every((e: any) => e.trusted === false))).toBe(true);
});

test("réécrire la même valeur ne touche à rien", async ({ kit, page }) => {
  await kit.call("write", "#why", "Because.");
  await page.evaluate(() => { (window as any).__events = {}; });
  expect(await kit.call("write", "#why", "Because.")).toEqual({ status: "ok", shown: "Because.", changed: false });
  expect(await page.evaluate(() => Object.keys((window as any).__events))).toEqual([]);
});

test("une liste native prend l'option EXACTE, jamais une option qui contient le texte", async ({ kit, page }) => {
  expect(await kit.call("options", "#state")).toEqual(["Arkansas", "Kansas"]);
  expect(await kit.call("write", "#state", "Kansas")).toMatchObject({ status: "ok", shown: "Kansas" });
  await expect(page.locator("#state")).toHaveValue("KS");
  // « Ecole Polytechnique » est une AUTRE école : rien n'est choisi, la liste est rendue.
  expect(await kit.call("write", "#school", "EPFL — Swiss Federal Institute of Technology Lausanne")).toEqual({
    status: "failed", reason: "no_option",
    options: ["Ecole Polytechnique", "Ecole Polytechnique Fédérale de Lausanne", "ETH Zurich"],
  });
  await expect(page.locator("#school")).toHaveValue("");
  // Avec l'alias du profil : la vraie option.
  expect(await kit.call("write", "#school", "EPFL", { variants: ["École Polytechnique Fédérale de Lausanne"] })).toMatchObject({
    status: "ok", shown: "Ecole Polytechnique Fédérale de Lausanne",
  });
});

test("un groupe de boutons radio se lit et s'écrit par le libellé de l'option", async ({ kit, page }) => {
  expect(await kit.call("widget", "#auth-true")).toBe("radio_group");
  expect(await kit.call("options", "#auth-true")).toEqual(["Yes", "No"]);
  expect(await kit.call("read", "#auth-true")).toBe("");
  expect(await kit.call("write", "#auth-true", "No")).toEqual({ status: "ok", shown: "No", changed: true });
  await expect(page.locator("#auth-false")).toBeChecked();
  // Radio stylé (entrée masquée) : le clic passe par le libellé visible.
  expect(await kit.call("write", "#sponsor-true", "Yes")).toMatchObject({ status: "ok", shown: "Yes" });
  await expect(page.locator("#sponsor-true")).toBeChecked();
  expect(await kit.call("write", "#auth-true", "Maybe")).toMatchObject({ status: "failed", reason: "no_option" });
});

test("une case à cocher se coche et se décoche", async ({ kit, page }) => {
  expect(await kit.call("write", "#newsletter", true)).toEqual({ status: "ok", shown: true, changed: true });
  await expect(page.locator("#newsletter")).toBeChecked();
  expect(await kit.call("write", "#newsletter", false)).toEqual({ status: "ok", shown: false, changed: true });
});

test("jamais d'écriture : mot de passe, paiement, captcha, contrôle caché ou hors page, bouton", async ({ kit, page }) => {
  expect(await kit.call("write", "#password", "hunter2")).toEqual({ status: "skipped", reason: "forbidden" });
  expect(await kit.call("write", "#card", "4242")).toEqual({ status: "skipped", reason: "forbidden" });
  expect(await kit.call("write", "#g-recaptcha-response", "x")).toEqual({ status: "skipped", reason: "forbidden" });
  expect(await kit.call("write", "#submit_app", "x")).toEqual({ status: "skipped", reason: "forbidden" });
  expect(await kit.call("write", "#website_url", "https://example.org")).toEqual({ status: "skipped", reason: "hidden" });
  expect(await kit.call("write", "#ghost", "x")).toEqual({ status: "skipped", reason: "hidden" });
  for (const id of ["password", "card", "g-recaptcha-response", "website_url", "ghost"]) {
    await expect(page.locator(`#${id}`)).toHaveValue("");
  }
  expect(await page.evaluate(() => (window as any).__events.submit_app ?? [])).toEqual([]);
});

test("choix multiple en cases : une question (sa légende), ses options, exactement les cases voulues", async ({ kit, page }) => {
  const group = `[id="question_7[]_1"]`;
  expect(await kit.call("widget", group)).toBe("checkbox_group");
  expect(await kit.call("options", group)).toEqual(["Backend", "Mobile", "Web"]);
  expect(await kit.call("read", group)).toEqual([]);
  expect(await kit.call("write", group, ["Web", "Backend"])).toMatchObject({ status: "ok", changed: true });
  await expect(page.locator(`[id="question_7[]_1"]`)).toBeChecked();
  await expect(page.locator(`[id="question_7[]_2"]`)).not.toBeChecked();
  await expect(page.locator(`[id="question_7[]_3"]`)).toBeChecked();
  // Corriger : seule « Mobile » doit rester.
  expect(await kit.call("write", group, ["Mobile"])).toMatchObject({ status: "ok", shown: ["Mobile"] });
  await expect(page.locator(`[id="question_7[]_1"]`)).not.toBeChecked();
  // Une option qui n'existe pas : rien n'est coché en plus, la liste est rendue.
  expect(await kit.call("write", group, ["Data"])).toEqual({ status: "failed", reason: "no_option", options: ["Backend", "Mobile", "Web"] });
  expect(await kit.call("read", group)).toEqual(["Mobile"]);
});

test("le relevé voit un choix multiple en cases comme UNE question, même à une seule option", async ({ kit }) => {
  const survey = await kit.call<{ questions: { key: string; label: string; widget: string; type: string; required: boolean; options?: string[] }[] }>("survey", "#application-form");
  const teams = survey.questions.find((q) => q.key === "question_7[]");
  expect(teams).toMatchObject({ label: "Which teams interest you?", widget: "checkbox_group", type: "multi_value_multi_select", required: true, options: ["Backend", "Mobile", "Web"] });
  const ack = survey.questions.find((q) => q.key === "question_8[]");
  expect(ack).toMatchObject({ label: "Please review and acknowledge our Candidate Privacy Policy", widget: "checkbox_group", options: ["I acknowledge"] });
  // La case isolée reste une case.
  expect(survey.questions.find((q) => q.key === "newsletter")).toMatchObject({ widget: "checkbox", type: "checkbox" });
});
