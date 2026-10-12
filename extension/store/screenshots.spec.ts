/**
 * Captures de la fiche du Chrome Web Store (1280 × 800), prises sur la VRAIE extension :
 *
 *   npm run store:shots        # → store/screenshots/*.png
 *
 * Un formulaire bâti comme celui d'un ATS, un employeur et une candidate fictifs (« Acme »,
 * « Ada Martin ») : aucune donnée réelle, aucune marque d'un tiers. Le panneau latéral ne se
 * capture pas dans la fenêtre de Chromium : la page et le panneau sont pris séparément, puis
 * posés côte à côte comme Chrome les montre. Hors de la suite de tests (KAIRO_STORE_SHOTS).
 */
import type { Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { OFFLINE_ARGS } from "../bench/replay";
import { OUT, ROOT } from "../tests/support/build";
import { expect, FAKE_PORT, test, type Ext } from "../tests/e2e/extension";
import { startFakeKairo, type FakeKairo } from "../tests/e2e/fake-kairo";

test.skip(!process.env.KAIRO_STORE_SHOTS, "captures de la fiche : npm run store:shots");
test.use({ extArgs: OFFLINE_ARGS.map((a) => `${a} , EXCLUDE 127.0.0.1`) });

const FORM = "https://boards.greenhouse.io/embed/job_app?for=acme&token=4012345";
const SHOTS = path.join(ROOT, "store", "screenshots");
const PAGE = { width: 920, height: 800 };
const PANEL = { width: 360, height: 800 };
const JOB = { title: "Software Engineering Intern", company: "Acme", location: "Zurich, CH" };

function raw(over: Record<string, unknown>): Record<string, unknown> {
  const key = String(over.key);
  return { key, label: key, field_name: key, type: "input_text", required: true, kind: "known", value: "", source: "profile:identity.first_name", confidence: "high", flag: null, survey_key: key, step: 0, widget: "text", class: "plain", ...over };
}

const STATES = ["Alaska", "Arkansas", "California", "Kansas", "N/A - I do not reside in the above states"];
const DOSSIER = {
  version: 2,
  job: { provider: "greenhouse", board: "acme", gh_id: "4012345", ...JOB, url: FORM, employment_type: null, duration: null, apply_urls: [FORM] },
  eligibility: { verdict: null, reasons: [], forced: false },
  fields: [
    raw({ key: "first_name", label: "First Name", value: "Ada" }),
    raw({ key: "question_1", label: "Why Acme?", required: false, type: "textarea", kind: "free_text", value: "I build tools people use every day, and Acme ships them to millions.", source: "answers:why_company", confidence: "medium", flag: "a_valider", widget: "textarea", class: "free_text", advice: { why: "Brouillon tiré de ta banque de réponses : relis-le, il part sous ton nom.", choices: [] } }),
    raw({ key: "phone", label: "Phone", value: "+33 7 69 95 30 33", source: "profile:identity.phone", widget: "phone_intl" }),
    raw({ key: "location", label: "Location (City)", survey_key: "candidate-location", value: "Lausanne", source: "profile:identity.city", type: "multi_value_single_select", widget: "combobox_remote", hints: { country_names: ["Switzerland"] } }),
    raw({ key: "question_state", label: "Which U.S. state do you live in?", type: "multi_value_single_select", kind: "choice", value: "N/A - I do not reside in the above states", options: STATES, source: "llm:choice", confidence: "medium", flag: "a_valider", widget: "react_select", advice: { why: "Ton profil dit que tu vis en Suisse : aucune de ces réponses n'est un État où tu habites.", choices: [{ label: "California", value: "California" }] } }),
    raw({ key: "question_auth", label: "Are you legally authorized to work in the United States?", type: "multi_value_single_select", kind: "sensitive", value: "Yes", options: ["Yes", "No"], source: "profile:(local)", flag: "sensitive", answered: true, widget: "react_select", class: "work_auth" }),
    raw({ key: "school--0", label: "School", required: false, type: "multi_value_single_select", kind: "choice", value: "Ecole Polytechnique Fédérale de Lausanne", options: ["Ecole Polytechnique", "Ecole Polytechnique Fédérale de Lausanne", "ETH Zurich"], source: "profile:education.school", widget: "react_select" }),
    raw({ key: "question_teams", label: "Which teams interest you?", required: false, type: "multi_value_multi_select", kind: "unknown", value: [], source: "(aucune source)", confidence: "low", flag: "optionnel", options: ["Mobile", "Security", "Backend", "Fullstack"], widget: "react_select_multi" }),
    raw({ key: "resume", label: "Resume/CV", type: "input_file", kind: "file", value: "cv.pdf", filename: "ada-martin-cv.pdf", source: "profile:documents.cv_general", widget: "file" }),
    raw({ key: "page:gdpr_demographic_data_consent_given", label: "I consent to the processing of my data", survey_key: "gdpr_demographic_data_consent_given", type: "checkbox", kind: "attestation", value: "", source: "page", flag: "attestation", widget: "checkbox", class: "attestation", advice: { why: "Case de consentement : aucune règle écrite pour ce type dans tes Réglages, donc Kairo ne la coche pas.", choices: [] } }),
  ],
  empty: ["question_teams"], profile_missing: [], generated_at: "2026-10-12T10:00:00+00:00", hash: "0".repeat(24),
};
const ORDER = ["first_name", "question_1", "phone", "candidate-location", "question_state", "question_auth", "school--0", "question_teams", "resume", "gdpr_demographic_data_consent_given"];
for (const f of DOSSIER.fields) Object.assign(f, { rank: ORDER.indexOf(String(f.survey_key)) });

/** L'habillage du formulaire fictif : une vraie page de candidature, sobre, sans marque d'un tiers. */
const DRESS = `
  body { margin: 0; padding: 0 0 48px; max-width: none; background: #f6f5f1; color: #1c1b19; font: 15px/1.5 ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif; }
  #acme-head { background: #1c1b19; color: #f6f5f1; padding: 28px 56px 26px; }
  #acme-head b { display: block; font-size: 13px; letter-spacing: .08em; text-transform: uppercase; opacity: .7; font-weight: 600; }
  #acme-head h1 { margin: 6px 0 2px; font-size: 26px; font-weight: 650; letter-spacing: -.01em; }
  #acme-head span { opacity: .75; font-size: 14px; }
  #root { max-width: 640px; margin: 26px 56px 0; padding: 22px 28px 26px; background: #fff; border: 1px solid #e3e1da; border-radius: 10px; }
  .field-wrapper { margin: 16px 0; }
  fieldset { margin: 16px 0; padding: 4px 16px 10px; border: 1px solid #e3e1da; border-radius: 8px; }
  label, legend { font-weight: 600; font-size: 14px; }
  input[type=text], input[type=tel], input:not([type]), textarea { width: 100%; box-sizing: border-box; margin-top: 6px; padding: 9px 11px; border: 1px solid #cfccc2; border-radius: 7px; font: inherit; background: #fff; }
  textarea { min-height: 76px; }
  .file-upload { border: 1px dashed #b9b5a8; border-radius: 7px; padding: 12px; margin-top: 6px; background: #fbfaf7; }
  button[type=submit], input[type=submit] { margin-top: 10px; padding: 10px 18px; border: 0; border-radius: 7px; background: #1c1b19; color: #fff; font: inherit; font-weight: 600; }
`;

async function serve(ext: Ext): Promise<void> {
  await ext.sw.evaluate(async () => {
    await chrome.storage.local.set({ "file:cv": { name: "ada-martin-cv.pdf", type: "application/pdf", data: btoa("%PDF-1.4 fiche") } });
  });
  await ext.context.route("https://boards.greenhouse.io/**", (route) => {
    const url = new URL(route.request().url());
    const file = url.pathname === "/embed/job_app" ? path.join(ROOT, "tests/fixtures/react-form.html") : path.join(OUT, url.pathname.slice(1));
    if (!fs.existsSync(file)) return route.fulfill({ status: 404, body: "" });
    // L'employeur fictif : le gabarit de test nomme une vraie entreprise dans une question.
    const body = fs.readFileSync(file, "utf8").replaceAll("Why Pinterest?", "Why Acme?");
    return route.fulfill({ status: 200, contentType: file.endsWith(".js") ? "text/javascript" : "text/html; charset=utf-8", body });
  });
}

async function dress(page: Page): Promise<void> {
  await page.addStyleTag({ content: DRESS });
  await page.evaluate((job) => {
    if (document.getElementById("acme-head")) return;
    const head = document.createElement("header");
    head.id = "acme-head";
    head.innerHTML = `<b>${job.company} · Careers</b><h1>${job.title}</h1><span>${job.location} · Apply for this job</span>`;
    document.body.prepend(head);
  }, JOB);
}

/** La page et le panneau côte à côte, comme dans Chrome : 920 + 360 = 1280 × 800. */
async function compose(ext: Ext, page: Page, panel: Page, name: string): Promise<void> {
  await page.setViewportSize(PAGE);
  await panel.setViewportSize(PANEL);
  const [left, right] = [await page.screenshot(), await panel.screenshot()];
  const sheet = await ext.context.newPage();
  await sheet.setViewportSize({ width: 1280, height: 800 });
  const img = (png: Buffer, width: number) => `<img width="${width}" height="800" src="data:image/png;base64,${png.toString("base64")}">`;
  await sheet.setContent(`<!doctype html><body style="margin:0;display:flex;background:#0f1012">${img(left, PAGE.width)}<div style="box-shadow:-1px 0 0 #2a2c31">${img(right, PANEL.width)}</div></body>`);
  fs.mkdirSync(SHOTS, { recursive: true });
  await sheet.screenshot({ path: path.join(SHOTS, name) });
  await sheet.close();
}

let kairo: FakeKairo;
test.beforeEach(async () => {
  kairo = await startFakeKairo({ port: FAKE_PORT, openUrl: FORM, jobRef: "acme/4012345", job: JOB, brain: () => structuredClone(DOSSIER) });
});
test.afterEach(async () => {
  await kairo.close();
});

test("fiche du Web Store : le formulaire rempli, le panneau à côté", async ({ ext }) => {
  await serve(ext);
  const page = await ext.context.newPage();
  await page.setViewportSize(PAGE);
  await page.goto(FORM);
  await expect.poll(() => kairo.state(), { timeout: 20_000 }).toBe("review");
  await dress(page);
  const panel = await ext.panel(page);
  await expect(panel.locator(".summary")).toBeVisible();
  await compose(ext, page, panel, "01-formulaire-rempli.png");

  // Ce que le profil sait est écrit, et le panneau dit d'où vient chaque réponse.
  await panel.getByText("6 champs sûrs").click();
  await panel.getByText("6 champs sûrs").scrollIntoViewIfNeeded();
  await panel.evaluate(() => window.scrollBy(0, 220));
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await compose(ext, page, panel, "02-reponses-sures-et-leur-source.png");
});

test("fiche du Web Store : connecter l'extension à son compte", async ({ ext }) => {
  await serve(ext);
  // Extension pas encore connectée : rien n'est écrit, le panneau demande le code affiché dans Kairo.
  await ext.sw.evaluate(async () => {
    await chrome.storage.session.clear();
    await chrome.storage.local.remove(["refresh_token", "email"]);
  });
  const page = await ext.context.newPage();
  await page.setViewportSize(PAGE);
  await page.goto(FORM);
  await expect(page.getByLabel("First Name")).toBeVisible();
  await dress(page);
  const panel = await ext.panel(page);
  await expect(panel.getByRole("button", { name: "Connecter" })).toBeVisible();
  await panel.getByRole("textbox").first().fill("K7QM-4XPD");
  await compose(ext, page, panel, "03-connecter-avec-un-code.png");
});
