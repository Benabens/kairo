/**
 * Marques — le repère dessiné par-dessus chaque champ que le copilote a rempli (spec § 9.3).
 *
 * Un CALQUE, pas une retouche : un seul hôte sous `<html>`, hors du formulaire, racine
 * fantôme fermée. Rien n'est ajouté aux éléments de la page — un formulaire React qui se
 * redessine n'efface pas la marque, et le copilote ne modifie pas ce que le site enverra.
 * Le calque ne reçoit aucun clic, n'entre pas dans l'ordre de tabulation et ne passe jamais
 * par-dessus un bouton : le bouton final appartient à la page et à Ben (règle n° 1).
 *
 * Il suit la page par des observateurs et des événements, jamais par
 * `requestAnimationFrame` (inerte dans un onglet caché) ni par une minuterie. `mark` et `has`
 * mesurent à l'instant, sans attendre une image : `has` est ce que l'appelant vérifie avant
 * d'écrire un champ incertain (« jamais d'incertain sans marque », § 9.3).
 *
 * L'étiquette d'une marque (« À VÉRIFIER », « À TOI », la coche) ne recouvre jamais ce que la
 * page montre — une question, un texte d'aide, un autre champ (test réel du 13/10, point 24) :
 * le calque relève le texte et les contrôles autour des champs marqués, et la géométrie
 * (`place.ts`) choisit une place libre, ou aucune.
 *
 * Un calque par document : un formulaire dans un cadre a le sien, créé par le script de ce cadre.
 */

import { isForbidden } from "../drivers";
import { isVisible } from "../drivers/dom";
import { frameOf, meets, tagBox, tagReach, type Box, type Frame } from "./place";
import { LABELS, SHEET, TIP } from "./sheet";

export type MarkState = "sure" | "check" | "reviewed" | "failed";

export interface MarksOptions {
  /** Retrouve l'ancre d'un champ quand la sienne a quitté le document (re-rendu React). */
  resolve?: (key: string) => Element | null;
  /** Ben a choisi ce champ dans la page (vrai clic, ou entrée au clavier). */
  onChosen?: (key: string) => void;
}

export interface Marks {
  /** Pose ou met à jour la marque du champ sur son ancre. false : elle n'a PAS pu être posée. */
  mark(key: string, anchor: Element, state: MarkState): boolean;
  /** La marque de ce champ est-elle EN PLACE à cet instant (calque dans le document, boîte sur une ancre visible) ? */
  has(key: string): boolean;
  unmark(key: string): void;
  clear(): void;
  /** Retire le calque et tous les écouteurs. */
  destroy(): void;
}

interface Mark {
  anchor: Element;
  state: MarkState;
  /** La boîte, exactement sur l'ancre : le liseré est peint autour, l'étiquette accrochée dessus. */
  el: HTMLElement;
  tag: HTMLElement;
  tip: HTMLElement;
  placed: boolean;
  /** Ce qui est dessiné : rien n'est réécrit tant que la mesure ne change pas. */
  drawn: string;
}

/** Boutons de la page : jamais marqués, jamais recouverts. */
const BUTTONS = "button, input[type=submit], input[type=image]";
/** Ce qu'une ancre ne doit pas non plus CONTENIR : un bouton qui envoie, un captcha. */
const NEVER_INSIDE = 'button[type=submit], input[type=submit], input[type=image], .g-recaptcha, .h-captcha, [data-sitekey], iframe[src*="captcha" i], iframe[title*="captcha" i]';
/** Une liste déroulée sous son champ : la bulle s'efface, elle masquerait les options. */
const EXPANDED = '[aria-expanded="true"]';
/** Ce que la page montre sans que ce soit du texte, et qu'une étiquette ne recouvre pas non plus. */
const SOLID = "input:not([type=hidden]), select, textarea, img, svg, canvas, video, iframe";
/** Sous-arbres sans texte à relever : du code, les options d'une liste native, la valeur d'une zone de texte, un dessin (relevé en bloc). */
const NO_TEXT = new Set(["script", "style", "noscript", "template", "select", "textarea", "svg"]);
const SVG = "http://www.w3.org/2000/svg";

/** Jamais de marque sur le bouton final ni sur un captcha (spec § 9.3) — ni autour d'eux. */
const markable = (anchor: Element): boolean => !isForbidden(anchor) && anchor.querySelector(NEVER_INSIDE) === null;

const px = (n: number): string => `${Math.round(n * 100) / 100}px`;

/**
 * L'hôte : un point à l'origine du document, qui défile avec lui — le défilement de la fenêtre
 * ne coûte aucun calcul et ne décale jamais les marques. `contain: layout` fait de lui le
 * repère de ses boîtes, tient sa mise en page à l'écart de celle de la page, et garantit que
 * rien de ce qu'il dessine n'agrandit la zone de défilement. Tout est posé par le CSSOM, en
 * `!important` : ni la politique de sécurité (CSP) ni les feuilles de la page n'y touchent.
 */
const HOST_STYLE: [string, string][] = [
  ["all", "initial"], ["position", "absolute"], ["top", "0"], ["left", "0"], ["width", "0"], ["height", "0"],
  ["display", "block"], ["contain", "layout style"], ["pointer-events", "none"], ["z-index", "2147483647"],
];

export function createMarks(doc: Document, options: MarksOptions = {}): Marks {
  const marks = new Map<string, Mark>();
  const byAnchor = new Map<Element, string>();
  const host = doc.createElement("kairo-marks");
  // Pour un lecteur d'écran et au clavier, c'est le panneau qui porte les états : le calque n'existe pas.
  host.setAttribute("aria-hidden", "true");
  host.setAttribute("inert", "");
  const root = host.attachShadow({ mode: "closed" });
  const sheet = new (doc.defaultView ?? window).CSSStyleSheet();
  sheet.replaceSync(SHEET);
  root.adoptedStyleSheets = [sheet];

  // Le calque est-il là où il doit être, tel que posé ? La page peut le retirer, le déplacer, le masquer (spec § 12.3).
  let sealed = "";
  const intact = (): boolean => host.parentNode === doc.documentElement && host.getAttribute("style") === sealed;

  function attach(): void {
    for (const [name, value] of HOST_STYLE) host.style.setProperty(name, value, "important");
    sealed = host.getAttribute("style") ?? "";
    if (host.parentNode !== doc.documentElement) doc.documentElement.append(host);
    changes.takeRecords();
  }

  /**
   * La page a touché au calque : il se remet en place — trois fois de suite au plus. Une page
   * qui le retire à chaque fois ferait se répondre deux observateurs sans fin (onglet gelé) :
   * le calque renonce, `has` dit faux, et les champs incertains ne sont pas écrits.
   */
  let healedAt = -Infinity;
  let strikes = 0;
  function heal(): void {
    if (intact() || marks.size === 0) return;
    const now = performance.now();
    strikes = now - healedAt < 1000 ? strikes + 1 : 0;
    if (strikes >= 3) return;
    healedAt = now;
    attach();
  }

  function create(anchor: Element): Mark {
    const [el, tag, tip] = [doc.createElement("div"), doc.createElement("div"), doc.createElement("div")];
    el.className = "m";
    tag.className = "tag";
    tip.className = "tip";
    tip.textContent = TIP;
    el.append(tag, tip);
    root.append(el);
    return { anchor, state: "sure", el, tag, tip, placed: false, drawn: "" };
  }

  function show(m: Mark, state: MarkState): void {
    if (m.el.dataset.state === state) return;
    m.state = state;
    m.el.dataset.state = state;
    m.tag.textContent = state === "check" || state === "failed" ? LABELS[state] : "";
    if (state === "reviewed") m.tag.append(tick());
  }

  function tick(): SVGElement {
    const svg = doc.createElementNS(SVG, "svg");
    const path = doc.createElementNS(SVG, "path");
    svg.setAttribute("viewBox", "0 0 12 12");
    path.setAttribute("d", "M2.5 6.4 5 8.8 9.5 3.4");
    svg.append(path);
    return svg;
  }

  // Un passage par rafale de causes : mutations, défilements et redimensionnements d'une même tâche n'en font qu'un.
  let pending = false;
  function schedule(): void {
    if (pending || marks.size === 0) return;
    pending = true;
    queueMicrotask(() => {
      if (pending) place();
    });
  }

  /**
   * Ce que la page montre autour des champs à étiquette (`sights`). Tout son texte est mesuré
   * pour le savoir : c'est relu quand sa mise en page a pu changer, pas à chaque passage — le
   * défilement de la fenêtre, le survol et le focus ne déplacent rien dans le document.
   */
  let shown: Box[] | null = null;
  function stale(): void {
    shown = null;
    schedule();
  }

  function place(): void {
    pending = false;
    if (!intact()) {
      for (const m of marks.values()) m.placed = false;
      return;
    }
    // Lire d'abord (une seule mise en page), écrire ensuite.
    const frames = read();
    let i = 0;
    for (const m of marks.values()) draw(m, frames[i++] ?? null);
  }

  /** Ce qu'un passage lit de la page, une fois pour toutes les marques : la mesure de chacune, dans leur ordre. */
  function read(): (Frame | null)[] {
    const html = doc.documentElement;
    const origin = host.getBoundingClientRect();
    const inDoc = (r: DOMRect): Box => ({ left: r.left - origin.left, top: r.top - origin.top, right: r.right - origin.left, bottom: r.bottom - origin.top });
    // Un bouton et 1 px autour, en pixels entiers : pas même le bord lissé d'une marque ne déborde sur lui.
    const around = (r: DOMRect): Box => inDoc(new DOMRect(Math.floor(r.left) - 1, Math.floor(r.top) - 1, Math.ceil(r.right) - Math.floor(r.left) + 2, Math.ceil(r.bottom) - Math.floor(r.top) + 2));
    const scene = {
      width: Math.max(html.scrollWidth, html.clientWidth),
      height: Math.max(html.scrollHeight, html.clientHeight),
      buttons: [...doc.querySelectorAll(BUTTONS)].map((b) => b.getBoundingClientRect()).filter((r) => r.width > 0 && r.height > 0).map(around),
    };
    /**
     * Ce qu'un élément et ses ancêtres laissent voir de ce qu'il contient (null : tout) — un
     * conteneur à défilement, un bloc rogné. Retenu par élément, le temps du passage.
     */
    const seen = new Map<Element, Box | null>();
    const inside = (el: Element): Box | null => {
      const known = seen.get(el);
      if (known !== undefined) return known;
      const [outer, style] = [visible(el), getComputedStyle(el)];
      let box = outer;
      // `overflow` ne rogne rien sur un élément en ligne (et sa boîte intérieure y vaut zéro).
      if ((style.overflowX !== "visible" || style.overflowY !== "visible") && style.display !== "inline") {
        const r = el.getBoundingClientRect();
        const own = inDoc(new DOMRect(r.left + el.clientLeft, r.top + el.clientTop, el.clientWidth, el.clientHeight));
        box = outer ? { left: Math.max(own.left, outer.left), top: Math.max(own.top, outer.top), right: Math.min(own.right, outer.right), bottom: Math.min(own.bottom, outer.bottom) } : own;
      }
      seen.set(el, box);
      return box;
    };
    /**
     * Ce que ses conteneurs laissent voir d'un élément (null : tout). Le calque est hors de ces
     * conteneurs : sans cette découpe, la marque d'un champ sorti de leur vue flotterait sur le
     * reste de la page.
     */
    const visible = (el: Element): Box | null => {
      const position = getComputedStyle(el).position;
      const up = position === "fixed" ? null : position === "absolute" ? (el as HTMLElement).offsetParent : el.parentElement;
      return !up || up === doc.body || up === html ? null : inside(up);
    };
    // La bulle de « À VÉRIFIER » se montre sur le champ survolé et sur celui qui a le focus — lus, pas retenus.
    const over = doc.querySelectorAll(":hover");
    const pointed = [keyAt(over[over.length - 1] ?? null), keyAt(doc.activeElement)];

    // Chaque ancre, mesurée une fois.
    const fields = [...marks].map(([key, m]) => {
      if (!m.anchor.isConnected) follow(key, m, options.resolve?.(key) ?? null);
      const a = m.anchor;
      if (!isVisible(a)) return null;
      const open = m.state === "check" && pointed.includes(key) && !a.matches(EXPANDED) && a.querySelector(EXPANDED) === null;
      return { box: inDoc(a.getBoundingClientRect()), radius: getComputedStyle(a).borderRadius, open, visible: visible(a), tagged: m.state !== "sure" };
    });
    // Ce qu'une étiquette ne recouvre pas : ce que la page montre, les champs marqués, les étiquettes déjà posées.
    shown ??= sights(fields.flatMap((f) => (f?.tagged ? [tagReach(f.box)] : [])), inDoc, inside, visible);
    const taken = [...shown, ...fields.flatMap((f) => (f ? [f.box] : []))];
    return fields.map((f) => {
      if (!f) return null;
      const frame = frameOf(f.box, f.radius, f.open, { ...scene, shown: taken }, f.visible, f.tagged);
      if (frame.tag) taken.push(tagBox(f.box, frame.tag));
      return frame;
    });
  }

  /**
   * Ce que la page montre dans les `zones` (là où une étiquette peut se poser) : chaque ligne de
   * texte, chaque contrôle, image ou dessin — tel qu'on le voit, rogné comme son conteneur le
   * rogne (un texte réservé aux lecteurs d'écran, réduit à un point, ne gêne personne). Les
   * ancres des marques n'y sont pas : elles sont mesurées à chaque passage.
   */
  function sights(zones: Box[], inDoc: (r: DOMRect) => Box, inside: (el: Element) => Box | null, visible: (el: Element) => Box | null): Box[] {
    if (zones.length === 0) return [];
    const out: Box[] = [];
    /**
     * Garde ce qui se voit d'un rectangle dans une zone. Le reste — est-il affiché (ni masqué, ni
     * transparent, lui ou un ancêtre : un bloc replié), qu'en laisse voir son conteneur — n'est
     * demandé que pour ceux-là.
     */
    const keep = (r: DOMRect, el: Element, cut: () => Box | null): void => {
      if (r.width <= 2 || r.height <= 2) return;
      let b = inDoc(r);
      if (!zones.some((z) => meets(b, z)) || !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return;
      const c = cut();
      if (c) b = { left: Math.max(b.left, c.left), top: Math.max(b.top, c.top), right: Math.min(b.right, c.right), bottom: Math.min(b.bottom, c.bottom) };
      if (b.right - b.left > 2 && b.bottom - b.top > 2) out.push(b);
    };
    const range = doc.createRange();
    const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, (n) =>
      n.nodeType === Node.TEXT_NODE ? NodeFilter.FILTER_ACCEPT : NO_TEXT.has((n as Element).localName) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const parent = n.parentElement;
      if (!parent || !/\S/.test(n.nodeValue ?? "")) continue;
      range.selectNodeContents(n);
      for (const r of range.getClientRects()) keep(r, parent, () => (parent === doc.body ? null : inside(parent)));
    }
    for (const el of doc.querySelectorAll(SOLID)) {
      if (!byAnchor.has(el)) keep(el.getBoundingClientRect(), el, () => visible(el));
    }
    return out;
  }

  function draw(m: Mark, f: Frame | null): void {
    m.placed = f !== null;
    const drawn = f ? JSON.stringify(f) : "";
    if (drawn === m.drawn) return;
    m.drawn = drawn;
    m.el.hidden = f === null;
    if (!f) return;
    const s = m.el.style;
    s.left = px(f.x);
    s.top = px(f.y);
    s.width = px(f.width);
    s.height = px(f.height);
    s.borderRadius = f.radius;
    s.clipPath = f.clip;
    // Aucune place libre pour l'étiquette : elle se tait, le liseré reste.
    m.tag.hidden = f.tag === null;
    if (f.tag) {
      m.tag.style.top = px(f.tag.top);
      m.tag.style.left = f.tag.left === null ? "auto" : px(f.tag.left);
      m.tag.style.right = f.tag.right === null ? "auto" : px(f.tag.right);
    }
    m.el.toggleAttribute("data-open", f.open);
    const away = `calc(100% + ${f.tip.gap}px)`;
    m.tip.style.top = f.tip.above ? "auto" : away;
    m.tip.style.bottom = f.tip.above ? away : "auto";
    m.tip.style.left = f.tip.left === null ? "auto" : px(f.tip.left);
    m.tip.style.right = f.tip.right === null ? "auto" : px(f.tip.right);
    m.tip.style.maxWidth = px(f.tip.max);
  }

  /** L'ancre a été remplacée par un re-rendu : la marque passe sur le nouveau nœud. */
  function follow(key: string, m: Mark, anchor: Element | null): void {
    if (anchor && anchor !== m.anchor && markable(anchor)) bind(key, m, anchor);
  }

  function bind(key: string, m: Mark, anchor: Element | null): void {
    sizes.unobserve(m.anchor);
    if (byAnchor.get(m.anchor) === key) byAnchor.delete(m.anchor);
    if (!anchor) return;
    sizes.observe(anchor);
    byAnchor.set(anchor, key);
    m.anchor = anchor;
  }

  /** Le champ marqué qui contient la cible d'un événement — le plus proche, quand deux ancres s'emboîtent. */
  function keyAt(target: EventTarget | null): string | null {
    for (let el = target instanceof Element ? target : null; el; el = el.parentElement) {
      const key = byAnchor.get(el);
      if (key !== undefined) return key;
    }
    return null;
  }

  function choose(target: EventTarget | null): void {
    const key = keyAt(target);
    if (key !== null) options.onChosen?.(key);
  }

  const listeners: [EventTarget, string, EventListener][] = [];
  function listen(target: EventTarget | null | undefined, type: string, fn: EventListener): void {
    if (!target) return;
    target.addEventListener(type, fn, { capture: true, passive: true });
    listeners.push([target, type, fn]);
  }
  // `scroll` ne remonte pas : la capture sur le document voit aussi les conteneurs internes. Celui
  // de la fenêtre ne déplace rien dans le document ; celui d'un conteneur, si.
  listen(doc, "scroll", (e) => (e.target === doc ? schedule() : stale()));
  listen(doc.defaultView, "resize", stale);
  // Un panneau qui glisse ne change rien au DOM pendant son trajet : la marque le rejoint à l'arrivée.
  listen(doc, "transitionend", stale);
  listen(doc, "animationend", stale);
  // Une police arrivée en retard recoupe les lignes d'un libellé sans rien changer d'autre.
  listen(doc.fonts, "loadingdone", stale);
  // Champ choisi : un geste de Ben seulement (`isTrusted`). Les écritures du copilote sont synthétiques,
  // et un `focus()` de script émet un `focusin` de confiance : seul celui qui suit une vraie touche Tab compte.
  let tabbed = false;
  listen(doc, "pointerdown", (e) => {
    if (e.isTrusted) choose(e.target);
  });
  listen(doc, "keydown", (e) => {
    if (e.isTrusted) tabbed = (e as KeyboardEvent).key === "Tab";
  });
  listen(doc, "focusin", (e) => {
    schedule();
    if (!tabbed) return;
    tabbed = false;
    choose(e.target);
  });
  listen(doc, "focusout", schedule);
  // Survol : un passage quand le pointeur change de champ marqué, pas à chaque élément traversé.
  let under: string | null = null;
  const hover = (key: string | null): void => {
    if (key === under) return;
    under = key;
    schedule();
  };
  listen(doc, "pointerover", (e) => hover(keyAt(e.target)));
  listen(doc, "pointerout", (e) => {
    if ((e as PointerEvent).relatedTarget === null) hover(null);
  });
  // Taille d'une ancre (zone de texte agrandie, liste qui gagne une pastille) ou de la page entière.
  const sizes = new ResizeObserver(stale);
  sizes.observe(doc.documentElement);
  // Tout changement du formulaire. Le calque dessine dans sa racine fantôme, que cet observateur
  // ne voit pas : ses propres écritures ne relancent rien.
  const changes = new MutationObserver(() => {
    heal();
    stale();
  });
  changes.observe(doc.documentElement, { subtree: true, childList: true, attributes: true, characterData: true });

  function unmark(key: string): void {
    const m = marks.get(key);
    if (!m) return;
    bind(key, m, null);
    m.el.remove();
    marks.delete(key);
  }

  return {
    mark(key, anchor, state) {
      // Un refus ne laisse rien derrière lui : false veut dire « aucune marque pour ce champ ».
      if (!markable(anchor) || !isVisible(anchor)) {
        unmark(key);
        return false;
      }
      if (!intact()) attach();
      let m = marks.get(key);
      if (!m) marks.set(key, (m = create(anchor)));
      if (byAnchor.get(anchor) !== key) bind(key, m, anchor);
      show(m, state);
      // Une marque de plus, ou une étiquette de plus : ce qui l'entoure est à relever.
      shown = null;
      place();
      return m.placed;
    },
    has(key) {
      const m = marks.get(key);
      if (!m) return false;
      // Mesuré à l'instant, pas au dernier passage : c'est ce que l'appelant vérifie avant d'écrire un champ incertain.
      place();
      return m.placed;
    },
    unmark,
    clear() {
      for (const key of [...marks.keys()]) unmark(key);
    },
    destroy() {
      for (const key of [...marks.keys()]) unmark(key);
      for (const [target, type, fn] of listeners) target.removeEventListener(type, fn, { capture: true });
      sizes.disconnect();
      changes.disconnect();
      host.remove();
    },
  };
}
