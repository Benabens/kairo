/**
 * Entrée de TEST des marques (monde isolé du banc, jamais livrée) : pose les marques par
 * sélecteur et relit ce qui est DESSINÉ — rectangles, bandes du liseré, étiquette, bulle.
 * La racine fantôme est fermée : ni la page ni un test ne peuvent l'ouvrir. Le banc en garde
 * la référence à l'instant où le module la crée (`attachShadow` de CE monde), sans porte
 * dérobée dans `index.ts`. Même procédé pour compter les mesures, les appels interdits et ce
 * qui reste branché : des enveloppes transparentes, sans effet sur les autres modules du banc.
 */
import { pickAdapter } from "../adapters/pick";
import { anchorOf } from "../drivers";
import { createMarks, type MarkState, type Marks } from "./index";

interface Rect { x: number; y: number; width: number; height: number }
interface Band { from: number; to: number; color: string; dashed: boolean }

let shadow: ShadowRoot | null = null;
const attachShadow = Element.prototype.attachShadow;
Element.prototype.attachShadow = function (this: Element, init: ShadowRootInit): ShadowRoot {
  const root = attachShadow.call(this, init);
  if (this.localName === "kairo-marks") shadow = root;
  return root;
};

// Une mesure d'ancre = un passage de positionnement : c'est ce que comptent les tests de regroupement.
let reads = 0;
const watched = new Set<Element>();
const measure = Element.prototype.getBoundingClientRect;
Element.prototype.getBoundingClientRect = function (this: Element): DOMRect {
  if (watched.has(this)) reads += 1;
  return measure.call(this);
};

// Un relevé du texte de la page (tout le document est parcouru) : le module le fait par `createTreeWalker`.
let walks = 0;
const createTreeWalker = Document.prototype.createTreeWalker;
Document.prototype.createTreeWalker = function (this: Document, ...args: Parameters<typeof createTreeWalker>): TreeWalker {
  walks += 1;
  return createTreeWalker.apply(this, args);
};

// Interdits (spec § 9.3) : inertes dans un onglet caché, ou réveil périodique.
const banned = { requestAnimationFrame: 0, setInterval: 0 };
const g = globalThis as unknown as Record<"requestAnimationFrame" | "setInterval", (...args: unknown[]) => unknown>;
for (const name of ["requestAnimationFrame", "setInterval"] as const) {
  const real = g[name].bind(globalThis);
  g[name] = (...args: unknown[]) => { banned[name] += 1; return real(...args); };
}

// Ce que le module laisse branché : écouteurs posés moins écouteurs retirés, observateurs en service.
const live = { listeners: 0, observers: new Set<object>() };
const proto = EventTarget.prototype;
const [add, remove] = [proto.addEventListener, proto.removeEventListener];
proto.addEventListener = function (this: EventTarget, ...args: Parameters<typeof add>) { live.listeners += 1; return add.apply(this, args); };
proto.removeEventListener = function (this: EventTarget, ...args: Parameters<typeof remove>) { live.listeners -= 1; return remove.apply(this, args); };
for (const Observer of [MutationObserver, ResizeObserver] as { prototype: { observe(...a: never[]): void; disconnect(): void } }[]) {
  const { observe, disconnect } = Observer.prototype;
  Observer.prototype.observe = function (...args: never[]) { live.observers.add(this); return observe.apply(this, args); };
  Observer.prototype.disconnect = function () { live.observers.delete(this); return disconnect.apply(this); };
}

let marks: Marks | null = null;
const finders = new Map<string, () => Element | null>();
const nodes = new Map<string, Element>();
const chosen: string[] = [];

function one(selector: string): Element {
  const el = document.querySelector(selector);
  if (!el) throw new Error(`fixture : aucun élément pour ${selector}`);
  return el;
}

function instance(): Marks {
  marks ??= createMarks(document, {
    resolve: (key) => finders.get(key)?.() ?? null,
    onChosen: (key) => { chosen.push(key); },
  });
  return marks;
}

const rectOf = (el: Element): Rect => { const r = measure.call(el); return { x: r.x, y: r.y, width: r.width, height: r.height }; };
const roots = (): Element[] => (shadow ? [...shadow.children] : []);
const drawn = (el: Element | null | undefined): el is Element =>
  !!el && el.isConnected && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden";

/** Ce qui est peint autour de la boîte, du bord de l'ancre vers l'extérieur (pas de 0,5 px). */
function bandsOf(el: Element): Band[] {
  const cs = getComputedStyle(el);
  const rings = [...cs.boxShadow.matchAll(/(rgba?\([^)]*\)) 0px 0px 0px (-?[\d.]+)px/g)].map((m) => ({ color: m[1]!, spread: Number(m[2]) }));
  const outline = cs.outlineStyle === "none" ? null
    : { color: cs.outlineColor, from: parseFloat(cs.outlineOffset), to: parseFloat(cs.outlineOffset) + parseFloat(cs.outlineWidth), dashed: cs.outlineStyle !== "solid" };
  const reach = Math.max(0, ...rings.map((r) => r.spread), outline ? outline.to : 0);
  const out: Band[] = [];
  for (let d = 0; d < reach; d += 0.5) {
    const ring = rings.find((r) => r.spread > d);
    const over = outline && d >= outline.from && d < outline.to;
    const paint = over ? { color: outline.color, dashed: outline.dashed } : ring ? { color: ring.color, dashed: false } : null;
    const last = out[out.length - 1];
    if (!paint) continue;
    if (last && last.color === paint.color && last.dashed === paint.dashed && last.to === d) last.to = d + 0.5;
    else out.push({ from: d, to: d + 0.5, ...paint });
  }
  return out;
}

function describe(el: Element) {
  const tag = el.querySelector(".tag");
  const tip = el.querySelector(".tip");
  const cs = getComputedStyle(el);
  const tagStyle = tag ? getComputedStyle(tag) : null;
  const text = (tag?.textContent ?? "").trim();
  return {
    rect: rectOf(el),
    bands: bandsOf(el),
    radius: cs.borderTopLeftRadius,
    label: drawn(tag) && text !== "" && tagStyle
      ? { text, rect: rectOf(tag), fontSize: parseFloat(tagStyle.fontSize), color: tagStyle.color, background: tagStyle.backgroundColor, border: tagStyle.borderTopColor, transform: tagStyle.textTransform }
      : null,
    tick: drawn(tag) && tag.querySelector("svg")
      ? { rect: rectOf(tag), color: getComputedStyle(tag.querySelector("svg")!).stroke, background: tagStyle!.backgroundColor, border: tagStyle!.borderTopColor }
      : null,
    tip: drawn(tip)
      ? { text: (tip.textContent ?? "").trim(), rect: rectOf(tip), fontSize: parseFloat(getComputedStyle(tip).fontSize), color: getComputedStyle(tip).color, background: getComputedStyle(tip).backgroundColor, border: getComputedStyle(tip).borderTopColor }
      : null,
  };
}

function mark(key: string, find: () => Element | null, state: MarkState): boolean {
  const anchor = find();
  if (!anchor) throw new Error(`fixture : aucune ancre pour ${key}`);
  finders.set(key, find);
  watched.add(anchor);
  const before = new Set(roots());
  const ok = instance().mark(key, anchor, state);
  const added = roots().find((el) => !before.has(el));
  if (added) nodes.set(key, added);
  return ok;
}

interface Cover { key: string; text: string; tag: Rect; on: Rect }

/** Ce qu'une personne VOIT d'un rectangle : ce qu'en laissent les ancêtres qui rognent (`overflow`). null : rien. */
function seenPart(r: DOMRect, from: Element): Rect | null {
  let [left, top, right, bottom] = [r.left, r.top, r.right, r.bottom];
  for (let el: Element | null = from; el && el !== document.documentElement; el = el.parentElement) {
    const cs = getComputedStyle(el);
    if ((cs.overflowX === "visible" && cs.overflowY === "visible") || cs.display === "inline") continue;
    const c = measure.call(el);
    [left, top, right, bottom] = [Math.max(left, c.left), Math.max(top, c.top), Math.min(right, c.right), Math.min(bottom, c.bottom)];
  }
  return right - left > 2 && bottom - top > 2 ? { x: left, y: top, width: right - left, height: bottom - top } : null;
}

/**
 * Le texte que la page AFFICHE, ligne par ligne — ni masqué ni transparent (lui ou un ancêtre :
 * le bloc replié d'un formulaire), ni réduit à un point pour les lecteurs d'écran.
 */
function shownText(): { text: string; rect: Rect }[] {
  const out: { text: string; rect: Rect }[] = [];
  // Un itérateur, pas un `TreeWalker` : ceux du module sont comptés (`walks`).
  const walker = document.createNodeIterator(document.body, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = (node.nodeValue ?? "").trim();
    const parent = node.parentElement;
    if (!text || !parent || !parent.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue;
    range.selectNodeContents(node);
    for (const r of range.getClientRects()) {
      const rect = seenPart(r, parent);
      if (rect) out.push({ text, rect });
    }
  }
  return out;
}

/** Deux rectangles se recouvrent de plus d'un demi-pixel dans chaque sens. */
const overlap = (a: Rect, b: Rect): boolean =>
  Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x) > 0.5 && Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y) > 0.5;

const kit = {
  mark: (key: string, selector: string, state: MarkState) => mark(key, () => document.querySelector(selector), state),
  /**
   * Marque chaque question visible du formulaire de la page, là où l'agent la marquerait
   * (adaptateur de la page, relevé, ancre du pilote). Rend les clés marquées ; null : page non reconnue.
   */
  markForm: async (state: MarkState): Promise<string[] | null> => {
    const adapter = pickAdapter({ url: new URL(location.href), doc: document });
    if (!adapter || !(await adapter.ready())) return null;
    const keys: string[] = [];
    for (const q of adapter.survey().questions) {
      const find = (): Element | null => { const el = adapter.locate(q.key); return el && anchorOf(el); };
      if (q.visible && find() && mark(q.key, find, state)) keys.push(q.key);
    }
    return keys;
  },
  /** Combien de marques montrent leur étiquette. */
  tags: (): number => [...nodes.values()].filter((el) => drawn(el) && drawn(el.querySelector(".tag"))).length,
  /** Le texte de la page qu'une étiquette de marque RECOUVRE (aucun attendu : elle se pose à côté). */
  covered: (): Cover[] => {
    const texts = shownText();
    const out: Cover[] = [];
    for (const [key, el] of nodes) {
      const tag = el.querySelector(".tag");
      if (!drawn(el) || !drawn(tag)) continue;
      const rect = rectOf(tag);
      for (const t of texts) if (overlap(rect, t.rect)) out.push({ key, text: t.text.slice(0, 80), tag: rect, on: t.rect });
    }
    return out;
  },
  /** Marque posée là où le PILOTE du contrôle dit de la poser (`anchorOf`), comme le fait l'agent de page. */
  markControl: (key: string, selector: string, state: MarkState) => mark(key, () => { const el = document.querySelector(selector); return el && anchorOf(el); }, state),
  has: (key: string) => instance().has(key),
  unmark: (key: string) => instance().unmark(key),
  clear: () => instance().clear(),
  destroy: () => { instance().destroy(); marks = null; },
  /** La marque telle qu'elle est dessinée ; null : rien n'est dessiné pour ce champ. */
  box: (key: string) => { const el = nodes.get(key); return drawn(el) ? describe(el) : null; },
  count: () => [...nodes.values()].filter((el) => drawn(el)).length,
  anchor: (selector: string) => rectOf(one(selector)),
  host: () => {
    const host = shadow?.host ?? null;
    return host && { tag: host.localName, parent: host.parentElement?.localName ?? null, connected: host.isConnected, ariaHidden: host.getAttribute("aria-hidden"), tabIndex: (host as HTMLElement).tabIndex, rect: rectOf(host) };
  },
  /** Tout élément du calque qui capterait un clic, bougerait tout seul ou prendrait le focus. */
  offenders: () => {
    const all = shadow ? [shadow.host, ...shadow.querySelectorAll("*")] : [];
    return all.flatMap((el) => {
      const cs = getComputedStyle(el);
      const why = [
        cs.pointerEvents !== "none" ? "pointer-events" : "",
        cs.transitionDuration.split(",").some((d) => parseFloat(d) > 0) ? "transition" : "",
        cs.animationName !== "none" ? "animation" : "",
        (el as HTMLElement).tabIndex >= 0 ? "tabindex" : "",
      ].filter(Boolean);
      return why.length ? [`${el.localName}.${el.getAttribute("class") ?? ""} : ${why.join(", ")}`] : [];
    });
  },
  /** Dessine un témoin dans le calque, très loin hors de la page : elle ne doit pas s'en trouver agrandie. */
  strayBox: () => {
    const probe = document.createElement("div");
    probe.style.cssText = "position: absolute; left: 30000px; top: 30000px; width: 50px; height: 50px";
    shadow?.append(probe);
  },
  chosen: () => [...chosen],
  reads: () => reads,
  /** Relevés du texte de la page faits par le module depuis le chargement. */
  walks: () => walks,
  live: () => ({ listeners: live.listeners, observers: live.observers.size }),
  banned: () => ({ ...banned }),
};

const root = globalThis as unknown as { __kairo?: Record<string, unknown> };
root.__kairo = Object.assign(root.__kairo ?? {}, { marks: kit });
