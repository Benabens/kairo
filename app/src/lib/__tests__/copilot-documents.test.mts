/** Les documents d'un compte (CV, relevé de notes) — module pur (série du 13/10, point 16). */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DOCUMENTS, documentKind, documentPath, documentProblem, documentsIn } from "../copilot-documents";

const PDF = new TextEncoder().encode("%PDF-1.7");

describe("documents du compte", () => {
  it("deux types, et rien d'autre : ni un chemin, ni un nom de fichier", () => {
    assert.equal(documentKind("cv"), "cv");
    assert.equal(documentKind("transcript"), "transcript");
    for (const other of ["cover_letter", "cv.pdf", "../cv", "", null, 3, undefined]) assert.equal(documentKind(other), null, String(other));
  });

  it("un document vit dans le dossier de son compte, sous un nom fixe (remplacé à chaque dépôt)", () => {
    assert.equal(documentPath("user-1", "cv"), "user-1/cv.pdf");
    assert.equal(documentPath("user-1", "transcript"), "user-1/transcript.pdf");
    assert.deepEqual(documentsIn(["cv.pdf", "autre.pdf"]), { cv: true, transcript: false });
    assert.deepEqual(documentsIn([]), { cv: false, transcript: false });
  });

  it("seul un vrai PDF de 5 Mo au plus se dépose", () => {
    assert.equal(documentProblem({ type: "application/pdf", size: 1000 }, PDF), null);
    assert.equal(documentProblem({ type: "application/pdf", size: 1000 }, new TextEncoder().encode("<html>")), "Il faut un fichier PDF.");
    assert.equal(documentProblem({ type: "image/png", size: 1000 }, PDF), "Il faut un fichier PDF.");
    assert.equal(documentProblem({ type: "application/pdf", size: 5 * 1024 * 1024 + 1 }, PDF), "Ce fichier dépasse 5 Mo.");
  });

  it("un document qui manque dit quoi faire", () => {
    for (const spec of Object.values(DOCUMENTS)) assert.match(spec.missing, /Réglages › Copilote/);
  });
});
