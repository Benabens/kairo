/**
 * Téléphone à indicatif séparé (formulaire React de Greenhouse : liste « Country » +
 * champ numéro). Le pays de l'indicatif est choisi dans la liste, le numéro NATIONAL écrit
 * dans le champ — sinon la page montre « +1 | +33 7… ». Un indicatif partagé par plusieurs
 * pays (+1, +44) n'est jamais deviné. Relecture : indicatif + numéro, chiffre à chiffre.
 */
import { DIAL_RX, nationalNumber, sameShown } from "../text";
import { fire, fireFocus, fireInput, setNativeValue } from "./dom";
import { clickOption, closeList, isReactSelect, openList, shownValue } from "./react_select";
import type { Driver, DriverRefusal } from "./types";

const GROUP = ".phone-input";

function countryInput(el: Element): HTMLInputElement | null {
  const c = el.closest(GROUP)?.querySelector(".phone-input__country input[role=combobox]");
  return c && isReactSelect(c) ? c : null;
}

/** Le sélecteur d'indicatif d'un téléphone : rempli avec le numéro, jamais une question à part. */
export function isPhoneCountry(el: Element): boolean {
  return isReactSelect(el) && el.closest(".phone-input__country") !== null;
}

function writeNumber(el: HTMLInputElement, value: string): void {
  fireFocus(el, "focus");
  setNativeValue(el, value);
  fireInput(el, value);
  fire(el, "change");
  fireFocus(el, "blur");
}

export const phoneIntl: Driver = {
  widget: "phone_intl",
  matches: (el) => el instanceof HTMLInputElement && el.type === "tel" && countryInput(el) !== null,
  read: (el) => {
    const country = countryInput(el);
    const dial = country ? DIAL_RX.exec(String(shownValue(country)))?.[1] : undefined;
    const number = (el as HTMLInputElement).value.trim();
    return [dial ? `+${dial}` : "", number].filter(Boolean).join(" ");
  },
  options: () => null,
  write: async (el, value): Promise<DriverRefusal | void> => {
    const input = el as HTMLInputElement;
    const number = String(value).trim();
    const country = countryInput(input);
    if (!number.startsWith("+") || !country) return writeNumber(input, number);
    const options = await openList(country);
    const dialOf = new Map<string, string>();
    for (const o of options) {
      const m = DIAL_RX.exec(o);
      if (m) dialOf.set(o, m[1]);
    }
    const digits = number.replace(/\D/g, "");
    const dial = [...new Set(dialOf.values())].filter((d) => digits.startsWith(d)).sort((a, b) => b.length - a.length)[0] ?? "";
    const countries = [...dialOf].filter(([, d]) => d === dial).map(([o]) => o);
    if (countries.length !== 1) {
      closeList(country);
      return { reason: countries.length ? "ambiguous" : "no_option" };
    }
    await clickOption(country, countries[0]);
    closeList(country);
    writeNumber(input, nationalNumber(number, dial));
  },
  anchor: (el) => el.closest(GROUP) ?? el,
  same: (shown, wanted) => sameShown(shown, wanted, { phone: true }),
};
