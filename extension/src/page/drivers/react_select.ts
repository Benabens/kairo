/**
 * Listes react-select (formulaire React de Greenhouse) et listes à suggestions du réseau
 * (ville, école). Le contrôle est le champ `input[role=combobox]` ; la valeur est AFFICHÉE
 * (valeur unique ou pastilles), jamais dans `input.value`, qui ne sert qu'à filtrer.
 *
 * Ouverture : voir `openList`. Choix : `click` sur L'option exacte — jamais « taper puis
 * Entrée », qui prend la première option contenant le texte (« Kansas » → « Arkansas »).
 */
import { bestOption, normalize, variants } from "../text";
import { fireFocus, fireInput, fireKey, fireMouse, setNativeValue, textOf, until } from "./dom";
import type { Driver, DriverChoice, DriverRefusal, WriteHints } from "./types";

const OPEN_MS = 800;
/** Suggestions du réseau : jusqu'à 8 s (spec § 5.1). */
const REMOTE_MS = 8000;

export const controlOf = (el: Element): HTMLElement | null => el.closest<HTMLElement>(".select__control");

export function isReactSelect(el: Element): el is HTMLInputElement {
  return el instanceof HTMLInputElement && el.getAttribute("role") === "combobox" && controlOf(el) !== null;
}

function listbox(el: HTMLInputElement): HTMLElement | null {
  const doc = el.ownerDocument;
  const controlled = el.getAttribute("aria-controls");
  return (controlled && doc.getElementById(controlled)) || doc.getElementById(`react-select-${el.id}-listbox`);
}

const optionNodes = (el: HTMLInputElement): HTMLElement[] => [...(listbox(el)?.querySelectorAll<HTMLElement>("[role=option]") ?? [])];
const optionTexts = (el: HTMLInputElement): string[] => optionNodes(el).map(textOf);

function isMulti(el: HTMLInputElement): boolean {
  return controlOf(el)?.querySelector(".select__value-container--is-multi") != null;
}

/** Ce que la liste affiche comme choisi. */
export function shownValue(el: HTMLInputElement): string | string[] {
  const c = controlOf(el);
  if (!c) return "";
  if (isMulti(el)) return [...c.querySelectorAll(".select__multi-value__label")].map(textOf);
  return textOf(c.querySelector(".select__single-value"));
}

/**
 * Ouvre la liste et rend ses options (vide : liste distante, ou liste qui ne s'ouvre pas).
 * Deux voies, dans cet ordre : `focus` + « flèche bas » (react-select nu), puis la séquence
 * complète d'un clic sur le cadre — `mousedown`, `mouseup`, `click`. Constaté sur le vrai
 * formulaire de Greenhouse (banc, 07/10) : son habillage n'ouvre NI sur la flèche NI sur
 * `mousedown` seul, il bascule la liste sur `click`. Jamais de clic si elle est déjà ouverte :
 * il la refermerait.
 */
export async function openList(el: HTMLInputElement): Promise<string[]> {
  if (!listbox(el)) {
    fireFocus(el, "focus");
    fireKey(el, "ArrowDown");
    if (!(await until(() => listbox(el), 120, 20))) {
      const c = controlOf(el);
      if (c) {
        fireMouse(c, "mousedown");
        fireMouse(c, "mouseup");
        if (!listbox(el)) fireMouse(c, "click");
      }
      await until(() => listbox(el), OPEN_MS);
    }
  }
  await until(() => optionNodes(el).length > 0, 250);
  return optionTexts(el);
}

export function closeList(el: HTMLInputElement): void {
  if (el.value) {
    setNativeValue(el, "");
    fireInput(el, null);
  }
  if (listbox(el)) fireKey(el, "Escape");
  fireFocus(el, "blur");
}

/** Clique l'option dont le texte est exactement `target` (liste ouverte). */
export async function clickOption(el: HTMLInputElement, target: string): Promise<boolean> {
  const node = optionNodes(el).find((n) => textOf(n) === target);
  if (!node) return false;
  fireMouse(node, "mousedown");
  fireMouse(node, "mouseup");
  fireMouse(node, "click");
  await until(() => !node.isConnected || listbox(el) === null, 300);
  return true;
}

/**
 * Suggestion d'une recherche de ville : celle dont le PREMIER segment est la ville
 * (« Lausanne, Vaud, Switzerland », pas « Le Mont-sur-Lausanne… »), dans le pays du profil
 * s'il y en a plusieurs. Plusieurs candidates : aucune, jamais devinée.
 */
function suggestion(options: string[], value: string, countryNames: readonly string[]): { hit: string | null; many: boolean } {
  const city = normalize(value);
  const named = options.filter((o) => normalize(o.split(",")[0]) === city);
  let hits = named;
  if (hits.length > 1 && countryNames.length) {
    const wanted = new Set(countryNames.map(normalize));
    hits = hits.filter((o) => wanted.has(normalize(o.split(",").at(-1) ?? "")));
  }
  return { hit: hits.length === 1 ? hits[0] : null, many: named.length > 1 && hits.length !== 1 };
}

const loading = (el: HTMLInputElement): boolean =>
  controlOf(el)?.querySelector(".select__loading-indicator") != null || listbox(el)?.querySelector(".select__menu-notice--loading") != null;
const noOptions = (el: HTMLInputElement): boolean => listbox(el)?.querySelector(".select__menu-notice--no-options") != null;

/**
 * Tape dans le champ de recherche (liste distante) et attend les suggestions DE CETTE recherche.
 * Une liste d'écoles s'ouvre sur une première page d'options avant toute saisie (constaté sur
 * six vrais formulaires, banc du 09/10) : « des options sont là » ne dit rien — on attend que
 * le chargement soit fini et que la liste ait changé, ou que la page dise n'avoir rien trouvé.
 */
async function search(el: HTMLInputElement, query: string): Promise<string[]> {
  const before = optionTexts(el).join("\n");
  const fresh = (): boolean => optionNodes(el).length > 0 && optionTexts(el).join("\n") !== before;
  setNativeValue(el, query);
  fireInput(el, query);
  // Le temps que la page prenne la saisie (l'ancien état est encore à l'écran).
  await until(() => loading(el) || fresh(), 400, 20);
  await until(() => !loading(el) && (fresh() || noOptions(el)), REMOTE_MS, 100);
  return fresh() ? optionTexts(el) : [];
}

async function pickOne(el: HTMLInputElement, value: string, hints: WriteHints): Promise<DriverRefusal | DriverChoice> {
  const wanted = variants(value, hints.variants);
  let options = await openList(el);
  let target = bestOption(options, wanted);
  let many = false;
  if (!target && (!options.length || hints.remote)) {
    // Liste distante : chaque variante est cherchée, jusqu'à trouver L'option — même quand la
    // liste s'est ouverte sur une première page d'options où elle n'est pas.
    for (const query of wanted.slice(0, 4)) {
      options = await search(el, query);
      target = bestOption(options, wanted);
      if (!target && query === value) {
        const s = suggestion(options, value, hints.countryNames ?? []);
        target = s.hit;
        many ||= s.many;
      }
      if (target || many) break;
    }
  }
  if (!target || !(await clickOption(el, target))) {
    closeList(el);
    return { reason: many ? "ambiguous" : "no_option", options };
  }
  return { chosen: target };
}

async function removeChip(el: HTMLInputElement, label: string): Promise<void> {
  const chip = [...(controlOf(el)?.querySelectorAll(".select__multi-value") ?? [])].find(
    (c) => textOf(c.querySelector(".select__multi-value__label")) === label,
  );
  const remove = chip?.querySelector<HTMLElement>(".select__multi-value__remove");
  if (!remove) return;
  fireMouse(remove, "mousedown");
  fireMouse(remove, "mouseup");
  fireMouse(remove, "click");
  await until(() => !chip!.isConnected, 300);
}

export const reactSelect: Driver = {
  widget: "react_select",
  matches: isReactSelect,
  read: (el) => shownValue(el as HTMLInputElement),
  options: () => null,
  write: async (el, value, hints): Promise<DriverRefusal | DriverChoice | void> => {
    const input = el as HTMLInputElement;
    const wanted = (Array.isArray(value) ? value : [String(value)]).filter((v) => v !== "");
    if (!isMulti(input)) {
      if (wanted.length === 0) {
        const clear = controlOf(input)?.querySelector<HTMLElement>(".select__clear-indicator");
        if (clear) fireMouse(clear, "mousedown");
        return;
      }
      if (wanted.length > 1) return { reason: "no_option" };
      const res = await pickOne(input, wanted[0], hints);
      closeList(input);
      return res;
    }
    const chosen: string[] = [];
    for (const w of wanted) {
      const already = (shownValue(input) as string[]).find((s) => bestOption([s], variants(w)) !== null);
      if (already) {
        chosen.push(already);
        continue;
      }
      const res = await pickOne(input, w, {});
      if ("reason" in res) {
        closeList(input);
        return res;
      }
      chosen.push(res.chosen as string);
    }
    for (const extra of (shownValue(input) as string[]).filter((s) => !chosen.includes(s))) await removeChip(input, extra);
    closeList(input);
    return { chosen };
  },
  anchor: (el) => controlOf(el) ?? el,
};
