/**
 * La ville chez Lever (`input.location-input`) : un champ texte qui CHERCHE — la page demande
 * ses suggestions au réseau une demi-seconde après la frappe, n'accepte qu'une suggestion
 * choisie (elle range son identifiant dans un champ caché), et vide le champ s'il perd le focus
 * sans choix. Lu dans le script de la page (bench/fixtures/lever) : la recherche part sur
 * `keydown`, le choix se fait sur `mousedown` d'une ligne `.dropdown-location`.
 *
 * Le pilote tape la ville, attend les suggestions, prend la première qui porte ce nom de ville
 * (Lever les range par pertinence) — jamais une ville d'un autre nom. Rien de proposé : le champ
 * est rendu vide, à la personne.
 */
import { normalize } from "../text";
import { fire, fireFocus, fireInput, fireKey, fireMouse, setNativeValue, textOf, until } from "./dom";
import type { Driver, DriverChoice, DriverRefusal } from "./types";

const LIST = ".dropdown-container .dropdown-results";
const OPTION = ".dropdown-location";
/** Demi-seconde d'attente de la page avant sa recherche, puis le réseau. */
const SEARCH_MS = 6000;

const chosenId = (el: Element): string => el.ownerDocument.querySelector<HTMLInputElement>("#selected-location")?.value ?? "";
/** Le nom de la ville d'une suggestion : ce qui précède la première virgule (« Lausanne, Vaud, CHE »). */
const cityOf = (label: string): string => normalize(label.split(",")[0]);

export const leverLocation: Driver = {
  widget: "combobox_remote",
  matches: (el) => el instanceof HTMLInputElement && el.classList.contains("location-input") && el.ownerDocument.querySelector(LIST) !== null,
  // Un texte tapé sans suggestion choisie n'est pas une réponse : la page l'effacera.
  read: (el) => (chosenId(el) ? (el as HTMLInputElement).value : ""),
  options: () => null,
  write: async (el, value): Promise<DriverRefusal | DriverChoice> => {
    const input = el as HTMLInputElement;
    const doc = el.ownerDocument;
    const wanted = String(value);
    fireFocus(input, "focus");
    setNativeValue(input, wanted);
    fireInput(input, wanted);
    // La recherche de la page part sur une touche (pas sur `input`) ; n'importe laquelle sauf les flèches et Entrée.
    fireKey(input, "e");
    const options = (): HTMLElement[] => [...doc.querySelectorAll<HTMLElement>(`${LIST} ${OPTION}`)];
    await until(() => options().length > 0, SEARCH_MS, 100);
    const labels = options().map((o) => textOf(o));
    const hit = options().find((o) => cityOf(textOf(o)) === cityOf(wanted));
    if (!hit) {
      // Rien de sûr : le champ est rendu vide (c'est ce que ferait la page à la perte du focus).
      setNativeValue(input, "");
      fire(input, "input");
      fireFocus(input, "blur");
      return { reason: "no_option", options: labels };
    }
    const chosen = textOf(hit);
    fireMouse(hit, "mousedown");
    fireMouse(hit, "mouseup");
    await until(() => chosenId(el) !== "", 1500, 50);
    return { chosen };
  },
  anchor: (el) => el,
};
