/**
 * Liste native habillée par « Chosen » (jQuery) : le `<select id=x>` est masqué, le cadre
 * `#x_chosen` l'affiche. Écrite par les gestes que Chosen écoute — `mousedown` sur le cadre
 * l'ouvre, `mouseup` sur L'option la choisit — pour que le cadre ET le `<select>` portent le
 * choix et que la page le valide (constaté sur le vrai formulaire de Jane Street, événements
 * synthétiques). Relecture : le texte du cadre, pas `select.value`.
 */
import { bestOption, variants } from "../text";
import { fireMouse, textOf, until } from "./dom";
import type { Driver, DriverChoice, DriverRefusal } from "./types";

const OPEN_MS = 800;

function boxOf(el: Element): HTMLElement | null {
  if (!(el instanceof HTMLSelectElement) || el.multiple || !el.id) return null;
  const box = el.ownerDocument.getElementById(`${el.id}_chosen`);
  return box?.classList.contains("chosen-container") ? box : null;
}

const labels = (el: Element): string[] => [...(el as HTMLSelectElement).options].filter((o) => o.value !== "").map((o) => o.text.trim());
const isOpen = (box: Element): boolean => box.classList.contains("chosen-with-drop");
const results = (box: Element): HTMLElement[] => [...box.querySelectorAll<HTMLElement>("li.active-result")];

export const chosen: Driver = {
  widget: "chosen",
  matches: (el) => boxOf(el) !== null,
  // Rien de choisi : le cadre affiche l'invite (« Select an option »), pas une valeur.
  read: (el) => ((el as HTMLSelectElement).value === "" ? "" : textOf(boxOf(el)?.querySelector(".chosen-single span"))),
  options: labels,
  write: async (el, value, hints): Promise<DriverRefusal | DriverChoice> => {
    const box = boxOf(el)!;
    const options = labels(el);
    const target = bestOption(options, variants(String(value), hints.variants));
    if (target === null) return { reason: "no_option", options };
    const frame = box.querySelector(".chosen-single");
    if (!frame) return { reason: "not_found" };
    if (!isOpen(box)) fireMouse(frame, "mousedown");
    await until(() => isOpen(box) && results(box).length > 0, OPEN_MS, 20);
    const item = results(box).find((l) => textOf(l) === target);
    if (!item) {
      // Rien de choisi : on referme par le geste qui a ouvert.
      if (isOpen(box)) fireMouse(frame, "mousedown");
      return { reason: "not_found" };
    }
    fireMouse(item, "mouseup");
    await until(() => !isOpen(box), OPEN_MS, 20);
    return { chosen: target };
  },
  anchor: (el) => boxOf(el) ?? el,
};
