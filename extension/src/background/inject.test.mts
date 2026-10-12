import assert from "node:assert/strict";
import { test } from "node:test";
import { needsInjection } from "./inject.ts";

// Ce que le manifeste déclare aujourd'hui (`content_scripts[].matches`).
const DECLARED = ["https://*.greenhouse.io/*"];

test("une page d'un domaine déclaré est déjà servie par le script du manifeste : pas de seconde injection", () => {
  assert.equal(needsInjection("https://job-boards.greenhouse.io/embed/job_app?for=pinterest&token=8214745", DECLARED), false);
  assert.equal(needsInjection("https://job-boards.eu.greenhouse.io/jetbrains/jobs/4932739101", DECLARED), false);
  // `*.hôte` couvre aussi l'hôte nu (motifs de Chrome).
  assert.equal(needsInjection("https://greenhouse.io/", DECLARED), false);
});

test("formulaire hébergé par l'employeur : le clic sur l'icône y pose le script", () => {
  assert.equal(needsInjection("https://www.janestreet.com/join-jane-street/apply/8589868002/?gh_jid=8589868002", DECLARED), true);
  // Un hôte qui ne fait que ressembler à un domaine déclaré n'est pas déclaré.
  assert.equal(needsInjection("https://greenhouse.io.evil.example/embed/job_app", DECLARED), true);
  assert.equal(needsInjection("https://notgreenhouse.io/x", DECLARED), true);
  // Déclaré pour le banc : servi par le manifeste, donc plus d'injection.
  assert.equal(needsInjection("https://www.janestreet.com/join-jane-street/apply/8589868002/", [...DECLARED, "https://www.janestreet.com/*"]), false);
  assert.equal(needsInjection("https://jobs.janestreet.com/x", [...DECLARED, "https://www.janestreet.com/*"]), true);
});

test("jamais ailleurs que sur une page https : pages du navigateur, de l'extension, fichiers, adresse inconnue", () => {
  for (const url of ["chrome://extensions/", "chrome-extension://abc/panel.html", "file:///tmp/form.html", "http://www.janestreet.com/", "about:blank", "", undefined]) {
    assert.equal(needsInjection(url, DECLARED), false, String(url));
  }
});

test("jamais de script posé sur un agrégateur, même au clic sur l'icône", () => {
  const declared = ["https://*.greenhouse.io/*"];
  assert.equal(needsInjection("https://www.linkedin.com/jobs/view/123", declared), false);
  assert.equal(needsInjection("https://ch.indeed.com/viewjob?jk=1", declared), false);
  // Un portail maison, lui, reçoit le script au clic (c'est ce clic qui donne l'accès à l'onglet).
  assert.equal(needsInjection("https://careers.example.org/apply/42", declared), true);
});
