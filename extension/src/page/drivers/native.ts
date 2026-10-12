/** Contrôles natifs : zone de texte, <select>, boutons radio, case à cocher. */
import type { FieldValue } from "@kairo/lib/copilot";
import { bestOption, variants } from "../text";
import { fire, fireFocus, fireInput, fireMouse, isVisible, labelFor, setNativeValue, textOf } from "./dom";
import type { Driver, DriverChoice, DriverRefusal } from "./types";

const TEXT_TYPES = new Set(["", "text", "email", "tel", "url", "number", "search", "date", "month"]);

function asText(value: FieldValue): string {
  return Array.isArray(value) ? value.join(", ") : value === true ? "true" : value === false ? "" : String(value ?? "");
}

function writeText(el: HTMLInputElement | HTMLTextAreaElement, value: FieldValue): void {
  fireFocus(el, "focus");
  setNativeValue(el, asText(value));
  fireInput(el, asText(value));
  fire(el, "change");
  fireFocus(el, "blur");
}

export const text: Driver = {
  widget: "text",
  matches: (el) => el instanceof HTMLInputElement && TEXT_TYPES.has((el.getAttribute("type") ?? "").toLowerCase()),
  read: (el) => (el as HTMLInputElement).value,
  options: () => null,
  write: async (el, value) => writeText(el as HTMLInputElement, value),
  anchor: (el) => el,
};

export const textarea: Driver = {
  widget: "textarea",
  matches: (el) => el instanceof HTMLTextAreaElement,
  read: (el) => (el as HTMLTextAreaElement).value,
  options: () => null,
  write: async (el, value) => writeText(el as HTMLTextAreaElement, value),
  anchor: (el) => el,
};

const realOptions = (el: HTMLSelectElement): HTMLOptionElement[] => [...el.options].filter((o) => o.value !== "");

export const nativeSelect: Driver = {
  widget: "native_select",
  matches: (el) => el instanceof HTMLSelectElement,
  read: (el) => {
    const s = el as HTMLSelectElement;
    const picked = [...s.selectedOptions].filter((o) => o.value !== "").map((o) => o.text.trim());
    return s.multiple ? picked : (picked[0] ?? "");
  },
  options: (el) => realOptions(el as HTMLSelectElement).map((o) => o.text.trim()),
  write: async (el, value, hints): Promise<DriverRefusal | DriverChoice> => {
    const s = el as HTMLSelectElement;
    const labels = realOptions(s).map((o) => o.text.trim());
    const wanted = (Array.isArray(value) ? value : [String(value)]).filter((v) => v !== "");
    const targets = wanted.map((w) => bestOption(labels, variants(w, wanted.length === 1 ? hints.variants : [])));
    if (targets.some((t) => t === null) || (!s.multiple && targets.length > 1)) return { reason: "no_option", options: labels };
    fireFocus(s, "focus");
    for (const o of s.options) {
      const on = o.value !== "" && targets.includes(o.text.trim());
      if (s.multiple) o.selected = on;
      else if (on) setNativeValue(s, o.value);
    }
    if (!s.multiple && targets.length === 0) setNativeValue(s, "");
    fire(s, "input");
    fire(s, "change");
    fireFocus(s, "blur");
    return { chosen: s.multiple ? (targets as string[]) : ((targets[0] as string | undefined) ?? "") };
  },
  anchor: (el) => el,
};

/** Tous les boutons du groupe de `el` (même `name`, même formulaire). */
function radios(el: Element): HTMLInputElement[] {
  const r = el as HTMLInputElement;
  const root: ParentNode = r.form ?? r.ownerDocument;
  if (!r.name) return [r];
  return [...root.querySelectorAll<HTMLInputElement>("input[type=radio]")].filter((x) => x.name === r.name);
}

const radioLabel = (r: HTMLInputElement): string => textOf(labelFor(r)) || r.value;

/** Clic sur le libellé (formulaires stylés : l'entrée est masquée), sinon sur l'entrée. */
function clickChoice(input: HTMLInputElement): void {
  const label = labelFor(input);
  const target = label && isVisible(label) ? label : input;
  fireMouse(target, "mousedown");
  fireMouse(target, "mouseup");
  if (target === input) input.click();
  else (target as HTMLElement).click();
}

export const radioGroup: Driver = {
  widget: "radio_group",
  matches: (el) => el instanceof HTMLInputElement && el.type === "radio",
  read: (el) => {
    const on = radios(el).find((r) => r.checked);
    return on ? radioLabel(on) : "";
  },
  options: (el) => radios(el).map(radioLabel),
  write: async (el, value, hints): Promise<DriverRefusal | DriverChoice> => {
    const group = radios(el);
    const labels = group.map(radioLabel);
    const target = bestOption(labels, variants(String(value), hints.variants));
    if (target === null) return { reason: "no_option", options: labels };
    const input = group[labels.indexOf(target)];
    if (!input.checked) clickChoice(input);
    return { chosen: target };
  },
  anchor: (el) => el.closest("fieldset, [role=radiogroup]") ?? radios(el)[0]?.parentElement ?? el,
};

export const checkbox: Driver = {
  widget: "checkbox",
  matches: (el) => el instanceof HTMLInputElement && el.type === "checkbox",
  read: (el) => (el as HTMLInputElement).checked,
  options: () => null,
  write: async (el, value) => {
    const box = el as HTMLInputElement;
    if (box.checked !== (value === true || value === "true")) clickChoice(box);
  },
  anchor: (el) => labelFor(el) ?? el,
};

/**
 * Choix multiple rendu en cases (gabarit React de Greenhouse) : un `fieldset.checkbox` avec sa
 * légende — la question — et une case par option, toutes du même nom. À ne pas confondre avec
 * une case isolée (un consentement) : ici la réponse est la LISTE des options cochées.
 */
const GROUP = "fieldset.checkbox, fieldset[role=group], [role=group]";

function groupOf(el: Element): Element | null {
  const set = el.closest(GROUP);
  if (set && set.querySelector("legend, .checkbox__description")) return set;
  // Sans `fieldset` (Lever) : plusieurs cases du MÊME nom dans le même formulaire sont une seule
  // question à choix multiple ; leur groupe est le plus petit bloc qui les contient toutes.
  const box = el as HTMLInputElement;
  if (!box.name) return null;
  const root: ParentNode = box.form ?? box.ownerDocument;
  const same = [...root.querySelectorAll<HTMLInputElement>("input[type=checkbox]")].filter((b) => b.name === box.name);
  if (same.length < 2) return null;
  let node: Element | null = box.parentElement;
  while (node && !same.every((b) => node!.contains(b))) node = node.parentElement;
  return node;
}

function boxes(el: Element): HTMLInputElement[] {
  const box = el as HTMLInputElement;
  const all = [...(groupOf(el)?.querySelectorAll<HTMLInputElement>("input[type=checkbox]") ?? [])];
  return box.name ? all.filter((b) => b.name === box.name) : all;
}

const boxLabel = (b: HTMLInputElement): string => textOf(labelFor(b)) || b.value;

export const checkboxGroup: Driver = {
  widget: "checkbox_group",
  matches: (el) => el instanceof HTMLInputElement && el.type === "checkbox" && groupOf(el) !== null,
  read: (el) => boxes(el).filter((b) => b.checked).map(boxLabel),
  options: (el) => boxes(el).map(boxLabel),
  write: async (el, value, hints): Promise<DriverRefusal | DriverChoice> => {
    const group = boxes(el);
    const labels = group.map(boxLabel);
    const wanted = (Array.isArray(value) ? value : [String(value)]).filter((v) => v !== "");
    const targets = wanted.map((w) => bestOption(labels, variants(w, wanted.length === 1 ? hints.variants : [])));
    if (targets.some((t) => t === null)) return { reason: "no_option", options: labels };
    for (const box of group) {
      if (box.checked !== targets.includes(boxLabel(box))) clickChoice(box);
    }
    return { chosen: targets as string[] };
  },
  anchor: (el) => groupOf(el) ?? el,
};
