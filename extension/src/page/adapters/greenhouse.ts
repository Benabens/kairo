/**
 * Adaptateur Greenhouse (gabarits React, classique, personnalisé — chez Greenhouse ou sur le
 * site de l'employeur). Presque tout est dans la recette (`greenhouse-recipe.ts`) ; ici, ce qui
 * la met en œuvre. Formulaire en UNE étape : `advance()` répond toujours « final ».
 */
import { isReactSelect, openList, closeList } from "../drivers/react_select";
import { isDropdownCustom, opensCustomList } from "../drivers/dropdown_custom";
import { isVisible, quiet, sleep, textOf, until } from "../drivers/dom";
import { isPhoneCountry } from "../drivers/phone";
import { writeControl } from "../drivers";
import { surveyForm, type FormSurvey, type SurveyRecipe } from "../survey";
import { hostedFormUrl } from "@kairo/lib/copilot";
import {
  CLOSED_TEXT, CONFIRMATION_NODE, CONFIRMATION_PATH, ERRORS, FINAL_BUTTON, FORM, GREENHOUSE_HOST, THANKS, greenhouseRecipe,
} from "./greenhouse-recipe";
import { hostedRecipeFor, jobRefOf } from "./job-ref";
import type { Adapter, Match, PageEvent, PageInfo } from "./types";

/** Gestes que seul un humain peut produire « de confiance » (un script n'en fabrique pas). */
const GESTURES = ["keydown", "pointerdown", "paste", "cut", "drop"] as const;

export function createGreenhouseAdapter(page: PageInfo): Adapter {
  const { doc } = page;
  let last: FormSurvey | null = null;
  // Formulaire hébergé par l'employeur : sa recette dit où il est et quel est son bouton final.
  const hosted = hostedRecipeFor(page.url);
  const FINAL = hosted ? `${FINAL_BUTTON}, ${hosted.finalButton}` : FINAL_BUTTON;
  const recipe: SurveyRecipe = hosted ? { ...greenhouseRecipe, manual: (el) => el.matches(hosted.manual) } : greenhouseRecipe;
  const form = (): Element | null => doc.querySelector(hosted?.form ?? FORM);
  const href = (): string => doc.location?.href ?? page.url.href;

  // L'identité de l'annonce : voir `job-ref.ts` (jamais le fragment, jamais `gh_jid` chez Greenhouse).
  const jobRef = (): string | null => jobRefOf(new URL(href()));

  /**
   * La page confirme-t-elle l'envoi ? Par son adresse ou son bloc de confirmation ; à défaut, et
   * seulement APRÈS le clic de la personne (`afterClick`) : le formulaire a disparu et la page
   * remercie. Jamais sur un simple texte tant que le formulaire est là.
   */
  const confirmation = (afterClick = false): { url: string; text: string } | null => {
    // Le bloc de l'employeur (son formulaire reste en place) ne vaut qu'après le clic de la personne.
    const node = doc.querySelector(CONFIRMATION_NODE) ?? (hosted && afterClick ? doc.querySelector(hosted.confirmation) : null);
    const page = textOf(doc.querySelector("main") ?? doc.body);
    const known = CONFIRMATION_PATH.test(new URL(href()).pathname) || (node !== null && isVisible(node));
    if (!known && !(afterClick && !form() && THANKS.test(page.slice(0, 2000)))) return null;
    return { url: href(), text: (node ? textOf(node) : page).slice(0, 300) };
  };

  /**
   * Gabarit sans React (personnalisé) : la page habille son formulaire après l'avoir servi —
   * listes « maison », Chosen, indicatif d'office — et quelqu'un peut cliquer l'icône pendant
   * qu'elle charge encore. Prêt = une liste « maison » s'ouvre (la page écoute), puis le
   * formulaire ne bouge plus (l'habillage est fini : écrire avant, c'est se faire écraser).
   * Sans liste « maison » : rien à sonder, on laisse le temps d'un habillage.
   */
  const dressed = async (): Promise<boolean> => {
    const lists = (): HTMLInputElement[] =>
      [...(form()?.querySelectorAll("input.dropdown-selection") ?? [])].filter(
        (e): e is HTMLInputElement => isDropdownCustom(e) && isVisible(e.closest(".preview-box")),
      );
    if (!lists().length) {
      await sleep(300);
      return form() !== null;
    }
    const focused = doc.activeElement;
    let listening = false;
    for (let attempt = 0; attempt < 20 && !listening; attempt += 1) {
      // De préférence pas l'indicatif du téléphone : la page lui donne le focus à l'ouverture.
      const list = lists().find((e) => !isPhoneCountry(e)) ?? lists()[0];
      listening = list !== undefined && (await opensCustomList(list));
      if (!listening) await sleep(400);
    }
    // La liste ouverte a pris le focus pour sa recherche : on le rend.
    const now = doc.activeElement;
    if (now !== focused && now instanceof HTMLElement && now !== doc.body) now.blur();
    const root = form();
    if (!listening || !root) return false;
    await quiet(root, 300, 5000);
    return form() !== null;
  };

  return {
    id: "greenhouse",

    match(): Match | null {
      if (!hosted && !GREENHOUSE_HOST.test(page.url.hostname)) return null;
      const ref = jobRef();
      if (confirmation()) return { jobRef: ref ?? "", stage: "confirmation" };
      if (!ref) return null;
      const [board, id] = ref.split("/");
      const formUrl = hostedFormUrl(board, id) ?? `https://boards.greenhouse.io/embed/job_app?for=${board}&token=${id}`;
      if (form()) return { jobRef: ref, formUrl, stage: "form" };
      if (CLOSED_TEXT.test(textOf(doc.body).slice(0, 4000))) return { jobRef: ref, formUrl, stage: "closed" };
      return { jobRef: ref, formUrl, stage: "posting" };
    },

    async ready(): Promise<boolean> {
      if (!(await until(form, 10_000, 100))) return false;
      // Sonde d'hydratation : une liste react-select qui s'ouvre prouve que React écoute. (Un
      // premier clic avant l'hydratation est perdu — leçon du 05/10.) Le formulaire et la liste
      // sont RETROUVÉS à chaque essai : une page rendue par le serveur peut remplacer tous ses
      // nœuds en s'hydratant, et un nœud gardé d'avant ne répond plus jamais (constaté au banc
      // sur Doctolib : 20 essais sur un champ détaché).
      const probe = (): HTMLInputElement | null => {
        const el = [...(form()?.querySelectorAll("input[role=combobox]") ?? [])].find((e) => isReactSelect(e) && !greenhouseRecipe.remote(e));
        return el && isReactSelect(el) ? el : null;
      };
      if (!probe()) return dressed();
      for (let attempt = 0; attempt < 20; attempt += 1) {
        const list = probe();
        if (list) {
          const options = await openList(list);
          closeList(list);
          if (options.length) return true;
        }
        await sleep(400);
      }
      return false;
    },

    survey() {
      const root = form();
      if (!root) return { provider: "greenhouse", step: { index: 0, count: 1, title: null }, questions: [] };
      last = surveyForm(root, recipe);
      return last.survey;
    },

    locate: (key) => last?.locate(key) ?? null,

    async write(fills) {
      const out = [];
      for (const fill of fills) {
        const el = last?.locate(fill.key) ?? null;
        // Jamais le bouton final, quoi que désigne la clé (défense en profondeur).
        if (el && el.closest(FINAL)) out.push({ key: fill.key, status: "skipped" as const, reason: "forbidden" as const });
        else if (!el) out.push({ key: fill.key, status: "failed" as const, reason: "not_found" as const });
        else if (recipe.manual?.(el)) out.push({ key: fill.key, status: "skipped" as const, reason: "no_driver" as const });
        else out.push({ key: fill.key, ...(await writeControl(el, fill.value, fill.hints)) });
      }
      return out;
    },

    // Une seule étape : le seul bouton du formulaire est le bouton final.
    advance: async () => ({ moved: false, reason: "final" }),

    watch(on: (e: PageEvent) => void): () => void {
      const off: (() => void)[] = [];
      const listen = (type: string, handler: (e: Event) => void): void => {
        doc.addEventListener(type, handler, { capture: true, passive: true });
        off.push(() => doc.removeEventListener(type, handler, { capture: true }));
      };
      const inForm = (e: Event): boolean => e.target instanceof Element && (form()?.contains(e.target) ?? false);
      for (const type of GESTURES) {
        listen(type, (e) => {
          if (e.isTrusted && inForm(e)) on({ type: "user_gesture", target: e.target as Element });
        });
      }
      // Saisie sans touche ni clic dans la page (remplissage automatique de Chrome, dictée) :
      // un `input` de confiance sur une zone de TEXTE ne peut venir que de la personne — les
      // pilotes n'en émettent que de synthétiques. Cases et boutons radio exclus : leur
      // `input` est de confiance même quand le clic qui le provoque ne l'est pas (constaté).
      listen("input", (e) => {
        const t = e.target;
        const textual = t instanceof HTMLTextAreaElement || (t instanceof HTMLInputElement && !["checkbox", "radio", "file"].includes(t.type));
        if (e.isTrusted && textual && inForm(e)) on({ type: "user_gesture", target: t as Element });
      });
      let clicked = false;
      const final = (): void => {
        clicked = true;
        on({ type: "final_click" });
        setTimeout(() => {
          if (!confirmation(true) && [...doc.querySelectorAll(ERRORS)].some(isVisible)) on({ type: "errors" });
        }, 2500);
      };
      listen("click", (e) => {
        if (e.isTrusted && e.target instanceof Element && e.target.closest(FINAL)) final();
      });
      listen("submit", (e) => {
        if (e.isTrusted && !clicked && inForm(e)) final();
      });

      let confirmed = false;
      let timer: ReturnType<typeof setTimeout> | null = null;
      const check = (): void => {
        timer = null;
        const c = confirmed ? null : confirmation(clicked);
        if (c) {
          confirmed = true;
          on({ type: "confirmation", ...c, afterClick: clicked });
        } else if (!confirmed) on({ type: "form_changed" });
      };
      // Regroupé sur 300 ms ; sans requestAnimationFrame (inerte dans un onglet caché).
      const observer = new MutationObserver(() => {
        timer ??= setTimeout(check, 300);
      });
      observer.observe(doc.body, { childList: true, subtree: true, ...(hosted ? { attributes: true, attributeFilter: hosted.reveals } : {}) });
      off.push(() => observer.disconnect(), () => timer && clearTimeout(timer));
      return () => off.forEach((f) => f());
    },
  };
}
