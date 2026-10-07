/** Candidater dans le cloud — profil candidat, chiffrement des réponses sensibles, travaux de la
 * fiche. Logique pure : ce que le serveur accepte du navigateur, et ce que la fiche propose. `npm test`. */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

const P = await import("../apply-profile");
const C = await import("../apply-cloud");
const { NO_APPLY } = await import("../types");
const A = await import("../actions");
const D = await import("../dossier");
const T = await import("../timeline");
const { toDossier } = await import("../data");

type App = import("../types").Application;
type Job = import("../apply-cloud").ApplyJob;

const app = (over: Partial<App>): App => ({
  id: "app-1", opportunityId: "opp-1", status: "saved", appliedAt: null, lastContactAt: null,
  nextAction: null, nextActionDate: null, notes: null, ...NO_APPLY, ...over,
});
const dossier = { fields: [] } as unknown as App["dossier"];
let n = 0;
const job = (over: Partial<Job>): Job => ({
  id: `job-${++n}`, applicationId: "app-1", kind: "dry_run", status: "done", dossierHash: "h1",
  message: null, result: null, captures: [], createdAt: "2026-10-06T10:00:00Z", finishedAt: null, ...over,
});

describe("profil candidat : rien ne passe du navigateur sans être nettoyé", () => {
  it("ne garde que les clés connues, bornées, et les années plausibles", () => {
    const p = P.cleanProfile({
      identity: { first_name: "  Alice ", last_name: "M".repeat(500), email: "a@example.com", country: "ch", role: "admin" },
      education: { graduation_year: "2028", start_year: 12, school: "EPFL" },
      eeo: { gender: "Female" },
      work_authorization: { CH: { authorized: "yes" } },
      spoken_languages: ["French", 3, "", "English"],
      availability: { earliest_start: "2027-06", relocation: "maybe" },
    });
    assert.equal(p.identity.first_name, "Alice");
    assert.equal(p.identity.last_name.length, 80);
    assert.equal(p.identity.country, "CH");
    assert.deepEqual([p.education.graduation_year, p.education.start_year], [2028, null]);
    assert.deepEqual(p.spoken_languages, ["French", "English"]);
    assert.deepEqual([p.availability.earliest_start, p.availability.relocation], ["2027-06", ""]);
    // Les réponses sensibles n'ont pas leur place dans la partie en clair.
    assert.deepEqual(Object.keys(p).sort(), ["availability", "documents", "education", "employment", "identity", "links", "spoken_languages"]);
    assert.equal("role" in p.identity, false);
  });

  it("le CV n'a qu'un nom possible : aucun chemin ne vient du navigateur", () => {
    for (const name of ["../bob/cv.pdf", "/etc/passwd", "autre.pdf", ""]) {
      assert.equal(P.cleanProfile({ documents: { cv_general: name } }).documents.cv_general, "");
    }
    assert.equal(P.cleanProfile({ documents: { cv_general: "cv.pdf" } }).documents.cv_general, "cv.pdf");
  });

  it("une réponse sensible fermée est dans sa liste, sinon « ne pas répondre » ; rien n'est supposé", () => {
    const blank = P.emptySensitive();
    assert.equal(blank.work_authorization.CH.authorized, "");
    assert.equal(blank.eeo.gender, "Decline to self-identify");
    const s = P.cleanSensitive({
      work_authorization: { CH: { authorized: "yes", sponsorship_required: "peut-être" }, FR: { authorized: "yes" }, visitor_visa_required: "no" },
      eeo: { gender: "Female", race: "<script>", veteran: 4 },
    });
    assert.deepEqual(s.work_authorization.CH, { authorized: "yes", sponsorship_required: "" });
    assert.equal("FR" in s.work_authorization, false);
    assert.equal(s.work_authorization.visitor_visa_required, "no");
    assert.deepEqual([s.eeo.gender, s.eeo.race, s.eeo.veteran], ["Female", "Decline to self-identify", "I don't wish to answer"]);
  });

  it("dit ce qui manque pour préparer un dossier", () => {
    assert.deepEqual(P.profileGaps(P.EMPTY_PROFILE), ["prénom", "nom", "e-mail", "CV"]);
    const ready = P.cleanProfile({ identity: { first_name: "A", last_name: "M", email: "a@example.com" }, documents: { cv_general: "cv.pdf" } });
    assert.deepEqual(P.profileGaps(ready), []);
  });

  it("un CV est un PDF de 5 Mo au plus, vérifié sur ses premiers octets", () => {
    const pdf = new TextEncoder().encode("%PDF-1.7");
    assert.equal(P.cvProblem({ type: "application/pdf", size: 1000 }, pdf), null);
    assert.match(P.cvProblem({ type: "application/pdf", size: 1000 }, new TextEncoder().encode("MZ\u0000\u0000\u0000"))!, /PDF/);
    assert.match(P.cvProblem({ type: "image/png", size: 1000 }, pdf)!, /PDF/);
    assert.match(P.cvProblem({ type: "application/pdf", size: 6 * 1024 * 1024 }, pdf)!, /5 Mo/);
  });
});

describe("fiche : ce que le cloud propose, jamais un bouton voué à l'échec", () => {
  it("pas de dossier : ni essai ni envoi", () => {
    const a = C.cloudActions(app({ applyStatus: "queued" }), []);
    assert.deepEqual([a.canDryRun, a.canSend, a.sendHint], [false, false, null]);
  });

  it("dossier prêt mais pas validé : essai possible, l'envoi dit ce qu'il attend", () => {
    const a = C.cloudActions(app({ applyStatus: "ready", dossier, dossierHash: "h1" }), [], true);
    assert.deepEqual([a.canDryRun, a.canSend], [true, false]);
    assert.match(a.sendHint!, /valide le dossier/);
  });

  it("dossier validé : l'envoi attend un essai sans écart SUR CE dossier", () => {
    const validated = app({ applyStatus: "approved", dossier, dossierHash: "h2" });
    assert.match(C.cloudActions(validated, [], true)!.sendHint!, /lance d'abord un essai/);
    const old = job({ result: { ok: true }, dossierHash: "h1" });
    assert.equal(C.cloudActions(validated, [old], true).canSend, false);
    const gaps = job({ result: { ok: false, gaps: 2 }, dossierHash: "h2" });
    assert.match(C.cloudActions(validated, [gaps], true).sendHint!, /règle les écarts/);
    const clean = job({ result: { ok: true }, dossierHash: "h2" });
    const a = C.cloudActions(validated, [clean, gaps], true);
    assert.deepEqual([a.canSend, a.sendHint], [true, null]);
  });

  it("v1 : le cloud n'envoie pas — un dossier validé et vérifié renvoie à la page de l'annonce", () => {
    assert.equal(C.CLOUD_SEND_OPEN, false);
    const validated = app({ applyStatus: "approved", dossier, dossierHash: "h2" });
    const clean = job({ result: { ok: true }, dossierHash: "h2" });
    const a = C.cloudActions(validated, [clean]);
    assert.deepEqual([a.canSend, a.canDryRun], [false, true]);
    assert.match(a.sendHint!, /page de l'annonce.*n'envoie pas à ta place/);
    // Avant cela, aucune promesse d'envoi n'est faite.
    assert.equal(C.cloudActions(app({ applyStatus: "ready", dossier, dossierHash: "h2" }), []).sendHint, null);
    assert.equal(C.cloudActions(validated, []).sendHint, null);
  });

  it("un travail en cours bloque tout le reste", () => {
    const running = job({ status: "running" });
    const a = C.cloudActions(app({ applyStatus: "approved", dossier, dossierHash: "h1" }), [running, job({ result: { ok: true } })]);
    assert.deepEqual([a.busy?.id, a.canDryRun, a.canSend], [running.id, false, false]);
  });

  it("une candidature envoyée ne propose plus rien", () => {
    const a = C.cloudActions(app({ applyStatus: "submitted", dossier, dossierHash: "h1" }), [job({ kind: "send" })]);
    assert.deepEqual([a.canDryRun, a.canSend, a.sendHint], [false, false, null]);
  });

  it("chaque issue se dit en une phrase, sans jargon", () => {
    assert.match(C.jobView(job({ status: "queued" })).line, /En attente/);
    assert.match(C.jobView(job({ result: { ok: true } })).line, /sans écart\. Rien n'a été envoyé/);
    const v = C.jobView(job({ result: { ok: false, gaps: 3, captcha: true } }));
    assert.equal(v.tone, "warn");
    assert.match(v.line, /3 champs à régler.*anti-robot.*Rien n'a été envoyé/);
    assert.equal(C.jobView(job({ status: "needs_human", message: "À toi de finir." })).line, "À toi de finir.");
    assert.equal(C.jobView(job({ kind: "send" })).line, "Candidature envoyée.");
    assert.equal(C.jobView(job({ status: "failed", message: null })).tone, "error");
  });

  it("lit une ligne de la base sans faire confiance à sa forme", () => {
    const j = C.toApplyJob({ id: "j", application_id: "a", kind: "dry_run", status: "done", dossier_hash: null, message: null, result: "x", captures: ["u/a/b.png", 3], created_at: "t", finished_at: null });
    assert.deepEqual([j.result, j.captures], [null, ["u/a/b.png"]]);
  });
});

describe("un compte du cloud ne lit jamais « sur ton Mac »", () => {
  const GH = { source: "ats:greenhouse:acme", url: "https://job-boards.greenhouse.io/acme/jobs/1" };
  const open = { key: "q_open", label: "Citizenship", field_name: "q_open", type: "input_text", required: true, kind: "sensitive", value: "", source: "profile:(local)", confidence: "high", flag: "sensitive", answered: false, profile_key: "eeo.citizenship" };
  const name = { key: "first_name", label: "First Name", field_name: "first_name", type: "input_text", required: true, kind: "known", value: "Alice", source: "profile:identity.first_name", confidence: "high", flag: null };
  const built = (fields: unknown[]) =>
    toDossier({ version: 1, job: { provider: "greenhouse", board: "acme", gh_id: "1", title: "SWE", company: "Acme", location: "Zurich", url: null, employment_type: null, duration: null, apply_urls: [] }, eligibility: { verdict: "ok", reasons: [], forced: false }, fields, empty: [], profile_missing: [], generated_at: "2026-10-06T08:00:00+00:00", hash: "h" })!;
  const MAC = /Mac|Terminal|profile\.yaml|profil local|Claude/;

  it("dossier validé : l'action principale lance l'essai dans le cloud, pas une commande à copier", () => {
    const validated = app({ applyStatus: "approved", dossier: built([name]), dossierHash: "h", approvedAt: "2026-10-06T09:00:00Z" });
    assert.equal(A.ficheActions(GH, validated, [], { canLinkNetwork: false, cloud: true }).primary, "cloud_dry_run");
    assert.equal(A.ficheActions(GH, validated, [], { canLinkNetwork: false }).primary, "copy_dry_run");
    assert.doesNotMatch(D.dossierSummary(validated, "cloud")!.line, MAC);
    assert.doesNotMatch(T.nextActionFor({ ...validated, currentStep: "prep_approved" }, [], "2026-10-06", "cloud")!.label, MAC);
    assert.match(T.nextActionFor({ ...validated, currentStep: "prep_approved" }, [], "2026-10-06")!.label, /Mac/);
  });

  it("préparation, envoi, réponse manquante : chaque texte renvoie à Réglages, jamais à un fichier", () => {
    assert.doesNotMatch(D.dossierSummary(app({ applyStatus: "queued" }), "cloud")!.line, MAC);
    assert.doesNotMatch(D.dossierSummary(app({ applyStatus: "submitting", dossier: built([name]) }), "cloud")!.line, MAC);
    const drafted = app({ applyStatus: "drafted", dossier: built([name, open]) });
    const view = D.dossierSummary(drafted, "cloud")!.views.find((v) => v.f.key === "q_open")!;
    assert.match(D.issueLabel(view, "cloud"), /Réglages/);
    assert.match(D.localHelp(view.f, "cloud"), /Réglages/);
    assert.doesNotMatch(D.issueLabel(view, "cloud") + D.localHelp(view.f, "cloud"), MAC);
    // Le propriétaire garde ses textes.
    assert.match(D.issueLabel(view), /profile\.yaml/);
  });
});
