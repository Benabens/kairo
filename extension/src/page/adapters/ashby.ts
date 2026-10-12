/**
 * Adaptateur Ashby (`jobs.ashbyhq.com`) : une application à page unique, SANS élément `form`.
 * Des DONNÉES seulement — le pilotage est dans `form-adapter.ts`. Relevé sur de vrais formulaires
 * (bench/fixtures/ashby) :
 *  - les champs vivent dans le panneau `#form` (onglet « Application ») ; chaque question est un
 *    `.ashby-application-form-field-entry` (ou un `fieldset` de boutons radio / de cases), son
 *    libellé `.ashby-application-form-question-title` ; requis : la classe `_required_…` du libellé ;
 *  - un seul champ « Name » (`_systemfield_name`), l'e-mail (`_systemfield_email`), le CV
 *    (`input[type=file]#_systemfield_resume`) ; les autres champs portent l'identifiant du champ
 *    en `name` — ou seulement sur leur bloc (`data-field-path`) pour le lieu et la date ;
 *  - Oui / Non : deux boutons bascule et une case cachée (`drivers/toggle_pair.ts`) ;
 *  - en tête, « Autofill from resume » : un AUTRE dépôt de fichier, qui envoie le CV à l'analyse —
 *    jamais touché ;
 *  - lieu à suggestions (`.ashby-application-form-input-autocomplete`) et date
 *    (`.ashby-application-form-input-date`) : relevés, pas encore pilotés — ils restent à la personne ;
 *  - bouton final : `.ashby-application-form-submit-button` — jamais touché ;
 *  - après l'envoi : la page remercie SANS changer d'adresse (pas d'étape « confirmation » lue
 *    dans l'adresse).
 */
import { postingOf } from "@kairo/lib/ats";
import type { SurveyRecipe } from "../survey";
import { createFormAdapter, type FormSpec } from "./form-adapter";
import type { Adapter, PageInfo } from "./types";

const AUTOFILL = ".ashby-application-form-autofill-uploader";
const UNDRIVEN = ".ashby-application-form-input-autocomplete, .ashby-application-form-input-date";

export const ashbyRecipe: SurveyRecipe = {
  provider: "ashby",
  blocks: ".ashby-application-form-field-entry, fieldset.ashby-application-form-input-radio-group, fieldset.ashby-application-form-input-checkbox-group",
  requiredMarks: '[class*="_required_"]',
  labels: ".ashby-application-form-question-title",
  // Le dépôt « Autofill from resume » n'est pas le champ CV : il envoie le fichier à l'analyse.
  ignore: (el) => el.closest(AUTOFILL) !== null,
  remote: (el) => el.matches(".ashby-application-form-input-autocomplete"),
  // Lieu à suggestions, sélecteur de date : pas de pilote éprouvé — la question est à la personne.
  manual: (el) => el.matches(UNDRIVEN),
  // Lieu et date n'ont ni nom ni identifiant : leur bloc porte celui du champ.
  key: (el) => el.closest("[data-field-path]")?.getAttribute("data-field-path") ?? null,
};

export const ASHBY: FormSpec = {
  id: "ashby",
  recipe: ashbyRecipe,
  // Le panneau qui contient les champs, l'enquête de diversité et le bouton final.
  form: (doc) => doc.querySelector(".ashby-application-form-container")?.closest("#form, [role=tabpanel]") ?? null,
  finalButton: ".ashby-application-form-submit-button",
  // Application à page unique : les champs arrivent après le chargement, l'adresse fait foi.
  lateForm: true,
  errors: '[class*="_error_"], [role=alert]',
  posting: (url) => {
    const p = postingOf(url);
    return p?.provider === "ashby" ? { jobRef: p.ref, formUrl: p.formUrl, stage: p.stage } : null;
  },
  thanks: /application (was |has been )?(successfully )?(submitted|received)|thank(s| you) for (applying|your (application|interest))|candidature (a bien été |a été )?(reçue|envoyée)/i,
  closed: /job (posting )?(is )?(no longer|not) (available|found|accepting)|no longer accepting applications|page not found|404/i,
};

export function createAshbyAdapter(page: PageInfo): Adapter {
  return createFormAdapter(page, ASHBY);
}
