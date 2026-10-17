/**
 * Relevé : ce que le copilote lit d'une étape de formulaire — ses questions avec libellé,
 * nature, pilote, options, requis RÉEL, visible (spec § 5.2). STRUCTURE seulement : aucune
 * valeur n'y figure, pas même celle que la page affiche (`prefilled` est un booléen).
 *
 * Interface : `surveyForm(root, recipe)` → le relevé + de quoi retrouver chaque contrôle par
 * sa clé (`locate`), valable tant que le formulaire n'a pas changé.
 *
 * Généralise `_DESCRIBE_FN` de scraper/apply_runner.py (éprouvé sur Jane Street et
 * Pinterest) : requis = attribut `required` / `aria-required`, liste marquée `required`, ou
 * astérisque du libellé de son bloc ; l'astérisque d'un libellé de GROUPE (« Approximately
 * when… * » au-dessus de Month / Year) vaut pour ses parties quand elles n'en portent pas.
 */
import { MAX_SURVEY_GROUP, MAX_SURVEY_OPTIONS, type Provider, type QuestionType, type Survey, type SurveyQuestion, type Widget } from "@kairo/lib/copilot";
import { computeAccessibleName } from "dom-accessibility-api";
import { anchorOf, driverFor, isForbidden, readControl } from "./drivers";
import { isVisible, textOf } from "./drivers/dom";
import { isPhoneCountry } from "./drivers/phone";

export interface SurveyRecipe {
  provider: Provider;
  /** Blocs qui portent un libellé (du plus proche du contrôle au plus englobant). */
  blocks: string;
  /** Marque « requis » dans un libellé. */
  requiredMarks: string;
  /** Libellés d'un bloc. */
  labels: string;
  /** Contrôle technique à ne pas relever (recherche interne d'un widget, champ miroir…). */
  ignore(el: Element): boolean;
  /** Liste dont les options viennent du réseau (ville, école). */
  remote(el: Element): boolean;
  /** Contrôle relevé mais SANS pilote : la question est à la personne (fausses cases en `div`…). */
  manual?(el: Element): boolean;
  /** Clé d'un contrôle qui n'a ni nom ni identifiant (Ashby : celle que porte son bloc). */
  key?(el: Element): string | null;
}

export interface FormSurvey {
  survey: Survey;
  /** Le contrôle d'une question, retrouvé dans la page à l'instant de l'appel. */
  locate(key: string): Element | null;
}

const TYPE_OF: Partial<Record<Widget, QuestionType>> = {
  text: "input_text",
  phone_intl: "input_text",
  textarea: "textarea",
  contenteditable: "textarea",
  file: "input_file",
  checkbox: "checkbox",
  radio_group: "multi_value_single_select",
  checkbox_group: "multi_value_multi_select",
  combobox_remote: "multi_value_single_select",
  chosen: "multi_value_single_select",
  dropdown_custom: "multi_value_single_select",
};

// L'astérisque du « requis » en fin de libellé : « * » (Greenhouse) ou « ✱ » (Lever).
const cleanLabel = (s: string): string => s.replace(/\s+/g, " ").replace(/\s*[*✱]\s*$/, "").trim();

function labelFor(el: Element): Element | null {
  const id = (el as HTMLElement).id;
  return id ? el.ownerDocument.querySelector(`label[for="${CSS.escape(id)}"]`) : null;
}

/** Le libellé qui nomme une OPTION (bouton radio, case), pas la question. */
function isOptionLabel(l: Element): boolean {
  const forId = (l as HTMLLabelElement).htmlFor;
  const t = forId ? l.ownerDocument.getElementById(forId) : null;
  return t instanceof HTMLInputElement && (t.type === "radio" || t.type === "checkbox");
}

function ownLabel(block: Element | null, recipe: SurveyRecipe): Element | null {
  if (!block) return null;
  return [...block.querySelectorAll(recipe.labels)].find((l) => l.closest(recipe.blocks) === block && isVisible(l) && !isOptionLabel(l)) ?? null;
}

function isMarked(label: Element | null, recipe: SurveyRecipe): boolean {
  if (!label) return false;
  // La marque est DANS le libellé (astérisque de Greenhouse, de Lever) ou SUR lui (classe d'Ashby).
  return label.matches(recipe.requiredMarks) || label.querySelector(recipe.requiredMarks) !== null || /[*✱]\s*$/.test(textOf(label));
}

/** Ce qu'une page pose au-dessus d'un groupe de questions pour le nommer. */
const HEADINGS = "h1, h2, h3, h4, h5, h6, [role=heading]";
/**
 * Toute PARTIE de formulaire — un champ (même caché : la valeur d'une liste « maison »), une zone
 * de dépôt, un bouton, une liste. Un bloc qui en porte une montre peut-être une RÉPONSE : son
 * texte n'entre jamais dans le relevé (structure seulement, aucune valeur).
 */
const FORM_PARTS = "input, select, textarea, button, output, [contenteditable], [role=combobox], [role=listbox], [role=option], .file-upload";

/**
 * L'en-tête de section d'une question (test réel du 13/10, point 23 : chez Lever, les
 * « Prompts » d'une carte « VIDEO PROMPTS… URL » sont des champs texte comme les autres — seul le
 * titre de la carte dit ce qu'on y attend). C'est le titre le plus proche AVANT elle : un frère
 * aîné de la question ou d'un de ses ancêtres, jusqu'au formulaire — ou un bloc d'en-tête frère
 * qui le porte avec sa description (Ashby), jamais un bloc qui porte aussi un champ (une autre
 * section, une autre question). Avec lui, le texte d'explication posé entre ce titre et les
 * questions. Un titre masqué n'en est pas un. Texte seulement, borné.
 */
function sectionOf(el: Element, root: Element): string | null {
  for (let node: Element | null = el; node && node !== root; node = node.parentElement) {
    const said: string[] = [];
    for (let prev = node.previousElementSibling; prev; prev = prev.previousElementSibling) {
      // Une explication est du texte, rien d'autre : un frère qui est ou qui porte une partie de
      // formulaire est une autre question (ou ce qu'elle affiche), jamais repris.
      const explains = !prev.matches(FORM_PARTS) && prev.querySelector(FORM_PARTS) === null && isVisible(prev);
      // Le titre lui-même, ou un bloc d'en-tête qui le porte avec sa description (Ashby : `div` >
      // `h2` + texte, test du 17/10, point 40) — jamais un bloc qui porte aussi un champ.
      const heading = prev.matches(HEADINGS) ? prev : explains ? prev.querySelector(HEADINGS) : null;
      if (heading) {
        const title = isVisible(heading) ? cleanLabel(textOf(heading)) : "";
        if (!title) return null;
        const below = heading === prev ? "" : textOf(prev).replace(textOf(heading), "").trim();
        const whole = [title, ...(below ? [below] : []), ...said].join(" — ");
        return whole.length > MAX_SURVEY_GROUP ? `${whole.slice(0, MAX_SURVEY_GROUP - 1)}…` : whole;
      }
      if (explains && textOf(prev)) said.unshift(textOf(prev));
    }
  }
  return null;
}

/** Clé d'un contrôle : son nom, sinon son id (le formulaire React de Greenhouse ne nomme pas ses champs). */
function controlKey(el: Element, recipe?: SurveyRecipe): string {
  const named = (el as HTMLInputElement).name || (el as HTMLElement).id;
  if (named) return named;
  return (el.getAttribute("aria-labelledby") ?? "").replace(/^upload-label-/, "") || (recipe?.key?.(el) ?? "");
}

function describe(el: Element, recipe: SurveyRecipe, root: Element): Omit<SurveyQuestion, "key" | "dependsOn" | "from"> {
  const driver = recipe.manual?.(el) ? null : driverFor(el);
  const widget: Widget = recipe.remote(el) ? "combobox_remote" : (driver?.widget ?? "unknown");
  const input = el as HTMLInputElement;
  const isRadio = input.type === "radio";
  const isCheckbox = input.type === "checkbox";
  const group = isRadio && input.name
    ? [...(input.form ?? el.ownerDocument).querySelectorAll<HTMLInputElement>("input[type=radio]")].filter((r) => r.name === input.name)
    : [input];
  const lf = !isRadio && !isCheckbox ? labelFor(el) : null;
  const b1 = el.closest(recipe.blocks);
  const l1 = lf && isVisible(lf) ? lf : ownLabel(b1, recipe);
  const b2 = b1?.parentElement?.closest(recipe.blocks) ?? null;
  const l2 = ownLabel(b2, recipe);
  const parts = b2 ? [...b2.querySelectorAll(recipe.blocks)].filter((n) => n.parentElement?.closest(recipe.blocks) === b2) : [];
  const inherit = isMarked(l2, recipe) && !isMarked(l1, recipe) && parts.every((p) => !isMarked(ownLabel(p, recipe), recipe));
  // Une case seule est nommée par SON libellé (« I consent… ») : c'est la question. Dans un choix
  // multiple en cases, le libellé d'une case nomme une option : la question est la légende.
  const boxLabel = isCheckbox && widget !== "checkbox_group" ? labelFor(el) : null;
  const disabled = input.disabled === true;
  // Une case seule ne tient son astérisque que d'elle-même : le libellé du bloc où elle est
  // rangée nomme un autre champ (« Your … email * » au-dessus de « I don't have a school email »).
  const fromBlock = boxLabel ? false : isMarked(l1, recipe) || inherit;
  const required =
    !disabled &&
    (group.some((r) => r.required) ||
      el.getAttribute("aria-required") === "true" ||
      (el.matches("select") && el.classList.contains("required")) ||
      el.closest(".standard-dropdown")?.classList.contains("required") === true ||
      isMarked(boxLabel, recipe) ||
      fromBlock);
  const anchor = anchorOf(el) ?? el;
  const visible = !disabled && (isVisible(anchor) || group.some((r) => isVisible(r) || isVisible(labelFor(r))));
  const options = driver?.options(el) ?? null;
  const many = Array.isArray(driver?.read(el));
  const type: QuestionType = TYPE_OF[widget] ?? (many ? "multi_value_multi_select" : widget === "unknown" ? "input_text" : "multi_value_single_select");
  const named = boxLabel ? cleanLabel(textOf(boxLabel)) : inherit ? [cleanLabel(textOf(l2)), cleanLabel(textOf(l1))].filter(Boolean).join(" — ") : cleanLabel(textOf(l1)) || cleanLabel(textOf(l2));
  const label = named || cleanLabel(computeAccessibleName(el)) || controlKey(el, recipe);
  const help = (el.getAttribute("aria-describedby") ?? "")
    .split(/\s+/)
    .filter((id) => /-(description|help)$/.test(id))
    .map((id) => textOf(el.ownerDocument.getElementById(id)))
    .filter(Boolean)
    .join(" ");
  const legend = el.closest("fieldset")?.querySelector("legend");
  // Le titre du bloc : la légende du `fieldset`, sinon l'en-tête de la section — pas le libellé lui-même.
  const titled = legend && legend !== l1 ? cleanLabel(textOf(legend)) : sectionOf(el, root);
  const shown = driver ? readControl(el) : null;
  return {
    label,
    help,
    type,
    widget,
    ...(options && options.length <= MAX_SURVEY_OPTIONS ? { options } : {}),
    optionsState: widget === "combobox_remote" ? "remote" : options === null ? "none" : options.length > MAX_SURVEY_OPTIONS ? "truncated" : "complete",
    required,
    visible,
    group: inherit ? cleanLabel(textOf(l2)) : titled && titled !== label ? titled : null,
    prefilled: shown !== null && shown !== "" && shown !== false && !(Array.isArray(shown) && shown.length === 0),
  };
}

/** Les contrôles du formulaire, un par question (boutons radio groupés, zone de dépôt plutôt que son champ). */
function controls(root: Element, recipe: SurveyRecipe): Element[] {
  const seen = new Set<string>();
  const out: Element[] = [];
  for (const el of root.querySelectorAll("input, select, textarea, .file-upload")) {
    const type = ((el as HTMLInputElement).type ?? "").toLowerCase();
    if (["submit", "button", "image", "reset", "search"].includes(type)) continue;
    if (type === "hidden" && !el.classList.contains("dropdown-selection")) continue;
    if (type === "file" && el.closest(".file-upload")) continue;
    if (el.getAttribute("aria-hidden") === "true" || (el as HTMLElement).title === "hidden") continue;
    if (isForbidden(el) || isPhoneCountry(el) || recipe.ignore(el)) continue;
    const key = controlKey(el, recipe);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(el);
  }
  return out;
}

export function surveyForm(root: Element, recipe: SurveyRecipe): FormSurvey {
  const questions: SurveyQuestion[] = controls(root, recipe).map((el) => ({
    key: controlKey(el, recipe),
    ...describe(el, recipe, root),
    dependsOn: null,
    from: ["dom"],
  }));
  return {
    survey: { provider: recipe.provider, step: { index: 0, count: 1, title: null }, questions },
    locate: (key) => controls(root, recipe).find((el) => controlKey(el, recipe) === key) ?? null,
  };
}

/**
 * Questions APPARUES entre deux relevés (question conditionnelle) — ajoutées à la page, ou déjà
 * là et révélées (bloc replié qui s'ouvre) : elles portent la clé de la dernière question
 * écrite — pas sa réponse, qui peut être sensible.
 */
export function markAppeared(previous: Survey | null, next: Survey, lastWrittenKey: string | null): Survey {
  if (!previous || !lastWrittenKey) return next;
  const known = new Set(previous.questions.map((q) => q.key));
  const shown = new Set(previous.questions.filter((q) => q.visible).map((q) => q.key));
  const appeared = (q: SurveyQuestion): boolean => !known.has(q.key) || (q.visible && !shown.has(q.key));
  return { ...next, questions: next.questions.map((q) => (appeared(q) ? { ...q, dependsOn: { key: lastWrittenKey } } : q)) };
}
