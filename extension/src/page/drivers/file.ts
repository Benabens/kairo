/**
 * Dépôt de fichier : `DataTransfer` → `input.files` → `change` (spec § 5.1 ; aucune
 * activation utilisateur n'est requise pour ça). Le contrôle est la ZONE de dépôt quand il
 * y en a une : dans le formulaire React de Greenhouse le champ disparaît une fois le fichier
 * déposé, et c'est la zone qui affiche son nom.
 */
import { fire, textOf, until } from "./dom";
import type { Driver, DriverChoice, DriverRefusal } from "./types";

const ZONE = ".file-upload";

const zoneOf = (el: Element): Element | null => (el.matches(ZONE) ? el : el.closest(ZONE));
const inputOf = (el: Element): HTMLInputElement | null =>
  el instanceof HTMLInputElement ? el : (zoneOf(el)?.querySelector<HTMLInputElement>("input[type=file]") ?? null);

function shownName(el: Element): string {
  const input = inputOf(el);
  return textOf(zoneOf(el)?.querySelector(".file-upload__filename")) || (input?.files?.[0]?.name ?? "");
}

export const file: Driver = {
  widget: "file",
  matches: (el) => (el instanceof HTMLInputElement && el.type === "file") || (el.matches(ZONE) && !(el instanceof HTMLInputElement)),
  read: shownName,
  options: () => null,
  write: async (el, _value, hints): Promise<DriverRefusal | DriverChoice> => {
    const input = inputOf(el);
    if (!hints.file) return { reason: "no_file" };
    if (!input) return { reason: "not_found" };
    const data = new DataTransfer();
    data.items.add(hints.file);
    input.files = data.files;
    fire(input, "input");
    fire(input, "change");
    await until(() => shownName(el) === hints.file!.name, 3000);
    return { chosen: hints.file.name };
  },
  anchor: (el) => zoneOf(el) ?? el.closest("label") ?? el.parentElement ?? el,
};
