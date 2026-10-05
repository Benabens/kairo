/**
 * Démonstration de Candidater dans le cloud sur les fixtures (`KAIRO_DEMO_APPLY_CLOUD=1`, hors
 * production) : une offre Greenhouse suivie, avec un dossier prêt à relire, pour voir et tester
 * la fiche sans base ni exécuteur. À part de mock-data.ts : les fixtures de l'app n'en dépendent pas.
 */
import { toDossier, type BootstrapData } from "./data";
import { NO_APPLY, type Application, type Opportunity } from "./types";

const field = (key: string, label: string, value: string, extra: Record<string, unknown> = {}) => ({
  key, label, field_name: key, type: "input_text", required: true, kind: "known", value,
  source: "profile:identity", confidence: "high", flag: null, ...extra,
});

const DOSSIER = {
  version: 1,
  job: {
    provider: "greenhouse", board: "northwind", gh_id: "4000001", title: "Software Engineer Intern",
    company: "Northwind Labs", location: "Zurich, Switzerland", url: null,
    employment_type: "Internship", duration: "June-September", apply_urls: [],
  },
  eligibility: { verdict: "ok", reasons: [], forced: false },
  fields: [
    field("first_name", "First Name", "Alice"),
    field("last_name", "Last Name", "Martin"),
    field("email", "Email", "alice@example.com"),
    field("resume", "Resume/CV", "cv.pdf", { type: "input_file", kind: "file", filename: "cv.pdf" }),
    field("q_school", "School", "EPFL"),
    field("q_visa", "Will you require visa sponsorship?", "No", {
      type: "multi_value_single_select", kind: "sensitive", source: "profile:(local)", flag: "sensitive",
      options: ["Yes", "No"], answered: true, profile_key: "work_authorization.CH.sponsorship_required",
    }),
  ],
  empty: [], profile_missing: [], generated_at: "2026-10-05T18:00:00+00:00", hash: "demo-hash-1",
};

export function withApplyCloudDemo(mock: BootstrapData): BootstrapData {
  const base = mock.opportunities[0];
  if (!base) return mock;
  const opp: Opportunity = {
    ...base, id: "op-demo-cloud", title: "Software Engineer Intern", company: "Northwind Labs",
    location: "Zurich, Switzerland", source: "ats:greenhouse:northwind",
    url: "https://job-boards.greenhouse.io/northwind/jobs/4000001",
  };
  const app: Application = {
    id: "app-op-demo-cloud", opportunityId: opp.id, status: "saved", appliedAt: null, lastContactAt: null,
    nextAction: null, nextActionDate: null, notes: null, ...NO_APPLY,
    applyStatus: "ready", dossier: toDossier(DOSSIER), dossierHash: DOSSIER.hash,
  };
  return {
    ...mock,
    user: { ...mock.user, cloud: true },
    opportunities: [opp, ...mock.opportunities],
    applications: [app, ...mock.applications],
  };
}
