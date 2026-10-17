import assert from "node:assert/strict";
import { test } from "node:test";
import { unhandledPlatform } from "./platform.ts";

test("une plateforme d'ATS connue que le copilote ne remplit pas encore (point 31, Workday)", () => {
  assert.equal(unhandledPlatform("https://nvidia.wd5.myworkdayjobs.com/en-US/NVIDIAExternalCareerSite/job/US-CA-Santa-Clara/System-Software-Engineering-Intern_JR2000000"), "workday");
});

test("celles qu'il remplit, et un site d'employeur (mode générique au clic) : rien à dire", () => {
  for (const url of [
    "https://job-boards.greenhouse.io/acme/jobs/1",
    "https://jobs.lever.co/acme/42/apply",
    "https://jobs.ashbyhq.com/acme/0b5e/application",
    "https://www.janestreet.com/join-jane-street/apply/1/",
    // Eightfold : le mode générique, après la connexion de la personne (Millennium, 13/10) ;
    // SmartRecruiters : rien n'a été constaté dans ce test, il garde le mode générique.
    "https://jobs.smartrecruiters.com/Acme/123-intern",
    "https://acme.eightfold.ai/careers/job/123",
    "",
    null,
  ]) {
    assert.equal(unhandledPlatform(url), null, String(url));
  }
});
