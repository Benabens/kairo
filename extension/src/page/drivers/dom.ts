/** Outils DOM communs aux pilotes : visibilité, événements synthétiques, attente. */

export const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** Attend qu'une condition devienne vraie (sans requestAnimationFrame : inerte dans un onglet caché). */
export async function until<T>(probe: () => T | null | undefined | false, timeoutMs: number, stepMs = 50): Promise<T | null> {
  const end = Date.now() + timeoutMs;
  for (;;) {
    const hit = probe();
    if (hit) return hit;
    if (Date.now() >= end) return null;
    await sleep(stepMs);
  }
}

/**
 * Attend que `root` ne bouge plus (ni nœud, ni attribut, ni texte) pendant `calmMs` ; au plus
 * `timeoutMs`. Pour une page qui habille son formulaire après coup (jQuery, Chosen).
 */
export function quiet(root: Node, calmMs: number, timeoutMs: number): Promise<void> {
  return new Promise((resolve) => {
    let calm = setTimeout(done, calmMs);
    const limit = setTimeout(done, timeoutMs);
    const observer = new MutationObserver(() => {
      clearTimeout(calm);
      calm = setTimeout(done, calmMs);
    });
    function done(): void {
      clearTimeout(calm);
      clearTimeout(limit);
      observer.disconnect();
      resolve();
    }
    observer.observe(root, { childList: true, subtree: true, attributes: true, characterData: true });
  });
}

export function textOf(n: Element | null | undefined): string {
  if (!n) return "";
  const raw = n instanceof HTMLElement ? n.innerText ?? n.textContent ?? "" : n.textContent ?? "";
  return raw.replace(/\s+/g, " ").trim();
}

/**
 * Un ancêtre transparent, ou replié sur une boîte nulle qui rogne son contenu (bloc « révélé
 * si… » : `max-height: 0; overflow: hidden`), ne montre rien de ce qu'il contient — même si
 * chaque enfant garde sa propre boîte (constaté sur le formulaire de Jane Street).
 */
function hiddenByAncestor(el: Element): boolean {
  for (let a = el.parentElement; a; a = a.parentElement) {
    const style = getComputedStyle(a);
    if (Number(style.opacity) === 0) return true;
    if (style.overflowX === "visible" && style.overflowY === "visible") continue;
    const r = a.getBoundingClientRect();
    if ((r.width < 1 || r.height < 1) && a.getClientRects().length > 0) return true;
  }
  return false;
}

/**
 * Visible ET dans la page : un contrôle sans boîte, masqué, transparent, dans un bloc replié
 * ou rangé hors du document (piège à robots à -9999 px) n'est jamais écrit ni marqué.
 */
export function isVisible(el: Element | null | undefined): boolean {
  if (!el || !el.isConnected) return false;
  const rects = el.getClientRects();
  if (rects.length === 0) return false;
  const style = getComputedStyle(el);
  if (style.visibility === "hidden" || style.visibility === "collapse") return false;
  if (Number(style.opacity) === 0) return false;
  const r = el.getBoundingClientRect();
  if (r.width < 1 || r.height < 1) return false;
  if (hiddenByAncestor(el)) return false;
  const doc = el.ownerDocument.documentElement;
  const left = r.left + window.scrollX, top = r.top + window.scrollY;
  const width = Math.max(doc.scrollWidth, doc.clientWidth), height = Math.max(doc.scrollHeight, doc.clientHeight);
  return left + r.width > 0 && top + r.height > 0 && left < width && top < height;
}

/** Affecte `value` par le setter NATIF du prototype : React ne voit le changement qu'ainsi. */
export function setNativeValue(el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string): void {
  const proto =
    el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype
    : el instanceof HTMLSelectElement ? HTMLSelectElement.prototype
    : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
  if (setter) setter.call(el, value);
  else el.value = value;
}

export function fire(el: Element, type: string, init: EventInit = {}): void {
  el.dispatchEvent(new Event(type, { bubbles: true, cancelable: true, ...init }));
}

export function fireInput(el: Element, data: string | null = null): void {
  el.dispatchEvent(new InputEvent("input", { bubbles: true, cancelable: false, inputType: "insertText", data }));
}

export function fireMouse(el: Element, type: "mousedown" | "mouseup" | "click"): void {
  el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, composed: true, button: 0, view: window }));
}

export function fireKey(el: Element, key: string, type: "keydown" | "keyup" = "keydown"): void {
  const codes: Record<string, number> = { ArrowDown: 40, ArrowUp: 38, Escape: 27, Enter: 13, Tab: 9 };
  el.dispatchEvent(
    new KeyboardEvent(type, { bubbles: true, cancelable: true, composed: true, key, code: key, keyCode: codes[key] ?? 0, which: codes[key] ?? 0 }),
  );
}

/** `focus` / `blur` synthétiques : un document sans le focus (onglet caché, panneau actif) n'en émet pas de vrais. */
export function fireFocus(el: Element, type: "focus" | "blur"): void {
  el.dispatchEvent(new FocusEvent(type, { bubbles: false, composed: true }));
  el.dispatchEvent(new FocusEvent(type === "focus" ? "focusin" : "focusout", { bubbles: true, composed: true }));
}

export function labelFor(el: Element): HTMLLabelElement | null {
  const id = (el as HTMLElement).id;
  if (id) {
    const l = el.ownerDocument.querySelector<HTMLLabelElement>(`label[for="${CSS.escape(id)}"]`);
    if (l) return l;
  }
  return el.closest("label");
}
