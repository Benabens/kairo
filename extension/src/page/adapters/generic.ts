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
/** Ceux reconnus comme une étape « crée ton profil » : les valider n'envoie pas la candidature (`ownStep`). */
const profiles = new WeakSet<HTMLFormElement>();

const shownControls = (form: Element): Element[] => [...form.querySelectorAll(CONTROLS)].filter((el) => isVisible(el));

/* ------------------------------------------------------------------ */
/* Ce qu'un site à compte candidat montre AVANT le formulaire          */
/* (test réel du 13/10 : Eightfold chez Millennium ; Workday, Oracle).  */
/* Reconnu à la page, jamais au nom de l'employeur ou de la plateforme. */
/* ------------------------------------------------------------------ */

/** Un bouton ou un lien qui connecte : « Sign in », « Continue with Google », « Se connecter avec LinkedIn »… */
const SIGN_IN = /^(sign in|log in|login|se connecter|connexion|s'identifier|anmelden|continue|continuer|weiter)\b(.*\b(with|avec|mit|via)\b.+)?$/i;
const ACCOUNT_FIELD = "input[type=email], input[autocomplete=username], input[autocomplete=email], input[name*=mail i], input[id*=mail i], input[name*=user i], input[id*=user i]";

/**
 * La page est-elle un mur de connexion ? Un mot de passe à saisir ; ou un identifiant à saisir à
 * côté d'un bouton qui connecte (code par e-mail, Google, LinkedIn…) dans le même bloc. Un simple
 * lien « Sign in » dans un en-tête n'en est pas un. Le copilote n'y écrit rien et n'y clique
 * rien : la personne se connecte, lui attend (spec § 1 : jamais de compte créé ni de mot de passe saisi).
 */
export function loginWall(doc: Document): boolean {
  if ([...doc.querySelectorAll("input[type=password]")].some((el) => isVisible(el))) return true;
  for (const field of doc.querySelectorAll(ACCOUNT_FIELD)) {
    if (!isVisible(field)) continue;
    const block = field.closest("form, [role=dialog], section, main") ?? doc.body;
    // Un formulaire qui demande bien plus qu'un identifiant n'est pas une connexion.
    if (shownControls(block).length > 3) continue;
    const connects = [...block.querySelectorAll("button, a[href], [role=button], input[type=submit]")].some(
      (el) => isVisible(el) && SIGN_IN.test((el instanceof HTMLInputElement ? el.value : (el.textContent ?? "")).replace(/\s+/g, " ").trim()),
    );
    if (connects) return true;
  }
  return false;
}

const PROFILE_TITLE = /\b(create|complete|set up|finish)\b.{0,20}\bprofile\b|\b(cr[ée]e[zr]?|compl[ée]te[zr]?|finalise[zr]?)\b.{0,20}\bprofil\b|\bprofil\b.{0,12}\b(erstellen|anlegen)\b/i;
const NAME_FIELD = "input[name*=name i], input[id*=name i], input[autocomplete*=name], input[name*=nom i], input[id*=nom i]";

/**
 * L'étape « crée ton profil » d'un compte candidat tout neuf : un petit formulaire qui demande
 * le nom, sous un titre qui le dit. Le copilote y préremplit le nom ; son bouton est à la
 * personne (création de profil = son geste) et n'est pas l'envoi de la candidature.
 */
function profileStep(doc: Document): HTMLFormElement | null {
  for (const form of doc.querySelectorAll("form")) {
    if (form.querySelector(NEVER) || form.querySelector("input[type=file]") || !form.querySelector(NAME_FIELD)) continue;
    const shown = shownControls(form).length;
    if (shown === 0 || shown > 6) continue;
    const block = form.closest("[role=dialog], section, main") ?? form;
    const titles = [...block.querySelectorAll("h1, h2, h3, legend, [role=heading]")].map((h) => (h.textContent ?? "").replace(/\s+/g, " ").trim());
    if (titles.some((t) => PROFILE_TITLE.test(t))) return form;
  }
  return null;
}

/**
 * Le formulaire de candidature de la page : celui qui a le plus de champs visibles, s'il en a
 * l'allure. Une fois reconnu il le reste tant qu'il est dans la page : une étape suivante peut ne
 * porter que deux champs (« Review »), c'est toujours lui.
 */
export function applicationForm(doc: Document): HTMLFormElement | null {
  const known = recognized.get(doc)?.deref();
  // Reconnu, toujours dans la page — et toujours pas un formulaire de connexion ou de paiement :
  // une étape suivante qui demanderait un mot de passe ou une carte fait tout arrêter. Une étape
  // « crée ton profil » masquée par la page (au lieu d'être retirée) a fait son temps.
  if (known?.isConnected && !(profiles.has(known) && shownControls(known).length === 0)) return known.querySelector(NEVER) ? null : known;
  const found = lookFor(doc) ?? profileStep(doc);
  if (found) {
    recognized.set(doc, new WeakRef(found));
    if (!lookFor(doc)) profiles.add(found);
  }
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

/** Cet élément est-il dans une étape « crée ton profil » ? (Son bouton reste un bouton que le copilote ne touche jamais.) */
function inProfileStep(el: Element): boolean {
  const form = el.closest("form");
  return form instanceof HTMLFormElement && profiles.has(form);
}

export const GENERIC: FormSpec = {
  id: "generic",
  recipe: genericRecipe,
  // Retrouvé à chaque regard, sans rien écrire dans la page : aucune marque posée avant le oui de la personne.
  form: applicationForm,
  finalButton: isFinalButton,
  ownStep: inProfileStep,
  errors: "[role=alert], .error, .error-message, .invalid-feedback, [aria-invalid=true]",
  // Aucune adresse ne désigne ici une annonce : pas de référence. Le rattachement se fait
  // ailleurs, par le oui de la personne (binding.ts).
  posting: (url) => (url.protocol === "https:" ? { jobRef: "", formUrl: `${url.origin}${url.pathname}`, stage: "form" } : null),
  thanks: /thank(s| you) for (applying|your (application|interest))|application (has been |was )?(received|submitted|sent)|we('ve| have) received your application|candidature (a bien été |a été )?(reçue|envoyée)|merci (pour|de) (ta|votre) candidature/i,
  closed: /no longer (open|accepting|available)|position has been filled|offre (pourvue|expirée)/i,
  formRequired: true,
  loginWall,
};

export function createGenericAdapter(page: PageInfo): Adapter {
  return createFormAdapter(page, GENERIC);
}
