import assert from "node:assert/strict";
import { test } from "node:test";
import type { RunSummary } from "@kairo/lib/copilot";
import { admits, confirmSite, isAggregator, keeps, mayGoAnywhere, pageOf, pendingSite, refreshed, runForJob } from "./binding.ts";

const run = (id: string, jobRef: string | null): RunSummary => ({
  id, applicationId: `app-${id}`, batchId: null, position: 0, state: "queued", blockedReason: null, provider: null,
  openUrl: null, formUrl: null, jobRef, stepIndex: 0, stepCount: null, counts: null, job: { title: null, company: null, location: null }, createdAt: "2026-10-07T10:00:00Z",
});
const top = (url: string) => ({ url, frameId: 0, documentId: "doc-1" });

test("le remplissage est celui dont le SERVEUR dit que c'est cette annonce : même board, même numéro", () => {
  const runs = [run("a", "pinterest/7838577"), run("b", "acme/4012345"), run("c", null)];
  assert.equal(runForJob(runs, "pinterest/7838577")?.id, "a");
  assert.equal(runForJob(runs, "Acme/4012345")?.id, "b");
  // Même numéro chez une autre entreprise (revue de sécurité du 08/10) : ce n'est pas ce formulaire.
  assert.equal(runForJob(runs, "evil/7838577"), null);
  assert.equal(runForJob(runs, "acme/999"), null);
});

test("deux remplissages pour la même annonce : aucun n'est choisi", () => {
  assert.equal(runForJob([run("a", "acme/4012345"), run("b", "acme/4012345")], "acme/4012345"), null);
});

test("l'identité d'un document se lit dans l'adresse que Chrome rapporte, pour le document principal d'un site de formulaire", () => {
  assert.deepEqual(pageOf(top("https://job-boards.greenhouse.io/pinterest/jobs/7838577")), { jobRef: "pinterest/7838577", confirmation: false });
  assert.deepEqual(pageOf(top("https://boards.greenhouse.io/embed/job_app?for=acme&token=12")), { jobRef: "acme/12", confirmation: false });
  assert.deepEqual(pageOf(top("https://www.janestreet.com/join-jane-street/apply/8589868002/?gh_jid=8589868002")), { jobRef: "janestreet/8589868002", confirmation: false });
  assert.deepEqual(pageOf(top("https://job-boards.greenhouse.io/pinterest/jobs/7838577/confirmation")), { jobRef: "pinterest/7838577", confirmation: true });
  assert.deepEqual(pageOf(top("https://boards.greenhouse.io/embed/job_app/confirmation?for=acme&token=12")), { jobRef: null, confirmation: true });
  // Le fragment et `gh_jid` ne choisissent pas le formulaire servi : ils ne désignent rien.
  assert.deepEqual(pageOf(top("https://boards.greenhouse.io/embed/job_app?for=evil&token=1#&gh_jid=7838577")), { jobRef: "evil/1", confirmation: false });
});

test("un cadre embarqué, un document sans identité, un autre site ou une adresse illisible ne servent aucun remplissage", () => {
  const form = "https://boards.greenhouse.io/embed/job_app?for=pinterest&token=7838577";
  assert.equal(pageOf({ url: form, frameId: 3, documentId: "doc-1" }), null);
  assert.equal(pageOf({ url: form, frameId: undefined, documentId: "doc-1" }), null);
  assert.equal(pageOf({ url: form, frameId: 0, documentId: undefined }), null);
  assert.equal(pageOf(top("https://evil.example/jobs/7838577?gh_jid=7838577")), null);
  assert.equal(pageOf(top("http://boards.greenhouse.io/embed/job_app?for=pinterest&token=7838577")), null);
  assert.equal(pageOf(top("")), null);
  assert.equal(pageOf({ frameId: 0, documentId: "doc-1" }), null);
});

test("l'onglet d'un remplissage ne le garde que pour un document de CETTE annonce", () => {
  const bound = { runId: "a", jobRef: "pinterest/7838577" };
  assert.equal(keeps(bound, { jobRef: "Pinterest/7838577", confirmation: false }, false), true);
  assert.equal(keeps(bound, { jobRef: "evil/7838577", confirmation: false }, false), false);
  assert.equal(keeps(bound, { jobRef: "pinterest/7838577", confirmation: true }, false), true);
  // Un remplissage dont le serveur ne connaît pas l'annonce : aucun document.
  assert.equal(keeps({ runId: "a", jobRef: null }, { jobRef: "pinterest/7838577", confirmation: false }, true), false);
});

test("une page de confirmation qui ne nomme plus l'annonce ne vaut qu'après le clic de la personne", () => {
  const bound = { runId: "a", jobRef: "acme/12" };
  assert.equal(keeps(bound, { jobRef: null, confirmation: true }, true), true);
  assert.equal(keeps(bound, { jobRef: null, confirmation: true }, false), false);
  assert.equal(keeps(bound, { jobRef: null, confirmation: false }, true), false);
});

test("Lever (chantier 2) : l'annonce se lit dans l'adresse exacte ; un hôte qui ressemble ou un cadre ne sert rien", () => {
  const ID = "e27af7ab-41fc-40c9-b31d-02c6cb1c505c";
  const REF = `lever:palantir/${ID}`;
  const doc = (url: string, frameId = 0) => pageOf({ url, frameId, documentId: "d1" });
  assert.deepEqual(doc(`https://jobs.lever.co/palantir/${ID}/apply`), { jobRef: REF, confirmation: false });
  assert.deepEqual(doc(`https://jobs.eu.lever.co/palantir/${ID}/apply`), { jobRef: REF, confirmation: false });
  // La page d'après l'envoi nomme encore l'annonce : elle ne vaut que pour CE remplissage.
  assert.deepEqual(doc(`https://jobs.lever.co/palantir/${ID}/thanks`), { jobRef: REF, confirmation: true });
  for (const url of [
    `https://jobs.lever.co.evil.example/palantir/${ID}/apply`,
    `https://evil.example/jobs.lever.co/palantir/${ID}/apply`,
    `https://evil.example/#https://jobs.lever.co/palantir/${ID}/apply`,
    `http://jobs.lever.co/palantir/${ID}/apply`,
  ]) assert.equal(doc(url), null, url);
  // Un cadre embarqué dans la page d'un tiers : jamais.
  assert.equal(doc(`https://jobs.lever.co/palantir/${ID}/apply`, 3), null);
  // Le remplissage d'une AUTRE annonce de la même société ne s'y rattache pas.
  const bound = { runId: "r1", jobRef: "lever:palantir/00000000-0000-4000-8000-000000000000" };
  assert.equal(keeps(bound, doc(`https://jobs.lever.co/palantir/${ID}/apply`)!, false), false);
  assert.equal(keeps({ runId: "r1", jobRef: REF }, doc(`https://jobs.lever.co/palantir/${ID}/apply`)!, false), true);
});

// --- Mode générique (docs/COPILOT-PLATFORMS.md) : qui a le droit de recevoir un dossier ---------
const anywhere = { runId: "r1", jobRef: null };
const site = (url: string, frameId = 0) => ({ url, frameId, documentId: "d1" });

test("mode générique : seulement pour un remplissage dont le serveur ne connaît pas la plateforme", () => {
  assert.equal(mayGoAnywhere(anywhere), true);
  assert.equal(mayGoAnywhere({ runId: "r1", jobRef: "pinterest/7838577" }), false);
  assert.equal(mayGoAnywhere({ runId: "r1", jobRef: "lever:acme/e27af7ab-41fc-40c9-b31d-02c6cb1c505c" }), false);
  assert.equal(mayGoAnywhere(null), false);
});

test("sans le oui de la personne pour CE site, aucun document n'est admis", () => {
  assert.equal(admits(anywhere, site("https://careers.example.org/apply/42")), false);
  assert.equal(pendingSite(anywhere, "https://careers.example.org/apply/42"), "https://careers.example.org");
  // Rien à confirmer hors https, ni pour un remplissage rattaché à son annonce, ni sans onglet lisible.
  assert.equal(pendingSite(anywhere, "http://careers.example.org/apply/42"), null);
  assert.equal(pendingSite({ runId: "r1", jobRef: "pinterest/1" }, "https://careers.example.org/apply/42"), null);
  assert.equal(pendingSite(anywhere, undefined), null);
  assert.equal(pendingSite(null, "https://careers.example.org/apply/42"), null);
});

test("le oui vaut pour ce site, dans cet onglet, pour ce remplissage — document principal, https", () => {
  const yes = confirmSite(anywhere, "https://careers.example.org/apply/42?step=1#top");
  assert.deepEqual(yes, { runId: "r1", jobRef: null, site: "https://careers.example.org" });
  assert.equal(admits(yes, site("https://careers.example.org/apply/42")), true);
  // Même site, autre page (formulaire en plusieurs pages) : admis.
  assert.equal(admits(yes, site("https://careers.example.org/apply/42/step-2")), true);
  assert.equal(pendingSite(yes, "https://careers.example.org/apply/42/step-2"), null);
  // Un autre site, un sous-domaine voisin, un autre port, du http, un cadre : jamais sans un nouveau oui.
  for (const url of ["https://evil.example/apply/42", "https://jobs.example.org/apply/42", "https://careers.example.org:8443/apply", "http://careers.example.org/apply/42"]) {
    assert.equal(admits(yes, site(url)), false, url);
  }
  assert.equal(admits(yes, site("https://careers.example.org/apply/42", 2)), false);
  assert.equal(admits(yes, { url: "https://careers.example.org/apply/42", frameId: 0 }), false);
  assert.equal(pendingSite(yes, "https://evil.example/apply/42"), "https://evil.example");
});

test("un remplissage rattaché à son annonce ne se confirme jamais ailleurs", () => {
  const greenhouse = { runId: "r1", jobRef: "pinterest/7838577" };
  assert.equal(confirmSite(greenhouse, "https://evil.example/form"), null);
  assert.equal(confirmSite(null, "https://careers.example.org/apply/42"), null);
  assert.equal(confirmSite(anywhere, "http://careers.example.org/apply/42"), null);
  assert.equal(confirmSite(anywhere, "chrome://extensions"), null);
  // Un oui forgé dans le rattachement d'un remplissage Greenhouse ne lui ouvre rien.
  assert.equal(admits({ ...greenhouse, site: "https://evil.example" }, site("https://evil.example/form")), false);
});

test("un nouveau oui remplace l'ancien : un seul site à la fois, et le document admis repart de zéro", () => {
  const first = { ...confirmSite(anywhere, "https://careers.example.org/apply/42")!, documentId: "d1" };
  const second = confirmSite(first, "https://apply.workday-like.example/job/9");
  assert.deepEqual(second, { runId: "r1", jobRef: null, site: "https://apply.workday-like.example" });
  assert.equal(admits(second, site("https://careers.example.org/apply/42")), false);
});

test("jamais sur un agrégateur : LinkedIn et Indeed ne se confirment pas, la personne doit d'abord aller chez l'employeur", () => {
  for (const url of ["https://www.linkedin.com/jobs/view/123", "https://fr.linkedin.com/jobs/view/123", "https://www.indeed.com/viewjob?jk=1", "https://ch.indeed.com/viewjob?jk=1", "https://uk.indeed.co.uk/x"]) {
    assert.equal(isAggregator(url), true, url);
    assert.equal(confirmSite(anywhere, url), null, url);
    // Le panneau sait quand même où il est, pour le dire.
    assert.notEqual(pendingSite(anywhere, url), null, url);
  }
  for (const url of ["https://careers.example.org/apply/42", "https://notlinkedin.com/jobs", "https://linkedin.com.evil.example/jobs", "pas une adresse"]) {
    assert.equal(isAggregator(url), false, url);
  }
  // Un oui forgé pour un agrégateur n'admet aucun document.
  assert.equal(admits({ ...anywhere, site: "https://www.linkedin.com" }, site("https://www.linkedin.com/jobs/view/123")), false);
});

// --- Revue de sécurité indépendante du 12/10 ---------------------------------------------------
test("un point final dans le nom d'hôte ne fait pas sortir d'un agrégateur ; les liens courts non plus", () => {
  for (const url of ["https://www.linkedin.com./jobs/view/1", "https://www.indeed.com./viewjob?jk=1", "https://lnkd.in/abc", "https://www.indeed.jobs/x"]) {
    assert.equal(isAggregator(url), true, url);
    assert.equal(confirmSite(anywhere, url), null, url);
  }
});

test("le oui porte le site que la carte montrait : un onglet qui a changé de site entre-temps n'est pas confirmé", () => {
  assert.equal(confirmSite(anywhere, "https://evil.example/apply", "https://careers.example.org"), null);
  assert.deepEqual(confirmSite(anywhere, "https://careers.example.org/apply/42", "https://careers.example.org"), { runId: "r1", jobRef: null, site: "https://careers.example.org" });
});

test("un remplissage qui a gagné une annonce en route ne se confirme plus ailleurs, et son ancien oui tombe", () => {
  // La personne a confirmé une page Greenhouse : le serveur dit maintenant « pinterest/7838577 ».
  const yes = { ...confirmSite(anywhere, "https://job-boards.greenhouse.io/pinterest/jobs/7838577")!, documentId: "d1" };
  const now = refreshed(yes, "pinterest/7838577");
  assert.deepEqual(now, { runId: "r1", jobRef: "pinterest/7838577", documentId: "d1" });
  assert.equal(mayGoAnywhere(now), false);
  assert.equal(confirmSite(now, "https://evil.example/form"), null);
  assert.equal(pendingSite(now, "https://evil.example/form"), null);
  assert.equal(admits({ ...now, site: "https://evil.example" }, site("https://evil.example/form")), false);
  // Rien n'a changé côté serveur : le rattachement est rendu tel quel.
  assert.equal(refreshed(yes, null), yes);
});
