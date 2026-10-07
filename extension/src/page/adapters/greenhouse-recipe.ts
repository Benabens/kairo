/**
 * Recette Greenhouse : des DONNÉES (sélecteurs, motifs), pas de code de pilotage. Trois
 * gabarits vus : React (job-boards, embed récent), classique (jQuery), personnalisé (Jane
 * Street : listes « maison »). Relevés sur de vrais formulaires — voir bench/fixtures.
 */
import type { SurveyRecipe } from "../survey";

export const GREENHOUSE_HOST = /(^|\.)greenhouse\.io$/i;

/** Formulaire de candidature, du plus précis au plus général. */
export const FORM = "form#application-form, form#application_form, form.application--form, form:has(#first_name)";

/** Bouton FINAL : jamais cliqué, survolé ni ciblé par le copilote (spec § 1). */
export const FINAL_BUTTON = "#submit_app, .application--submit button[type=submit], form#application-form button[type=submit], form#application_form input[type=submit]";

export const CONFIRMATION_PATH = /\/confirmation(\/|\?|$)/i;
export const CONFIRMATION_NODE = "#application_confirmation, .application-confirmation, [data-testid=confirmation]";
/** Après SON clic, formulaire disparu : ce que dit une page qui a bien reçu la candidature (spec § 11.1). */
export const THANKS = /thank you for (applying|your (application|interest))|application (has been |was )?(received|submitted)|we('ve| have) received your application|candidature (a bien été |a été )?(envoyée|reçue|transmise)|merci (pour|de) (votre|ta) candidature|vielen dank für (ihre|deine) bewerbung/i;
export const CLOSED_TEXT = /no longer (open|accepting|available)|job (posting )?(is )?(no longer|not) (available|found)|position has been filled|page not found/i;
export const ERRORS = ".field-error, .error-message, [id$='-error']:not(:empty), .field_with_errors";
export const CAPTCHA = "iframe[src*='recaptcha'], iframe[src*='hcaptcha'], .g-recaptcha, .h-captcha";

export const greenhouseRecipe: SurveyRecipe = {
  provider: "greenhouse",
  blocks: ".form-dropdown, .form-field, .field, .input-wrapper, .select__container, .file-upload, .checkbox__wrapper, fieldset",
  requiredMarks: ".req, .required, .asterisk, span[aria-hidden='true']",
  labels: ".form-field-label, .upload-label, legend, label",
  ignore: (el) =>
    el.classList.contains("iti__search-input") || // recherche interne du sélecteur d'indicatif
    el.classList.contains("dropdown-search-input") || // recherche interne d'une liste « maison »
    el.classList.contains("chosen-search-input") ||
    /requiredInput/.test(el.className) || // miroir `required` de react-select
    (el as HTMLInputElement).id === "resume_text" ||
    (el as HTMLInputElement).id === "cover_letter_text",
  remote: (el) => {
    const id = (el as HTMLElement).id;
    return el.getAttribute("role") === "combobox" && (id === "candidate-location" || /^school--\d+$/.test(id));
  },
};
