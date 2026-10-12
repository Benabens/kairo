/**
 * Paire de boutons bascule « Oui / Non » (Ashby : `.ashby-application-form-input-yesno`).
 *
 * Ashby ne rend pas ses questions Oui / Non en boutons radio : deux `<button aria-pressed>` et
 * une case cachée qui porte le nom du champ. C'est la SEULE forme où le copilote actionne un
 * bouton — une bascule est un contrôle de formulaire, pas une action — et la reconnaissance est
 * volontairement étroite :
 *  - le contrôle est la case cachée, enfant direct du conteneur de la paire ;
 *  - EXACTEMENT deux boutons, enfants directs, tous deux porteurs d'`aria-pressed` ;
 *  - aucun des deux n'appartient à un formulaire (`button.form === null`) : il ne peut rien
 *    envoyer, même si la page lui donnait le type « submit » ;
 *  - deux libellés non vides et différents.
 * Tout le reste (trois boutons, boutons sans `aria-pressed`, paire dans un `<form>`) n'est pas
 * une paire : la case cachée retombe sur le pilote des cases, qui n'écrit pas dans l'invisible.
 */
import { bestOption, variants } from "../text";
import { textOf } from "./dom";
import type { Driver, DriverChoice, DriverRefusal } from "./types";

const PAIR = ".ashby-application-form-input-yesno";

function pairOf(el: Element): { box: Element; buttons: [HTMLButtonElement, HTMLButtonElement]; labels: [string, string] } | null {
  if (!(el instanceof HTMLInputElement) || el.type !== "checkbox") return null;
  const box = el.parentElement;
  if (!box || !box.matches(PAIR)) return null;
  const buttons = [...box.children].filter((n): n is HTMLButtonElement => n instanceof HTMLButtonElement);
  if (buttons.length !== 2 || box.querySelectorAll("button").length !== 2) return null;
  if (!buttons.every((b) => b.hasAttribute("aria-pressed") && b.form === null && !b.disabled)) return null;
  const labels = buttons.map((b) => textOf(b));
  if (!labels[0] || !labels[1] || labels[0] === labels[1]) return null;
  return { box, buttons: [buttons[0], buttons[1]], labels: [labels[0], labels[1]] };
}

export const togglePair: Driver = {
  // Un choix unique parmi deux options : pour le cerveau, c'est un groupe de boutons radio.
  widget: "radio_group",
  matches: (el) => pairOf(el) !== null,
  read: (el) => {
    const pair = pairOf(el);
    const on = pair?.buttons.findIndex((b) => b.getAttribute("aria-pressed") === "true") ?? -1;
    return pair && on >= 0 ? pair.labels[on] : "";
  },
  options: (el) => pairOf(el)?.labels ?? null,
  write: async (el, value, hints): Promise<DriverRefusal | DriverChoice> => {
    const pair = pairOf(el);
    if (!pair) return { reason: "no_driver" };
    const target = bestOption(pair.labels, variants(String(value), hints.variants));
    if (target === null) return { reason: "no_option", options: [...pair.labels] };
    const button = pair.buttons[pair.labels.indexOf(target)];
    if (button.getAttribute("aria-pressed") !== "true") button.click();
    return { chosen: target };
  },
  anchor: (el) => pairOf(el)?.box ?? el,
};
