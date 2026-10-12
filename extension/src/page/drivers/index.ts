/**
 * Pilotes — interface du module : `driverFor`, `readControl`, `writeControl`, `anchorOf`.
 *
 * `writeControl` porte les règles valables pour TOUS les pilotes (spec § 5.1) :
 *  - jamais d'écriture dans un mot de passe, un champ de paiement, un captcha, un bouton ;
 *  - jamais d'écriture dans un contrôle invisible ou hors de la page ;
 *  - la page fait foi : chaque écriture est relue ; UN nouvel essai, puis `verify_failed` ;
 *  - idempotent : si la page montre déjà la valeur, rien n'est touché ;
 *  - le focus de la page est rendu à l'élément qui l'avait : un clic synthétique sur une
 *    option ou un libellé le déplace (constaté), et Ben tape peut-être ailleurs.
 */
import type { FieldValue } from "@kairo/lib/copilot";
import { bestOption, sameShown, variants } from "../text";
import { chosen } from "./chosen";
import { isVisible, sleep } from "./dom";
import { dropdownCustom } from "./dropdown_custom";
import { file } from "./file";
import { leverLocation } from "./lever_location";
import { checkbox, checkboxGroup, nativeSelect, radioGroup, text, textarea } from "./native";
import { phoneIntl } from "./phone";
import { reactSelect } from "./react_select";
import { togglePair } from "./toggle_pair";
import type { Driver, WriteHints, WriteOutcome } from "./types";

export type { Driver, WriteHints, WriteOutcome } from "./types";

/** Ordre = priorité : un contrôle composite est reconnu avant le natif qu'il habille. */
// `togglePair` avant `checkbox` : sa case cachée n'est pas une case à cocher.
const DRIVERS: Driver[] = [file, phoneIntl, reactSelect, dropdownCustom, chosen, leverLocation, nativeSelect, radioGroup, checkboxGroup, togglePair, checkbox, textarea, text];

export function driverFor(el: Element): Driver | null {
  return DRIVERS.find((d) => d.matches(el)) ?? null;
}

/** Les widgets de captcha connus — pas tout ce qui porte le mot dans une classe. */
const CAPTCHA = ".g-recaptcha, .h-captcha, .grecaptcha-badge, .cf-turnstile, [data-sitekey]";

/** Contrôle que le copilote n'écrit JAMAIS, quel que soit le pilote. */
export function isForbidden(el: Element): boolean {
  if (el instanceof HTMLButtonElement) return true;
  if (el instanceof HTMLInputElement) {
    const type = (el.getAttribute("type") ?? "").toLowerCase();
    if (["password", "submit", "button", "image", "reset"].includes(type)) return true;
    const auto = (el.getAttribute("autocomplete") ?? "").toLowerCase();
    if (auto.startsWith("cc-") || auto.includes("password")) return true;
  }
  if (/captcha/i.test(`${(el as HTMLInputElement).name ?? ""} ${el.id}`)) return true;
  // Dans un widget de captcha — pas dans un formulaire entier marqué « protégé par captcha » :
  // une classe posée sur le <form> ou la page n'interdit pas leurs champs.
  const box = el.closest(CAPTCHA);
  return box !== null && !box.matches("form, body, html, main") && box.querySelector("form") === null;
}

export function anchorOf(el: Element): Element | null {
  const d = driverFor(el);
  return d ? d.anchor(el) : null;
}

/** Valeur affichée ; null : contrôle inconnu. */
export function readControl(el: Element): FieldValue | null {
  const d = driverFor(el);
  return d ? d.read(el) : null;
}

export async function writeControl(el: Element, value: FieldValue, hints: WriteHints = {}): Promise<WriteOutcome> {
  if (isForbidden(el)) return { status: "skipped", reason: "forbidden" };
  const d = driverFor(el);
  if (!d) return { status: "skipped", reason: "no_driver" };
  if (!isVisible(d.anchor(el))) return { status: "skipped", reason: "hidden" };
  const shows = (shown: FieldValue, target: FieldValue): boolean => (d.same ? d.same(shown, target) : sameShown(shown, target));
  // Déjà la bonne valeur — ou, pour une liste, l'option qui la représente (alias) : rien à faire.
  const already = (shown: FieldValue): boolean =>
    shows(shown, value) ||
    (typeof shown === "string" && shown !== "" && typeof value === "string" && bestOption([shown], variants(value, hints.variants)) !== null);
  const focused = el.ownerDocument.activeElement;
  try {
    if (already(d.read(el))) return { status: "ok", shown: d.read(el), changed: false };
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const res = await d.write(el, value, hints);
      if (res && "reason" in res) return { status: "failed", reason: res.reason, ...(res.options ? { options: res.options } : {}) };
      const target = res && "chosen" in res ? res.chosen : value;
      await sleep(30);
      if (shows(d.read(el), target)) return { status: "ok", shown: d.read(el), changed: true };
    }
    return { status: "failed", reason: "verify_failed" };
  } catch {
    // Jamais le message de l'exception : un navigateur peut y citer la valeur saisie.
    return { status: "failed", reason: "error" };
  } finally {
    restoreFocus(el.ownerDocument, focused);
  }
}

function restoreFocus(doc: Document, before: Element | null): void {
  const now = doc.activeElement;
  if (now === before) return;
  if (before instanceof HTMLElement && before.isConnected && before !== doc.body) before.focus({ preventScroll: true });
  else if (now instanceof HTMLElement) now.blur();
}
