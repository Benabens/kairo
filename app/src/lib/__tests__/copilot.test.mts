/** Copilote de candidature (jalon S1) — fonctions PURES du contrat partagé `lib/copilot.ts` :
 * relevé assaini (structure seulement, jamais une valeur), état d'un champ (sûr / à vérifier /
 * à toi), vue du panneau, compteurs, mesure. Les valeurs attendues viennent de la spec
 * (docs/COPILOT-SPEC.md § 6.1, § 7.4, § 9.5), jamais d'un recalcul. `npm test`. */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { rawDossier, rawField } from "./copilot-fixture.mts";

const { toDossier, fromDossier } = await import("../data");

describe("dossier V2 : aller-retour JSON sans perte", () => {
  it("les champs V2 se lisent typés et se réécrivent sous leurs clés JSON", () => {
    const raw = rawDossier({
      fields: [rawField({ key: "q", survey_key: "question_12", widget: "react_select", step: 2, class: "work_auth", reviewed_at: "2026-10-07T09:00:00.000Z", local: true, fp: "abc", role: "school" })],
    });
    const f = toDossier(raw)!.fields[0];
    assert.deepEqual(
      [f.surveyKey, f.widget, f.step, f.cls, f.reviewedAt, f.local],
      ["question_12", "react_select", 2, "work_auth", "2026-10-07T09:00:00.000Z", true],
    );
    // Typés, donc plus dans les clés inconnues ; `fp` et `role`, non typés, y restent.
    assert.deepEqual(f.extras, { fp: "abc", role: "school" });
    const back = (fromDossier(toDossier(raw)!) as { fields: Record<string, unknown>[] }).fields[0];
    assert.deepEqual(back, (raw.fields as unknown[])[0]);
  });

  it("l'adresse réelle du formulaire (`job.form_url`) et toute autre clé du poste survivent à une écriture", () => {
    const raw = rawDossier();
    const d = toDossier(raw)!;
    assert.deepEqual(d.job.extras, { form_url: "https://job-boards.greenhouse.io/pinterest/jobs/7001" });
    assert.deepEqual((fromDossier(d) as Record<string, unknown>).job, raw.job);
  });

  it("un dossier V1 ne gagne aucune clé à l'aller-retour", () => {
    const raw = rawDossier({ fields: [rawField({ key: "q", role: "school" })] });
    const back = (fromDossier(toDossier(raw)!) as { fields: Record<string, unknown>[] }).fields[0];
    assert.deepEqual(back, (raw.fields as unknown[])[0]);
  });

  it("le rapport d'essai garde les écritures du copilote ET tout ce que l'essai y avait mis", () => {
    const raw = rawDossier();
    const d = toDossier(raw)!;
    assert.equal(d.runner!.fields.first_name.write, "ok");
    assert.deepEqual(
      [d.runner!.fields.q_phone.write, d.runner!.fields.q_phone.writeReason],
      ["failed", "verify_failed"],
    );
    assert.equal(d.runner!.fields.q_hear.write, undefined);
    const back = fromDossier(d) as Record<string, unknown>;
    assert.deepEqual(back.runner, raw.runner); // problems, gaps, chosen, value : rien de perdu
    assert.deepEqual(toDossier(back), d);
  });

  it("une écriture ajoutée au rapport typé part dans le JSON, sans toucher au reste de l'essai", () => {
    const d = toDossier(rawDossier())!;
    const next = {
      ...d,
      runner: {
        ...d.runner!,
        fields: {
          ...d.runner!.fields,
          q_phone: { ...d.runner!.fields.q_phone, write: "ok" as const, writeReason: undefined },
          q_hear: { ...d.runner!.fields.q_hear, write: "skipped" as const, writeReason: "no_option" as const, correctedIn: "page" as const },
          q_pron: { status: "filled" as const, write: "ok" as const },
        },
      },
    };
    const runner = (fromDossier(next) as { runner: { problems: number; gaps: string[]; fields: Record<string, unknown> } }).runner;
    assert.deepEqual(runner.fields.q_phone, { status: "filled", write: "ok" }); // la raison de l'échec est partie
    assert.deepEqual(runner.fields.q_hear, { status: "required_empty", value: "", write: "skipped", write_reason: "no_option", corrected_in: "page" });
    // Champ que l'essai à blanc n'avait pas vu : seules les clés du copilote, pas de statut d'essai inventé.
    assert.deepEqual(runner.fields.q_pron, { write: "ok" });
    assert.deepEqual([runner.problems, runner.gaps], [1, ["q_hear"]]);
  });

  it("un dossier sans essai reçoit le rapport créé par le copilote", () => {
    const d = toDossier(rawDossier({ runner: null }))!;
    assert.equal(d.runner, null);
    const next = { ...d, runner: { at: "2026-10-07T10:00:00.000Z", ok: false, captcha: false, mode: "copilot", fields: { first_name: { status: "filled" as const, write: "ok" as const } } } };
    assert.deepEqual((fromDossier(next) as Record<string, unknown>).runner, {
      at: "2026-10-07T10:00:00.000Z", ok: false, captcha: false, mode: "copilot", fields: { first_name: { write: "ok" } },
    });
  });
});

const C = await import("../copilot");

/** Question du relevé, bien formée. */
const question = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  key: "question_1", label: "School", help: "", type: "multi_value_single_select", widget: "react_select",
  options: ["EPFL", "ETH Zurich"], optionsState: "complete", required: true, visible: true, group: null,
  dependsOn: null, prefilled: false, from: ["api", "dom"], ...over,
});
const survey = (questions: unknown[], over: Record<string, unknown> = {}): Record<string, unknown> => ({
  provider: "greenhouse", step: { index: 0, count: 1, title: null }, questions, ...over,
});

describe("relevé assaini : la structure, jamais une valeur", () => {
  it("un relevé bien formé passe tel quel", () => {
    const raw = survey([question()]);
    assert.deepEqual(C.sanitizeSurvey(raw), raw);
  });

  it("une clé `value` glissée dans une question, une option-objet ou une dépendance est jetée", () => {
    const out = C.sanitizeSurvey(
      survey([
        question({ value: "EPFL", currentValue: "EPFL", options: ["EPFL", { label: "ETH Zurich", value: "secret-1" }, { value: "secret-2" }], dependsOn: { key: "question_0", value: "Yes" } }),
      ], { answers: { question_1: "EPFL" } }),
    )!;
    assert.deepEqual(out.questions[0].options, ["EPFL", "ETH Zurich"]); // le libellé d'une option-objet, rien d'autre
    assert.deepEqual(out.questions[0].dependsOn, { key: "question_0" });
    assert.deepEqual(Object.keys(out).sort(), ["provider", "questions", "step"]);
    assert.deepEqual(Object.keys(out.questions[0]).sort(), [
      "dependsOn", "from", "group", "help", "key", "label", "options", "optionsState", "prefilled", "required", "type", "visible", "widget",
    ]);
    assert.doesNotMatch(JSON.stringify(out), /secret|"(current)?[vV]alue"|answers|"Yes"/); // (le type « multi_value_… » contient le mot)
  });

  it("au-delà de 400 options, la liste ne voyage pas : elle est dite tronquée", () => {
    const many = Array.from({ length: 401 }, (_, i) => `École ${i}`);
    const out = C.sanitizeSurvey(survey([question({ options: many }), question({ key: "question_2", options: many.slice(0, 400) })]))!;
    assert.equal(out.questions[0].optionsState, "truncated");
    assert.equal("options" in out.questions[0], false);
    assert.equal(out.questions[1].optionsState, "complete");
    assert.equal(out.questions[1].options!.length, 400);
  });

  it("liste distante ou absente : pas d'options ; pilote inconnu : `unknown`", () => {
    const out = C.sanitizeSurvey(survey([
      question({ optionsState: "remote", options: ["a"] }),
      question({ key: "q2", type: "input_text", widget: "slider_maison", options: undefined, optionsState: "complete" }),
    ]))!;
    assert.deepEqual([out.questions[0].optionsState, "options" in out.questions[0]], ["remote", false]);
    assert.deepEqual([out.questions[1].optionsState, out.questions[1].widget], ["none", "unknown"]);
  });

  it("les chaînes sont bornées", () => {
    const out = C.sanitizeSurvey(survey([question({ label: "L".repeat(5000), help: "H".repeat(5000), group: "G".repeat(5000), options: ["O".repeat(5000)] })], { step: { index: 1, count: 3, title: "T".repeat(5000) } }))!;
    const q = out.questions[0];
    assert.deepEqual([q.label.length, q.help.length, q.group!.length, q.options![0].length, out.step.title!.length], [500, 1000, 400, 300, 200]); // `group` : un titre de section et son explication
  });

  it("ce qui n'a pas la forme d'un relevé est refusé en bloc", () => {
    assert.equal(C.sanitizeSurvey(null), null);
    assert.equal(C.sanitizeSurvey("relevé"), null);
    assert.equal(C.sanitizeSurvey(survey([question()], { provider: "taleo" })), null);
    assert.equal(C.sanitizeSurvey({ provider: "greenhouse", step: { index: 0, count: 1, title: null } }), null); // sans questions
    assert.equal(C.sanitizeSurvey(survey([question({ key: "" })])), null);
    assert.equal(C.sanitizeSurvey(survey([question({ type: "slider" })])), null);
    assert.equal(C.sanitizeSurvey(survey(Array.from({ length: 501 }, (_, i) => question({ key: `q${i}` })))), null);
  });

  it("étape : rang entier positif, nombre d'étapes entre 1 et 30 ou inconnu", () => {
    const step = (s: unknown) => C.sanitizeSurvey(survey([], { step: s }))!.step;
    assert.deepEqual(step({ index: 2, count: 4, title: "Voluntary disclosures" }), { index: 2, count: 4, title: "Voluntary disclosures" });
    assert.deepEqual(step({ index: -1, count: 99, title: 12 }), { index: 0, count: null, title: null });
    assert.deepEqual(step(undefined), { index: 0, count: null, title: null });
  });
});

type Dossier = import("../types").Dossier;
const dossier = toDossier(rawDossier())!;
const one = (over: Record<string, unknown>, runner: unknown = null): Dossier =>
  toDossier(rawDossier({ fields: [rawField({ key: "q", ...over })], runner }))!;
const stateOf = (over: Record<string, unknown>, runner: unknown = null) => {
  const d = one(over, runner);
  return C.fieldState(d, d.fields[0]);
};
const runnerWith = (entry: Record<string, unknown>) => ({ at: "2026-10-07T10:00:00.000Z", ok: false, captcha: false, mode: "copilot", fields: { q: entry } });

describe("état d'un champ : sûr, à vérifier, à toi (spec § 7.4)", () => {
  it("le dossier de référence : chaque champ dans son état", () => {
    assert.deepEqual(
      Object.fromEntries(dossier.fields.filter((f) => f.kind !== "hidden").map((f) => [f.key, C.fieldState(dossier, f)])),
      {
        first_name: "sure", q_school: "check", q_why: "check", q_hear: "you", q_agree: "you", q_open: "you",
        q_visa: "sure", q_gender: "you", resume: "sure", q_pron: "sure", q_phone: "you",
      },
    );
  });

  it("une attestation n'est jamais sûre : ni cochée dans le dossier, ni saisie par Ben, ni écrite", () => {
    assert.equal(stateOf({ kind: "attestation", type: "checkbox", value: true, confidence: "high" }), "you");
    assert.equal(stateOf({ kind: "attestation", type: "checkbox", value: true, edited: true }), "you");
    assert.equal(stateOf({ kind: "attestation", type: "checkbox", value: true }, runnerWith({ write: "ok" })), "you");
  });

  it("un champ sûr dont l'écriture n'a pas pris devient « à toi » ; sautée ou réussie, il reste sûr", () => {
    const sure = { value: "Benjamin" };
    assert.equal(stateOf(sure, runnerWith({ write: "failed", write_reason: "verify_failed" })), "you");
    assert.equal(stateOf({ ...sure, edited: true }, runnerWith({ write: "failed" })), "you");
    assert.equal(stateOf(sure, runnerWith({ write: "ok" })), "sure");
    assert.equal(stateOf(sure, runnerWith({ write: "skipped", write_reason: "hidden" })), "sure");
  });

  it("un champ que le copilote ne sait pas écrire (lieu à suggestions, sélecteur de date) est « à toi », jamais compté comme rempli", () => {
    // Constat du banc Ashby (13/10) : ces champs restaient « à vérifier » alors que rien n'y était écrit.
    assert.equal(stateOf({ value: "Lausanne" }, runnerWith({ write: "skipped", write_reason: "no_driver" })), "you");
    assert.equal(stateOf({ value: "Lausanne", confidence: "medium", flag: "a_valider" }, runnerWith({ write: "skipped", write_reason: "no_driver" })), "you");
    // Les autres raisons de sauter une écriture ne changent rien (champ masqué, déjà occupé…).
    for (const reason of ["hidden", "occupied", "no_mark", "forbidden"]) {
      assert.equal(stateOf({ value: "Lausanne" }, runnerWith({ write: "skipped", write_reason: reason })), "sure", reason);
    }
  });

  it("une réponse de droit au travail TIRÉE des pays déclarés est à vérifier, pas sûre (série du 13/10, point 21)", () => {
    const closed = { kind: "sensitive", type: "multi_value_single_select", options: ["Yes", "No"], value: "Yes", answered: true, profile_key: "work_authorization.GB.sponsorship_required" };
    // Sa propre réponse à cette question : sûre, comme avant.
    assert.equal(stateOf({ ...closed, confidence: "high" }), "sure");
    // Lue dans ses « Pays avec visa » : le panneau la lui fait relire.
    assert.equal(stateOf({ ...closed, confidence: "medium" }), "check");
    // Corrigée par elle : c'est la sienne.
    assert.equal(stateOf({ ...closed, confidence: "medium", edited: true }), "sure");
    // Sans réponse : à elle, quelle que soit la confiance.
    assert.equal(stateOf({ ...closed, value: "", answered: false, confidence: "medium" }), "you");
  });

  it("sensible ouvert : à toi, même si le profil local a la réponse ; fermé : sûr avec une option, sinon à toi", () => {
    const closed = { kind: "sensitive", type: "multi_value_single_select", options: ["Yes", "No"] };
    assert.equal(stateOf({ kind: "sensitive", value: "note d'avant", answered: true }), "you");
    assert.equal(stateOf({ ...closed, value: "No" }), "sure");
    assert.equal(stateOf({ ...closed, value: "" }), "you");
    assert.equal(stateOf({ ...closed, value: "rempli depuis le profil local" }), "you"); // pas une option du formulaire
    assert.equal(stateOf({ ...closed, value: "No", confidence: "low" }), "sure");
  });

  it("document : sûr s'il y en a un (chemin ou nom), sinon à toi", () => {
    const file = { kind: "file", type: "input_file" };
    assert.equal(stateOf({ ...file, value: "", filename: "cv.pdf" }), "sure");
    assert.equal(stateOf({ ...file, value: "/tmp/cv.pdf" }), "sure");
    assert.equal(stateOf({ ...file, value: "" }), "you");
  });

  it("vide : à toi ; valeur de Ben : sûre ; texte rédigé : toujours à vérifier, sauf s'il est de Ben", () => {
    assert.equal(stateOf({ value: "" }), "you");
    assert.equal(stateOf({ value: [], type: "multi_value_multi_select" }), "you");
    assert.equal(stateOf({ value: "", edited: true }), "you"); // Ben a vidé : plus rien à écrire
    assert.equal(stateOf({ value: "x", confidence: "low", flag: "a_valider", edited: true }), "sure");
    assert.equal(stateOf({ kind: "free_text", value: "Un texte.", confidence: "high" }), "check");
    assert.equal(stateOf({ kind: "free_text", value: "Mon texte.", edited: true }), "sure");
  });

  it("confiance : haute et sans réserve = sûr ; tout le reste = à vérifier", () => {
    assert.equal(stateOf({ value: "x", confidence: "high" }), "sure");
    assert.equal(stateOf({ value: "x", confidence: "high", flag: "a_valider" }), "check");
    assert.equal(stateOf({ value: "x", confidence: "medium" }), "check");
    assert.equal(stateOf({ value: "x", confidence: "low" }), "check");
    assert.equal(stateOf({ value: "déjà là", source: "page", confidence: "low" }), "check"); // valeur mise par la page
  });
});

describe("classe d'une question", () => {
  const cls = (over: Record<string, unknown>) => C.fieldClass(one(over).fields[0]);
  it("celle du dossier si elle y est, sinon déduite de la nature du champ", () => {
    assert.equal(cls({ kind: "known", class: "work_auth" }), "work_auth");
    assert.equal(cls({ kind: "attestation" }), "attestation");
    assert.equal(cls({ kind: "free_text" }), "free_text");
    assert.equal(cls({ kind: "sensitive", profile_key: "eeo.gender" }), "eeo");
    assert.equal(cls({ kind: "sensitive", profile_key: "work_authorization.CH.sponsorship" }), "work_auth");
    assert.equal(cls({ kind: "sensitive" }), "work_auth");
    assert.equal(cls({ kind: "choice" }), "plain");
    assert.equal(cls({ kind: "file" }), "plain");
  });
});

describe("source d'une réponse, en clair", () => {
  const label = (over: Record<string, unknown>) => C.sourceLabel(one(over).fields[0]);
  it("profil : le fait nommé en français ; chemin inconnu : « profil »", () => {
    assert.equal(label({ source: "profile:education.school" }), "profil · école");
    assert.equal(label({ source: "profile:identity.phone" }), "profil · téléphone");
    assert.equal(label({ source: "profile:documents.cv_general" }), "profil · CV");
    assert.equal(label({ source: "profile:experience.side_projects" }), "profil");
  });

  it("banque de réponses, brouillon, page, toi, profil local, rien", () => {
    assert.equal(label({ kind: "free_text", source: "answers:why_company" }), "banque de réponses · why_company");
    assert.equal(label({ kind: "free_text", source: "llm" }), "brouillon");
    assert.equal(label({ source: "page", value: "Lausanne" }), "page · déjà rempli par le site");
    assert.equal(label({ source: "page", value: "" }), "aucune source");
    assert.equal(label({ source: "profile:education.school", edited: true }), "toi");
    assert.equal(label({ kind: "attestation", type: "checkbox", source: "ben" }), "toi"); // une case n'a d'autre source que la personne
    assert.equal(label({ kind: "sensitive", source: "profile:(local)", profile_key: "work_authorization.CH.sponsorship" }), "profil local · droit au travail");
    assert.equal(label({ kind: "sensitive", source: "profile:(local)", profile_key: "eeo.gender" }), "profil local · question démographique");
    assert.equal(label({ source: "(aucune source)" }), "aucune source");
    assert.equal(label({ source: "" }), "aucune source");
    assert.equal(label({ source: "answers:(aucun bloc)" }), "aucune source");
  });

  it("aucune clé technique dans le texte montré", () => {
    for (const f of dossier.fields) assert.doesNotMatch(C.sourceLabel(f), /profile:|answers:|\(local\)|\(aucun/, f.key);
  });
});

describe("vue du panneau", () => {
  const fields = C.panelFields(dossier);
  const by = (key: string) => fields.find((f) => f.key === key)!;

  it("tous les champs sauf les cachés, dans l'ordre du formulaire", () => {
    assert.deepEqual(fields.map((f) => f.key), [
      "first_name", "q_school", "q_why", "q_hear", "q_agree", "q_open", "q_visa", "q_gender", "resume", "q_pron", "q_phone",
    ]);
  });

  it("un champ sûr porte sa valeur, sa source, son pilote et le résultat de son écriture", () => {
    assert.deepEqual(by("first_name"), {
      key: "first_name", surveyKey: "first_name", label: "First Name", type: "input_text", kind: "known", cls: "plain",
      widget: "text", required: true, step: 0, state: "sure", value: "Benjamin", options: [],
      source: "profile:identity.first_name", sourceLabel: "profil · prénom", note: null, reviewedAt: null,
      write: "ok", writeReason: null, editable: true, local: false,
    });
  });

  it("un sensible OUVERT n'expose aucune valeur : ni la sienne, ni la note du dossier", () => {
    const open = by("q_open");
    assert.deepEqual(
      [open.value, open.local, open.editable, open.state, open.note],
      ["", true, false, "you", "Réponse gardée hors de Kairo : saisis-la dans la page."],
    );
    assert.doesNotMatch(JSON.stringify(fields), /rempli depuis le profil local/);
  });

  it("un sensible FERMÉ porte sa réponse si c'est une option du formulaire, et se corrige dans le panneau", () => {
    assert.deepEqual([by("q_visa").value, by("q_visa").state, by("q_visa").editable, by("q_visa").local, by("q_visa").cls], ["No", "sure", true, false, "work_auth"]);
    assert.deepEqual(by("q_visa").options, ["Yes", "No"]);
    // Une question de diversité sans réponse : à elle, jamais un refus écrit à sa place (13/10).
    assert.deepEqual([by("q_gender").value, by("q_gender").state, by("q_gender").cls], ["", "you", "eeo"]);
    assert.match(by("q_gender").note ?? "", /Réglages › Questions de diversité/);
    // Le droit au travail sans réponse garde sa note ordinaire.
    const visa = C.panelFields(one({ key: "q_v", label: "Will you require sponsorship?", type: "multi_value_single_select", kind: "sensitive", value: "", options: ["Yes", "No"], source: "profile:(local)", flag: "sensitive", answered: false, profile_key: "work_authorization.CH.sponsorship_required", survey_key: "q_v" }))[0];
    assert.deepEqual([visa.state, visa.note], ["you", "Pas de réponse dans ton profil."]);
  });

  it("une attestation n'est ni sûre ni éditable, et ne donne rien à écrire — même cochée dans le dossier", () => {
    const a = by("q_agree");
    assert.deepEqual(
      [a.state, a.editable, a.value, a.cls, a.note],
      ["you", false, false, "attestation", "Case de consentement — à toi de la cocher dans la page."],
    );
  });

  it("écriture ratée, rien dans le profil : dits en clair ; un champ sûr ou à vérifier n'a pas de note", () => {
    assert.deepEqual([by("q_phone").state, by("q_phone").note, by("q_phone").write, by("q_phone").writeReason], ["you", "Écriture ratée — à toi.", "failed", "verify_failed"]);
    assert.deepEqual([by("q_hear").state, by("q_hear").note, by("q_hear").write], ["you", "Pas de réponse dans ton profil.", null]);
    assert.deepEqual([by("q_school").note, by("q_why").note, by("q_pron").note], [null, null, null]);
    const noFile = C.panelFields(one({ kind: "file", type: "input_file", value: "" }))[0];
    assert.deepEqual([noFile.state, noFile.note, noFile.editable], ["you", "Pas de document dans ton profil : joins-le dans la page.", false]);
  });

  it("valeur de Ben : source « toi » ; document : son nom, pas son chemin sur le Mac", () => {
    assert.deepEqual([by("q_pron").source, by("q_pron").sourceLabel, by("q_pron").state], ["user", "toi", "sure"]);
    assert.deepEqual([by("resume").value, by("resume").editable, by("resume").state], ["cv.pdf", false, "sure"]);
    assert.doesNotMatch(JSON.stringify(fields), /\/Users\//);
  });

  it("options : celles relevées sur la page quand l'essai en a trouvé d'autres", () => {
    const d = one(
      { type: "multi_value_single_select", kind: "choice", value: "Communication Systems", options: ["Computer Science"] },
      { at: "2026-10-06T08:05:00+00:00", ok: false, captcha: false, mode: "dry-run", fields: { q: { status: "no_option", options: ["Electrical Engineering", "Other"] } } },
    );
    assert.deepEqual(C.panelFields(d)[0].options, ["Electrical Engineering", "Other"]);
  });

  it("pilote inconnu du contrat : null ; étape absente : 0 ; relu : la date", () => {
    const f = C.panelFields(one({ value: "x", widget: "slider_maison", confidence: "low", reviewed_at: "2026-10-07T09:00:00.000Z" }))[0];
    assert.deepEqual([f.widget, f.step, f.reviewedAt, f.surveyKey], [null, 0, "2026-10-07T09:00:00.000Z", null]);
  });

  it("aucun texte montré ne parle de « pilote » ni de « widget », ni n'alerte", () => {
    const shown = fields.flatMap((f) => [f.note ?? "", f.sourceLabel]).join(" | ");
    assert.doesNotMatch(shown, /pilote|widget|attention|erreur|!/i);
  });
});

describe("compteurs du remplissage (spec § 9.5)", () => {
  it("le dossier de référence : 11 champs, 4 sûrs, 2 à vérifier, 5 à toi, 2 écrits et pas encore relus", () => {
    assert.deepEqual(C.runCounts(C.panelFields(dossier)), { fields: 11, sure: 4, check: 2, you: 5, unreviewed: 2, optional: 0 });
  });

  it("pas encore relu = à vérifier ET écrit dans la page ET sans relecture", () => {
    const check = { value: "x", confidence: "low" };
    const unreviewed = (over: Record<string, unknown>, entry: Record<string, unknown> | null) =>
      C.runCounts(C.panelFields(one({ ...check, ...over }, entry ? runnerWith(entry) : null))).unreviewed;
    assert.equal(unreviewed({}, { write: "ok" }), 1);
    assert.equal(unreviewed({}, null), 0); // pas encore écrit : rien dans la page à relire
    assert.equal(unreviewed({}, { write: "skipped" }), 0);
    assert.equal(unreviewed({ reviewed_at: "2026-10-07T09:00:00.000Z" }, { write: "ok" }), 0);
    assert.equal(unreviewed({ confidence: "high" }, { write: "ok" }), 0); // sûr : sans objet
  });
});

describe("raison et solutions d'un champ (décision du 09/10 : « explique pourquoi c'est à vérifier et propose des solutions »)", () => {
  const BANDS = ["< 3.0", "3.01 - 3.25", "3.26 - 3.50", "3.51 - 3.75", "4.26 - 4.50"];
  const SCALES = ["0.0 - 4.0", "0.0 - 5.0", "UK Grading Scale"];
  const gpa = (advice: unknown, over: Record<string, unknown> = {}): Record<string, unknown> =>
    rawField({ key: "q_gpa", label: "GPA", type: "multi_value_single_select", kind: "choice", value: "4.26 - 4.50", options: BANDS, source: "profile:education.gpa", confidence: "medium", flag: "a_valider", survey_key: "q_gpa", advice, ...over });
  const scale = rawField({ key: "q_scale", label: "GPA scale", type: "multi_value_single_select", kind: "choice", value: "0.0 - 5.0", options: SCALES, source: "profile:education.gpa", confidence: "medium", flag: "a_valider", survey_key: "q_scale" });
  const view = (fields: Record<string, unknown>[]) => C.panelFields(toDossier(rawDossier({ fields, runner: null }))!);
  const WHY = "Ton profil donne 5.4 / 6 ; ce formulaire demande une tranche sur 0.0 - 5.0. J'ai converti à la proportion : 4.5 sur 5 → « 4.26 - 4.50 ».";
  const OTHER = { label: "Convertir sur 0.0 - 4.0 : 3.6, tranche « 3.51 - 3.75 »", value: "3.51 - 3.75", also: { q_scale: "0.0 - 4.0" } };

  it("la raison écrite par le cerveau et ses autres réponses arrivent au panneau, telles quelles", () => {
    const [f] = view([gpa({ why: WHY, choices: [OTHER] }), scale]);
    assert.deepEqual([f.state, f.why, f.choices], ["check", WHY, [OTHER]]);
  });

  it("sans raison écrite, un champ à vérifier dit quand même pourquoi il l'est", () => {
    assert.equal(view([gpa(undefined)])[0].why, "Tiré de ton profil, mais la question ne le demande pas mot pour mot : vérifie.");
    const draft = view([rawField({ key: "q", type: "textarea", kind: "free_text", value: "Parce que…", source: "answers:why_company" })])[0];
    assert.equal(draft.why, "Texte rédigé depuis ta banque de réponses : relis-le.");
    const picked = view([gpa(undefined, { source: "llm:choice" })])[0];
    assert.equal(picked.why, "Choisi par Kairo d'après ton profil et l'offre : vérifie.");
    assert.equal(view([gpa(undefined, { source: "alias:school" })])[0].why, "Réponse déduite, pas reprise telle quelle de ton profil : vérifie.");
  });

  it("un champ sûr, ou devenu celui de la personne, n'a ni raison ni solutions", () => {
    const sure = view([gpa({ why: WHY, choices: [OTHER] }, { confidence: "high", flag: null }), scale])[0];
    assert.deepEqual([sure.state, "why" in sure, "choices" in sure], ["sure", false, false]);
    const hers = view([gpa({ why: WHY, choices: [OTHER] }, { edited: true }), scale])[0];
    assert.deepEqual([hers.state, "why" in hers, "choices" in hers], ["sure", false, false]);
  });

  it("une solution n'est proposée que si elle s'écrit : une option de la liste, un champ lié qui existe et l'accepte", () => {
    const choices = (list: unknown[]) => view([gpa({ why: WHY, choices: list }), scale])[0].choices;
    assert.equal(choices([{ label: "Sur 10", value: "9.0 - 10" }]), undefined); // pas une option
    assert.equal(choices([{ ...OTHER, value: "4.26 - 4.50" }]), undefined); // c'est déjà la réponse
    assert.deepEqual(choices([{ ...OTHER, also: { q_scale: "0.0 - 10.0" } }]), [{ label: OTHER.label, value: OTHER.value }]); // lien impossible : retiré
    assert.deepEqual(choices([{ ...OTHER, also: { ailleurs: "0.0 - 4.0" } }]), [{ label: OTHER.label, value: OTHER.value }]);
    assert.equal(choices([{ label: "", value: "3.51 - 3.75" }, { value: "< 3.0" }, "3.51 - 3.75", null]), undefined); // sans libellé, ou pas un objet
    // Un champ sans liste n'a pas de « solution » : rien ne dit qu'elle s'écrirait.
    const free = rawField({ key: "q_free", label: "GPA (free text)", kind: "known", value: "5.4 / 6", source: "profile:education.gpa", confidence: "medium", flag: "a_valider", survey_key: "q_free", advice: { why: WHY, choices: [{ label: "Sur 4", value: "3.6 / 4" }] } });
    assert.equal(view([free])[0].choices, undefined);
    // Trois au plus ; pas deux fois la même.
    const many = choices([OTHER, OTHER, { label: "Sous 3", value: "< 3.0" }, { label: "3.01", value: "3.01 - 3.25" }, { label: "3.26", value: "3.26 - 3.50" }]);
    assert.deepEqual(many!.map((c) => c.value), ["3.51 - 3.75", "< 3.0", "3.01 - 3.25"]);
  });

  it("un lien ne touche jamais un champ sensible, une case de consentement ou un document", () => {
    const visa = rawField({ key: "q_visa", label: "Sponsorship?", type: "multi_value_single_select", kind: "sensitive", value: "No", options: ["Yes", "No"], source: "profile:(local)", flag: "sensitive", answered: true, profile_key: "work_authorization.US.sponsorship_required" });
    const agree = rawField({ key: "q_agree", label: "I certify", type: "checkbox", kind: "attestation", value: "", source: "page", flag: "attestation" });
    const linked = { ...OTHER, also: { q_visa: "Yes", q_agree: "true" } };
    assert.deepEqual(view([gpa({ why: WHY, choices: [linked] }), visa, agree])[0].choices, [{ label: OTHER.label, value: OTHER.value }]);
  });

  it("un texte rédigé ne se remplace pas d'un clic : la raison, pas de solutions", () => {
    const draft = rawField({ key: "q", label: "Why us?", type: "textarea", kind: "free_text", value: "Parce que…", source: "answers:why_company", options: ["Court.", "Long."], advice: { why: "Brouillon adapté à l'offre.", choices: [{ label: "Version courte", value: "Court." }] } });
    const [f] = view([draft]);
    assert.deepEqual([f.state, f.why, "choices" in f], ["check", "Brouillon adapté à l'offre.", false]);
  });

  it("un champ sensible n'a jamais de solutions, même si le dossier en porte", () => {
    const visa = rawField({ key: "q", label: "Sponsorship?", type: "multi_value_single_select", kind: "sensitive", value: "", options: ["Yes", "No"], source: "profile:(local)", flag: "sensitive", answered: false, profile_key: "work_authorization.US.sponsorship_required", advice: { why: "Ce poste est dans plusieurs pays et ton profil ne donne pas la même réponse pour tous : réponds pour celui que tu vises.", choices: [{ label: "Yes", value: "Yes" }] } });
    const [f] = view([visa]);
    assert.deepEqual([f.state, "choices" in f, f.note], ["you", false, "Ce poste est dans plusieurs pays et ton profil ne donne pas la même réponse pour tous : réponds pour celui que tu vises."]);
  });

  describe("publications et recherche (brief du 26/10) : sa liste vide, la question lui reste — et se règle d'un clic", () => {
    const EMPTY = "Ta liste « Recherche et publications » est vide : réponds ici, ou complète-la dans Réglages.";
    const pubs = (advice: unknown, over: Record<string, unknown> = {}): Record<string, unknown> =>
      rawField({ key: "q_pubs", label: "Publications", type: "textarea", required: true, kind: "unknown", value: "", source: "profile:research", confidence: "low", flag: "a_remplir", survey_key: "q_pubs", advice, ...over });

    it("« Répondre « N/A » » et « Ajouter une publication » arrivent au panneau ; rien n'est écrit à sa place", () => {
      const [f] = view([pubs({ why: EMPTY, choices: [{ label: "Répondre « N/A »", value: "N/A" }], add: "publication" })]);
      assert.deepEqual([f.state, f.value, f.note], ["you", "", EMPTY]);
      assert.deepEqual(f.choices, [{ label: "Répondre « N/A »", value: "N/A" }]);
      assert.deepEqual(f.add, { label: "Ajouter une publication", path: "/reglages#recherche" });
      assert.equal(C.sourceLabel(toDossier(rawDossier({ fields: [pubs({ why: EMPTY })] }))!.fields[0]), "profil · recherche et publications");
    });

    it("sur un champ sans liste, seule une façon de dire « rien » s'écrit d'un clic — jamais un texte", () => {
      const choices = (value: string) => view([pubs({ why: EMPTY, choices: [{ label: "Répondre", value }] })])[0].choices;
      assert.deepEqual(choices("None")?.map((c) => c.value), ["None"]);
      assert.deepEqual(choices("n/a")?.map((c) => c.value), ["n/a"]);
      assert.equal(choices("I am currently working on a paper."), undefined);
      assert.equal(choices("Not applicable, but soon"), undefined);
    });

    it("un lien vers Réglages inconnu, ou sur un champ sensible, n'est pas montré", () => {
      assert.equal(view([pubs({ why: EMPTY, add: "ailleurs" })])[0].add, undefined);
      const visa = rawField({ key: "q", label: "Sponsorship?", type: "multi_value_single_select", kind: "sensitive", value: "", options: ["Yes", "No"], source: "profile:(local)", flag: "sensitive", answered: false, profile_key: "work_authorization.US.sponsorship_required", advice: { why: "x", add: "publication" } });
      assert.equal(view([visa])[0].add, undefined);
    });
  });

  it("une question laissée à la personne dit pourquoi, avec les mots du cerveau", () => {
    const missing = rawField({ key: "q", label: "GPA", type: "multi_value_single_select", required: true, kind: "unknown", value: "", options: BANDS, source: "profile:education.gpa", confidence: "low", flag: "a_remplir", advice: { why: "Ta moyenne n'est pas dans ton profil : ajoute-la avec son échelle (ex. « 5.4 / 6 ») et je la convertirai pour ce formulaire." } });
    const [f] = view([missing]);
    assert.deepEqual([f.state, f.note, "why" in f], ["you", "Ta moyenne n'est pas dans ton profil : ajoute-la avec son échelle (ex. « 5.4 / 6 ») et je la convertirai pour ce formulaire.", false]);
  });

  it("une raison est un texte court : rien d'autre ne passe", () => {
    const why = (raw: unknown) => view([gpa({ why: raw })])[0].why;
    const fallback = "Tiré de ton profil, mais la question ne le demande pas mot pour mot : vérifie.";
    assert.equal(why(42), fallback);
    assert.equal(why("   "), fallback);
    assert.equal(why("x".repeat(401)), fallback);
    assert.equal(why("  Une raison.  "), "Une raison.");
  });

  it("un facultatif laissé vide n'est pas « à régler » : il sort du compte « à toi »", () => {
    const optional = rawField({ key: "q_other", label: "If other, please specify", kind: "unknown", value: "", source: "(aucune source)", confidence: "low", flag: "optionnel", survey_key: "q_other" });
    const required = rawField({ key: "q_school", label: "High school", required: true, kind: "unknown", value: "", source: "profile:education.high_school", confidence: "low", flag: "a_remplir", survey_key: "q_school" });
    const eeo = rawField({ key: "q_gender", label: "Gender", type: "multi_value_single_select", kind: "sensitive", value: "", source: "profile:(local)", flag: "sensitive", options: ["Male", "Female"], answered: false, profile_key: "eeo.gender" });
    const fields = view([optional, required, eeo]);
    assert.deepEqual(fields.map((f) => [f.key, f.state, f.optional ?? false]), [["q_other", "you", true], ["q_school", "you", false], ["q_gender", "you", false]]);
    assert.deepEqual(C.runCounts(fields), { fields: 3, sure: 0, check: 0, you: 2, unreviewed: 0, optional: 1 });
    // Un facultatif REMPLI est un champ comme un autre.
    assert.equal(view([{ ...optional, value: "x", kind: "known", confidence: "high" }])[0].optional, undefined);
  });

  it("la source se lit en clair : choix de Kairo, hypothèse, nouveaux faits du profil", () => {
    const label = (source: string, over: Record<string, unknown> = {}) => view([gpa(undefined, { source, ...over })])[0].sourceLabel;
    assert.equal(label("llm:choice"), "choisi par Kairo");
    assert.equal(label("assumed:education.start_month"), "hypothèse");
    assert.equal(label("profile:education.gpa"), "profil · moyenne");
    assert.equal(label("profile:education.high_school"), "profil · lycée");
    assert.equal(label("llm:none", { value: "", kind: "unknown" }), "aucune source");
  });
});

describe("envoi automatique : jamais sur un choix du modèle pas encore relu (décision du 09/10)", () => {
  const picked = (over: Record<string, unknown> = {}) =>
    rawField({ key: "q_hear", label: "How did you hear about us?", type: "multi_value_single_select", kind: "choice", value: "Job board", options: ["Job board", "Other"], source: "llm:choice", confidence: "medium", flag: "a_valider", survey_key: "q_hear", ...over });
  const sure = rawField({ key: "first_name", label: "First Name", value: "Ada", survey_key: "first_name" });
  const blocker = (fields: Record<string, unknown>[]) => C.autoSubmitBlocker(C.panelFields(toDossier(rawDossier({ fields, runner: null }))!));

  it("un formulaire qui porte un choix du modèle « à vérifier » ne part pas tout seul, et dit pourquoi", () => {
    assert.equal(blocker([sure, picked()]), "Envoi automatique suspendu : 1 réponse choisie par Kairo attend ta relecture.");
    assert.equal(blocker([sure, picked(), picked({ key: "q_office", survey_key: "q_office", source: "memory" })]), "Envoi automatique suspendu : 2 réponses choisies par Kairo attendent ta relecture.");
    // Un texte écrit pour la question par le modèle (point 35 du test réel) : pas plus.
    const written = picked({ key: "q_why", survey_key: "q_why", type: "textarea", kind: "free_text", value: "I like markets.", options: [], source: "answers:(rédigé)" });
    assert.equal(blocker([sure, written]), "Envoi automatique suspendu : 1 réponse choisie par Kairo attend ta relecture.");
  });

  it("relu, corrigé par la personne, ou sans choix du modèle : rien ne le retient", () => {
    assert.equal(blocker([sure]), null);
    assert.equal(blocker([sure, picked({ reviewed_at: "2026-10-09T12:00:00.000Z" })]), null);
    assert.equal(blocker([sure, picked({ edited: true })]), null);
    // Un fait du profil « à vérifier » (alias, conversion) n'est pas un choix du modèle.
    assert.equal(blocker([sure, picked({ source: "profile:education.gpa" })]), null);
    // Une question du dossier que cette page ne pose pas ne retient pas l'envoi de cette page.
    assert.equal(blocker([sure, picked({ survey_key: undefined })]), null);
  });
});

describe("le cerveau, vu de l'extension", () => {
  const NOW = Date.parse("2026-10-07T10:00:30.000Z");
  const task = (status: string, ageS: number, startedAt: string | null = null) => ({ status, createdAt: new Date(NOW - ageS * 1000).toISOString(), startedAt });
  it("rien d'ouvert : au repos ; une tâche en file ou en cours : en attente de ses réponses", () => {
    assert.equal(C.brainStatus([], NOW), "idle");
    assert.equal(C.brainStatus([task("done", 60), task("failed", 60)], NOW), "idle");
    assert.equal(C.brainStatus([task("queued", 5)], NOW), "pending");
    assert.equal(C.brainStatus([task("running", 90, "2026-10-07T10:00:00.000Z")], NOW), "pending");
  });

  it("en file depuis plus de 20 s sans worker, ou mise en attente : le worker ne répond pas", () => {
    assert.equal(C.brainStatus([task("queued", 20)], NOW), "pending");
    assert.equal(C.brainStatus([task("queued", 21)], NOW), "waiting");
    assert.equal(C.brainStatus([task("waiting", 2)], NOW), "waiting");
    assert.equal(C.brainStatus([task("queued", 21), task("running", 3, "2026-10-07T10:00:27.000Z")], NOW), "pending");
  });
});

describe("écritures, relecture et correction dans le dossier", () => {
  const AT = "2026-10-07T10:00:00.000Z";

  it("le résultat d'une écriture rejoint le rapport d'essai du champ ; une clé inconnue ou cachée est ignorée", () => {
    const next = C.withWrites(dossier, { q_phone: { write: "ok" }, q_hear: { write: "skipped", reason: "no_option" }, inconnue: { write: "ok" }, q_token: { write: "ok" } }, AT);
    assert.deepEqual(next.runner!.fields.q_phone, { status: "filled", write: "ok", writeReason: undefined });
    assert.deepEqual(next.runner!.fields.q_hear, { status: "required_empty", value: "", write: "skipped", writeReason: "no_option" });
    assert.equal("inconnue" in next.runner!.fields, false);
    assert.equal("q_token" in next.runner!.fields, false);
    assert.equal(next.runner!.mode, "dry-run"); // l'essai à blanc reste l'essai à blanc
    assert.equal(C.fieldState(next, next.fields.find((f) => f.key === "q_phone")!), "sure");
    assert.equal(dossier.runner!.fields.q_phone.write, "failed"); // l'original n'est pas touché
  });

  it("sans rapport d'essai, le copilote crée le sien", () => {
    const next = C.withWrites(toDossier(rawDossier({ runner: null }))!, { first_name: { write: "ok" } }, AT);
    assert.deepEqual(next.runner, { at: AT, ok: false, captcha: false, mode: "copilot", fields: { first_name: { status: "filled", write: "ok", writeReason: undefined } } });
  });

  it("« ok » : un champ à vérifier devient relu ; sans effet sur un champ sûr, à toi, ou déjà relu", () => {
    const reviewed = C.withReview(dossier, "q_school", AT);
    assert.equal(reviewed.fields.find((f) => f.key === "q_school")!.reviewedAt, AT);
    assert.equal(C.runCounts(C.panelFields(reviewed)).unreviewed, 1);
    assert.equal(C.withReview(dossier, "first_name", AT), dossier);
    assert.equal(C.withReview(dossier, "q_hear", AT), dossier);
    assert.equal(C.withReview(dossier, "absente", AT), dossier);
    assert.equal(C.withReview(reviewed, "q_school", "2026-10-07T11:00:00.000Z"), reviewed);
  });

  it("une correction est la valeur de Ben : marquée, datée, relue, et l'endroit est noté pour la mesure", () => {
    const next = C.withCorrection(dossier, "q_school", "ETH Zurich", "page", AT);
    const f = next.fields.find((x) => x.key === "q_school")!;
    assert.deepEqual([f.value, f.edited, f.editedAt, f.reviewedAt, f.flag], ["ETH Zurich", true, AT, AT, null]);
    assert.equal(C.fieldState(next, f), "sure");
    assert.equal(next.runner!.fields.q_school.correctedIn, "page");
    assert.equal(C.runCounts(C.panelFields(next)).unreviewed, 1);
  });

  it("l'ancienne écriture ne dit plus rien d'une valeur corrigée : un champ « écriture ratée » corrigé n'est plus à toi", () => {
    const next = C.withCorrection(dossier, "q_phone", "+41 21 000 00 00", "page", AT);
    const report = next.runner!.fields.q_phone;
    assert.deepEqual([report.write, report.writeReason, report.correctedIn], [undefined, undefined, "page"]);
    assert.equal(C.fieldState(next, next.fields.find((f) => f.key === "q_phone")!), "sure");
  });

  it("un sensible fermé corrigé avec une valeur hors des options est vidé ; avec une option, il la garde", () => {
    const bad = C.withCorrection(dossier, "q_visa", "Peut-être", "panel", AT).fields.find((f) => f.key === "q_visa")!;
    assert.deepEqual([bad.value, bad.answered, bad.kind], ["", false, "sensitive"]);
    const good = C.withCorrection(dossier, "q_visa", "Yes", "panel", AT).fields.find((f) => f.key === "q_visa")!;
    assert.deepEqual([good.value, good.answered, good.edited], ["Yes", true, true]);
  });

  it("un sensible fermé à CHOIX MULTIPLE garde la ou les options que Ben donne (constat du 13/10 : sa réponse était effacée)", () => {
    const options = ["Prefer not to say", "Man", "Non-binary", "Woman"];
    const gender = (value: unknown) =>
      one({ key: "q_gender", label: "Gender identity", type: "multi_value_multi_select", kind: "sensitive", value, options, source: "profile:(local)", flag: "sensitive", answered: true, profile_key: "eeo.gender", survey_key: "627", class: "eeo" });
    const shown = (d: Dossier) => C.panelFields(d)[0];
    // La réponse du profil (une option, écrite comme un texte) se lit comme la liste qu'attend la question.
    assert.deepEqual([shown(gender("Prefer not to say")).value, shown(gender("Prefer not to say")).state], [["Prefer not to say"], "sure"]);
    const one_ = C.withCorrection(gender("Prefer not to say"), "q_gender", ["Man"], "panel", AT);
    assert.deepEqual([one_.fields[0].value, one_.fields[0].answered, one_.fields[0].edited], [["Man"], true, true]);
    assert.deepEqual([shown(one_).value, shown(one_).state], [["Man"], "sure"]);
    const two = C.withCorrection(gender("Prefer not to say"), "q_gender", ["Man", "Non-binary"], "page", AT);
    assert.deepEqual(shown(two).value, ["Man", "Non-binary"]);
    // Jamais un texte arbitraire : ce qui n'est pas une option du formulaire ne reste pas.
    const forged = C.withCorrection(gender("Prefer not to say"), "q_gender", ["Man", "Autre chose"], "panel", AT);
    assert.deepEqual(shown(forged).value, ["Man"]);
    const none = C.withCorrection(gender("Prefer not to say"), "q_gender", ["Autre chose"], "panel", AT);
    assert.deepEqual([none.fields[0].value, none.fields[0].answered, shown(none).state], [[], false, "you"]);
    // Vidée exprès : rien à écrire, la question est à elle.
    const emptied = C.withCorrection(gender("Prefer not to say"), "q_gender", [], "panel", AT);
    assert.deepEqual([shown(emptied).value, shown(emptied).state], [[], "you"]);
  });

  it("Ben peut vider sa réponse ; renvoyer la même valeur vaut « ok », pas une correction", () => {
    const emptied = C.withCorrection(dossier, "q_why", "", "panel", AT).fields.find((f) => f.key === "q_why")!;
    assert.deepEqual([emptied.value, emptied.edited], ["", true]);
    const same = C.withCorrection(dossier, "q_school", "Ecole Polytechnique Fédérale de Lausanne", "panel", AT);
    const f = same.fields.find((x) => x.key === "q_school")!;
    assert.deepEqual([f.edited, f.reviewedAt, same.runner!.fields.q_school.correctedIn], [undefined, AT, undefined]);
  });

  it("ce qui ne se corrige pas dans le panneau est refusé, avec sa raison en clair", () => {
    const refusal = (key: string, value: unknown) => C.correctionRefusal(dossier.fields.find((f) => f.key === key), value);
    assert.equal(refusal("q_school", "ETH Zurich"), null);
    assert.equal(refusal("q_visa", "Yes"), null);
    assert.equal(refusal("q_agree", true), "Cette case se coche dans la page, par toi.");
    assert.equal(refusal("q_open", "Française"), "Cette réponse reste hors de Kairo : saisis-la dans la page.");
    assert.equal(refusal("resume", "cv.pdf"), "Un document se joint dans la page.");
    assert.equal(refusal("q_token", "x"), "Ce champ ne se corrige pas.");
    assert.equal(refusal("q_school", ["ETH Zurich"]), "Cette réponse n'a pas la forme attendue.");
    assert.equal(refusal("q_school", { label: "ETH" }), "Cette réponse n'a pas la forme attendue.");
    assert.equal(refusal("q_why", 12), "Cette réponse n'a pas la forme attendue.");
    assert.equal(refusal("q_why", true), "Cette réponse n'a pas la forme attendue.");
    assert.equal(refusal("q_why", "x".repeat(20001)), "Cette réponse n'a pas la forme attendue.");
    const multi = one({ type: "multi_value_multi_select", kind: "choice", value: ["Français"], options: ["Français", "English"] }).fields[0];
    assert.equal(C.correctionRefusal(multi, ["Français", "English"]), null);
    assert.equal(C.correctionRefusal(multi, "Français"), "Cette réponse n'a pas la forme attendue.");
  });
});

describe("mesure : ce qu'est devenu chaque champ", () => {
  const RUN = { id: "run-1", provider: "greenhouse" as const };
  const outcome = (key: string, over: Record<string, unknown> = {}) => ({ key, written: true, verified: true, finalSame: true, finalEmpty: false, correctedIn: null, ...over });

  it("une ligne par champ rapporté : pilote, nature, classe, source, confiance — des booléens, aucune valeur", () => {
    const rows = C.outcomeRows(RUN, dossier, [outcome("first_name"), outcome("q_school"), outcome("q_hear", { written: false, verified: null, finalSame: null })]);
    assert.deepEqual(rows[0], {
      run_id: "run-1", field_key: "first_name", provider: "greenhouse", widget: "text", qtype: "input_text", class: "plain",
      source: "profile", confidence: "high", required: true, written: true, verified: true, final_same: true, final_empty: false,
      reviewed: null, corrected_in: null,
    });
    assert.deepEqual([rows[1].widget, rows[1].qtype, rows[1].confidence, rows[1].reviewed], ["react_select", "multi_value_single_select", "medium", false]);
    assert.deepEqual([rows[2].source, rows[2].written, rows[2].verified, rows[2].final_same, rows[2].reviewed], ["none", false, null, null, false]);
    assert.doesNotMatch(JSON.stringify(rows), /Benjamin|Lausanne|"value"/);
  });

  it("relu : vrai pour un champ validé ou corrigé, faux pour un « à vérifier » parti tel quel, sans objet pour un champ sûr", () => {
    const AT = "2026-10-07T10:00:00.000Z";
    const reviewed = C.withReview(dossier, "q_school", AT);
    const corrected = C.withCorrection(dossier, "q_why", "Mon texte.", "panel", AT);
    const row = (d: Dossier, key: string) => C.outcomeRows(RUN, d, [outcome(key)])[0];
    assert.equal(row(reviewed, "q_school").reviewed, true);
    assert.equal(row(dossier, "q_why").reviewed, false);
    assert.equal(row(dossier, "q_visa").reviewed, null);
    assert.deepEqual([row(corrected, "q_why").reviewed, row(corrected, "q_why").corrected_in, row(corrected, "q_why").source], [true, "panel", "none"]);
    // Valeur saisie par Ben dans la fiche (confiance « low » d'origine) : c'est sa décision, pas un non-relu.
    assert.equal(row(dossier, "q_pron").reviewed, true);
  });

  it("la correction rapportée par l'extension l'emporte sur celle notée dans le dossier", () => {
    const corrected = C.withCorrection(dossier, "q_school", "ETH Zurich", "panel", "2026-10-07T10:00:00.000Z");
    assert.equal(C.outcomeRows(RUN, corrected, [outcome("q_school", { correctedIn: "page" })])[0].corrected_in, "page");
    assert.equal(C.outcomeRows(RUN, corrected, [outcome("q_school")])[0].corrected_in, "panel");
  });

  it("source de la mesure, déduite du code de source", () => {
    const src = (over: Record<string, unknown>) => C.outcomeRows(RUN, one({ value: "x", ...over }), [outcome("q")])[0].source;
    assert.equal(src({ source: "profile:education.school" }), "profile");
    assert.equal(src({ source: "profile:(local)", kind: "sensitive", type: "multi_value_single_select", options: ["x"] }), "profile");
    assert.equal(src({ source: "profile:education.degree_timeline" }), "rule");
    assert.equal(src({ source: "answers:why_company", kind: "free_text" }), "profile");
    assert.equal(src({ source: "memory:42" }), "memory");
    assert.equal(src({ source: "alias:school" }), "alias");
    assert.equal(src({ source: "llm" }), "llm");
    assert.equal(src({ source: "page" }), "page");
    assert.equal(src({ source: "(aucune source)" }), "none");
    assert.equal(src({ source: "ben", kind: "attestation" }), "none");
  });

  it("un champ inconnu ou caché n'a pas de ligne ; un champ rapporté deux fois n'en a qu'une ; l'ATS du dossier sert de repli", () => {
    const rows = C.outcomeRows({ id: "run-1", provider: null }, dossier, [outcome("absente"), outcome("q_token"), outcome("first_name"), outcome("first_name", { written: false })]);
    assert.deepEqual(rows.map((r) => [r.field_key, r.written, r.provider]), [["first_name", true, "greenhouse"]]);
  });
});

describe("indices d'écriture posés par le cerveau", () => {
  it("suivent le champ jusqu'au script de page — jamais pour un sensible, jamais autre chose que du texte", () => {
    const d = toDossier(
      rawDossier({
        fields: [
          rawField({ key: "q_school", type: "multi_value_single_select", kind: "choice", value: "EPFL", hints: { variants: ["École Polytechnique Fédérale de Lausanne", 3, ""], country_names: ["Switzerland"], autre: "x" } }),
          rawField({ key: "q_visa", type: "multi_value_single_select", kind: "sensitive", value: "No", options: ["Yes", "No"], hints: { variants: ["Non"] } }),
          rawField({ key: "first_name", value: "Ada" }),
        ],
      }),
    )!;
    const byKey = Object.fromEntries(C.panelFields(d).map((f) => [f.key, f]));
    assert.deepEqual(byKey.q_school.hints, { variants: ["École Polytechnique Fédérale de Lausanne"], countryNames: ["Switzerland"] });
    assert.equal(byKey.q_visa.hints, undefined);
    assert.equal("hints" in byKey.first_name, false);
  });
});

describe("champs écrits avec un autre (confirmation d'e-mail)", () => {
  it("les clés de relevé à écrire avec le champ le suivent jusqu'au script de page — du texte seulement, jamais pour un sensible", () => {
    const d = toDossier(
      rawDossier({
        fields: [
          rawField({ key: "email", value: "ada.martin@example.org", mirrors: ["email_confirmation", 7, ""] }),
          rawField({ key: "q_visa", type: "multi_value_single_select", kind: "sensitive", value: "No", options: ["Yes", "No"], mirrors: ["visa_again"] }),
          rawField({ key: "first_name", value: "Ada" }),
        ],
      }),
    )!;
    const byKey = Object.fromEntries(C.panelFields(d).map((f) => [f.key, f]));
    assert.deepEqual(byKey.email.mirrors, ["email_confirmation"]);
    assert.equal("mirrors" in byKey.q_visa, false);
    assert.equal("mirrors" in byKey.first_name, false);
  });
});

describe("une réponse qui en décide d'autres (lieu choisi, point 37 du test réel)", () => {
  it("le drapeau `decides` du cerveau suit le champ jusqu'au script de page, et lui seul", () => {
    const d = toDossier(
      rawDossier({
        fields: [
          rawField({ key: "q_place", type: "multi_value_multi_select", value: [], options: ["Paris", "London"], decides: true }),
          rawField({ key: "q_other", value: "x", decides: "oui" }),
        ],
      }),
    )!;
    const byKey = Object.fromEntries(C.panelFields(d).map((f) => [f.key, f]));
    assert.equal(byKey.q_place.decides, true);
    assert.equal("decides" in byKey.q_other, false);
  });

  it("un exercice à faire (point 40) : sa durée annoncée suit le champ, bornée ; rien d'autre ne passe", () => {
    const d = toDossier(
      rawDossier({
        fields: [
          rawField({ key: "q_ex", label: "Exercise Submission (Shared URL)", kind: "unknown", value: "", task: { minutes: 2 } }),
          rawField({ key: "q_long", kind: "unknown", value: "", task: { minutes: 99999 } }),
          rawField({ key: "q_odd", kind: "unknown", value: "", task: "oui" }),
        ],
      }),
    )!;
    const byKey = Object.fromEntries(C.panelFields(d).map((f) => [f.key, f]));
    assert.deepEqual(byKey.q_ex.task, { minutes: 2 });
    assert.deepEqual(byKey.q_long.task, { minutes: null });
    assert.equal("task" in byKey.q_odd, false);
  });

  it("une réponse retirée par le cerveau (lieux en désaccord) le dit au script de page", () => {
    const d = toDossier(
      rawDossier({
        fields: [rawField({ key: "q_visa", type: "multi_value_single_select", kind: "sensitive", value: "", options: ["Yes", "No"], source: "profile:(local)", withdrawn: true })],
      }),
    )!;
    assert.equal(C.panelFields(d)[0].withdrawn, true);
  });
});

describe("formulaire hébergé par l'employeur", () => {
  const JANE = "https://www.janestreet.com/join-jane-street/apply/8589868002/?gh_jid=8589868002";
  const EMBED = "https://boards.greenhouse.io/embed/job_app?for=janestreet&token=8589868002";

  it("le board d'un employeur qui héberge son formulaire donne l'adresse de CE formulaire ; un board ordinaire, rien", () => {
    assert.equal(C.hostedFormUrl("janestreet", "8589868002"), JANE);
    assert.equal(C.hostedFormUrl("pinterest", "7001"), null);
    // Le dossier est modifiable par son compte : seul un numéro d'annonce entre dans une adresse.
    for (const id of ["", "8589868002/../x", "85 89", "abc", 8589868002, null]) assert.equal(C.hostedFormUrl("janestreet", id), null);
    for (const board of ["constructor", "toString", "__proto__", "", null, 3]) assert.equal(C.hostedFormUrl(board, "8589868002"), null);
  });

  it("adresse à ouvrir : celle que le dossier a retenue, sinon celle de l'employeur, sinon la première du planificateur", () => {
    const job = { board: "janestreet", gh_id: "8589868002", apply_urls: [EMBED] };
    // L'adresse `embed/job_app` de Greenhouse répond 404 pour ce board : jamais elle.
    assert.equal(C.formUrlOf(job), JANE);
    assert.equal(C.formUrlOf({ ...job, form_url: "https://www.janestreet.com/join-jane-street/apply/8589868002/" }), "https://www.janestreet.com/join-jane-street/apply/8589868002/");
    assert.equal(C.formUrlOf({ board: "pinterest", gh_id: "7001", apply_urls: ["https://job-boards.greenhouse.io/pinterest/jobs/7001"] }), "https://job-boards.greenhouse.io/pinterest/jobs/7001");
    // Rien de connu, ou autre chose qu'une adresse web : rien.
    assert.equal(C.formUrlOf({ board: "pinterest", gh_id: "7001", apply_urls: [] }), null);
    assert.equal(C.formUrlOf({ board: "pinterest", gh_id: "7001", form_url: "javascript:alert(1)", apply_urls: ["ftp://x"] }), null);
    assert.equal(C.formUrlOf(null), null);
  });

  it("formulaire d'une annonce désignée par board/numéro : celui que greenhouse.io sert, ou celui de l'employeur", () => {
    // L'offre renvoie vers le site de l'employeur (HRT, Databricks) : l'extension n'y tourne pas.
    assert.equal(C.greenhouseFormUrl("wehrtyou/8257369"), "https://job-boards.greenhouse.io/embed/job_app?for=wehrtyou&token=8257369");
    assert.equal(C.greenhouseFormUrl("databricks/6866531002"), "https://job-boards.greenhouse.io/embed/job_app?for=databricks&token=6866531002");
    // Un employeur qui héberge son formulaire : `embed/job_app` y répond 404 — jamais elle.
    assert.equal(C.greenhouseFormUrl("janestreet/8589868002"), JANE);
    // L'adresse rendue désigne la même annonce (board ET numéro) : la page s'y rattachera.
    assert.equal(C.runJobRef(null, { url: C.greenhouseFormUrl("wehrtyou/8257369") }), "wehrtyou/8257369");
    // Rien d'autre qu'un board et un numéro n'entre dans une adresse.
    for (const ref of [null, undefined, "", "wehrtyou", "wehrtyou/", "/8257369", "wehrtyou/abc", "wehrtyou/82 57", "a/b/1", "wehrtyou/1?x=2", "wehr&tyou/1", "wehrtyou/1#x", "../1", "wehrtyou/123456789012345678901"]) {
      assert.equal(C.greenhouseFormUrl(ref), null, String(ref));
    }
  });

  it("identité de l'annonce d'un remplissage (board/numéro) : celle du dossier, sinon celle de l'offre", () => {
    assert.equal(C.runJobRef({ board: "Pinterest", gh_id: "7001" }, null), "pinterest/7001");
    // Pas encore de dossier : l'offre, lue comme le worker (source du catalogue, numéro de son adresse).
    assert.equal(C.runJobRef(null, { source: "ats:greenhouse:pinterest", url: "https://www.pinterestcareers.com/jobs/7001" }), "pinterest/7001");
    assert.equal(C.runJobRef(null, { source: "jobspy:linkedin", url: "https://boards.greenhouse.io/embed/job_app?for=doctolib&token=42" }), "doctolib/42");
    assert.equal(C.runJobRef({ title: "x" }, { source: "ats:greenhouse:janestreet", url: "https://www.janestreet.com/join-jane-street/position/8589868002/?gh_jid=8589868002" }), "janestreet/8589868002");
    // Le formulaire du dossier ne change jamais sous les réponses de la personne : il l'emporte.
    assert.equal(C.runJobRef({ board: "pinterest", gh_id: "7001" }, { source: "ats:greenhouse:autre", url: "https://job-boards.greenhouse.io/autre/jobs/9" }), "pinterest/7001");
    // Le dossier est modifiable par son compte : un board et un numéro, rien d'autre — et pas de repli sur l'offre.
    for (const job of [{ board: "pin/terest", gh_id: "7001" }, { board: "pinterest", gh_id: "70 01" }, { board: "pinterest", gh_id: "7001/../9" }, { board: "-x", gh_id: "1" }]) {
      assert.equal(C.runJobRef(job, { source: "ats:greenhouse:pinterest", url: "https://job-boards.greenhouse.io/pinterest/jobs/7001" }), null);
    }
    // Rien qui désigne une annonce Greenhouse : rien.
    assert.equal(C.runJobRef(null, { source: "jobspy:linkedin", url: "https://www.linkedin.com/jobs/view/42" }), null);
    assert.equal(C.runJobRef(null, { source: "ats:greenhouse:pinterest", url: null }), null);
    assert.equal(C.runJobRef(null, null), null);
  });
});

describe("cases de consentement : cochées par la règle écrite de la personne (spec § 7.5, migration 083)", () => {
  const RETAIN = "By checking this box, I agree to allow JetBrains to retain my data for future opportunities.";
  // Une case telle que le cerveau la rend : sa règle appliquée, ou posée avec sa raison.
  const consent = (attestation: unknown, over: Record<string, unknown> = {}) =>
    rawField({ key: "page:consent", label: RETAIN, type: "checkbox", required: true, kind: "attestation", class: "attestation", widget: "checkbox", survey_key: "consent", value: "", source: "page", confidence: "high", flag: "attestation", attestation, ...over });
  const ticked = consent({ types: ["data_retention"], rule: "check", sense: "accept" }, { value: true, source: "rule:data_retention", flag: null });
  const left = consent({ types: ["marketing"], rule: "leave", sense: "accept" }, { value: false, source: "rule:marketing", flag: null });
  const inverse = consent({ types: ["marketing"], rule: "check", sense: "refuse" }, { value: false, source: "rule:marketing", flag: null });
  const panel = (raw: Record<string, unknown>) => {
    const d = toDossier(rawDossier({ fields: [raw], runner: null }))!;
    return { d, f: d.fields[0], p: C.panelFields(d)[0] };
  };

  it("sa règle l'a cochée : champ sûr, à écrire, et la source dit QUELLE règle", () => {
    const { p } = panel(ticked);
    assert.deepEqual([p.state, p.value, p.note, p.cls], ["sure", true, null, "attestation"]);
    assert.equal(p.sourceLabel, "cochée · ta règle « garder mon dossier »");
    // Un clic pour la décocher, rien d'autre : ce n'est pas un champ qu'on édite.
    assert.deepEqual([p.uncheck, p.editable], [true, false]);
  });

  it("plusieurs types : toutes les règles qui ont joué sont nommées", () => {
    const both = consent({ types: ["truthfulness", "privacy_notice"], rule: "check", sense: "accept" }, { value: true, source: "rule:truthfulness", flag: null });
    assert.equal(panel(both).p.sourceLabel, "cochée · tes règles « informations exactes » et « politique de confidentialité lue »");
  });

  it("sa règle la laisse décochée (refus, ou case tournée à l'envers) : sûre, rien à écrire, et c'est dit", () => {
    const l = panel(left).p;
    assert.deepEqual([l.state, l.value, l.uncheck, l.sourceLabel], ["sure", false, undefined, "laissée décochée · ta règle « communications »"]);
    const i = panel(inverse).p;
    assert.deepEqual([i.state, i.value, i.sourceLabel], ["sure", false, "laissée décochée · ta règle « communications » (la cocher refuserait)"]);
  });

  it("un choix multiple à une seule option se coche par sa règle comme une case", () => {
    const ack = consent({ types: ["privacy_notice"], rule: "check", sense: "accept" }, { type: "multi_value_multi_select", options: ["Acknowledge/Confirm"], widget: "checkbox_group", value: ["Acknowledge/Confirm"], source: "rule:privacy_notice", flag: null });
    const { p } = panel(ack);
    assert.deepEqual([p.state, p.value, p.uncheck], ["sure", ["Acknowledge/Confirm"], true]);
  });

  it("posée : à toi, avec la raison — inconnue, clause étrangère, sens incertain, ou ta règle sur « me demander »", () => {
    const note = (attestation: unknown) => panel(consent(attestation)).p;
    assert.deepEqual([note({ types: [], ask: "unknown" }).state, note({ types: [], ask: "unknown" }).note], ["you", "Case de consentement — à toi. Je ne la reconnais pas."]);
    assert.equal(note({ types: ["truthfulness"], ask: "foreign", clause: "arbitrage" }).note, "Case de consentement — à toi. Elle engage aussi à autre chose : arbitrage.");
    assert.equal(note({ types: ["marketing"], ask: "unclear" }).note, "Case de consentement — à toi. Je ne sais pas si la cocher accepte ou refuse.");
    assert.equal(note({ types: ["data_retention"], ask: "no_rule" }).note, "Case de consentement — à toi. Ta règle « garder mon dossier » est sur « me demander ».");
    // Jamais de valeur à écrire pour une case posée, quoi que dise le dossier.
    const forced = panel(consent({ types: [], ask: "unknown" }, { value: true })).p;
    assert.deepEqual([forced.state, forced.value, forced.uncheck], ["you", false, undefined]);
  });

  it("sans trace d'une règle, une case cochée dans le dossier n'est JAMAIS sûre (dossiers d'avant, autre chemin)", () => {
    for (const attestation of [undefined, null, {}, { types: ["data_retention"] }, { types: ["data_retention"], rule: "toujours" }, { rule: "check" }, "check"]) {
      const { p } = panel(consent(attestation, { value: true, flag: null }));
      assert.deepEqual([p.state, p.value], ["you", false], JSON.stringify(attestation));
    }
  });

  it("elle la décoche d'un clic : c'est SA décision — la valeur est fausse, la règle ne dit plus rien", () => {
    const { d } = panel(ticked);
    assert.equal(C.correctionRefusal(d.fields[0], false), null);
    const after = C.withCorrection(d, "page:consent", false, "panel", "2026-10-09T10:00:00.000Z");
    const p = C.panelFields(after)[0];
    assert.deepEqual([after.fields[0].value, after.fields[0].edited, p.state, p.value, p.uncheck], [false, true, "sure", false, undefined]);
    assert.equal(p.sourceLabel, "décochée par toi");
    assert.equal(C.runCounts(C.panelFields(after)).unreviewed, 0);
    // Choix multiple à une option : décocher, c'est la liste vide.
    const ack = panel(consent({ types: ["privacy_notice"], rule: "check", sense: "accept" }, { type: "multi_value_multi_select", options: ["Acknowledge/Confirm"], value: ["Acknowledge/Confirm"], source: "rule:privacy_notice", flag: null }));
    assert.equal(C.correctionRefusal(ack.d.fields[0], []), null);
  });

  it("COCHER une case ne passe jamais par le panneau ni par l'API : seulement sa règle, ou son geste dans la page", () => {
    const refused = "Cette case se coche dans la page, par toi.";
    for (const raw of [ticked, left, consent({ types: [], ask: "unknown" })]) {
      const { d } = panel(raw);
      assert.equal(C.correctionRefusal(d.fields[0], true), refused);
      assert.equal(C.correctionRefusal(d.fields[0], "true"), refused);
    }
    const ack = panel(consent({ types: ["privacy_notice"], ask: "no_rule" }, { type: "multi_value_multi_select", options: ["Acknowledge/Confirm"], value: [] }));
    assert.equal(C.correctionRefusal(ack.d.fields[0], ["Acknowledge/Confirm"]), refused);
    // Et décocher une case qui n'est pas cochée par règle n'a pas de sens : même refus.
    assert.equal(C.correctionRefusal(panel(consent({ types: [], ask: "unknown" })).d.fields[0], false), refused);
  });

  it("le journal de la règle (texte de la case, types, règle appliquée) traverse le dossier sans perte", () => {
    const { d } = panel(ticked);
    const back = fromDossier(d).fields[0] as Record<string, unknown>;
    assert.deepEqual(back.attestation, { types: ["data_retention"], rule: "check", sense: "accept" });
    assert.equal(back.label, RETAIN);
  });

  it("les types ont un nom que la personne lit, dans l'ordre de la spec — les dix de la 083, puis l'accusé de lecture (088)", () => {
    assert.deepEqual(C.ATTESTATION_TYPES, ["truthfulness", "privacy_notice", "data_processing", "data_retention", "talent_pool", "marketing", "background_check", "criminal_record", "sanctions", "non_compete", "acknowledgment"]);
    assert.deepEqual(C.ATTESTATION_TYPES.map((t) => C.ATTESTATION_LABELS[t].title), [
      "Informations exactes", "Politique de confidentialité lue", "Traitement de mes données", "Garder mon dossier", "Vivier",
      "Communications", "Vérification d'antécédents", "Casier", "Sanctions", "Non-concurrence", "Accusés de lecture",
    ]);
  });

  it("accusé de lecture en liste à UNE option (choix unique) : coché par sa règle, il porte l'option ; elle peut le décocher", () => {
    const OPTION = "I am aware that I can only apply to one position.";
    const ack = (over: Record<string, unknown> = {}) =>
      rawField({ key: "q_one", label: "Reminder that you can only apply for one role.", type: "multi_value_single_select", required: true, kind: "attestation", value: OPTION, options: [OPTION], source: "rule:acknowledgment", flag: null, survey_key: "q_one", attestation: { types: ["acknowledgment"], rule: "check", sense: "accept" }, ...over });
    const d = toDossier(rawDossier({ fields: [ack()], runner: null }))!;
    const [f] = C.panelFields(d);
    assert.deepEqual([f.state, f.value, f.sourceLabel, f.uncheck, f.note], ["sure", OPTION, "cochée · ta règle « accusés de lecture »", true, null]);
    // La décocher : oui, d'un clic (valeur vide) ; la « cocher » ou y écrire autre chose : jamais par ici.
    assert.equal(C.correctionRefusal(d.fields[0], ""), null);
    assert.equal(C.correctionRefusal(d.fields[0], "Autre chose"), "Cette case se coche dans la page, par toi.");
    // Sans sa règle pour ce type : posée, rien à écrire.
    const asked = C.panelFields(toDossier(rawDossier({ fields: [ack({ value: "", source: "page", flag: "attestation", attestation: { types: ["acknowledgment"], ask: "no_rule" } })], runner: null }))!)[0];
    assert.deepEqual([asked.state, asked.value, asked.uncheck ?? false, asked.note], ["you", false, false, "Case de consentement — à toi. Ta règle « accusés de lecture » est sur « me demander »."]);
  });
});

describe("option retenue par alias", () => {
  const dossier = () =>
    toDossier(
      rawDossier({
        runner: null,
        fields: [
          rawField({ key: "q_school", type: "multi_value_single_select", kind: "choice", value: "EPFL", survey_key: "school" }),
          rawField({ key: "q_visa", type: "multi_value_single_select", kind: "sensitive", value: "No", options: ["Yes", "No"], survey_key: "visa" }),
        ],
      }),
    )!;

  it("le panneau montre ce que la page affiche quand ce n'est pas la valeur du dossier", () => {
    const d = C.withWrites(dossier(), { q_school: { write: "ok", chosen: "Ecole Polytechnique Fédérale de Lausanne" } }, "2026-10-07T10:00:00.000Z");
    assert.equal(C.panelFields(d).find((f) => f.key === "q_school")!.shown, "Ecole Polytechnique Fédérale de Lausanne");
  });

  it("jamais pour un champ sensible : le rapport n'en garde que le statut", () => {
    const d = C.withWrites(dossier(), { q_visa: { write: "ok", chosen: "No — never" } }, "2026-10-07T10:00:00.000Z");
    assert.equal(d.runner!.fields.q_visa.write, "ok");
    assert.equal("chosen" in d.runner!.fields.q_visa, false);
    assert.equal("shown" in C.panelFields(d).find((f) => f.key === "q_visa")!, false);
  });

  it("une question que seule la page pose n'est pas « déjà remplie par le site »", () => {
    const d = toDossier(rawDossier({ fields: [rawField({ key: "page:consent", type: "checkbox", kind: "attestation", value: "", source: "page" })] }))!;
    assert.equal(C.panelFields(d)[0].sourceLabel, "aucune source");
  });
});

describe("ce que la dernière tâche du cerveau dit à la personne (copilote pour tous)", () => {
  const notice = (status: string, message: string | null = null, result: unknown = null) => C.brainNotice({ status, message, result });

  it("rien à dire : pas de tâche, tâche encore ouverte, tâche aboutie dans son budget", () => {
    assert.equal(C.brainNotice(null), null);
    assert.equal(notice("queued"), null);
    assert.equal(notice("running"), null);
    assert.equal(notice("done", null, { resolved: 12, budget: "ok" }), null);
    // Le propriétaire (abonnement) : pas de budget dans le résultat.
    assert.equal(notice("done", null, { resolved: 12 }), null);
  });

  it("hors budget : le formulaire est rempli par les règles, et la personne sait pourquoi", () => {
    for (const budget of ["quota", "spend_cap", "global_cap", "unavailable", "subscription"]) {
      assert.equal(notice("done", null, { budget }), budget);
    }
    assert.equal(notice("done", null, { budget: "autre chose" }), null);
  });

  it("le Mac du propriétaire n'a pas répondu : rempli par les règles seules, et la personne le sait", () => {
    assert.equal(notice("done", null, { budget: "mac_unreachable", llm: { calls: 0, cost_usd: 0 } }), "mac_unreachable");
  });

  it("tâche refusée : le code stable, jamais le message (il n'est pas écrit pour elle)", () => {
    assert.equal(notice("failed", "no_profile : Remplis d'abord ton profil candidat dans Réglages."), "no_profile");
    assert.equal(notice("failed", "unsupported : Ce formulaire n'est pas un formulaire Greenhouse reconnu."), "unsupported");
    assert.equal(notice("failed", "form_mismatch : Le formulaire ouvert dans l'onglet n'est pas celui du dossier."), "form_mismatch");
    assert.equal(notice("failed", "error : ValueError"), "failed");
    assert.equal(notice("failed", null), "failed");
    // Le dossier changeait sous le worker : le prochain relevé reprend, rien à annoncer.
    assert.equal(notice("failed", "busy : Le dossier change trop vite : nouvelle tentative au prochain relevé."), null);
  });
});

describe("identité d'une annonce hors Greenhouse (chantier 2 : Lever)", () => {
  const ID = "e27af7ab-41fc-40c9-b31d-02c6cb1c505c";
  const REF = `lever:palantir/${ID}`;

  it("l'offre Lever se désigne par son adresse : société et identifiant, rien d'autre", () => {
    assert.equal(C.runJobRef(null, { source: "ats:lever:palantir", url: `https://jobs.lever.co/palantir/${ID}` }), REF);
    assert.equal(C.runJobRef(null, { source: "jobspy:linkedin", url: `https://jobs.lever.co/palantir/${ID}/apply?lever-source=LinkedIn` }), REF);
    // Une adresse qui ressemble, sur un autre hôte : aucune annonce.
    assert.equal(C.runJobRef(null, { source: "x", url: `https://evil.example/jobs.lever.co/palantir/${ID}` }), null);
  });

  it("le dossier l'emporte sur l'offre, pour Lever comme pour Greenhouse", () => {
    assert.equal(C.runJobRef({ provider: "lever", board: "Palantir", gh_id: ID.toUpperCase() }, { source: "ats:greenhouse:pinterest", url: "https://job-boards.greenhouse.io/pinterest/jobs/7001" }), REF);
    // Un dossier Lever mal formé ne désigne rien — et ne retombe pas sur une lecture Greenhouse.
    assert.equal(C.runJobRef({ provider: "lever", board: "palantir", gh_id: "123" }, null), null);
    // Greenhouse inchangé.
    assert.equal(C.runJobRef({ board: "Pinterest", gh_id: "7001" }, null), "pinterest/7001");
  });

  it("le formulaire d'une référence : celui de sa plateforme", () => {
    assert.equal(C.formUrlOfRef(REF), `https://jobs.lever.co/palantir/${ID}/apply`);
    assert.equal(C.formUrlOfRef("pinterest/7001"), "https://job-boards.greenhouse.io/embed/job_app?for=pinterest&token=7001");
    assert.equal(C.formUrlOfRef("janestreet/42"), "https://www.janestreet.com/join-jane-street/apply/42/?gh_jid=42");
    for (const bad of ["lever:palantir/123", "workday:x", "", null]) assert.equal(C.formUrlOfRef(bad), null);
  });
});

describe("formulaire inconnu : même le CV est « à vérifier »", () => {
  const file = (over: Record<string, unknown>) =>
    toDossier({ version: 2, job: { provider: "generic", board: "careers.example.org", gh_id: "o1", title: "Intern", company: "Example", location: null, url: null, employment_type: null, duration: null, apply_urls: [] }, eligibility: { verdict: null, reasons: [], forced: false }, fields: [{ key: "cv", label: "Resume", field_name: "cv", type: "input_file", required: true, kind: "file", value: "cv.pdf", filename: "cv.pdf", source: "profile:documents.cv_general", confidence: "high", flag: null, survey_key: "cv", ...over }], empty: [], profile_missing: [], generated_at: "2026-10-12T10:00:00+00:00", hash: "0".repeat(24) })!;

  it("un document que le cerveau dit « à valider » n'est pas sûr ; ailleurs, il le reste", () => {
    const unknown = file({ confidence: "medium", flag: "a_valider", advice: { why: "Kairo ne connaît pas ce formulaire : relis ce champ, un libellé peut tromper.", choices: [] } });
    assert.equal(C.fieldState(unknown, unknown.fields[0]), "check");
    const known = file({});
    assert.equal(C.fieldState(known, known.fields[0]), "sure");
  });
});

describe("« Retenir pour mes prochaines candidatures » (décision du 13/10 : il demande, il retient)", () => {
  const AT = "2026-10-13T15:00:00.000Z";
  const shown = (d: Dossier, key: string) => C.panelFields(d).find((f) => f.key === key)!;
  const answered = (key: string, value: C.FieldValue) => C.withCorrection(dossier, key, value, "panel", AT);

  it("une réponse qu'elle a donnée elle-même se propose à retenir — et rien d'autre", () => {
    assert.equal(shown(answered("q_hear", "LinkedIn"), "q_hear").retain, "offer");
    // Ni un fait du profil, ni une proposition pas encore la sienne, ni une question restée vide.
    for (const key of ["first_name", "q_school", "q_hear", "q_phone"]) assert.equal(shown(dossier, key).retain, undefined, key);
    assert.equal(shown(answered("q_hear", ""), "q_hear").retain, undefined);
    // Jamais une réponse sensible, un texte rédigé, une case, un document — ni ce que son libellé garde.
    assert.equal(shown(answered("q_visa", "Yes"), "q_visa").retain, undefined);
    assert.equal(shown(answered("q_why", "Mon texte."), "q_why").retain, undefined);
    for (const key of ["q_agree", "resume", "q_open"]) assert.equal(shown(dossier, key).retain, undefined, key);
    assert.equal(shown(dossier, "q_pron").retain, undefined); // « Pronouns », saisi par elle : jamais retenu
    for (const label of [
      "What is your gender?", "Citizenship", "Will you require visa sponsorship?", "Race / ethnicity", "Veteran status", "Do you have a disability?",
      // Relecture du 13/10 : ceux-ci passaient la garde.
      "Are you allowed to work in Switzerland without restriction?", "Do you hold a green card or are you a permanent resident?", "Marital status", "Sexe",
      "Do you identify as a person of color?", "Are you legally permitted to work in the UK?", "Date of birth",
    ]) {
      const d = one({ key: "q", label, type: "multi_value_single_select", kind: "choice", value: "Yes", options: ["Yes", "No"], source: "(aucune source)", edited: true, survey_key: "q" });
      assert.equal(C.panelFields(d)[0].retain, undefined, label);
      assert.equal(C.retainRow(d, d.fields[0]), null, label);
    }
  });

  it("la ligne à garder : la question, sa réponse, la liste d'alors, le fait du profil qu'elle renseigne", () => {
    const d = answered("q_hear", "LinkedIn");
    assert.deepEqual(C.retainRow(d, d.fields.find((f) => f.key === "q_hear")), {
      scope: "", question: "how did you hear about us", label: "How did you hear about us?", value: "LinkedIn", options: ["LinkedIn", "Other"], profile_key: null,
    });
    // Un champ libre : pas de liste. Le fait du profil que la question demandait la suit.
    const month = one({ key: "page:end-month--0", label: "End date month", type: "multi_value_single_select", kind: "choice", value: "July", options: ["June", "July"], source: "profile:education.graduation_month", edited: true });
    assert.deepEqual(C.retainRow(month, month.fields[0]), { scope: "", question: "end date month", label: "End date month", value: "July", options: ["June", "July"], profile_key: "education.graduation_month" });
    const school = one({ key: "q_hs", label: "Name of your high school", kind: "known", value: "  Lycée Kléber ", source: "profile:education.high_school", edited: true });
    assert.deepEqual(C.retainRow(school, school.fields[0]), { scope: "", question: "name of your high school", label: "Name of your high school", value: "Lycée Kléber", options: null, profile_key: "education.high_school" });
    // Jamais un fait d'identité ni une section sensible comme « fait à compléter ».
    const city = one({ key: "q_city", label: "City", kind: "known", value: "Lausanne", source: "profile:identity.city", edited: true });
    assert.equal(C.retainRow(city, city.fields[0])!.profile_key, null);
    // Un choix multiple garde sa liste de réponses.
    const langs = one({ key: "q_l", label: "Languages", type: "multi_value_multi_select", kind: "choice", value: ["French", "English"], options: ["French", "English", "German"], source: "(aucune source)", edited: true });
    assert.deepEqual(C.retainRow(langs, langs.fields[0])!.value, ["French", "English"]);
  });

  it("une réponse propre à l'employeur n'est retenue que pour lui, et le dit", () => {
    const own = one({ key: "q_w", label: "When did you first hear about Pinterest?", type: "multi_value_single_select", kind: "choice", value: "University", options: ["High School", "University"], source: "(aucune source)", edited: true, scope: "employer", survey_key: "q_w" });
    assert.deepEqual([C.retainRow(own, own.fields[0])!.scope, C.retainRow(own, own.fields[0])!.profile_key], ["Pinterest", null]);
    assert.deepEqual([C.panelFields(own)[0].retain, C.panelFields(own)[0].retainFor], ["offer", "Pinterest"]);
    // Sans nom d'employeur dans le dossier : rien à quoi la rattacher, donc pas retenue.
    const nameless = { ...own, job: { ...own.job, company: null } };
    assert.equal(C.retainRow(nameless, nameless.fields[0]), null);
    assert.equal(C.panelFields(nameless)[0].retain, undefined);
    // Une réponse qui vaut partout ne nomme personne.
    assert.equal(shown(answered("q_hear", "LinkedIn"), "q_hear").retainFor, undefined);
  });

  it("une fois retenue, elle le dit ; corrigée ou oubliée, elle se propose à nouveau", () => {
    const kept = C.withRetained(answered("q_hear", "LinkedIn"), "q_hear", AT);
    assert.equal(shown(kept, "q_hear").retain, "kept");
    // Le marqueur survit à l'aller-retour en base.
    assert.equal(shown(toDossier(fromDossier(kept))!, "q_hear").retain, "kept");
    assert.equal(shown(C.withCorrection(kept, "q_hear", "Other", "panel", AT), "q_hear").retain, "offer");
    assert.equal(shown(C.withRetained(kept, "q_hear", null), "q_hear").retain, "offer");
    // Marquer un champ qui ne se retient pas ne change rien.
    assert.equal(C.withRetained(dossier, "first_name", AT), dossier);
  });

  it("un fait du profil ajouté le 13/10 se nomme dans le panneau", () => {
    const named = (source: string) => C.sourceLabel(one({ key: "q", label: "Q", kind: "known", value: "x", source }).fields[0]);
    assert.equal(named("profile:application.heard_from"), "profil · source de tes offres");
    assert.equal(named("profile:application.relative_at_employer"), "profil · proche chez l'employeur");
    assert.equal(named("profile:availability.semester_end"), "profil · fin du semestre");
    assert.equal(named("profile:availability.next_semester_start"), "profil · reprise des cours");
  });

  it("une réponse retenue qui remplit un champ se lit comme la sienne", () => {
    const d = one({ key: "q_w", label: "When did you first hear about us?", type: "multi_value_single_select", kind: "choice", value: "University", options: ["High School", "University"], source: "retained", confidence: "high", flag: null, survey_key: "q_w" });
    const f = C.panelFields(d)[0];
    assert.deepEqual([f.state, f.sourceLabel, f.retain], ["sure", "ta réponse retenue", undefined]);
  });

  it("une question de diversité sans réponse enregistrée est à elle, et dit où la régler une fois pour toutes", () => {
    const f = shown(dossier, "q_gender");
    assert.deepEqual([f.state, f.cls, f.editable], ["you", "eeo", true]);
    assert.equal(f.note, "Pas de réponse enregistrée. Réponds ici, ou une fois pour toutes dans Kairo › Réglages › Questions de diversité.");
    assert.deepEqual(f.options, ["Male", "Female", "Decline to self-identify"]);
  });
});
