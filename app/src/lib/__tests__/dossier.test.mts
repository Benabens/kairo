/** « Candidater » — état RÉEL du dossier et statut humain par champ (épure du 28/09) :
 * validé + essai en échec = « À corriger », aucune clé technique, sensible sans valeur,
 * valeur de Ben marquée et prioritaire, aller-retour JSON sans perte. `npm test`. */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

const D = await import("../dossier");
const { toDossier, fromDossier } = await import("../data");
const T = await import("../timeline");
const { NO_APPLY } = await import("../types");

type Field = import("../types").DossierField;
const field = (over: Partial<Field>): Field => ({
  key: "k", label: "L", fieldName: "k", type: "input_text", required: false, kind: "known",
  value: "", source: "profile:x", confidence: "high", flag: null, ...over,
});

// Réplique de l'état Jane Street du 28/09 : validé, 2 requis vides, majeure absente de la
// liste de la page, visa sans réponse dans le profil local, école retenue par alias.
const RAW = {
  version: 1,
  job: { provider: "greenhouse", board: "janestreet", gh_id: "4274814002", title: "Software Engineer", company: "Jane Street", location: "London", url: null, employment_type: null, duration: null, apply_urls: [] },
  eligibility: { verdict: "ok", reasons: [], forced: false },
  fields: [
    { key: "first_name", label: "First Name", field_name: "first_name", type: "input_text", required: true, kind: "known", value: "Benjamin", source: "profile:identity.first_name", confidence: "high", flag: null, role: "first_name" },
    { key: "q_int", label: "Have you interviewed with Jane Street before?", field_name: "q_int", type: "multi_value_single_select", required: true, kind: "unknown", value: "", source: "(aucune source)", confidence: "low", flag: "a_remplir", options: ["Yes", "No"], role: "interviewed" },
    { key: "q_hear", label: "How did you hear about us?", field_name: "q_hear", type: "multi_value_single_select", required: true, kind: "unknown", value: "", source: "(aucune source)", confidence: "low", flag: "a_remplir", options: ["Other..."], role: "hear_about" },
    { key: "q_school", label: "Enter your college/university", field_name: "q_school", type: "input_text", required: false, kind: "known", value: "EPFL — Swiss Federal Institute of Technology in Lausanne", source: "profile:education.school", confidence: "high", flag: null, role: "school" },
    { key: "q_major", label: "Major/Field of study", field_name: "q_major", type: "input_text", required: false, kind: "known", value: "Communication Systems", source: "profile:education.field", confidence: "high", flag: null, role: "major" },
    { key: "q_pron", label: "Pronouns", field_name: "q_pron", type: "input_text", required: false, kind: "unknown", value: "", source: "(aucune source)", confidence: "low", flag: "optionnel", role: "pronouns" },
    { key: "q_visa", label: "Visitor Visa", field_name: "q_visa", type: "multi_value_single_select", required: false, kind: "sensitive", value: "rempli depuis le profil local (droit au travail)", source: "profile:(local)", confidence: "high", flag: "sensitive", answered: false, profile_key: "work_authorization.visitor_visa_required" },
  ],
  empty: ["q_int", "q_hear", "q_pron"],
  profile_missing: ["work_authorization.CH"],
  generated_at: "2026-09-28T19:51:00+00:00",
  profile_fingerprint: "abc123",
  hash: "319e57389e09e6fa829e899e",
  runner: {
    at: "2026-09-28T19:53:34+00:00", ok: false, captcha: true, mode: "dry-run", problems: 2,
    fields: {
      first_name: { status: "filled" },
      q_school: { status: "filled", chosen: "Ecole Polytechnique Fédérale de Lausanne" },
      q_major: { status: "no_option", value: "Communication Systems", options: ["Electrical Engineering", "Other"] },
      q_visa: { status: "sensitive_missing" },
    },
  },
};
const dossier = toDossier(RAW)!;
const approved = { ...NO_APPLY, applyStatus: "approved" as const, dossier, applyError: null, approvedAt: "2026-09-26T22:47:52+00:00" };

describe("état réel du dossier", () => {
  it("validé mais essai en échec = « À corriger », une ligne de résumé, les champs concernés", () => {
    const s = D.dossierSummary(approved)!;
    assert.equal(s.state, "to_fix");
    assert.equal(s.label, "À corriger");
    assert.equal(s.line, "4 champs à régler avant l'envoi");
    assert.deepEqual(s.issues.map((v) => [v.f.key, v.issue]), [
      ["q_int", "required_empty"],
      ["q_hear", "required_empty"],
      ["q_major", "no_option"],
      ["q_visa", "sensitive_missing"],
    ]);
    assert.equal(s.canValidate, false);
  });

  it("aucune clé technique ni message d'exception dans ce que la fiche affiche", () => {
    const s = D.dossierSummary(approved)!;
    const shown = [s.label, s.line, ...s.views.flatMap((v) => [v.note ?? "", v.issue ? D.ISSUE_LABELS[v.issue] : ""])].join(" | ");
    assert.doesNotMatch(shown, /profile:|confiance|Locator|Timeout|\.png|work_authorization|apply_plan/);
    assert.match(shown, /Sur le formulaire : «\u00a0Ecole Polytechnique Fédérale de Lausanne\u00a0»/);
  });

  it("les options relevées sur la page servent au choix ; corriger la valeur lève le problème", () => {
    const major = dossier.fields.find((f) => f.key === "q_major")!;
    assert.deepEqual(D.fieldOptions(dossier, major), ["Electrical Engineering", "Other"]);
    const fixed = { ...dossier, fields: dossier.fields.map((f) => (f.key === "q_major" ? D.withBenValue(f, "Electrical Engineering") : f)) };
    const v = D.fieldView(fixed, fixed.fields.find((f) => f.key === "q_major")!);
    assert.equal(v.issue, null);
    assert.equal(v.note, "modifié par toi");
  });

  it("la timeline dit la même chose que la fiche (plus de « validé » trompeur)", () => {
    const app = { id: "a", opportunityId: "o", status: "saved" as const, appliedAt: null, lastContactAt: null, nextAction: null, nextActionDate: null, notes: null, ...approved };
    assert.equal(T.currentStepOf(app, []), "prep_needs_human");
    assert.equal(T.STEP_LABELS[T.currentStepOf(app, [])], "Dossier à corriger");
    assert.equal(T.nextActionFor(app, [], "2026-09-28")?.label, "4 champs à régler");
  });

  it("tout réglé et essai réussi après validation = « Prêt à envoyer »", () => {
    const clean = toDossier({
      ...RAW,
      fields: RAW.fields.filter((f) => ["first_name", "q_school"].includes(f.key)),
      runner: { ...RAW.runner, ok: true, fields: { first_name: { status: "filled" } } },
    })!;
    const s = D.dossierSummary({ ...approved, dossier: clean })!;
    assert.equal(s.state, "ready_to_send");
    const stale = D.dossierSummary({ ...approved, dossier: clean, approvedAt: "2026-09-29T00:00:00+00:00" })!;
    assert.equal(stale.state, "validated");
  });

  it("brouillon complet = « À valider » ; requis vide = « À compléter »", () => {
    const one = (value: string) => toDossier({ ...RAW, runner: null, fields: [{ ...RAW.fields[1], value, kind: value ? "choice" : "unknown" }] })!;
    assert.equal(D.dossierSummary({ ...approved, applyStatus: "drafted", dossier: one("") })!.state, "to_complete");
    assert.equal(D.dossierSummary({ ...approved, applyStatus: "ready", dossier: one("No") })!.state, "to_validate");
    assert.equal(D.statusFor(one("")), "drafted");
    assert.equal(D.statusFor(one("No")), "ready");
  });
});

describe("valeur de Ben et sensibles", () => {
  it("une valeur saisie est marquée comme la sienne et passe en choix / connue", () => {
    const f = D.withBenValue(field({ kind: "unknown", type: "multi_value_single_select", flag: "a_remplir" }), "No");
    assert.equal(f.kind, "choice");
    assert.equal(f.edited, true);
    assert.equal(f.flag, null);
    assert.equal(D.withBenValue(field({ kind: "unknown" }), "x").kind, "known");
  });

  it("un champ sensible n'est jamais éditable et ne montre aucune réponse", () => {
    const visa = dossier.fields.find((f) => f.kind === "sensitive")!;
    const v = D.fieldView(dossier, visa);
    assert.equal(v.editable, false);
    assert.equal(v.issue, "sensitive_missing");
    assert.notEqual(visa.value, "Yes");
    assert.notEqual(visa.value, "No");
  });

  it("un champ sensible n'affiche jamais une option du rapport d'essai", () => {
    const leaky = toDossier({ ...RAW, runner: { ...RAW.runner, fields: { q_visa: { status: "filled", chosen: "No", value: "No" } } } })!;
    const visa = leaky.fields.find((f) => f.kind === "sensitive")!;
    const v = D.fieldView(leaky, { ...visa, answered: true });
    assert.equal(v.note, null);
    assert.equal(v.issue, null);
  });

  it("champ facultatif vide sans problème = replié", () => {
    const v = D.fieldView(dossier, dossier.fields.find((f) => f.key === "q_pron")!);
    assert.equal(v.quiet, true);
  });
});

describe("aller-retour JSON sans perte", () => {
  it("rôle, wanted, empreinte et rapport d'essai survivent à une écriture depuis l'app", () => {
    const back = fromDossier(dossier) as Record<string, unknown>;
    assert.equal(back.profile_fingerprint, "abc123");
    assert.deepEqual((back.runner as Record<string, unknown>).fields, RAW.runner.fields);
    const fields = back.fields as Record<string, unknown>[];
    assert.equal(fields[0].role, "first_name");
    assert.equal(fields.find((f) => f.key === "q_visa")!.profile_key, "work_authorization.visitor_visa_required");
    assert.equal(fields.find((f) => f.key === "q_visa")!.answered, false);
    assert.deepEqual(toDossier(back), dossier);
  });
});

describe("réponses rangées par section (choix de Ben, labo épure)", () => {
  const sec = (over: Partial<Field>) => D.fieldSection(field(over));

  it("la source du profil décide : identité et liens, études et langues, documents", () => {
    assert.equal(sec({ label: "University Email Address", source: "profile:identity.university_email" }), "identity");
    assert.equal(sec({ label: "Website UID", source: "profile:links.website" }), "identity");
    assert.equal(sec({ label: "Year you expect to begin full time employment", source: "profile:education.graduation_year" }), "studies");
    assert.equal(sec({ label: "Languages Spoken", source: "profile:spoken_languages", type: "multi_value_multi_select" }), "studies");
    assert.equal(sec({ label: "Resume/CV", kind: "file", type: "input_file", source: "profile:documents.cv_general" }), "documents");
    assert.equal(sec({ label: "Cover Letter", kind: "unknown", type: "input_file", source: "profile:documents.cover_letter" }), "documents");
    assert.equal(sec({ label: "Who is your current employer/position?", source: "profile:employment.current" }), "questions");
  });

  it("sans source : le libellé du formulaire, sinon une question de l'employeur", () => {
    const none = "(aucune source)";
    assert.equal(sec({ label: "Pronouns", kind: "unknown", source: none }), "identity");
    assert.equal(sec({ label: "Additional Information For Languages", kind: "unknown", source: none }), "studies");
    assert.equal(sec({ label: "Name of your school", kind: "unknown", source: none }), "studies");
    assert.equal(sec({ label: "How did you hear about us?", kind: "unknown", source: none }), "questions");
    assert.equal(sec({ label: "Extra", kind: "free_text", source: "answers:anything_else" }), "questions");
    assert.equal(sec({ label: "Visitor Visa", kind: "sensitive", source: "profile:(local)" }), "questions");
  });

  it("groupes dans l'ordre Identité, Études, Documents, Questions ; sections vides omises, ordre du formulaire gardé", () => {
    const views = dossier.fields.map((f) => D.fieldView(dossier, f));
    const groups = D.groupBySection(views);
    assert.deepEqual(groups.map((g) => [g.section, g.views.map((v) => v.f.key)]), [
      ["identity", ["first_name", "q_pron"]],
      ["studies", ["q_school", "q_major"]],
      ["questions", ["q_int", "q_hear", "q_visa"]],
    ]);
    assert.deepEqual(groups.map((g) => D.SECTION_LABELS[g.section]), ["Identité", "Études", "Questions"]);
    assert.deepEqual(D.groupBySection([]), []);
  });
});
