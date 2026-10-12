/**
 * Listes « maison » des formulaires Greenhouse personnalisés (Jane Street) :
 * `.standard-dropdown > .preview-box (input hidden .dropdown-selection)` +
 * `.search-box > li[data-dropdown-selection]`, options préchargées. Repris de
 * `_dropdown_custom` (scraper/apply_runner.py) : la valeur et ses alias sont comparés à
 * TOUTES les options ; l'option exacte est cliquée par le DOM ; Échap et Tab ne referment
 * pas la liste (vérifié sur le vrai formulaire), un clic sur le corps de la page si.
 */
import { bestOption, variants } from "../text";
import { fireMouse, sleep } from "./dom";
import type { Driver, DriverChoice, DriverRefusal } from "./types";

const WIDGET = ".standard-dropdown";
const OPTION = "li[data-dropdown-selection]";

const widgetOf = (el: Element): Element | null => el.closest(WIDGET);

export function isDropdownCustom(el: Element): el is HTMLInputElement {
  return el instanceof HTMLInputElement && el.type === "hidden" && el.classList.contains("dropdown-selection") && widgetOf(el) !== null;
}

/** Toutes les options de la liste, lues sans l'ouvrir (elles sont dans la page). */
export function customOptions(el: Element): string[] {
  const all = [...(widgetOf(el)?.querySelectorAll(OPTION) ?? [])].map((l) => l.getAttribute("data-dropdown-selection") ?? "");
  return [...new Set(all.filter((o) => o.trim()))];
}

/** Referme toute liste restée ouverte : un clic synthétique sur le corps (aucun lien, aucune case touchés). */
function closeAll(doc: Document): void {
  if (doc.querySelector(`${WIDGET}.open`)) fireMouse(doc.body, "click");
}

/** Ouvre la liste, clique L'option dont l'attribut est exactement `target`, referme. false : option absente. */
export async function pickCustomOption(el: Element, target: string): Promise<boolean> {
  const widget = widgetOf(el);
  if (!widget) return false;
  closeAll(el.ownerDocument);
  const box = widget.querySelector(".preview-box");
  if (box) fireMouse(box, "click");
  await sleep(50);
  const item = [...widget.querySelectorAll<HTMLElement>(OPTION)].find((l) => l.getAttribute("data-dropdown-selection") === target);
  if (item) {
    fireMouse(item, "click");
    await sleep(50);
  }
  closeAll(el.ownerDocument);
  return item !== undefined;
}

/** La liste s'ouvre-t-elle sur un clic ? Rien n'est choisi ; elle est refermée. (Sonde : la page écoute.) */
export async function opensCustomList(el: Element): Promise<boolean> {
  const widget = widgetOf(el);
  const box = widget?.querySelector(".preview-box");
  if (!widget || !box) return false;
  closeAll(el.ownerDocument);
  fireMouse(box, "click");
  await sleep(50);
  const opened = widget.classList.contains("open");
  closeAll(el.ownerDocument);
  return opened;
}

export const dropdownCustom: Driver = {
  widget: "dropdown_custom",
  matches: isDropdownCustom,
  read: (el) => (el as HTMLInputElement).value.trim(),
  options: customOptions,
  write: async (el, value, hints): Promise<DriverRefusal | DriverChoice> => {
    const options = customOptions(el);
    const target = bestOption(options, variants(String(value), hints.variants));
    if (target === null) return { reason: "no_option", options };
    if (!(await pickCustomOption(el, target))) return { reason: "not_found" };
    return { chosen: target };
  },
  anchor: (el) => widgetOf(el) ?? el,
};
