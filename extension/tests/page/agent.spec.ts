/**
 * L'agent de page, à son interface : une page (le formulaire React de la fixture, servi sous
 * une adresse Greenhouse), une fausse API de Kairo à la couture du transport, et « Ben » joué
 * par Playwright (gestes de confiance). Ce qu'on relit : ce que REACT sait du formulaire, les
 * appels faits à l'API, les marques demandées, et les événements reçus par le bouton final.
 */
import type { PanelField } from "@kairo/lib/copilot";
import type { Page } from "@playwright/test";
import { expect, test, type Kit } from "../support/kit";

const FORM = "https://boards.greenhouse.io/embed/job_app?for=acme&token=4012345";

function field(key: string, value: PanelField["value"], over: Partial<PanelField> = {}): PanelField {
  return {
    key, surveyKey: key, label: key, type: "input_text", kind: "known", cls: "plain", widget: "text", required: true, step: 0,
    state: "sure", value, options: [], source: "profile:identity.first_name", sourceLabel: "profil", note: null,
    reviewedAt: null, write: null, writeReason: null, editable: true, local: false, ...over,
  };
}

const FIELDS = (): PanelField[] => [
  field("first_name", "Ada"),
  field("phone", "+33 7 69 95 30 33", { widget: "phone_intl" }),
  field("question_state", "Kansas", { type: "multi_value_single_select", kind: "choice", widget: "react_select" }),
  field("question_1", "Because I build things.", { type: "textarea", kind: "free_text", cls: "free_text", widget: "textarea", state: "check", source: "llm" }),
  field("resume", "ada-martin-cv.pdf", { type: "input_file", kind: "file", widget: "file", editable: false }),
  // Une case de consentement : « à toi », même si le dossier dit `true`.
  field("gdpr_demographic_data_consent_given", true, { type: "checkbox", kind: "attestation", cls: "attestation", widget: "checkbox", state: "you", editable: false }),
  // Rien dans le profil : à Ben.
  field("school--0", "", { type: "multi_value_single_select", kind: "unknown", widget: "combobox_remote", state: "you" }),
];

const react = (page: Page) => page.evaluate(() => (window as any).__state);
const finalEvents = (page: Page) => page.evaluate(() => (window as any).__final as { type: string; trusted: boolean }[]);
const calls = (kit: Kit) => kit.call<{ method: string; path: string; body?: any }[]>("agent.calls");
const puts = async (kit: Kit) => (await calls(kit)).filter((c) => c.method === "PUT");

async function begin(kit: Kit, options: Record<string, unknown> = {}): Promise<void> {
  await kit.open("react-form.html", FORM);
  await kit.call("agent.start", { fields: FIELDS(), cv: { name: "ada-martin-cv.pdf", text: "%PDF-1.4" }, ...options });
}

test("il relève, attend le cerveau, écrit les champs sûrs et à vérifier, et laisse le reste à Ben", async ({ kit, page }) => {
  await begin(kit, { thinking: 2 });
  const s = await react(page);
  expect(s).toMatchObject({ first_name: "Ada", phone: "7 69 95 30 33", question_1: "Because I build things.", resume: { name: "ada-martin-cv.pdf" } });
  expect(s.country.label).toBe("France +33");
  expect(s.question_state.label).toBe("Kansas");
  // Jamais cochée par le copilote ; un champ sans réponse n'est pas touché.
  expect(s.consent).toBeFalsy();
  expect(s["school--0"]).toBeUndefined();

  const log = await calls(kit);
  const survey = log.find((c) => c.method === "POST" && c.path === "/survey")!;
  expect(survey.body.survey.questions.map((q: { key: string }) => q.key)).toContain("question_state");
  expect(JSON.stringify(survey.body)).not.toMatch(/Ada|Kansas|769/);
  // Un seul relevé au démarrage. (Le cas « la sonde d'hydratation en déclenche un second » ne se
  // rejoue que sur un vrai formulaire, où elle dure : il est tenu par tests/e2e/witnesses.spec.ts.)
  expect(log.filter((c) => c.path === "/survey")).toHaveLength(1);
  expect(log.filter((c) => c.method === "PATCH").map((c) => c.body.state).filter(Boolean)).toEqual(["reading", "filling", "review"]);
  expect(log.at(-1)!.body.writes).toEqual({
    first_name: { write: "ok" }, phone: { write: "ok" }, question_state: { write: "ok" }, question_1: { write: "ok" }, resume: { write: "ok" },
  });
  // Marques : l'incertain porte « à vérifier », les sûrs un liseré, rien sur ce qui n'est pas écrit.
  expect(await kit.call("agent.marks")).toEqual({ first_name: "sure", phone: "sure", question_state: "sure", question_1: "check", resume: "sure" });
  // Ses propres écritures ne sont pas des corrections.
  expect(await puts(kit)).toEqual([]);
  // Règle n° 1 : rien n'a atteint le bouton final.
  expect(await finalEvents(page)).toEqual([]);
});

test("un champ incertain dont la marque ne peut pas être posée n'est PAS écrit", async ({ kit, page }) => {
  await begin(kit, { unmarkable: ["question_1"] });
  expect((await react(page)).question_1).toBeUndefined();
  expect((await calls(kit)).at(-1)!.body.writes.question_1).toEqual({ write: "skipped", reason: "no_mark" });
  expect(await kit.call("agent.marks")).not.toHaveProperty("question_1");
  // Les champs sûrs, eux, sont écrits.
  expect((await react(page)).first_name).toBe("Ada");
});

test("ce que Ben corrige dans la page part dans le dossier, et le champ est relu", async ({ kit, page }) => {
  await begin(kit);
  await page.locator("#question_1").fill("Because I ship.");
  await expect.poll(() => puts(kit)).toEqual([{ method: "PUT", path: "/fields/question_1", body: { value: "Because I ship.", where: "page" } }]);
  expect((await kit.call<Record<string, string>>("agent.marks")).question_1).toBe("reviewed");
  // Une liste : son choix, fait par de vrais clics.
  await page.locator("#question_state").click();
  await page.getByRole("option", { name: "California" }).click();
  await expect.poll(async () => (await puts(kit)).at(-1)).toEqual({ method: "PUT", path: "/fields/question_state", body: { value: "California", where: "page" } });
});

test("ce qui ne quitte jamais la page : la case de consentement que Ben coche", async ({ kit, page }) => {
  await begin(kit);
  await page.locator("#gdpr_demographic_data_consent_given").check();
  await page.locator("#first_name").press("End");
  await page.waitForTimeout(600);
  expect(await puts(kit)).toEqual([]);
  expect((await react(page)).consent).toBe(true);
});

// --- Cases de consentement : cochées par la règle écrite de la personne (spec § 7.5, 083) ---
const CONSENT = "gdpr_demographic_data_consent_given";
/** La case telle que le serveur la rend quand SA règle l'a cochée. */
const ruled = (): PanelField[] =>
  FIELDS().map((f) => (f.key === CONSENT ? { ...f, value: true, state: "sure", source: "rule:data_processing", sourceLabel: "cochée · ta règle « traitement de mes données »", uncheck: true } : f));

test("sa règle a coché la case : le copilote la coche, la relit et la marque — sans toucher au bouton final", async ({ kit, page }) => {
  await begin(kit, { fields: ruled() });
  expect((await react(page)).consent).toBe(true);
  const writes = Object.assign({}, ...(await calls(kit)).filter((c) => c.method === "PATCH").map((c) => c.body.writes ?? {}));
  expect(writes[CONSENT]).toEqual({ write: "ok" });
  expect((await kit.call<Record<string, string>>("agent.marks"))[CONSENT]).toBe("sure");
  // Ses propres écritures ne sont pas des corrections ; rien n'a atteint le bouton final.
  expect(await puts(kit)).toEqual([]);
  expect(await finalEvents(page)).toEqual([]);
});

test("elle la décoche dans le panneau : la page suit, et rien ne la recoche", async ({ kit, page }) => {
  await begin(kit, { fields: ruled() });
  expect((await react(page)).consent).toBe(true);
  await kit.call("agent.panelUnticks", CONSENT);
  await expect.poll(async () => (await react(page)).consent).toBe(false);
  // La page remonte son formulaire : ce qui était écrit revient, pas la case qu'elle a refusée.
  await page.evaluate(() => (window as any).__remount());
  await expect.poll(async () => (await react(page)).first_name, { timeout: 8000 }).toBe("Ada");
  await page.waitForTimeout(600);
  expect((await react(page)).consent).toBeFalsy();
});

test("elle la décoche dans la page : le dossier l'apprend, et rien ne la recoche", async ({ kit, page }) => {
  await begin(kit, { fields: ruled() });
  await page.locator(`#${CONSENT}`).uncheck();
  await expect.poll(async () => (await puts(kit)).map((c) => [c.path, c.body])).toEqual([[`/fields/${CONSENT}`, { value: false, where: "page" }]]);
  await page.evaluate(() => (window as any).__remount());
  await expect.poll(async () => (await react(page)).first_name, { timeout: 8000 }).toBe("Ada");
  await page.waitForTimeout(600);
  expect((await react(page)).consent).toBeFalsy();
  // Si elle la recoche elle-même ensuite, c'est son geste : il ne quitte pas la page.
  await page.locator(`#${CONSENT}`).check();
  await page.waitForTimeout(600);
  expect((await puts(kit)).length).toBe(1);
  expect((await react(page)).consent).toBe(true);
});

test("une case que sa règle laisse décochée n'est pas touchée — même si le site l'a cochée d'office", async ({ kit, page }) => {
  await kit.open("react-form.html", FORM);
  await page.locator(`#${CONSENT}`).check(); // le site (ici : avant que le copilote n'arrive)
  const left = FIELDS().map((f) => (f.key === CONSENT ? { ...f, value: false, state: "sure" as const, source: "rule:data_processing" } : f));
  await kit.call("agent.start", { fields: left, cv: { name: "ada-martin-cv.pdf", text: "%PDF-1.4" } });
  expect((await react(page)).consent).toBe(true);
  expect(await puts(kit)).toEqual([]);
});

test("ce que Ben tape pendant que le cerveau réfléchit n'est jamais écrasé", async ({ kit, page }) => {
  await kit.open("react-form.html", FORM);
  const started = kit.call("agent.start", { fields: FIELDS(), thinking: 8, cv: null });
  await page.locator("#first_name").fill("Grace");
  await started;
  expect((await react(page)).first_name).toBe("Grace");
  const log = await calls(kit);
  expect(log.filter((c) => c.method === "PATCH").at(-1)!.body.writes.first_name).toEqual({ write: "skipped", reason: "occupied" });
  // Sa valeur rejoint le dossier ; le CV absent de l'appareil est dit tel quel.
  await expect.poll(() => puts(kit)).toEqual([{ method: "PUT", path: "/fields/first_name", body: { value: "Grace", where: "page" } }]);
  expect(log.filter((c) => c.method === "PATCH").at(-1)!.body.writes.resume).toEqual({ write: "failed", reason: "no_file" });
});

test("une correction faite dans le panneau est écrite dans la page et relue", async ({ kit, page }) => {
  await begin(kit);
  await kit.call("agent.panelCorrects", "question_state", "California");
  await expect.poll(async () => (await react(page)).question_state.label).toBe("California");
  await expect.poll(async () => (await kit.call<Record<string, string>>("agent.marks")).question_state).toBe("reviewed");
  // « ok » sur l'incertain : sa marque passe à « relu », rien n'est réécrit.
  await kit.call("agent.panelReviews", "question_1");
  await expect.poll(async () => (await kit.call<Record<string, string>>("agent.marks")).question_1).toBe("reviewed");
  expect(await puts(kit)).toEqual([]);
});

test("question conditionnelle : le relevé suivant la signale par la clé de la question qui l'a fait apparaître", async ({ kit, page }) => {
  await kit.open("react-form.html", FORM);
  const auth = field("question_auth", "No", { type: "multi_value_single_select", kind: "sensitive", cls: "work_auth", widget: "react_select" });
  const details = field("question_details", "I will need a work permit.", { type: "textarea", kind: "free_text", cls: "free_text", widget: "textarea", state: "check" });
  await kit.call("agent.start", { fields: [auth], later: [details], cv: null });
  await expect.poll(async () => (await calls(kit)).filter((c) => c.path === "/survey").length).toBe(2);
  const second = (await calls(kit)).filter((c) => c.path === "/survey")[1].body.survey.questions.find((q: { key: string }) => q.key === "question_details");
  expect(second.dependsOn).toEqual({ key: "question_auth" });
  expect(JSON.stringify(second)).not.toContain("No");
  await expect.poll(async () => (await react(page)).question_details).toBe("I will need a work permit.");
});

test("le clic de Ben sur le bouton final : dernière lecture, « unconfirmed », puis la confirmation marque l'envoi", async ({ kit, page }) => {
  await begin(kit);
  await page.locator("#question_1").fill("Because I ship.");
  await page.locator("#gdpr_demographic_data_consent_given").check();
  await page.getByRole("button", { name: "Submit application" }).click();
  await expect.poll(() => kit.call("agent.state")).toBe("submitted");
  const log = await calls(kit);
  const order = log.map((c) => (c.method === "PATCH" ? `PATCH:${c.body.state ?? ""}` : `${c.method}:${c.path}`));
  // Sa dernière frappe est dans le dossier AVANT que l'état ne passe à « unconfirmed ».
  expect(order.indexOf("PUT:/fields/question_1")).toBeGreaterThan(-1);
  expect(order.indexOf("PUT:/fields/question_1")).toBeLessThan(order.indexOf("PATCH:unconfirmed"));
  expect(order.indexOf("PATCH:unconfirmed")).toBeLessThan(order.indexOf("POST:/submitted"));
  const sent = log.find((c) => c.path === "/submitted")!.body;
  expect(sent.confirmation.text).toContain("Thank you for applying");
  const outcome = Object.fromEntries(sent.outcomes.map((o: { key: string }) => [o.key, o]));
  expect(outcome.first_name).toMatchObject({ written: true, verified: true, finalSame: true, finalEmpty: false, correctedIn: null });
  expect(outcome.question_1).toMatchObject({ written: true, finalSame: false, correctedIn: "page" });
  expect(outcome["school--0"]).toMatchObject({ written: false, finalEmpty: true });
  // Aucune valeur dans la mesure.
  expect(JSON.stringify(sent.outcomes)).not.toMatch(/Ada|Kansas|ship/);
  expect(await kit.call("agent.cleared")).toBe(1);
  // Le bouton final n'a reçu que les gestes de Ben.
  const events = await finalEvents(page);
  expect(events.length).toBeGreaterThan(0);
  expect(events.every((e) => e.trusted)).toBe(true);
});

test("le clic laisse sa marque avant toute attente : la page peut se décharger aussitôt", async ({ kit, page }) => {
  await begin(kit);
  await page.locator("#question_1").fill("Because I ship.");
  await page.getByRole("button", { name: "Submit application" }).click();
  await expect.poll(() => kit.call("agent.state")).toBe("submitted");
  const log = await calls(kit);
  const marks = await kit.call<{ op: string; afterCalls: number }[]>("agent.stashLog");
  // Déposée AVANT la dernière lecture (qui attend le réseau) et avant « unconfirmed ».
  expect(marks[0].op).toBe("set");
  expect(marks[0].afterCalls).toBeLessThanOrEqual(log.findIndex((c) => c.method === "PUT" && c.path === "/fields/question_1"));
});

const CONFIRMATION = "https://boards.greenhouse.io/acme/jobs/4012345/confirmation";

test("une adresse de confirmation ne prouve rien : sans clic observé, l'envoi n'est PAS marqué", async ({ kit }) => {
  // Revue de sécurité du 08/10 : un lien vers « …/confirmation » marquait la candidature « envoyée ».
  await kit.open("react-form.html", CONFIRMATION);
  await kit.call("agent.start", { fields: FIELDS(), state: "review" });
  expect((await calls(kit)).map((c) => `${c.method}:${c.path}`)).toEqual(["GET:"]);
  expect(await kit.call("agent.state")).toBe("review");
});

test("page de confirmation après SON clic : l'envoi est marqué, que l'état ait eu le temps de partir ou non", async ({ kit }) => {
  const outcome = { key: "first_name", widget: "text", cls: "plain", state: "sure", source: "profile", written: true, verified: true, finalSame: true, finalEmpty: false, correctedIn: null };
  // Le clic a été observé, « unconfirmed » est parti.
  await kit.open("react-form.html", CONFIRMATION);
  await kit.call("agent.start", { fields: FIELDS(), state: "unconfirmed" });
  expect(await kit.call("agent.state")).toBe("submitted");
  // Le clic a été observé (sa marque est là), la page s'est déchargée avant « unconfirmed ».
  await kit.open("react-form.html", CONFIRMATION);
  await kit.call("agent.start", { fields: FIELDS(), state: "review", stash: [outcome] });
  expect(await kit.call("agent.state")).toBe("submitted");
  expect((await calls(kit)).find((c) => c.path === "/submitted")!.body.outcomes).toEqual([outcome]);
});

test("la page se dit confirmée sans qu'un clic ait été observé : on le demande à la personne, on ne l'affirme pas", async ({ kit, page }) => {
  await begin(kit);
  await page.evaluate(() => {
    history.pushState({}, "", "/acme/jobs/4012345/confirmation");
    document.body.append(document.createElement("div"));
  });
  await expect.poll(() => kit.call("agent.state")).toBe("unconfirmed");
  expect((await calls(kit)).some((c) => c.path === "/submitted")).toBe(false);
  // Plus aucune écriture ensuite.
  const before = (await puts(kit)).length;
  await kit.call("agent.panelCorrects", "first_name", "Grace");
  await page.waitForTimeout(500);
  expect((await react(page)).first_name).toBe("Ada");
  expect((await puts(kit)).length).toBe(before);
});

test("le site refuse l'envoi : retour à la relecture, et la marque du clic tombe", async ({ kit, page }) => {
  await kit.open("react-form.html", `${FORM}&refuse=1`);
  await kit.call("agent.start", { fields: FIELDS(), cv: { name: "ada-martin-cv.pdf", text: "%PDF-1.4" } });
  await page.getByRole("button", { name: "Submit application" }).click();
  await expect.poll(async () => (await calls(kit)).filter((c) => c.method === "PATCH").map((c) => c.body.state).filter(Boolean).slice(-2), { timeout: 8000 }).toEqual(["unconfirmed", "review"]);
  expect(await kit.call("agent.stash")).toBeNull();
  expect((await calls(kit)).some((c) => c.path === "/submitted")).toBe(false);
});

test("remplissage « unconfirmed » à la reprise : rien n'est réécrit", async ({ kit, page }) => {
  await begin(kit, { state: "unconfirmed" });
  expect(await react(page)).toEqual({});
  expect((await calls(kit)).map((c) => c.method)).toEqual(["GET"]);
  expect(await kit.call("agent.marks")).toEqual({});
});

test("formulaire rendu par le serveur puis remplacé par React (hydratation) : la sonde suit les nouveaux nœuds", async ({ kit, page }) => {
  await kit.open("react-form.html", `${FORM}&ssr=600`);
  await kit.call("agent.start", { fields: FIELDS(), cv: { name: "ada-martin-cv.pdf", text: "%PDF-1.4" } });
  expect(await kit.call("agent.state")).toBe("review");
  expect(await react(page)).toMatchObject({ first_name: "Ada", phone: "7 69 95 30 33" });
  expect((await react(page)).question_state.label).toBe("Kansas");
});

test("la page remonte son formulaire après les écritures : ce qui a été perdu est réécrit, sans appel de plus au cerveau", async ({ kit, page }) => {
  await kit.open("react-form.html", FORM);
  await kit.call("agent.start", { fields: FIELDS(), cv: { name: "ada-martin-cv.pdf", text: "%PDF-1.4" } });
  expect((await react(page)).first_name).toBe("Ada");
  // La page remonte tout son formulaire : ce qui y était écrit est perdu.
  await page.evaluate(() => (window as any).__remount());
  await expect.poll(async () => (await react(page)).first_name === undefined || (await react(page)).first_name === "Ada").toBe(true);
  await expect.poll(async () => (await react(page)).first_name, { timeout: 8000 }).toBe("Ada");
  await expect.poll(async () => (await react(page)).question_state?.label).toBe("Kansas");
  await expect.poll(async () => (await react(page)).phone).toBe("7 69 95 30 33");
  expect((await calls(kit)).filter((c) => c.path === "/survey")).toHaveLength(1);
  // Ce ne sont pas des corrections de Ben.
  expect(await puts(kit)).toEqual([]);
});
