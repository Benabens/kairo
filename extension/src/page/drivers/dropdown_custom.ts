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

function optionsOf(el: Element): string[] {
  const all = [...(widgetOf(el)?.querySelectorAll(OPTION) ?? [])].map((l) => l.getAttribute("data-dropdown-selection") ?? "");
  return [...new Set(all.filter((o) => o.trim()))];
}

/** Referme toute liste restée ouverte : un clic synthétique sur le corps (aucun lien, aucune case touchés). */
function closeAll(doc: Document): void {
  if (doc.querySelector(`${WIDGET}.open`)) fireMouse(doc.body, "click");
}

export const dropdownCustom: Driver = {
  widget: "dropdown_custom",
  matches: (el) => el instanceof HTMLInputElement && el.type === "hidden" && el.classList.contains("dropdown-selection") && widgetOf(el) !== null,
  read: (el) => (el as HTMLInputElement).value.trim(),
  options: optionsOf,
  write: async (el, value, hints): Promise<DriverRefusal | DriverChoice> => {
    const widget = widgetOf(el)!;
    const options = optionsOf(el);
    const target = bestOption(options, variants(String(value), hints.variants));
    if (target === null) return { reason: "no_option", options };
    closeAll(el.ownerDocument);
    const box = widget.querySelector(".preview-box");
    if (box) fireMouse(box, "click");
    await sleep(50);
    const item = [...widget.querySelectorAll<HTMLElement>(OPTION)].find((l) => l.getAttribute("data-dropdown-selection") === target);
    if (!item) return { reason: "not_found" };
    fireMouse(item, "click");
    await sleep(50);
    closeAll(el.ownerDocument);
    return { chosen: target };
  },
  anchor: (el) => widgetOf(el) ?? el,
};
