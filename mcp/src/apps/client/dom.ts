/**
 * Construction du DOM par `createElement` + `textContent` : aucune donnée n'est jamais insérée
 * comme HTML (titres, raisons, descriptions viennent d'annonces tierces).
 */

type Child = Node | string | number | null | undefined | false;
type Props = Record<string, string | number | boolean | null | undefined | EventListener>;

export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Props | null = null,
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (props) {
    for (const [key, value] of Object.entries(props)) {
      if (value === null || value === undefined || value === false) continue;
      if (typeof value === "function") el.addEventListener(key.replace(/^on/, "").toLowerCase(), value);
      else if (value === true) el.setAttribute(key, "");
      else el.setAttribute(key, String(value));
    }
  }
  append(el, children);
  return el;
}

export function append(el: Element, children: Child[]): void {
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    el.append(typeof c === "string" || typeof c === "number" ? document.createTextNode(String(c)) : c);
  }
}

/** Remplace le contenu d'un élément. */
export function replace(el: Element, ...children: Child[]): void {
  el.replaceChildren();
  append(el, children);
}

/** Séparateur « · » décoratif (exempté de contraste, caché aux lecteurs d'écran). */
export function sep(): HTMLSpanElement {
  return h("span", { class: "sep", "aria-hidden": "true" }, "·");
}

/** Joint des morceaux de méta par « · », sans les vides. */
export function metaLine(cls: string, parts: Child[]): HTMLElement {
  const el = h("p", { class: cls });
  let first = true;
  for (const p of parts) {
    if (p === null || p === undefined || p === false || p === "") continue;
    if (!first) el.append(sep());
    append(el, [p]);
    first = false;
  }
  return el;
}

const SVG_NS = "http://www.w3.org/2000/svg";

/** Icône monoligne 16 px (tracés Lucide, `currentColor`) — jamais d'emoji ni de flèche en texte. */
export function icon(name: "external" | "chevron" | "expand" | "warning", label?: string): SVGSVGElement {
  const paths: Record<string, string[]> = {
    external: ["M15 3h6v6", "M10 14 21 3", "M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"],
    chevron: ["m9 18 6-6-6-6"],
    expand: ["M15 3h6v6", "M9 21H3v-6", "m21 3-7 7", "m3 21 7-7"],
    warning: ["m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3", "M12 9v4", "M12 17h.01"],
  };
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("class", `icon icon-${name}`);
  if (label) {
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", label);
  } else svg.setAttribute("aria-hidden", "true");
  for (const d of paths[name] ?? []) {
    const p = document.createElementNS(SVG_NS, "path");
    p.setAttribute("d", d);
    svg.append(p);
  }
  return svg;
}
