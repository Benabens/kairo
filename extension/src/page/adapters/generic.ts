/**
 * Adaptateur GÉNÉRIQUE : un formulaire de candidature que Kairo ne connaît pas (portail maison
 * d'un employeur, plateforme sans adaptateur). Des DONNÉES sur le socle commun
 * (`form-adapter.ts`) : il relève ce qui se lit sans recette — libellés par `for`, par
 * enveloppe, par nom accessible — et écrit par les pilotes natifs.
 *
 * Il ne décide de rien : c'est le service worker qui admet ou non ce document (le oui de la
 * personne pour CE site, `background/binding.ts`), et le cerveau qui borne ce qui s'écrit
 * (identité, coordonnées, études, CV, liens — `scraper/apply/copilot.py`, `_generic_scope`).
 * Une page sans formulaire de candidature n'est pas reconnue : rien ne démarre.
 */
import type { SurveyRecipe } from "../survey";
import { isVisible } from "../drivers/dom";
import { createFormAdapter, type FormSpec } from "./form-adapter";
import type { Adapter, PageInfo } from "./types";

export const genericRecipe: SurveyRecipe = {
  provider: "generic",
  // Les blocs qui portent d'ordinaire le libellé d'un champ — pas `div` : trop de pages en sont faites.
  blocks: "fieldset, [role=group], [role=radiogroup], .form-group, .form-field, .form-row, .field, li",
  requiredMarks: ".required, .req, .asterisk, abbr[title=required]",
  labels: "legend, label",
  ignore: () => false,
  remote: () => false,
};

const CONTROLS = "input:not([type=hidden]):not([type=submit]):not([type=button]):not([type=search]):not([type=password]), select, textarea";
/** Ce qui signe un formulaire de CANDIDATURE : il demande qui tu es, et ton CV ou assez de choses. */
const IDENTITY = "input[type=email], input[autocomplete=email], input[name*=mail i], input[id*=mail i], input[name*=name i], input[id*=name i]";

/** Ce qui fait d'un formulaire autre chose qu'une candidature : un mot de passe, une carte bancaire. */
const NEVER = "input[type=password], input[autocomplete^=cc-], input[autocomplete*=password]";

/** Le formulaire déjà reconnu dans ce document (aucune marque n'est posée dans la page). */
const recognized = new WeakMap<Document, WeakRef<HTMLFormElement>>();

/**
 * Le formulaire de candidature de la page : celui qui a le plus de champs visibles, s'il en a
 * l'allure. Une fois reconnu il le reste tant qu'il est dans la page : une étape suivante peut ne
 * porter que deux champs (« Review »), c'est toujours lui.
 */
export function applicationForm(doc: Document): HTMLFormElement | null {
  const known = recognized.get(doc)?.deref();
  // Reconnu, toujours dans la page — et toujours pas un formulaire de connexion ou de paiement :
  // une étape suivante qui demanderait un mot de passe ou une carte fait tout arrêter.
  if (known?.isConnected) return known.querySelector(NEVER) ? null : known;
  const found = lookFor(doc);
  if (found) recognized.set(doc, new WeakRef(found));
  return found;
}

function lookFor(doc: Document): HTMLFormElement | null {
  let best: HTMLFormElement | null = null;
  let most = 0;
  for (const form of doc.querySelectorAll("form")) {
    // Jamais un formulaire de connexion ou de paiement : ce n'est pas une candidature.
    if (form.querySelector(NEVER)) continue;
    const shown = [...form.querySelectorAll(CONTROLS)].filter((el) => isVisible(el));
    const applies = form.querySelector(IDENTITY) !== null && (form.querySelector("input[type=file]") !== null || shown.length >= 4);
    if (applies && shown.length > most) [best, most] = [form, shown.length];
  }
  return best;
}

/**
 * Ce que dit un bouton qui AVANCE dans un formulaire en plusieurs étapes, sans l'envoyer. Un
 * libellé inconnu reste tenu pour un bouton final : le copilote ne le touche pas de toute façon,
 * et le socle rattrape une étape prise pour un envoi (le formulaire est toujours là, changé).
 */
const NAVIGATION = /^(next|continue|save (and|&) continue|save and next|proceed|back|previous|suivant|continuer|[ée]tape suivante|enregistrer et continuer|pr[ée]c[ée]dent|retour|weiter|zur[üu]ck)\b/i;

/** Un bouton d'envoi du formulaire de candidature (lui, ou ce qu'il contient). */
function isFinalButton(el: Element): boolean {
  const button = el.closest("button, input[type=submit], input[type=image]");
  if (!button) return false;
  const label = (button instanceof HTMLInputElement ? button.value : (button.textContent ?? "")).replace(/\s+/g, " ").trim();
  if (NAVIGATION.test(label)) return false;
  const submits = button.matches("input") || !button.hasAttribute("type") || button.getAttribute("type")?.toLowerCase() === "submit";
  return submits && button.closest("form") === applicationForm(el.ownerDocument);
}

export const GENERIC: FormSpec = {
  id: "generic",
  recipe: genericRecipe,
  // Retrouvé à chaque regard, sans rien écrire dans la page : aucune marque posée avant le oui de la personne.
  form: applicationForm,
  finalButton: isFinalButton,
  errors: "[role=alert], .error, .error-message, .invalid-feedback, [aria-invalid=true]",
  // Aucune adresse ne désigne ici une annonce : pas de référence. Le rattachement se fait
  // ailleurs, par le oui de la personne (binding.ts).
  posting: (url) => (url.protocol === "https:" ? { jobRef: "", formUrl: `${url.origin}${url.pathname}`, stage: "form" } : null),
  thanks: /thank(s| you) for (applying|your (application|interest))|application (has been |was )?(received|submitted|sent)|we('ve| have) received your application|candidature (a bien été |a été )?(reçue|envoyée)|merci (pour|de) (ta|votre) candidature/i,
  closed: /no longer (open|accepting|available)|position has been filled|offre (pourvue|expirée)/i,
  formRequired: true,
};

export function createGenericAdapter(page: PageInfo): Adapter {
  return createFormAdapter(page, GENERIC);
}
