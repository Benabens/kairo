/**
 * Cases de consentement cochées par la règle écrite de la personne (spec § 7.5, migration 083),
 * de bout en bout avec la vraie extension : le dossier que rend le cerveau dit QUELLE règle a
 * joué ; la page est cochée, marquée ; le panneau le dit et laisse décocher d'un clic. Une case
 * posée (ici : inconnue) n'est jamais cochée. Le cerveau lui-même est éprouvé côté Python.
 */
import type { Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { OFFLINE_ARGS } from "../../bench/replay";
import { OUT, ROOT } from "../support/build";
import { unnamedControls, weakText } from "./a11y";
import { expect, FAKE_PORT, test } from "./extension";
import { startFakeKairo, type FakeKairo } from "./fake-kairo";

const FORM = "https://boards.greenhouse.io/embed/job_app?for=acme&token=4012345";
test.use({ extArgs: OFFLINE_ARGS.map((a) => `${a} , EXCLUDE 127.0.0.1`) });

const CONSENT = "page:gdpr_demographic_data_consent_given";
const LABEL = "By checking this box, I consent to Acme collecting, storing, and processing my responses to the demographic data surveys above.";
const box = (over: Record<string, unknown>) => ({
  key: CONSENT, label: LABEL, field_name: "gdpr_demographic_data_consent_given", type: "checkbox", required: true, kind: "attestation", class: "attestation",
  widget: "checkbox", survey_key: "gdpr_demographic_data_consent_given", step: 0, value: "", source: "page", confidence: "high", flag: "attestation", ...over,
});
const dossier = (consent: Record<string, unknown>) => ({
  version: 2,
  job: { provider: "greenhouse", board: "acme", gh_id: "4012345", title: "Software Engineering Intern", company: "Acme", location: "Zurich, CH", url: FORM, employment_type: null, duration: null, apply_urls: [FORM] },
  eligibility: { verdict: "ok", reasons: [], forced: false },
  fields: [
    { key: "first_name", label: "First Name", field_name: "first_name", type: "input_text", required: true, kind: "known", value: "Ada", source: "profile:identity.first_name", confidence: "high", flag: null, survey_key: "first_name", step: 0, widget: "text", class: "plain" },
    consent,
  ],
  empty: [], profile_missing: [], generated_at: "2026-10-07T10:00:00+00:00", profile_fingerprint: "fp", hash: "0123456789abcdef01234567", runner: null,
});
const RULED = box({ value: true, source: "rule:data_processing", flag: null, attestation: { types: ["data_processing"], rule: "check", sense: "accept" } });
const ASKED = box({ attestation: { types: [], ask: "unknown" } });

const react = (page: Page) => page.evaluate(() => (window as any).__state);
const finalEvents = (page: Page) => page.evaluate(() => (window as any).__final as unknown[]);

let kairo: FakeKairo;
async function open(ext: import("./extension").Ext, consent: Record<string, unknown>): Promise<Page> {
  kairo = await startFakeKairo({ port: FAKE_PORT, openUrl: FORM, jobRef: "acme/4012345", job: { title: "Software Engineering Intern", company: "Acme", location: "Zurich, CH" }, brain: () => structuredClone(dossier(consent)) });
  await ext.context.route("https://boards.greenhouse.io/**", (route) => {
    const url = new URL(route.request().url());
    const file = url.pathname === "/embed/job_app" ? path.join(ROOT, "tests/fixtures/react-form.html") : path.join(OUT, url.pathname.slice(1));
    return fs.existsSync(file) ? route.fulfill({ status: 200, contentType: file.endsWith(".js") ? "text/javascript" : "text/html; charset=utf-8", body: fs.readFileSync(file) }) : route.fulfill({ status: 404, body: "" });
  });
  const page = await ext.context.newPage();
  await page.goto(FORM);
  await expect.poll(() => kairo.state(), { timeout: 20_000 }).toBe("review");
  return page;
}
test.afterEach(async () => {
  await kairo?.close();
});

test("sa règle coche la case ; le panneau dit laquelle ; un clic la décoche, dans la page aussi", async ({ ext }) => {
  const page = await open(ext, RULED);
  expect((await react(page)).consent).toBe(true);
  expect(await finalEvents(page)).toEqual([]);
  const field = () => kairo.view().fields.find((f) => f.key === CONSENT)!;
  expect([field().state, field().write, field().uncheck]).toEqual(["sure", "ok", true]);
  // Ce n'est pas une correction, et rien n'est « à vérifier » : c'est SA règle.
  expect(kairo.calls.filter((c) => c.method === "PUT")).toEqual([]);
  expect(kairo.view().run.counts).toMatchObject({ you: 0, unreviewed: 0 });

  const panel = await ext.panel(page);
  await panel.getByRole("button", { name: /champs? sûrs?/i }).click().catch(() => undefined);
  const row = panel.locator(`li.field[data-key="${CONSENT}"]`);
  await expect(row).toContainText("cochée · ta règle « traitement de mes données »");
  expect(await weakText(panel)).toEqual([]);
  expect(await unnamedControls(panel)).toBe(0);

  await row.getByRole("button", { name: /^Décocher/ }).click();
  await expect.poll(async () => (await react(page)).consent).toBe(false);
  await expect(row).toContainText("décochée par toi");
  await expect(row.getByRole("button", { name: /^Décocher/ })).toHaveCount(0);
  expect(kairo.calls.filter((c) => c.method === "PUT").map((c) => c.body)).toEqual([{ value: false, where: "panel" }]);
  expect(await finalEvents(page)).toEqual([]);
});

test("une case que rien ne reconnaît est posée : jamais cochée, et le panneau dit pourquoi", async ({ ext }) => {
  const page = await open(ext, ASKED);
  expect((await react(page)).consent).toBeFalsy();
  const field = kairo.view().fields.find((f) => f.key === CONSENT)!;
  expect([field.state, field.value, field.note]).toEqual(["you", false, "Case de consentement — à toi. Je ne la reconnais pas."]);
  const panel = await ext.panel(page);
  await expect(panel.locator(`li.field[data-key="${CONSENT}"]`)).toContainText("Case de consentement — à toi. Je ne la reconnais pas.");
  await expect(panel.locator(`li.field[data-key="${CONSENT}"]`).getByRole("button", { name: /^Décocher/ })).toHaveCount(0);
});
