/**
 * Adaptateur Lever (`jobs.lever.co`, `jobs.eu.lever.co`) : un formulaire rendu par le serveur,
 * en une page. Des DONNÉES seulement — le pilotage est dans `form-adapter.ts`. Relevé sur de
 * vrais formulaires (bench/fixtures/lever) :
 *  - chaque question est un `li.application-question` ; son libellé, `.application-label`
 *    (astérisque : `span.required`, caractère « ✱ ») ;
 *  - questions de l'employeur : `cards[<id>][fieldN]` — texte, zone de texte, liste, boutons
 *    radio, ou cases du même nom (choix multiple, sans `fieldset`) ;
 *  - le CV : `input[type=file]#resume-upload-input` (la page l'envoie à l'analyse dès le dépôt) ;
 *  - la ville : champ texte à suggestions (`#location-input`) qui n'accepte qu'une suggestion
 *    choisie — son pilote (`drivers/lever_location.ts`) tape, attend, choisit ;
 *  - bouton final : `#btn-submit` (et le bouton caché du hCaptcha) — jamais touchés ;
 *  - après l'envoi : `…/<société>/<id>/thanks`.
 */
import { postingOf } from "@kairo/lib/ats";
import type { SurveyRecipe } from "../survey";
import { createFormAdapter, type FormSpec } from "./form-adapter";
import type { Adapter, PageInfo } from "./types";

export const leverRecipe: SurveyRecipe = {
  provider: "lever",
  blocks: "li.application-question, .application-additional",
  requiredMarks: ".required",
  labels: ".application-label",
  ignore: (el) =>
    // Champs techniques du gabarit : gabarit de la carte, ville choisie, jeton du captcha.
    /\[baseTemplate\]$/.test((el as HTMLInputElement).name ?? "") ||
    (el as HTMLElement).id === "selected-location" ||
    (el as HTMLElement).id === "hcaptchaResponseInput",
  // La ville propose des suggestions venues du réseau ; le reste est dans la page.
  remote: (el) => (el as HTMLElement).id === "location-input",
};

export const LEVER: FormSpec = {
  id: "lever",
  recipe: leverRecipe,
  form: "form#application-form",
  finalButton: "#btn-submit, #hcaptchaSubmitBtn, form#application-form button[type=submit], form#application-form input[type=submit]",
  errors: ".error-message, .application-error, .invalid-feedback",
  posting: (url) => {
    const p = postingOf(url);
    return p?.provider === "lever" ? { jobRef: p.ref, formUrl: p.formUrl, stage: p.stage } : null;
  },
  thanks: /application (has been |was )?(received|submitted)|thank(s| you) for (applying|your (application|interest))|candidature (a bien été |a été )?(reçue|envoyée)/i,
  closed: /job (posting )?(is )?(no longer|not) (available|found)|no longer accepting applications|page not found|404/i,
};

export function createLeverAdapter(page: PageInfo): Adapter {
  return createFormAdapter(page, LEVER);
}
