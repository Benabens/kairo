/**
 * Écrire à un labo (partie 2 du chantier « Recherche ») — fonctions pures de l'app : l'identifiant
 * d'auteur collé (même règle que le worker, témoin partagé), la saisie d'un responsable de labo
 * (mêmes bornes que la base, migration 211), le lien vers la messagerie, l'état d'une demande.
 * Lancer : `npm test`.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const { authorRef, labContactInput, labRequestTitle, mailtoHref, labState, MAX_PAPERS } = await import("../labs/contact");

const witness = JSON.parse(
  readFileSync(new URL("../../../../scraper/tests/fixtures/lab/author_refs.json", import.meta.url), "utf8"),
) as { cases: { input: string; kind: string | null; id: string | null }[] };

const RAW = {
  firstName: " Ada ",
  lastName: "Lovelace",
  labName: "Analytical Lab",
  institution: "EPFL",
  pageUrl: "https://lab.epfl.ch/",
  email: "",
  authorRef: "https://orcid.org/0000-0002-1825-0097",
  period: "juin à août 2027",
  language: "fr" as const,
};

describe("identifiant d'auteur", () => {
  it("lit ce que le worker lit (témoin partagé)", () => {
    for (const c of witness.cases) {
      assert.equal(authorRef(c.input), c.id, c.input);
    }
  });
});

describe("saisie d'un responsable de labo", () => {
  it("nettoie et garde l'identifiant seul", () => {
    const r = labContactInput(RAW);
    assert.equal(r.ok, true);
    if (!r.ok) return;
    assert.equal(r.value.firstName, "Ada");
    assert.equal(r.value.authorRef, "0000-0002-1825-0097");
    assert.equal(r.value.email, null);
  });

  it("dit chaque champ à corriger", () => {
    const r = labContactInput({ ...RAW, firstName: "", pageUrl: "lab.epfl.ch", email: "pas-une-adresse", authorRef: "Ada Lovelace" });
    assert.equal(r.ok, false);
    if (r.ok) return;
    assert.deepEqual(Object.keys(r.errors).sort(), ["authorRef", "email", "firstName", "pageUrl"]);
    assert.match(r.errors.authorRef ?? "", /ORCID|OpenAlex/);
  });

  it("l'identifiant est facultatif : sans lui, pas de publications", () => {
    const r = labContactInput({ ...RAW, authorRef: "" });
    assert.equal(r.ok, true);
    if (r.ok) assert.equal(r.value.authorRef, null);
  });
});

describe("demande à un labo", () => {
  it("titre de la carte du Pipeline", () => {
    assert.equal(labRequestTitle({ labName: "Analytical Lab", firstName: "Ada", lastName: "Lovelace" }), "Stage de recherche — Analytical Lab");
    assert.equal(labRequestTitle({ labName: null, firstName: "Ada", lastName: "Lovelace" }), "Stage de recherche — labo d'Ada Lovelace");
  });

  it("le lien vers la messagerie porte l'objet et le texte, sans rien envoyer", () => {
    const href = mailtoHref("ada@epfl.ch", { subject: "Stage d'été 2027", body: "Bonjour,\nJ'ai lu « X » & Y." });
    assert.equal(href, "mailto:ada@epfl.ch?subject=Stage%20d'%C3%A9t%C3%A9%202027&body=Bonjour%2C%0AJ'ai%20lu%20%C2%AB%20X%20%C2%BB%20%26%20Y.");
    assert.equal(mailtoHref(null, { subject: "s", body: "b" }), null);
  });

  it("l'adresse ne peut pas ajouter un destinataire ni un champ au lien", () => {
    // Passe EMAIL_RE (un seul @, pas d'espace) : c'est le cas réel.
    const href = mailtoHref("ada@epfl.ch?cc=evil.com&body=autre", { subject: "s", body: "b" }) ?? "";
    assert.equal(href, "mailto:ada@epfl.ch%3Fcc%3Devil.com%26body%3Dautre?subject=s&body=b");
    assert.equal(mailtoHref("a@b@c.d", { subject: "s", body: "b" }), null);
  });

  it("au plus trois publications", () => {
    assert.equal(MAX_PAPERS, 3);
  });

  it("l'état dit ce qui attend le worker", () => {
    const base = { authorRef: "0000-0002-1825-0097", papersRequestedAt: null, papersError: null, papers: [], drafts: [] };
    assert.equal(labState(base), "papers");
    assert.equal(labState({ ...base, authorRef: null }), "no_author");
    assert.equal(labState({ ...base, papersRequestedAt: "2026-10-26T09:00:00Z" }), "reading");
    const paper = { workId: "https://openalex.org/W1", title: "T", year: 2026, url: "https://doi.org/x", venue: null };
    assert.equal(labState({ ...base, papers: [paper] }), "choose");
    const draft = { id: "d1", papers: [paper.workId], status: "queued" as const, subject: null, body: null, linkedin: null, cited: [], error: null, createdAt: "", readyAt: null };
    assert.equal(labState({ ...base, papers: [paper], drafts: [draft] }), "writing");
    assert.equal(labState({ ...base, papers: [paper], drafts: [{ ...draft, status: "ready" }] }), "ready");
  });
});

describe("brouillons réservés au propriétaire au départ (décision du 27/10)", () => {
  it("ouverts au propriétaire, aux autres seulement si l'interrupteur dit 1", async () => {
    const { draftsOpen } = await import("../labs/contact");
    assert.equal(draftsOpen(true, undefined), true);
    assert.equal(draftsOpen(false, undefined), false);
    assert.equal(draftsOpen(false, "0"), false);
    assert.equal(draftsOpen(false, "1"), true);
  });
});
