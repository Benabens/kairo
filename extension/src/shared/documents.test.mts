/**
 * Les documents du compte (CV, relevé de notes), vus de l'extension : quel document va dans
 * quel champ, sous quel nom, et ce qui est accepté du lien que Kairo rend (série du 13/10,
 * point 16). Aucun réseau : le lien et le téléchargement sont des fonctions données.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { adaptedCvFile, fileKindOf, profileFile, safeLink, uploadName } from "./documents";

const API = "https://app.kairocareer.app";
const PDF = new TextEncoder().encode("%PDF-1.7 banc");
const link = (over: Record<string, unknown> = {}) => ({ url: "https://xyz.supabase.co/storage/v1/object/sign/apply-documents/u/cv.pdf?token=t", name: "CV.pdf", type: "application/pdf", ...over });
const ok = (bytes: Uint8Array) => async () => ({ ok: true, bytes });

describe("quel document pour quel champ", () => {
  it("le plan le dit par la source du champ ; à défaut, c'est le CV", () => {
    assert.equal(fileKindOf({ source: "profile:documents.cv_general", surveyKey: "resume" }), "cv");
    assert.equal(fileKindOf({ source: "profile:documents.transcript", surveyKey: "question_91" }), "transcript");
    assert.equal(fileKindOf({ source: "profile:documents.cover_letter", surveyKey: "cover_letter" }), "cover_letter");
    assert.equal(fileKindOf({ source: "ben", surveyKey: "cover_letter" }), "cover_letter");
    assert.equal(fileKindOf({ source: null, surveyKey: null }), "cv");
  });

  it("un relevé ne va jamais dans un champ de CV parce que son libellé y ressemble : seule la source compte", () => {
    assert.equal(fileKindOf({ source: "profile:documents.cv_general", surveyKey: "transcript_or_resume" }), "cv");
  });
});

describe("le nom du fichier que l'employeur reçoit", () => {
  it("porte le nom de la personne quand le dossier le donne", () => {
    assert.equal(uploadName("cv", { first: "Ada", last: "Martin" }), "Ada_Martin_CV.pdf");
    assert.equal(uploadName("transcript", { first: "Ada", last: "Martin" }), "Ada_Martin_Transcript.pdf");
  });

  it("sans accents ni signes qu'un site refuserait ; les noms composés restent lisibles", () => {
    assert.equal(uploadName("cv", { first: "Zoé-Hélène", last: "de l'Œuvre Müller" }), "Zoe-Helene_de_l_OEuvre_Muller_CV.pdf");
    assert.equal(uploadName("cv", { first: "../../etc", last: "pass wd\u0000" }), "etc_pass_wd_CV.pdf");
  });

  it("sans nom : un nom neutre, jamais vide", () => {
    assert.equal(uploadName("cv", null), "CV.pdf");
    assert.equal(uploadName("transcript", { first: "", last: "  " }), "Transcript.pdf");
    assert.equal(uploadName("cv", { first: "Ada", last: "" }), "Ada_CV.pdf");
    assert.equal(uploadName("cv", { first: "李", last: "雷" }), "CV.pdf");
  });
});

describe("le lien rendu par Kairo", () => {
  it("https seulement, sans identifiants ; http n'est admis que vers l'API d'un build local", () => {
    assert.ok(safeLink(link(), API));
    assert.equal(safeLink(link({ url: "http://xyz.supabase.co/x" }), API), null);
    assert.equal(safeLink(link({ url: "https://user:pw@xyz.supabase.co/x" }), API), null);
    assert.equal(safeLink(link({ url: "javascript:alert(1)" }), API), null);
    assert.equal(safeLink(link({ url: "chrome-extension://abc/x.pdf" }), API), null);
    assert.equal(safeLink({ name: "CV.pdf" }, API), null);
    assert.equal(safeLink(null, API), null);
    assert.ok(safeLink(link({ url: "http://localhost:3005/files/cv.pdf" }), "http://localhost:3005"));
    assert.equal(safeLink(link({ url: "http://localhost:3005/files/cv.pdf" }), API), null);
    assert.equal(safeLink(link({ url: "http://evil.test/cv.pdf" }), "http://localhost:3005"), null);
  });
});

describe("le document du profil, lu à la demande", () => {
  it("rend le fichier sous le nom de la personne", async () => {
    const seen: string[] = [];
    const file = await profileFile("cv", { first: "Ada", last: "Martin" }, {
      apiBase: API,
      link: async (kind) => (seen.push(kind), link()),
      download: async (url) => (seen.push(url), { ok: true, bytes: PDF }),
    });
    assert.deepEqual(file, { name: "Ada_Martin_CV.pdf", type: "application/pdf", data: Buffer.from(PDF).toString("base64") });
    assert.deepEqual(seen, ["cv", link().url]);
  });

  it("pas de document au profil : rien, et rien n'est téléchargé", async () => {
    const download = async () => assert.fail("rien à télécharger");
    assert.equal(await profileFile("transcript", null, { apiBase: API, link: async () => null, download }), null);
    assert.equal(await profileFile("cv", null, { apiBase: API, link: async () => link({ url: "http://evil.test/x" }), download }), null);
  });

  it("ce qui n'est pas un PDF, ce qui est vide ou trop gros, un téléchargement raté : rien n'est déposé", async () => {
    const deps = (download: () => Promise<{ ok: boolean; bytes: Uint8Array }>) => ({ apiBase: API, link: async () => link(), download });
    assert.equal(await profileFile("cv", null, deps(ok(new TextEncoder().encode("<html>oups</html>")))), null);
    assert.equal(await profileFile("cv", null, deps(ok(new Uint8Array(0)))), null);
    const big = new Uint8Array(5 * 1024 * 1024 + 1);
    big.set(PDF);
    assert.equal(await profileFile("cv", null, deps(ok(big))), null);
    assert.equal(await profileFile("cv", null, deps(async () => ({ ok: false, bytes: PDF }))), null);
    assert.equal(await profileFile("cv", null, deps(async () => { throw new Error("réseau"); })), null);
  });
});

describe("le CV adapté à l'offre du remplissage (Mon CV adapté)", () => {
  it("Kairo dit qu'il existe : c'est lui qui part, sous le nom de la personne", async () => {
    const file = await adaptedCvFile({ first: "Ada", last: "Martin" }, { apiBase: API, link: async () => ({ ...link(), adapted: true }), download: ok(PDF) });
    assert.deepEqual(file, { name: "Ada_Martin_CV.pdf", type: "application/pdf", data: Buffer.from(PDF).toString("base64") });
  });

  it("pas de CV adapté (Kairo rend le CV du compte, ou rien) : null, et rien n'est téléchargé", async () => {
    const download = async () => assert.fail("rien à télécharger");
    assert.equal(await adaptedCvFile(null, { apiBase: API, link: async () => link(), download }), null);
    assert.equal(await adaptedCvFile(null, { apiBase: API, link: async () => null, download }), null);
    assert.equal(await adaptedCvFile(null, { apiBase: API, link: async () => ({ url: "http://evil.test/x", adapted: true }), download }), null);
  });
});
