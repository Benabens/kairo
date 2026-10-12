/**
 * Relevé d'un formulaire : `surveyForm(root, recette)` face au DOM d'un VRAI formulaire —
 * le formulaire React de Greenhouse relevé chez Pinterest le 05/10
 * (scraper/tests/fixtures/greenhouse_react_pinterest_7838577.html). Les attendus sont lus
 * dans ce fichier (libellés, astérisques, ordre), pas recalculés.
 */
import type { Survey } from "@kairo/lib/copilot";
import { expect, test } from "../support/kit";

const byKey = (s: Survey) => Object.fromEntries(s.questions.map((q) => [q.key, q]));

test.describe("formulaire React de Greenhouse (Pinterest)", () => {
  test.beforeEach(async ({ kit }) => {
    await kit.open("greenhouse_react_pinterest_7838577.html");
  });

  test("une question par contrôle, dans l'ordre de la page — ni l'indicatif du téléphone ni les champs techniques", async ({ kit }) => {
    const survey = await kit.call<Survey>("survey", "#application-form");
    expect(survey.provider).toBe("greenhouse");
    expect(survey.step).toEqual({ index: 0, count: 1, title: null });
    expect(survey.questions.map((q) => q.key)).toEqual([
      "first_name", "last_name", "email", "phone", "candidate-location", "resume", "cover_letter",
      "question_65859382", "question_65859383", "question_65859384", "question_66419472", "question_66419499",
      "question_66419505", "question_68822057", "question_65859387", "question_65859388", "question_65859389",
      "question_65859390", "question_65859392", "question_65931893", "29783", "29784", "29785",
      "gdpr_demographic_data_consent_given",
    ]);
  });

  test("libellé sans astérisque, requis réel, nature et pilote de chaque famille de contrôle", async ({ kit }) => {
    const q = byKey(await kit.call<Survey>("survey", "#application-form"));
    expect(q.first_name).toMatchObject({ label: "First Name", required: true, visible: true, type: "input_text", widget: "text", optionsState: "none" });
    expect(q.question_65859382).toMatchObject({ label: "LinkedIn Profile", required: false, widget: "text" });
    expect(q.phone).toMatchObject({ label: "Phone", required: true, widget: "phone_intl", type: "input_text" });
    expect(q["candidate-location"]).toMatchObject({ label: "Location (City)", required: true, widget: "combobox_remote", optionsState: "remote", type: "multi_value_single_select" });
    expect(q.resume).toMatchObject({ label: "Resume/CV", required: true, widget: "file", type: "input_file" });
    expect(q.cover_letter).toMatchObject({ widget: "file", required: false });
    expect(q.question_65859390).toMatchObject({
      label: "What type of engineering are you primarily interested in?", required: true,
      widget: "react_select", type: "multi_value_single_select", optionsState: "none",
    });
    expect(q.question_66419499).toMatchObject({ widget: "textarea", type: "textarea", required: false });
    expect(q["29784"]).toMatchObject({ label: "Race/Ethnicity", required: true, widget: "react_select", type: "multi_value_multi_select" });
    expect(q.gdpr_demographic_data_consent_given).toMatchObject({ widget: "checkbox", type: "checkbox", required: true });
    expect(q.gdpr_demographic_data_consent_given.label).toMatch(/^By checking this box, I consent to Pinterest collecting, storing, and processing/);
  });

  test("aucune valeur dans le relevé, même quand la page en affiche", async ({ kit }) => {
    await kit.call("write", "#first_name", "Zébulon-Témoin");
    await kit.call("write", "#question_65859390", "Backend");
    const survey = await kit.call<Survey>("survey", "#application-form");
    const q = byKey(survey);
    expect(q.first_name.prefilled).toBe(true);
    expect(q.question_65859390.prefilled).toBe(true);
    expect(q.last_name.prefilled).toBe(false);
    expect(JSON.stringify(survey)).not.toContain("Zébulon");
    expect(JSON.stringify(survey)).not.toContain("Backend");
    for (const question of survey.questions) expect(Object.keys(question)).not.toContain("value");
  });

  test("chaque clé du relevé retrouve son contrôle", async ({ kit }) => {
    expect(await kit.call("locate", "first_name", "#application-form")).toMatchObject({ tag: "input", id: "first_name" });
    expect(await kit.call("locate", "29784", "#application-form")).toMatchObject({ tag: "input", id: "29784" });
    expect(await kit.call("locate", "resume", "#application-form")).toMatchObject({ tag: "div" });
    expect(await kit.call("locate", "gdpr_demographic_data_consent_given", "#application-form")).toMatchObject({ tag: "input", name: "gdpr_demographic_data_consent_given" });
    expect(await kit.call("locate", "country", "#application-form")).toBeNull();
  });
});

test.describe("formulaire classique (contrôles natifs)", () => {
  test.beforeEach(async ({ kit }) => {
    await kit.open("native.html");
  });

  test("listes natives et boutons radio : options relevées ; pièges absents du relevé", async ({ kit }) => {
    const survey = await kit.call<Survey>("survey", "#application-form");
    const q = byKey(survey);
    expect(q.school).toMatchObject({ label: "School", required: true, widget: "native_select", options: ["Ecole Polytechnique", "Ecole Polytechnique Fédérale de Lausanne", "ETH Zurich"], optionsState: "complete" });
    expect(q.auth).toMatchObject({ label: "Are you authorized to work in Switzerland?", required: true, widget: "radio_group", options: ["Yes", "No"], type: "multi_value_single_select" });
    // Mot de passe, paiement, captcha : jamais relevés. Le piège hors page est relevé INVISIBLE.
    expect(Object.keys(q)).not.toEqual(expect.arrayContaining(["password", "card", "g-recaptcha-response"]));
    expect(q.website_url).toMatchObject({ visible: false });
    expect(q.ghost).toMatchObject({ visible: false });
  });
});
