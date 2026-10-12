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

/**
 * Formulaire Greenhouse HÉBERGÉ PAR L'EMPLOYEUR : son site, son gabarit, et l'adresse
 * `embed/job_app` de Greenhouse qui répond 404. Une entrée par employeur, des données
 * seulement ; l'adresse du formulaire est dans le contrat partagé avec l'app (`HOSTED_FORMS`,
 * lib/copilot.ts), sous le même nom de board.
 */
export interface HostedRecipe {
  /** Nom du board chez Greenhouse : celui de l'API et du dossier. */
  board: string;
  host: RegExp;
  /**
   * Numéro de l'annonce : dans le CHEMIN de la page (c'est lui qui choisit le formulaire servi).
   * `param` : paramètre de requête qui le répète — il peut le confirmer, jamais le remplacer.
   */
  jobId: { path: RegExp; param: string };
  form: string;
  /** Bouton FINAL de ce gabarit : jamais cliqué, survolé, ciblé ni marqué. */
  finalButton: string;
  /** Bloc que la page affiche quand la candidature est reçue (le formulaire, lui, reste en place). */
  confirmation: string;
  /** Contrôles relevés mais SANS pilote — à la personne (fausses cases en `div` et leur champ). */
  manual: string;
  /**
   * Attributs dont le changement révèle ou masque une question. Ce gabarit garde ses questions
   * conditionnelles dans la page et les montre par une classe ou `hidden` — aucun nœud n'est
   * ajouté (constaté sur le témoin : « student = Yes » ne fait que poser la classe `active`).
   */
  reveals: string[];
}

export const HOSTED: readonly HostedRecipe[] = [
  {
    board: "janestreet",
    host: /(^|\.)janestreet\.com$/i,
    jobId: { path: /^\/join-jane-street\/apply\/(\d+)\/?$/, param: "gh_jid" },
    form: "form#application-form",
    // Le bouton porte la classe du captcha (reCAPTCHA invisible, déclenché par l'envoi).
    finalButton: "form#application-form button[type=submit], form#application-form .g-recaptcha",
    // Lu dans le script de la page (`showThanksForAppModal`), jamais vu : il faudrait envoyer.
    confirmation: "#thanks-modal",
    manual: "#pronouns",
    reveals: ["class", "hidden", "disabled"],
  },
];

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
