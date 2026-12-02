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
    assert.deepEqual(Object.keys(p).sort(), ["application", "availability", "documents", "education", "employment", "identity", "links", "research", "role_preference", "skills", "spoken_languages"]);
    assert.equal("role" in p.identity, false);
  });

  it("préférence de rôle : des mots, dans l'ordre, sans vide ni doublon (série du 13/10, point 22)", () => {
    const p = P.cleanProfile({ role_preference: ["  quant ", "", 4, "Quant", "software engineering", "x".repeat(200)] });
    assert.deepEqual(p.role_preference.slice(0, 2), ["quant", "software engineering"]);
    assert.equal(p.role_preference[2].length, 60);
    assert.deepEqual(P.cleanProfile({ role_preference: "quant" }).role_preference, []);
    assert.equal(P.cleanProfile({ role_preference: Array.from({ length: 40 }, (_, i) => `poste ${i}`) }).role_preference.length, 12);
  });

  it("notes : la moyenne telle qu'elle l'écrit, et SES tables de conversion — bien formées ou ignorées (point 18)", () => {
    const uk = { name: "mon école", to: "uk", points: [[5.25, "first"], [4.75, "2:1"], [4.25, "2:2"]] };
    const percent = { name: "mon école", to: 100, points: [[4, 50], [5, 70], [6, 100]] };
    const p = P.cleanProfile({ education: { gpa: " 4.61 / 6 ", gpa_tables: [uk, percent] } });
    assert.equal(p.education.gpa, "4.61 / 6");
    assert.deepEqual(p.education.gpa_tables, [uk, percent]);
    for (const bad of [
      { to: "uk", points: [[5, "first"]] }, // un seul seuil
      { to: "uk", points: [[5, "excellent"], [4, "2:1"]] }, // mention inconnue
      { to: "uk", points: [[4, "first"], [5, "2:1"]] }, // une meilleure mention plus bas
      { to: "uk", points: [[5, "first"], [5, "2:1"]] }, // même seuil
      { to: 100, points: [[4, 50]] },
      { to: 100, points: [[4, 50], [4, 60]] }, // même note d'origine
      { to: 100, points: [[4, 50], [5, 140]] }, // au-dessus de l'échelle
      { to: -3, points: [[4, 1], [5, 2]] },
      { to: "us", points: [[4, 1], [5, 2]] },
      "uk",
    ]) assert.deepEqual(P.cleanProfile({ education: { gpa_tables: [bad] } }).education.gpa_tables, [], JSON.stringify(bad));
  });

  it("tables de conversion : de ce qu'elle saisit à la table, et retour", () => {
    assert.deepEqual(P.ukTable({ first: 5.25, "2:1": 4.75, "2:2": null, third: 4 }), { name: "", to: "uk", points: [[5.25, "first"], [4.75, "2:1"], [4, "third"]] });
    assert.equal(P.ukTable({ first: 5.25, "2:1": null, "2:2": null, third: null }), null);
    assert.equal(P.ukTable({ first: 4, "2:1": 5, "2:2": null, third: null }), null);
    assert.deepEqual(P.percentTable([[4, 50], [null, 70], [6, 100]]), { name: "", to: 100, points: [[4, 50], [6, 100]] });
    assert.equal(P.percentTable([[4, 50], [null, null]]), null);
    const tables = [P.ukTable({ first: 5.25, "2:1": 4.75, "2:2": null, third: null })!, P.percentTable([[4, 50], [6, 100]])!, { name: "barème", to: 4, points: [[6, 4], [4, 3]] as [number, number][] }];
    assert.deepEqual(P.ukThresholds(tables), { first: 5.25, "2:1": 4.75, "2:2": null, third: null });
    assert.deepEqual(P.percentPoints(tables), [[4, 50], [6, 100]]);
    // Remplacer une table laisse les autres (une table vers 4, écrite ailleurs, n'est pas perdue).
    assert.deepEqual(P.withTable(tables, "uk", null).map((t) => t.to), [100, 4]);
    assert.deepEqual(P.withTable(tables, 100, P.percentTable([[4, 55], [6, 100]])).find((t) => t.to === 100)?.points[0], [4, 55]);
  });

  it("les faits ajoutés le 13/10 : mois d'études, lycée, semestre, provenance, proche chez l'employeur", () => {
    const p = P.cleanProfile({
      education: { start_month: "9", graduation_month: 7, high_school: "  Lycée Kléber, Strasbourg ", high_school_country: "France", high_school_year: 2024 },
      availability: { semester_end: "2027-07-10", next_semester_start: "2027-09-13" },
      application: { heard_from: " LinkedIn ", relative_at_employer: "no", religion: "x" },
    });
    assert.deepEqual([p.education.start_month, p.education.graduation_month], [9, 7]);
    assert.deepEqual([p.education.high_school, p.education.high_school_country, p.education.high_school_year], ["Lycée Kléber, Strasbourg", "France", 2024]);
    assert.deepEqual([p.availability.semester_end, p.availability.next_semester_start], ["2027-07-10", "2027-09-13"]);
    assert.deepEqual(p.application, { heard_from: "LinkedIn", relative_at_employer: "no" });
    // Un mois hors de l'année, une date mal formée, un « peut-être » : rien n'est gardé, rien n'est supposé.
    const bad = P.cleanProfile({
      education: { start_month: 13, graduation_month: "juin" },
      availability: { semester_end: "10/07/2027", next_semester_start: "2027-13-40" },
      application: { relative_at_employer: "peut-être" },
    });
    assert.deepEqual([bad.education.start_month, bad.education.graduation_month], [null, null]);
    assert.deepEqual([bad.availability.semester_end, bad.availability.next_semester_start, bad.application.relative_at_employer], ["", "", ""]);
    assert.deepEqual(P.EMPTY_PROFILE.application, { heard_from: "", relative_at_employer: "" });
  });

  it("le CV n'a qu'un nom possible : aucun chemin ne vient du navigateur", () => {
    for (const name of ["../bob/cv.pdf", "/etc/passwd", "autre.pdf", ""]) {
      assert.equal(P.cleanProfile({ documents: { cv_general: name } }).documents.cv_general, "");
    }
    assert.equal(P.cleanProfile({ documents: { cv_general: "cv.pdf" } }).documents.cv_general, "cv.pdf");
  });

  it("une réponse sensible fermée est dans sa liste, sinon rien ; rien n'est supposé", () => {
    const blank = P.emptySensitive();
    assert.equal(blank.work_authorization.CH.authorized, "");
    const s = P.cleanSensitive({
      work_authorization: { CH: { authorized: "yes", sponsorship_required: "peut-être" }, FR: { authorized: "yes" }, visitor_visa_required: "no" },
      eeo: { gender: "Female", race: "<script>", veteran: 4 },
      eeo_explicit: true,
    });
    assert.deepEqual(s.work_authorization.CH, { authorized: "yes", sponsorship_required: "" });
    assert.equal("FR" in s.work_authorization, false);
    assert.equal(s.work_authorization.visitor_visa_required, "no");
    assert.deepEqual([s.eeo.gender, s.eeo.race, s.eeo.veteran], ["Female", "", ""]);
  });

  it("questions de diversité : « ne pas répondre » se choisit, il n'est jamais écrit par défaut (décision du 13/10)", () => {
    // Un profil neuf n'a répondu à rien : chaque question lui sera posée.
    assert.deepEqual(Object.values(P.emptySensitive().eeo), ["", "", "", "", ""]);
    // Ne pas répondre est une réponse de chaque liste, à choisir comme les autres.
    for (const key of P.EEO_KEYS) assert.ok(P.EEO_OPTIONS[key].includes(P.EEO_DECLINE[key]), key);
    const chosen = P.cleanSensitive({ eeo: { gender: P.EEO_DECLINE.gender, race: "White", hispanic: "No" }, eeo_explicit: true });
    assert.deepEqual([chosen.eeo.gender, chosen.eeo.race, chosen.eeo.hispanic, chosen.eeo.veteran], ["Decline to self-identify", "White", "No", ""]);
    // Ce qui est enregistré dit que ces réponses ont été choisies (le cerveau lit cette marque).
    assert.equal(chosen.eeo_explicit, true);
    // Un chiffré d'avant : le refus que Réglages y écrivait d'office n'est pas sa réponse ; ses vraies réponses restent.
    const legacy = P.cleanSensitive({ eeo: { gender: "Male", race: "Decline to self-identify", veteran: "I don't wish to answer", disability: "I do not want to answer", hispanic: "Decline to self-identify" } });
    assert.deepEqual(legacy.eeo, { gender: "Male", race: "", hispanic: "", veteran: "", disability: "" });
    assert.equal(legacy.eeo_explicit, true);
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

  it("v1 : le cloud n'envoie pas — un dossier validé et vérifié se finit sur la page, par la personne", () => {
    assert.equal(C.CLOUD_SEND_OPEN, false);
    const validated = app({ applyStatus: "approved", dossier, dossierHash: "h2" });
    const clean = job({ result: { ok: true }, dossierHash: "h2" });
    const a = C.cloudActions(validated, [clean]);
    assert.deepEqual([a.canSend, a.canDryRun], [false, true]);
    // Depuis le chantier 3 : plus de « recopie tes réponses à la main » — la phrase dit comment finir.
    assert.equal(a.sendHint, null);
    assert.match(a.finish!.line, /C'est toi qui envoies/);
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
    // Un travail arrêté d'avant les raisons : « à toi de finir » se dit maintenant « finis sur la page » (retrait du copilote, 02/12).
    assert.match(C.jobView(job({ status: "needs_human", message: "À toi de finir." })).line, /finis sur la page/);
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

describe("le cloud ne laisse jamais sans issue : « à finir sur la page » (chantier 3)", () => {
  const blocked = (status: Job["status"], reason?: string, kind: Job["kind"] = "dry_run") =>
    job({ kind, status, message: "message de l'exécuteur", result: reason ? ({ reason } as Job["result"]) : null });

  it("protection anti-robot, champ introuvable ou étape inconnue, envoi fermé : la personne finit sur la page, dossier prêt", () => {
    for (const reason of ["captcha", "handover", "send_closed"]) {
      const h = C.handover(blocked("needs_human", reason));
      assert.ok(h, reason);
      assert.match(h!.line, /sur la page|toi-même ou avec Claude/, reason);
    }
    assert.match(C.handover(blocked("needs_human", "captcha"))!.line, /protection anti-robot/);
  });

  it("plateforme que le cloud ne gère pas, formulaire injoignable, connexion demandée, essai planté : pareil", () => {
    for (const reason of ["unsupported", "unreachable", "login_required", "crash"]) {
      const h = C.handover(blocked("failed", reason, reason === "unsupported" ? "plan" : "dry_run"));
      assert.ok(h, reason);
      assert.match(h!.line, /sur la page|toi-même ou avec Claude/, reason);
    }
  });

  it("là où la page n'y peut rien, aucun relais n'est proposé : l'issue est ailleurs", () => {
    // Quota, profil vide, dossier ou profil changé, offre hors cible, doublon, candidature disparue.
    for (const reason of ["quota", "profile", "sealed", "changed", "stale", "out_of_scope", "duplicate", "gone", "send_cap"]) {
      assert.equal(C.handover(blocked("failed", reason)), null, reason);
    }
    // Un envoi interrompu ne se rejoue jamais, ni par le cloud ni à la main : vérifier d'abord auprès de l'entreprise.
    assert.equal(C.handover(blocked("needs_human", "send_interrupted", "send")), null);
  });

  it("un travail d'avant ce changement (sans raison) : « à toi de finir » vaut un relais ; un échec sans raison, non", () => {
    assert.ok(C.handover(blocked("needs_human")));
    assert.equal(C.handover(blocked("failed")), null);
  });

  it("rien quand le travail tourne, a abouti ou a été annulé", () => {
    for (const status of ["queued", "running", "done", "cancelled"] as const) assert.equal(C.handover(blocked(status, "captcha")), null, status);
  });
});

describe("la fiche dit comment finir dès que le cloud a fait sa part ou s'est arrêté (chantier 3)", () => {
  const ready = app({ applyStatus: "approved", dossier, dossierHash: "h1" });

  it("dossier validé et vérifié sur la page : il reste à envoyer — c'est la personne qui envoie", () => {
    const clean = job({ kind: "dry_run", status: "done", result: { ok: true } });
    const a = C.cloudActions(ready, [clean]);
    assert.match(a.finish!.line, /avec Claude/);
    assert.match(a.finish!.line, /C'est toi qui envoies/);
    // Plus de consigne « recopie tes réponses à la main ».
    assert.equal(a.sendHint, null);
  });

  it("le dernier travail s'est arrêté sur un obstacle que la personne lève devant la page : sa phrase", () => {
    const captcha = job({ kind: "dry_run", status: "needs_human", message: "x", result: { reason: "captcha" } as Job["result"] });
    assert.match(C.cloudActions(ready, [captcha]).finish!.line, /protection anti-robot/);
    // Un travail plus récent a abouti : l'obstacle d'avant n'est plus d'actualité.
    const drafted = app({ applyStatus: "drafted", dossier, dossierHash: "h1" });
    assert.equal(C.cloudActions(drafted, [job({ kind: "plan", status: "done" }), captcha]).finish, null);
  });

  it("rien pendant qu'un travail tourne, ni une fois la candidature envoyée", () => {
    const captcha = job({ kind: "dry_run", status: "needs_human", result: { reason: "captcha" } as Job["result"] });
    assert.equal(C.cloudActions(ready, [job({ status: "running" }), captcha]).finish, null);
    assert.equal(C.cloudActions(app({ applyStatus: "submitted", dossier, dossierHash: "h1" }), [captcha]).finish, null);
  });
});

describe("la ligne d'un travail arrêté ne dit jamais « recopie à la main »", () => {
  it("obstacle que la personne lève : sa phrase, en avertissement — pas le message brut de l'exécuteur", () => {
    const v = C.jobView(job({ status: "needs_human", message: "À toi de finir : ouvre la page de l'annonce, le dossier te donne chaque réponse.", result: { reason: "handover" } as Job["result"] }));
    assert.match(v.line, /finis sur la page/);
    assert.doesNotMatch(v.line, /ouvre la page de l'annonce/);
    const failed = C.jobView(job({ kind: "plan", status: "failed", message: "x", result: { reason: "unsupported" } as Job["result"] }));
    assert.deepEqual([failed.tone, /sur la page/.test(failed.line)], ["warn", true]);
  });

  it("issue ailleurs (quota, profil) : le message de l'exécuteur, en erreur", () => {
    const v = C.jobView(job({ kind: "plan", status: "failed", message: "Tu as préparé tous les dossiers prévus par ton abonnement ce mois-ci.", result: { reason: "quota" } as Job["result"] }));
    assert.deepEqual([v.tone, v.line], ["error", "Tu as préparé tous les dossiers prévus par ton abonnement ce mois-ci."]);
  });
});
