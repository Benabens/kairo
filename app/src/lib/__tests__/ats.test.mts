/**
 * La table des plateformes de candidature : quelle annonce une adresse désigne, où est son
 * formulaire, et quelle plateforme elle est. Les cas viennent d'un fichier lu aussi par le
 * worker Python (`scraper/tests/test_ats.py`) : les deux lectures ne peuvent pas diverger.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const { postingOf, platformOf, FILLED_BY_COPILOT, postingFromRef } = await import("../ats");
const vectors = JSON.parse(readFileSync(new URL("../fixtures/ats-vectors.json", import.meta.url), "utf8")) as {
  postings: { url: string; provider: string; ref: string; formUrl: string; stage: string }[];
  none: string[];
  recognized: { url: string; provider: string }[];
};

describe("l'annonce que désigne une adresse (ce qui CHOISIT le formulaire servi)", () => {
  for (const v of vectors.postings) {
    it(`${v.url} → ${v.ref} (${v.stage})`, () => {
      assert.deepEqual(postingOf(v.url), { provider: v.provider, ref: v.ref, formUrl: v.formUrl, stage: v.stage });
    });
  }

  it("jamais d'après un fragment, un autre hôte, un chemin en trop, du http, ou autre chose qu'une adresse", () => {
    for (const url of vectors.none) assert.equal(postingOf(url), null, url);
  });

  it("une référence rend son formulaire, et seulement si elle est bien formée", () => {
    for (const v of vectors.postings) assert.equal(postingFromRef(v.ref)?.formUrl.replace("jobs.eu.", "jobs."), v.formUrl.replace("jobs.eu.", "jobs."));
    for (const ref of ["lever:palantir", "lever:../x/e27af7ab-41fc-40c9-b31d-02c6cb1c505c", "lever:a/b", "workday:x/y", "", null]) assert.equal(postingFromRef(ref), null, String(ref));
  });
});

describe("la plateforme d'une adresse, même quand le copilote ne la remplit pas encore", () => {
  for (const v of vectors.recognized) {
    it(`${new URL(v.url).hostname} → ${v.provider}`, () => assert.equal(platformOf(v.url), v.provider));
  }

  it("un site inconnu, un agrégateur : aucune plateforme", () => {
    for (const url of ["https://www.linkedin.com/jobs/view/123", "https://careers.example.com/apply/1", "nope"]) assert.equal(platformOf(url), null);
  });

  it("le copilote remplit Greenhouse et Lever ; le reste est reconnu, pas encore rempli", () => {
    assert.deepEqual([...FILLED_BY_COPILOT].sort(), ["greenhouse", "lever"]);
  });
});
