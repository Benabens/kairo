/**
 * Formulaire Greenhouse PERSONNALISÉ, hébergé par l'employeur (Jane Street, `janestreet.com`) :
 * le témoin rejoué hors ligne à sa vraie adresse, avec le vrai JavaScript de la page (jQuery,
 * listes « maison », Chosen), et les modules du script de page chargés dans un monde isolé —
 * comme le ferait l'extension. Chaque contrôle de ce gabarit est éprouvé ici, à son interface
 * (`__kairo.*`, voir `src/page/kit.ts`) ; ce qu'on relit, c'est la page, par Playwright.
 *
 * Les attendus viennent du formulaire enregistré (`fixtures/greenhouse/janestreet-swe-london`),
 * pas d'un recalcul. Jamais la touche Entrée, jamais un clic sur un bouton du formulaire.
 */
import type { PanelField, Survey } from "@kairo/lib/copilot";
import { expect, test as base, type Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { OFFLINE_ARGS, answerLiveCalls, finalButton, replay, spyFinalButton } from "./replay";

const WITNESS = "janestreet-swe-london";
const URL_ = "https://www.janestreet.com/join-jane-street/apply/8589868002/?gh_jid=8589868002";
const OUT = path.join(process.cwd(), "dist-test");

interface Kit {
  call<T = unknown>(fn: string, ...args: unknown[]): Promise<T>;
}

const test = base.extend<{ kit: Kit; early: boolean }>({
  /** Charger les modules AVANT que la page ait fini de s'installer (son script principal tarde de 1,5 s). */
  early: [false, { option: true }],
  kit: async ({ page, early }, use) => {
    await spyFinalButton(page.context());
    await answerLiveCalls(page.context());
    const live = await replay(page.context(), WITNESS);
    if (early) {
      await page.context().route(/\/assets\/main-[0-9a-f]+\.js$/, async (route) => {
        await new Promise((r) => setTimeout(r, 1500));
        await route.fallback();
      });
      await page.goto(live.url, { waitUntil: "commit" });
      await page.waitForSelector("#application-form #first_name", { state: "attached" });
    } else {
      await page.goto(live.url);
      // La page a fini de s'installer : son propre script a rendu le bouton final utilisable.
      await page.waitForFunction(() => document.querySelector<HTMLButtonElement>("#application-form button[type=submit]")?.disabled === false);
    }
    const cdp = await page.context().newCDPSession(page);
    const { frameTree } = await cdp.send("Page.getFrameTree");
    const { executionContextId } = await cdp.send("Page.createIsolatedWorld", { frameId: frameTree.frame.id, worldName: "kairo" });
    for (const bundle of ["kit.js", "kit-agent.js"]) {
      await cdp.send("Runtime.evaluate", { expression: fs.readFileSync(path.join(OUT, bundle), "utf8"), contextId: executionContextId });
    }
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

const byKey = (s: Survey) => Object.fromEntries(s.questions.map((q) => [q.key, q]));
const value = (page: Page, name: string) => page.locator(`[name="${name}"]`).first().inputValue();

test("la page de l'employeur est reconnue : son annonce, son adresse, et un seul bouton — le final", async ({ kit, page }) => {
  expect(page.url()).toBe(URL_);
  expect(await kit.call("adapter.match")).toEqual({ jobRef: "janestreet/8589868002", formUrl: URL_, stage: "form" });
  expect(await kit.call("adapter.advance")).toEqual({ moved: false, reason: "final" });
});

const BLOCK = ["college", "university_email", "no-university-email", "education_level", "major", "secondary_major", "high_school_grad_year", "ft_employment_start_month", "ft_employment_start_year"];

test("relevé : une question par contrôle affiché — ni l'indicatif, ni les cases cachées, ni le bloc « étudiant » replié", async ({ kit }) => {
  const survey = await kit.call<Survey>("adapter.survey");
  const q = byKey(survey);
  expect(survey.questions.filter((x) => x.visible).map((x) => x.key)).toEqual([
    "first_name", "preferred_name", "last_name", "email", "email_confirmation", "phone_number", "pronouns", "linkedin_profile",
    "current_position", "source", "recruiting_timelines", "visitor_visa", "interviewed", "student", "comments", "resume",
  ]);
  // L'indicatif fait partie du téléphone ; `position`, `city`, `category` sont des cases cachées pré-cochées.
  for (const key of ["phone_country_code", "phone", "position", "city", "category", "job_id", "g-recaptcha-response"]) expect(q[key], key).toBeUndefined();
  expect(q.phone_number).toMatchObject({ label: "Phone", widget: "phone_intl", type: "input_text", required: true, prefilled: false });
  expect(q.source).toMatchObject({ label: "How did you hear about us?", widget: "dropdown_custom", type: "multi_value_single_select", required: true, optionsState: "complete" });
  expect(q.source.options).toEqual(expect.arrayContaining(["University job board", "LinkedIn", "Word of mouth", "Other..."]));
  expect(q.student).toMatchObject({ label: "Are you currently a student?", widget: "radio_group", options: ["Yes", "No"], required: true });
  // Pronoms : de fausses cases (des `div`) et leur champ — aucun pilote, c'est à la personne.
  expect(q.pronouns).toMatchObject({ label: "Pronouns (Select one or more.)", widget: "unknown", required: false });
  // Le bloc replié (hauteur nulle, transparent) reste dans le DOM : relevé, mais pas affiché.
  for (const key of BLOCK) expect(q[key]?.visible, key).toBe(false);
  // Aucune valeur : le pays que la page a choisi d'office ne voyage pas.
  expect(JSON.stringify(survey)).not.toMatch(/United States|Martinique/);
});

test("« Are you currently a student? » = Yes (radio masqué : le libellé se clique) révèle le bloc et ses listes", async ({ kit, page }) => {
  expect(await kit.call("write", "#student-true", "Yes")).toEqual({ status: "ok", shown: "Yes", changed: true });
  await expect(page.locator("#student-true")).toBeChecked();
  await expect.poll(async () => byKey(await kit.call<Survey>("adapter.survey")).college.visible).toBe(true);
  const q = byKey(await kit.call<Survey>("adapter.survey"));
  // « I don't have a school email » révèle une zone de texte : elle reste désactivée, donc non affichée.
  for (const key of BLOCK) expect(q[key].visible, key).toBe(true);
  expect(q.university_email_reason.visible).toBe(false);
  // 2 958 écoles : la liste ne voyage pas dans le relevé, le pilote la lit sur place.
  expect(q.college).toMatchObject({ label: "Select your college/university/school", widget: "dropdown_custom", required: true, optionsState: "truncated" });
  expect(q.college.options).toBeUndefined();
  expect(q.major).toMatchObject({ widget: "dropdown_custom", required: true });
  expect(q.secondary_major).toMatchObject({ widget: "dropdown_custom", required: false });
  // Listes natives habillées par « Chosen » : le <select> est masqué, son cadre affiché.
  expect(q.education_level).toMatchObject({
    label: "What degree are you currently pursuing?", widget: "chosen", type: "multi_value_single_select", required: true,
    options: ["High School", "Undergraduate", "Master's", "PhD", "JD", "MD", "Other"],
  });
  expect(q.ft_employment_start_month).toMatchObject({
    label: "Approximately when do you expect to begin full time employment? — Month", widget: "chosen", required: true,
    group: "Approximately when do you expect to begin full time employment?",
  });
  expect(q.ft_employment_start_year).toMatchObject({ widget: "chosen", required: true });
  // Une case rangée sous le libellé d'un AUTRE champ (« Your primary … email * ») n'en hérite pas
  // l'astérisque : « I don't have a school email » n'est ni requise, ni un consentement.
  expect(q["no-university-email"]).toMatchObject({ label: "I don't have a school email", widget: "checkbox", type: "checkbox", required: false });
  expect(q.university_email).toMatchObject({ label: "Your primary college/university/school email", required: true });
});

test("liste « maison » : l'option exacte, même rangée dans une catégorie repliée ; aucune option voisine", async ({ kit, page }) => {
  expect(await kit.call("write", "input[name=source]", "LinkedIn")).toEqual({ status: "ok", shown: "LinkedIn", changed: true });
  expect(await value(page, "source")).toBe("LinkedIn");
  await expect(page.locator(".application-source .preview-box .text")).toHaveText("LinkedIn");
  await expect(page.locator(".standard-dropdown.open")).toHaveCount(0);
  // Déjà la bonne valeur : rien n'est touché.
  expect(await kit.call("write", "input[name=source]", "LinkedIn")).toMatchObject({ status: "ok", changed: false });
  // « LinkedIn Learning » n'est pas dans la liste : rien n'est choisi à sa place.
  expect(await kit.call("write", "input[name=source]", "LinkedIn Learning")).toMatchObject({ status: "failed", reason: "no_option" });
  expect(await value(page, "source")).toBe("LinkedIn");
  await expect(page.locator(".standard-dropdown.open")).toHaveCount(0);
});

test("liste « maison » de 2 958 écoles : l'alias du profil désigne L'école, pas une voisine", async ({ kit, page }) => {
  await kit.call("write", "#student-true", "Yes");
  await expect.poll(() => kit.call("adapter.survey").then((s) => byKey(s as Survey).college.visible)).toBe(true);
  expect(await kit.call("write", "input[name=college]", "EPFL", { variants: ["Ecole Polytechnique Fédérale de Lausanne"] })).toEqual({
    status: "ok", shown: "Ecole Polytechnique Fédérale de Lausanne", changed: true,
  });
  expect(await value(page, "college")).toBe("Ecole Polytechnique Fédérale de Lausanne");
  await expect(page.locator(".college .preview-box .text")).toHaveText("Ecole Polytechnique Fédérale de Lausanne");
  expect(await kit.call("write", "input[name=major]", "Computer Science")).toMatchObject({ status: "ok", shown: "Computer Science" });
  expect(await kit.call("write", "input[name=high_school_grad_year]", "2024")).toMatchObject({ status: "ok", shown: "2024" });
  await expect(page.locator(".standard-dropdown.open")).toHaveCount(0);
});

test("téléphone : le pays de l'indicatif dans la liste « maison », le numéro national dans le champ — la page en fait SON numéro", async ({ kit, page }) => {
  // La page règle l'indicatif d'office sur le pays du navigateur : ce n'est pas un numéro.
  expect(await value(page, "phone_country_code")).toBe("United States (+1)");
  expect(await kit.call("read", "#phone-number")).toBe("");
  expect(await kit.call("write", "#phone-number", "+33 7 69 95 30 33")).toEqual({ status: "ok", shown: "+33 7 69 95 30 33", changed: true });
  expect(await value(page, "phone_country_code")).toBe("France (+33)");
  expect(await value(page, "phone_number")).toBe("7 69 95 30 33");
  // Ce que la page enverrait : son champ caché `phone`, qu'elle compose elle-même.
  expect(await page.locator("input#phone").inputValue()).toBe("+33 7 69 95 30 33");
  await expect(page.locator(".phone-country-code .preview-box .text")).toHaveText("+33");
  await expect(page.locator(".standard-dropdown.open")).toHaveCount(0);
  expect(await kit.call("write", "#phone-number", "+33 7 69 95 30 33")).toMatchObject({ status: "ok", changed: false });
  // Autre numéro, même pays : l'indicatif déjà choisi est rechoisi sans dégât.
  expect(await kit.call("write", "#phone-number", "+33 6 12 34 56 78")).toMatchObject({ status: "ok", changed: true });
  expect(await value(page, "phone_country_code")).toBe("France (+33)");
  expect(await page.locator("input#phone").inputValue()).toBe("+33 6 12 34 56 78");
});

test("téléphone : un indicatif partagé par plusieurs pays (+44, +1) n'est jamais deviné", async ({ kit, page }) => {
  for (const number of ["+44 20 7946 0000", "+1 415 555 0100"]) {
    expect(await kit.call("write", "#phone-number", number)).toEqual({ status: "failed", reason: "ambiguous" });
  }
  expect(await value(page, "phone_country_code")).toBe("United States (+1)");
  expect(await value(page, "phone_number")).toBe("");
  expect(await page.locator("input#phone").inputValue()).toBe("");
  // Un seul pays pour +41 : choisi.
  expect(await kit.call("write", "#phone-number", "+41 21 555 01 02")).toMatchObject({ status: "ok" });
  expect(await value(page, "phone_country_code")).toBe("Switzerland (+41)");
  expect(await page.locator("input#phone").inputValue()).toBe("+41 21 555 01 02");
});

test("liste native habillée par « Chosen » : le cadre ET le <select> portent le choix, la page le valide", async ({ kit, page }) => {
  await kit.call("write", "#student-true", "Yes");
  await expect.poll(() => kit.call("adapter.survey").then((s) => byKey(s as Survey).education_level.visible)).toBe(true);
  expect(await kit.call("read", "#education_level")).toBe("");
  expect(await kit.call("write", "#education_level", "Bachelor's", { variants: ["Undergraduate"] })).toEqual({ status: "ok", shown: "Undergraduate", changed: true });
  await expect(page.locator("#education_level")).toHaveValue("Undergraduate");
  await expect(page.locator("#education_level_chosen .chosen-single span")).toHaveText("Undergraduate");
  expect(await kit.call("write", "#ft_employment_start_month", "July")).toMatchObject({ status: "ok", shown: "July" });
  expect(await kit.call("write", "#ft_employment_start_year", "2027")).toMatchObject({ status: "ok", shown: "2027" });
  await expect(page.locator("#ft_employment_start_year")).toHaveValue("2027");
  // Une valeur hors de la liste : rien n'est choisi, la liste est refermée.
  expect(await kit.call("write", "#ft_employment_start_year", "2035")).toMatchObject({ status: "failed", reason: "no_option" });
  await expect(page.locator("#ft_employment_start_year")).toHaveValue("2027");
  await expect(page.locator(".chosen-with-drop")).toHaveCount(0);
  await expect(page.locator("label.error:visible")).toHaveCount(0);
});

test("ce que le copilote n'écrit pas : pronoms (fausses cases), contrôle replié, bouton final", async ({ kit, page }) => {
  const res = await kit.call<{ key: string; status: string; reason?: string }[]>("adapter.write", [
    { key: "pronouns", value: "she/her/hers" },
    { key: "college", value: "ETH Zurich" }, // le bloc « étudiant » est replié
    { key: "recruiting_timelines", value: "No" },
  ]);
  expect(res).toEqual([
    { key: "pronouns", status: "skipped", reason: "no_driver" },
    { key: "college", status: "skipped", reason: "hidden" },
    { key: "recruiting_timelines", status: "ok", shown: "No", changed: true },
  ]);
  expect(await value(page, "pronouns")).toBe("");
  await expect(page.locator(".pronouns-option.checked")).toHaveCount(0);
  expect(await value(page, "college")).toBe("");
  await expect(page.locator("#recruiting_timelines-false")).toBeChecked();
  // Cases cachées pré-cochées et bandeau de cookies : tels que la page les a servis.
  for (const name of ["position", "city", "category"]) await expect(page.locator(`input[type=checkbox][name=${name}]`)).toBeChecked();
  await expect(page.locator("#cookie-consent-banner")).toBeVisible();
});

/** Un champ du dossier tel que l'agent le reçoit (voir tests/page/agent.spec.ts). */
function field(key: string, value: PanelField["value"], over: Partial<PanelField> = {}): PanelField {
  return {
    key, surveyKey: key, label: key, type: "input_text", kind: "known", cls: "plain", widget: "text", required: true, step: 0,
    state: "sure", value, options: [], source: "profile:identity.first_name", sourceLabel: "profil", note: null,
    reviewedAt: null, write: null, writeReason: null, editable: true, local: false, ...over,
  };
}
const list = { type: "multi_value_single_select", kind: "choice" } as const;
interface Call { method: string; path: string; body?: any }
const calls = (kit: Kit) => kit.call<Call[]>("agent.calls");

test("l'agent : l'e-mail et sa confirmation sont écrits ensemble, le téléphone en une fois", async ({ kit, page }) => {
  await kit.call("agent.start", {
    fields: [
      field("first_name", "Ada"),
      field("email", "ada.martin@example.org", { mirrors: ["email_confirmation"] }),
      field("phone", "+41 21 555 01 02", { surveyKey: "phone_number", widget: "phone_intl" }),
    ],
  });
  expect(await value(page, "email")).toBe("ada.martin@example.org");
  expect(await value(page, "email_confirmation")).toBe("ada.martin@example.org");
  expect(await page.locator("input#phone").inputValue()).toBe("+41 21 555 01 02");
  const log = await calls(kit);
  expect(log.at(-1)!.body.writes).toEqual({ first_name: { write: "ok" }, email: { write: "ok" }, phone: { write: "ok" } });
  // Ses propres écritures — confirmation comprise — ne sont pas des corrections ; rien d'écrit ne part dans le relevé.
  expect(log.filter((c) => c.method === "PUT")).toEqual([]);
  expect(JSON.stringify(log.filter((c) => c.path === "/survey"))).not.toMatch(/Ada|example\.org|555 01/);
  expect(await kit.call("agent.marks")).toEqual({ first_name: "sure", email: "sure", phone: "sure" });
});

test("l'agent : « student = Yes » révèle le bloc (un changement de classe, aucun nœud ajouté) — il est relevé, puis rempli", async ({ kit, page }) => {
  await kit.call("agent.start", {
    // Rien d'autre que cette réponse : c'est ELLE qui doit faire voir le bloc à l'agent.
    fields: [field("question_student", "Yes", { surveyKey: "student", widget: "radio_group", ...list })],
    // Ce que le cerveau répond au SECOND relevé, celui qui voit le bloc révélé.
    later: [
      field("question_college", "EPFL", { surveyKey: "college", widget: "dropdown_custom", ...list, hints: { variants: ["Ecole Polytechnique Fédérale de Lausanne"] } }),
      field("question_level", "Undergraduate", { surveyKey: "education_level", widget: "chosen", ...list }),
    ],
  });
  await expect(page.locator("#student-true")).toBeChecked();
  await expect.poll(() => value(page, "college")).toBe("Ecole Polytechnique Fédérale de Lausanne");
  await expect(page.locator("#education_level")).toHaveValue("Undergraduate");
  await expect.poll(async () => (await calls(kit)).filter((c) => c.method === "PATCH" && c.body.writes).length).toBe(2);
  const log = await calls(kit);
  const surveys = log.filter((c) => c.path === "/survey").map((c) => c.body.survey as Survey);
  expect(surveys).toHaveLength(2);
  expect(byKey(surveys[0]).college).toMatchObject({ visible: false, dependsOn: null });
  // Révélée par la réponse à « student » : la clé de cette question, jamais sa réponse.
  expect(byKey(surveys[1]).college).toMatchObject({ visible: true, dependsOn: { key: "student" } });
  expect(byKey(surveys[1]).first_name.dependsOn).toBeNull();
  expect(log.filter((c) => c.method === "PATCH" && c.body.writes).map((c) => c.body.writes)).toEqual([
    { question_student: { write: "ok" } },
    { question_college: { write: "ok", chosen: "Ecole Polytechnique Fédérale de Lausanne" }, question_level: { write: "ok" } },
  ]);
  expect(log.filter((c) => c.method === "PUT")).toEqual([]);
});

test("l'agent : un bloc révélé PENDANT le premier remplissage, réseau lent — il n'est pas oublié", async ({ kit, page }) => {
  // 400 ms par appel à Kairo : le changement du formulaire est vu avant que le premier remplissage
  // soit rendu (les changements sont ignorés jusque-là) — il doit être repris ensuite.
  await kit.call("agent.start", {
    latencyMs: 400,
    fields: [field("question_student", "Yes", { surveyKey: "student", widget: "radio_group", ...list }), field("first_name", "Ada")],
    later: [field("question_major", "Computer Science", { surveyKey: "major", widget: "dropdown_custom", ...list })],
  });
  await expect.poll(() => value(page, "major"), { timeout: 10_000 }).toBe("Computer Science");
  expect((await calls(kit)).filter((c) => c.path === "/survey")).toHaveLength(2);
});

test("l'agent : une confirmation qui ne prend pas, et le champ est « écriture ratée »", async ({ kit, page }) => {
  await kit.call("agent.start", { fields: [field("email", "ada.martin@example.org", { mirrors: ["email_confirmation", "email_troisieme_fois"] })] });
  expect(await value(page, "email")).toBe("ada.martin@example.org");
  expect((await calls(kit)).at(-1)!.body.writes).toEqual({ email: { write: "failed", reason: "not_found" } });
  expect(await kit.call("agent.marks")).toEqual({ email: "failed" });
});

test.describe("page encore en train de s'installer (clic sur l'icône pendant le chargement)", () => {
  test.use({ early: true });

  test("l'adaptateur attend que la page écoute : listes « maison » ouvrables, Chosen posé, indicatif d'office en place", async ({ kit, page }) => {
    // Le formulaire est là, pas encore habillé : ni Chosen, ni indicatif, bouton final éteint.
    expect(await page.locator("#education_level_chosen").count()).toBe(0);
    expect(await value(page, "phone_country_code")).toBe("");
    // Relevé pris à l'instant où l'adaptateur se dit prêt — sans attendre davantage.
    const survey = await kit.call<Survey | null>("adapter.surveyWhenReady");
    expect(survey).not.toBeNull();
    expect(byKey(survey!).education_level.widget).toBe("chosen");
    expect(await page.locator("#education_level_chosen").count()).toBe(1);
    expect(await value(page, "phone_country_code")).toBe("United States (+1)");
    // La sonde n'a rien laissé : aucune liste ouverte, rien de choisi, le focus rendu à la page.
    await expect(page.locator(".standard-dropdown.open")).toHaveCount(0);
    expect(await value(page, "source")).toBe("");
    expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
    // Ce qui est écrit ensuite tient : la page ne remet pas son indicatif d'office par-dessus.
    expect(await kit.call("write", "#phone-number", "+33 7 69 95 30 33")).toMatchObject({ status: "ok" });
    await page.waitForTimeout(600);
    expect(await page.locator("input#phone").inputValue()).toBe("+33 7 69 95 30 33");
  });
});
