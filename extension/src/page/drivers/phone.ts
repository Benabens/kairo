/**
 * Téléphone à indicatif séparé : une liste de pays + un champ numéro, UNE seule question.
 * Deux variantes vues : le formulaire React de Greenhouse (liste react-select « Country »,
 * « France +33 ») et le gabarit personnalisé de Jane Street (liste « maison », « France (+33) »,
 * que la page règle d'office sur le pays du navigateur). Le pays de l'indicatif est choisi
 * dans la liste, le numéro NATIONAL écrit dans le champ — sinon la page montre « +1 | +33 7… ».
 * Un indicatif partagé par plusieurs pays (+1, +44) n'est jamais deviné. Relecture :
 * indicatif + numéro, chiffre à chiffre.
 */
import { DIAL_RX, nationalNumber, sameShown } from "../text";
import { fire, fireFocus, fireInput, setNativeValue } from "./dom";
import { customOptions, isDropdownCustom, pickCustomOption } from "./dropdown_custom";
import { clickOption, closeList, isReactSelect, openList, shownValue } from "./react_select";
import type { Driver, DriverRefusal } from "./types";

const REACT_GROUP = ".phone-input";

/** La liste des pays d'un téléphone, quelle que soit sa variante. */
interface Country {
  /** Les deux parties du téléphone : l'ancre de sa marque. */
  group: Element;
  /** Le pays affiché (« France +33 », « France (+33) ») ; vide : aucun. */
  shown(): string;
  /** Toutes les options (la liste react-select doit s'ouvrir pour les montrer). */
  options(): Promise<string[]>;
  pick(option: string): Promise<void>;
  close(): void;
}

function reactCountry(tel: Element): Country | null {
  const group = tel.closest(REACT_GROUP);
  const input = group?.querySelector(".phone-input__country input[role=combobox]");
  if (!group || !input || !isReactSelect(input)) return null;
  return {
    group,
    shown: () => String(shownValue(input)),
    options: () => openList(input),
    pick: async (option) => void (await clickOption(input, option)),
    close: () => closeList(input),
  };
}

/** Le champ caché d'une liste « maison » rangée à côté du numéro, dans la même boîte. */
function customCountryInput(tel: Element): HTMLInputElement | null {
  const hidden = tel.parentElement?.querySelector(".standard-dropdown input.dropdown-selection");
  return hidden && isDropdownCustom(hidden) ? hidden : null;
}

function customCountry(tel: Element): Country | null {
  const hidden = customCountryInput(tel);
  if (!hidden) return null;
  return {
    group: tel.parentElement!,
    shown: () => hidden.value.trim(),
    options: async () => customOptions(hidden),
    pick: async (option) => void (await pickCustomOption(hidden, option)),
    close: () => undefined,
  };
}

const countryOf = (tel: Element): Country | null => reactCountry(tel) ?? customCountry(tel);

/** Le sélecteur d'indicatif d'un téléphone : rempli avec le numéro, jamais une question à part. */
export function isPhoneCountry(el: Element): boolean {
  if (isReactSelect(el)) return el.closest(".phone-input__country") !== null;
  if (!isDropdownCustom(el)) return false;
  const tel = el.closest(".standard-dropdown")?.parentElement?.querySelector(":scope > input[type=tel]");
  return !!tel && customCountryInput(tel) === el;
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
  matches: (el) => el instanceof HTMLInputElement && el.type === "tel" && countryOf(el) !== null,
  read: (el) => {
    const number = (el as HTMLInputElement).value.trim();
    // Un indicatif sans numéro n'est pas un téléphone : la page de Jane Street en choisit un d'office.
    if (!number && customCountry(el)) return "";
    const dial = DIAL_RX.exec(countryOf(el)?.shown() ?? "")?.[1];
    return [dial ? `+${dial}` : "", number].filter(Boolean).join(" ");
  },
  options: () => null,
  write: async (el, value): Promise<DriverRefusal | void> => {
    const input = el as HTMLInputElement;
    const number = String(value).trim();
    const country = countryOf(input);
    if (!number.startsWith("+") || !country) return writeNumber(input, number);
    const options = await country.options();
    const dialOf = new Map<string, string>();
    for (const o of options) {
      const m = DIAL_RX.exec(o);
      if (m) dialOf.set(o, m[1]);
    }
    const digits = number.replace(/\D/g, "");
    const dial = [...new Set(dialOf.values())].filter((d) => digits.startsWith(d)).sort((a, b) => b.length - a.length)[0] ?? "";
    const countries = [...dialOf].filter(([, d]) => d === dial).map(([o]) => o);
    if (countries.length !== 1) {
      country.close();
      return { reason: countries.length ? "ambiguous" : "no_option" };
    }
    await country.pick(countries[0]);
    country.close();
    writeNumber(input, nationalNumber(number, dial));
  },
  anchor: (el) => countryOf(el)?.group ?? el,
  same: (shown, wanted) => sameShown(shown, wanted, { phone: true }),
};
