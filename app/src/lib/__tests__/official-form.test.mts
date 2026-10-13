/**
 * Le formulaire officiel d'une offre vue sur un agrégateur (série du 13/10, point 14) :
 * « Candidater avec le copilote » ouvrait LinkedIn, où le copilote ne lit ni n'écrit rien.
 * Kairo ne lit JAMAIS un agrégateur par robot : l'adresse officielle vient du catalogue (la
 * même annonce tenue d'une page carrière) ou de la personne.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

const { employerLikeOf, nothingToOpen, officialTarget, officialUrlProblem, rankCandidates, webSearchUrl } = await import("../official-form");

const LINKEDIN = { url: "https://www.linkedin.com/jobs/view/4012345678", source: "linkedin" };
const GREENHOUSE = { url: "https://job-boards.greenhouse.io/pinterest/jobs/7001", source: "ats:greenhouse:pinterest" };

describe("où candidater pour de bon : l'adresse que le copilote ouvre", () => {
  it("une offre d'agrégateur dont le catalogue tient la même annonce sur une page carrière : c'est elle", () => {
    assert.deepEqual(officialTarget(LINKEDIN, { kept: GREENHOUSE }), { ...GREENHOUSE, via: "catalogue" });
  });

  it("l'adresse que la personne a donnée passe devant tout, même pour une offre qui n'est pas d'un agrégateur", () => {
    const chosen = "https://jobs.lever.co/palantir/e27af7ab-41fc-40c9-b31d-02c6cb1c505c";
    assert.deepEqual(officialTarget(LINKEDIN, { chosen, kept: GREENHOUSE }), { url: chosen, source: null, via: "chosen" });
    assert.deepEqual(officialTarget({ url: "https://careers.example.org/jobs/1", source: "custom:manual" }, { chosen }), { url: chosen, source: null, via: "chosen" });
  });

  it("une offre qui n'est PAS d'un agrégateur garde sa propre adresse : la copie du catalogue ne s'y substitue pas", () => {
    assert.equal(officialTarget(GREENHOUSE, { kept: { url: "https://careers.example.org/jobs/1", source: "ats:workday:x" } }), null);
  });

  it("rien de connu : rien n'est inventé — la fiche proposera de le trouver", () => {
    assert.equal(officialTarget(LINKEDIN, {}), null);
    // Une « annonce gardée » qui serait elle-même un agrégateur, ou sans adresse sûre, ne mène nulle part.
    assert.equal(officialTarget(LINKEDIN, { kept: { url: "https://fr.indeed.com/viewjob?jk=abc", source: "indeed" } }), null);
    assert.equal(officialTarget(LINKEDIN, { kept: { url: "http://careers.example.org/jobs/1", source: "ats:x:y" } }), null);
    assert.equal(officialTarget(LINKEDIN, { chosen: "https://www.linkedin.com/jobs/view/1" }), null);
  });
});

describe("l'adresse qu'une personne colle : ce qui est accepté", () => {
  it("une adresse https du site de l'employeur ou de sa plateforme de candidature", () => {
    for (const url of ["https://job-boards.greenhouse.io/pinterest/jobs/7001", "https://careers.sig.com/job/123/Quant-Intern", "https://www.amazon.jobs/en/jobs/2999999/sde-intern"]) {
      assert.equal(officialUrlProblem(url), null, url);
    }
  });

  it("refusée en clair : pas https, un agrégateur, des identifiants dans l'adresse, autre chose qu'une adresse", () => {
    assert.match(officialUrlProblem("http://careers.example.org/jobs/1")!, /https/);
    assert.match(officialUrlProblem("https://www.linkedin.com/jobs/view/1")!, /LinkedIn/);
    assert.match(officialUrlProblem("https://fr.indeed.com/viewjob?jk=abc")!, /Indeed/);
    assert.match(officialUrlProblem("https://user:secret@careers.example.org/jobs/1")!, /adresse/);
    assert.match(officialUrlProblem("pas une adresse")!, /adresse/);
    assert.match(officialUrlProblem("")!, /adresse/);
    assert.match(officialUrlProblem(`https://careers.example.org/${"a".repeat(2100)}`)!, /longue/);
  });
});

describe("les annonces officielles du même employeur, pour que la personne choisisse", () => {
  const offers = [
    { id: "a", title: "Software Engineering Intern 2027 (Dublin)", location: "Dublin, Ireland", url: "https://job-boards.greenhouse.io/pinterest/jobs/1" },
    { id: "b", title: "Machine Learning Intern 2027 (Toronto)", location: "Toronto, Canada", url: "https://job-boards.greenhouse.io/pinterest/jobs/2" },
    { id: "c", title: "Machine Learning Intern 2027 (Dublin)", location: "Dublin, Ireland", url: "https://job-boards.greenhouse.io/pinterest/jobs/3" },
    { id: "d", title: "Senior Counsel, Privacy", location: "San Francisco", url: "https://job-boards.greenhouse.io/pinterest/jobs/4" },
  ];

  it("les plus proches du titre et du lieu d'abord ; l'ordre aide, il ne choisit pas", () => {
    const ranked = rankCandidates({ title: "Machine Learning Intern 2027 (Dublin)", location: "Dublin, County Dublin, Ireland" }, offers);
    assert.deepEqual(ranked.map((o) => o.id), ["c", "b", "a", "d"]);
  });

  it("sans adresse https, une annonce n'est pas proposée", () => {
    const ranked = rankCandidates({ title: "Intern", location: "" }, [{ id: "x", title: "Intern", location: "", url: "" }, offers[0]]);
    assert.deepEqual(ranked.map((o) => o.id), ["a"]);
  });
});

describe("chercher soi-même : Kairo ouvre une recherche, il ne lit rien", () => {
  it("la société et l'intitulé, entre guillemets, sur un moteur de recherche", () => {
    const url = new URL(webSearchUrl({ company: "Susquehanna (SIG)", title: "Quant Trader Intern — 2027" }));
    assert.equal(url.origin + url.pathname, "https://duckduckgo.com/");
    assert.equal(url.searchParams.get("q"), '"Susquehanna (SIG)" "Quant Trader Intern — 2027" careers apply');
  });
});

describe("les annonces du même employeur se cherchent par la clé du catalogue, jamais par ressemblance", () => {
  it("la société de la clé de doublons (091), en préfixe exact — ses caractères spéciaux ne deviennent pas des jokers", () => {
    assert.equal(employerLikeOf("pinterest|machine learning intern 2027|dublin|internship"), "pinterest|%");
    assert.equal(employerLikeOf("c3_ai 100%|intern|paris|internship"), "c3\\_ai 100\\%|%");
  });

  it("pas de clé, ou une clé sans société : aucune recherche", () => {
    for (const key of [null, undefined, "", "|intern|paris|internship", "sans-séparateur"]) assert.equal(employerLikeOf(key), null, String(key));
  });
});

describe("rien à ouvrir : une offre d'agrégateur dont on ne connaît pas le formulaire officiel", () => {
  const linkedin = { url: "https://www.linkedin.com/jobs/view/42", source: "linkedin" };
  const direct = { url: "https://job-boards.greenhouse.io/acme/jobs/42", source: "ats:greenhouse:acme" };

  it("ni adresse donnée, ni même annonce au catalogue : le copilote n'a rien à remplir là-bas", () => {
    assert.equal(nothingToOpen(linkedin, { chosen: null, kept: null }), true);
  });

  it("dès qu'une adresse officielle est connue, il y a quelque chose à ouvrir", () => {
    assert.equal(nothingToOpen(linkedin, { chosen: "https://careers.acme.com/jobs/42", kept: null }), false);
    assert.equal(nothingToOpen(linkedin, { chosen: null, kept: direct }), false);
  });

  it("une offre directe s'ouvre toujours ; et sans savoir (base d'avant la 112, lecture ratée) on ne retient rien", () => {
    assert.equal(nothingToOpen(direct, { chosen: null, kept: null }), false);
    assert.equal(nothingToOpen(linkedin, null), false);
  });
});
