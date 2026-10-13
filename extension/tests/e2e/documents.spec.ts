/**
 * Le CV et le relevé de notes du compte, de bout en bout (série du 13/10, point 16) : la vraie
 * extension, un formulaire React bâti comme celui de Greenhouse, un faux Kairo qui tient les
 * documents déposés. Rien n'est choisi sur l'appareil : le document vient du profil, par un lien
 * court, et arrive dans le champ sous le nom de la personne.
 */
import type { Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { OFFLINE_ARGS } from "../../bench/replay";
import { OUT, ROOT } from "../support/build";
import { expect, FAKE_PORT, test, type Ext } from "./extension";
import { startFakeKairo, type FakeKairo, type FakeOptions } from "./fake-kairo";

const FORM = "https://boards.greenhouse.io/embed/job_app?for=acme&token=4012345";
const PDF = Buffer.from("%PDF-1.7 le document du profil");

test.use({ extArgs: OFFLINE_ARGS.map((a) => `${a} , EXCLUDE 127.0.0.1`) });

function raw(over: Record<string, unknown>): Record<string, unknown> {
  const key = String(over.key);
  return { key, label: key, field_name: key, type: "input_text", required: true, kind: "known", value: "", source: "(aucune source)", confidence: "high", flag: null, survey_key: key, step: 0, widget: "text", class: "plain", ...over };
}

/** Le dossier du cerveau : le prénom, le nom (il n'a pas de champ dans cette page) et un document. */
function dossier(document: Record<string, unknown>): Record<string, unknown> {
  const fields = [
    raw({ key: "first_name", label: "First Name", value: "Ada", source: "profile:identity.first_name", rank: 0 }),
    raw({ key: "last_name", label: "Last Name", value: "Martin", source: "profile:identity.last_name", survey_key: null }),
    raw({ key: "resume", label: "Resume/CV", type: "input_file", kind: "file", widget: "file", rank: 8, ...document }),
  ];
  return {
    version: 2,
    job: { provider: "greenhouse", board: "acme", gh_id: "4012345", title: "Software Engineering Intern", company: "Acme", location: "Zurich, CH", url: FORM, employment_type: null, duration: null, apply_urls: [FORM] },
    eligibility: { verdict: null, reasons: [], forced: false },
    fields, empty: [], profile_missing: [], generated_at: "2026-10-13T10:00:00+00:00", hash: "0".repeat(24),
  };
}

const CV = { value: "cv.pdf", filename: "cv.pdf", source: "profile:documents.cv_general" };
const TRANSCRIPT = { value: "transcript.pdf", filename: "transcript.pdf", source: "profile:documents.transcript" };

let kairo: FakeKairo;
async function start(over: Partial<FakeOptions>): Promise<void> {
  kairo = await startFakeKairo({ port: FAKE_PORT, openUrl: FORM, jobRef: "acme/4012345", job: { title: "Software Engineering Intern", company: "Acme", location: "Zurich, CH" }, brain: () => dossier(CV), ...over });
}
test.afterEach(async () => {
  await kairo.close();
});

async function openForm(ext: Ext): Promise<Page> {
  await ext.context.route("https://boards.greenhouse.io/**", (route) => {
    const url = new URL(route.request().url());
    const file = url.pathname === "/embed/job_app" ? path.join(ROOT, "tests/fixtures/react-form.html") : path.join(OUT, url.pathname.slice(1));
    return fs.existsSync(file) ? route.fulfill({ status: 200, contentType: file.endsWith(".js") ? "text/javascript" : "text/html; charset=utf-8", body: fs.readFileSync(file) }) : route.fulfill({ status: 404, body: "" });
  });
  const page = await ext.context.newPage();
  await page.goto(FORM);
  return page;
}

const attached = (page: Page) => page.evaluate(() => (window as any).__state?.resume as { name: string; size: number } | null);

test("le CV du profil est joint sans rien choisir sur l'appareil, sous le nom de la personne", async ({ ext }) => {
  await start({ documents: { cv: PDF, transcript: PDF } });
  const page = await openForm(ext);
  await expect.poll(() => kairo.state(), { timeout: 20_000 }).toBe("review");
  expect(await attached(page)).toEqual({ name: "Ada_Martin_CV.pdf", size: PDF.length });
  expect(kairo.downloads).toEqual(["cv"]);
  expect(kairo.view().fields.find((f) => f.key === "resume")).toMatchObject({ write: "ok", state: "sure" });
  // Rien n'est gardé sur l'appareil : ni le fichier, ni son lien.
  const kept = await ext.sw.evaluate(async () => JSON.stringify({ ...(await chrome.storage.local.get(null)), ...(await chrome.storage.session.get(null)) }));
  expect(kept).not.toContain("file:cv");
  expect(kept).not.toContain("token=court");
  expect(kept).not.toContain(PDF.toString("base64"));
  // Le panneau dit ce qui sera joint, document par document.
  const panel = await ext.panel(page);
  const documents = panel.getByRole("list", { name: "Documents à joindre" });
  await expect(documents.getByText("CV : celui de ton profil Kairo")).toBeVisible();
  await expect(documents.getByText("Relevé de notes : celui de ton profil Kairo")).toBeVisible();
});

test("un champ de relevé reçoit le relevé du profil, jamais le CV", async ({ ext }) => {
  await start({ documents: { cv: PDF, transcript: Buffer.from("%PDF-1.7 relevé") }, brain: () => dossier(TRANSCRIPT) });
  const page = await openForm(ext);
  await expect.poll(() => kairo.state(), { timeout: 20_000 }).toBe("review");
  expect((await attached(page))?.name).toBe("Ada_Martin_Transcript.pdf");
  expect(kairo.downloads).toEqual(["transcript"]);
});

test("pas de document dans le profil : rien n'est joint, et le panneau dit où le déposer", async ({ ext }) => {
  await start({ documents: {} });
  const page = await openForm(ext);
  await expect.poll(() => kairo.view().fields.find((f) => f.key === "resume")?.writeReason, { timeout: 20_000 }).toBe("no_file");
  expect(await attached(page)).toBeFalsy();
  expect(kairo.downloads).toEqual([]);
  const panel = await ext.panel(page);
  const documents = panel.getByRole("list", { name: "Documents à joindre" });
  await expect(documents.getByText("CV : aucun. Dépose-le dans Kairo › Réglages › Copilote, puis recharge la page du formulaire.")).toBeVisible();
  await expect(documents.getByRole("link", { name: "Ouvrir Réglages" }).first()).toHaveAttribute("href", /\/reglages#documents$/);
  await expect(panel.getByText(/^Ce document n'est ni dans ton profil Kairo ni sur cet appareil/)).toBeVisible();
});

test("un fichier choisi sur cet appareil passe devant celui du profil", async ({ ext }) => {
  await start({ documents: { cv: PDF } });
  await ext.sw.evaluate(async () => {
    await chrome.storage.local.set({ "file:cv": { name: "ada-autre-cv.pdf", type: "application/pdf", data: btoa("%PDF-1.4 appareil") } });
  });
  const page = await openForm(ext);
  await expect.poll(() => kairo.state(), { timeout: 20_000 }).toBe("review");
  expect((await attached(page))?.name).toBe("ada-autre-cv.pdf");
  expect(kairo.downloads).toEqual([]);
  const panel = await ext.panel(page);
  await expect(panel.getByText("CV : ada-autre-cv.pdf · choisi sur cet appareil")).toBeVisible();
  // « Retirer » : le document du profil reprend sa place.
  await panel.getByRole("button", { name: "Retirer" }).click();
  await expect(panel.getByText("CV : celui de ton profil Kairo")).toBeVisible();
});
