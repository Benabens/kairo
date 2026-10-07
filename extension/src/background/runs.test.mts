import assert from "node:assert/strict";
import { test } from "node:test";
import type { RunSummary } from "@kairo/lib/copilot";
import { runForJob } from "./runs.ts";

const run = (id: string, openUrl: string | null, formUrl: string | null = null): RunSummary => ({
  id, applicationId: `app-${id}`, batchId: null, position: 0, state: "queued", blockedReason: null, provider: null,
  openUrl, formUrl, stepIndex: 0, stepCount: null, counts: null, job: { title: null, company: null, location: null }, createdAt: "2026-10-07T10:00:00Z",
});

test("le remplissage est retrouvé par l'identifiant de l'annonce, quelle que soit la forme de l'adresse", () => {
  const runs = [
    run("a", "https://boards.greenhouse.io/embed/job_app?for=pinterest&token=7838577"),
    run("b", "https://job-boards.greenhouse.io/acme/jobs/4012345"),
    run("c", "https://www.linkedin.com/jobs/view/1", "https://job-boards.eu.greenhouse.io/doctolib/jobs/555?gh_jid=555"),
  ];
  assert.equal(runForJob(runs, "pinterest/7838577")?.id, "a");
  assert.equal(runForJob(runs, "acme/4012345")?.id, "b");
  assert.equal(runForJob(runs, "doctolib/555")?.id, "c");
  assert.equal(runForJob(runs, "acme/999"), null);
});

test("deux remplissages pour la même annonce : aucun n'est choisi", () => {
  const url = "https://job-boards.greenhouse.io/acme/jobs/4012345";
  assert.equal(runForJob([run("a", url), run("b", url)], "acme/4012345"), null);
});
