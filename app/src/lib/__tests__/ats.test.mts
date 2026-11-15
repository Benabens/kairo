/**
 * La table des plateformes de candidature : quelle annonce une adresse désigne, où est son
 * formulaire, et quelle plateforme elle est. Les cas viennent d'un fichier lu aussi par le
 * worker Python (`scraper/tests/test_ats.py`) : les deux lectures ne peuvent pas diverger.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const { postingOf, platformOf, platformOfSource, platformOfOffer, loginFirst, accountRequired, profileStepAfterLogin, FILLED_BY_COPILOT, postingFromRef } = await import("../ats");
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
    // Une référence est en minuscules : l'adresse qu'elle rend aussi (Ashby garde la casse de
    // l'organisation quand il lit une ADRESSE, pas quand il ne lui reste que la référence).
    for (const v of vectors.postings) assert.equal(postingFromRef(v.ref)?.formUrl.replace("jobs.eu.", "jobs."), v.formUrl.replace("jobs.eu.", "jobs.").replace(/^https:\/\/jobs\.ashbyhq\.com\/[^/]+/, (m) => m.toLowerCase()));
    for (const ref of ["lever:palantir", "lever:../x/e27af7ab-41fc-40c9-b31d-02c6cb1c505c", "lever:a/b", "workday:x/y", "ashby:openai", "ashby:Open AI/e27af7ab-41fc-40c9-b31d-02c6cb1c505c", "ashby:../x/e27af7ab-41fc-40c9-b31d-02c6cb1c505c", "", null]) assert.equal(postingFromRef(ref), null, String(ref));
  });
});

describe("la plateforme d'une adresse, même quand le copilote ne la remplit pas encore", () => {
  for (const v of vectors.recognized) {
    it(`${new URL(v.url).hostname} → ${v.provider}`, () => assert.equal(platformOf(v.url), v.provider));
  }

  it("un site inconnu, un agrégateur : aucune plateforme", () => {
    for (const url of ["https://www.linkedin.com/jobs/view/123", "https://careers.example.com/apply/1", "nope"]) assert.equal(platformOf(url), null);
  });

  it("Apple Jobs est reconnu et exige un Apple ID", () => {
    assert.equal(platformOf("https://jobs.apple.com/en-us/details/200123456/software-engineer"), "apple");
    assert.equal(accountRequired("apple"), true);
  });

  it("le copilote remplit Greenhouse, Lever et Ashby (chacun a son banc) ; le reste est reconnu, pas encore rempli", () => {
    assert.deepEqual([...FILLED_BY_COPILOT].sort(), ["ashby", "greenhouse", "lever"]);
  });
});

describe("la plateforme d'une offre : ce que dit sa source d'abord, son adresse ensuite (test réel Millennium, 13/10)", () => {
  it("la source écrite par le collecteur nomme la plateforme, même sur le domaine de l'employeur", () => {
    const sources: [string, string][] = [
      ["ats:eightfold:campusjobs.mlp.com", "eightfold"],
      ["ats:workday:nvidia", "workday"],
      ["ats:oracle:jpmc", "oracle"],
      ["ats:greenhouse:stripe", "greenhouse"],
      ["ats:lever:palantir", "lever"],
      ["ats:ashby:openai", "ashby"],
      ["ats:smartrecruiters:Ubisoft2", "smartrecruiters"],
    ];
    for (const [source, platform] of sources) assert.equal(platformOfSource(source), platform, source);
  });

  it("une source qui ne nomme aucune plateforme connue ne dit rien : jamais une étiquette devinée", () => {
    // `ats:janestreet` est un site maison lu par son propre connecteur, pas une plateforme de candidature.
    for (const source of ["linkedin", "indeed", "custom:manual", "custom:eightfold", "ats:janestreet:janestreet", "ats:", "ats:eightfold", "eightfold", "", null, undefined]) {
      assert.equal(platformOfSource(source), null, String(source));
    }
  });

  it("une seule règle : la source quand elle est connue, sinon la signature de l'adresse", () => {
    // Millennium : l'hôte ne dit rien, la source sait.
    assert.equal(platformOfOffer({ source: "ats:eightfold:campusjobs.mlp.com", url: "https://campusjobs.mlp.com/careers/job/755957778850" }), "eightfold");
    // Reprise LinkedIn d'une annonce Lever : la source ne sait pas, l'adresse oui.
    assert.equal(platformOfOffer({ source: "linkedin", url: "https://jobs.lever.co/palantir/e27af7ab-41fc-40c9-b31d-02c6cb1c505c" }), "lever");
    // Ajout à la main sur un domaine d'employeur : rien ne le dit, rien n'est inventé.
    assert.equal(platformOfOffer({ source: "custom:manual", url: "https://campusjobs.mlp.com/careers/job/755957778850" }), null);
    assert.equal(platformOfOffer({ source: null, url: null }), null);
  });

  it("les plateformes où un compte candidat est demandé AVANT le formulaire : la personne se connecte, jamais le copilote", () => {
    assert.deepEqual(["eightfold", "oracle", "workday"].map((p) => loginFirst(p as never)), [true, true, true]);
    assert.deepEqual(["greenhouse", "lever", "ashby", "generic", null].map((p) => loginFirst(p as never)), [false, false, false, false, false]);
    // Eightfold : après la connexion, « crée ton profil » — un clic de la personne (test réel du 13/10).
    assert.deepEqual(["eightfold", "workday", "oracle", "greenhouse", null].map((p) => profileStepAfterLogin(p as never)), [true, false, false, false, false]);
    assert.equal(platformOfOffer({ source: "custom:amazon", url: "https://www.amazon.jobs/en/jobs/123/intern" }), "amazon");
    assert.equal(accountRequired("amazon"), true);
  });
});
