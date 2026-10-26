/**
 * Cycle de vie commun des vues : poignée de main avec l'hôte, thème, police et dimensions de
 * l'hôte, états (en attente, erreur, annulé, hors hôte), puis rendu du résultat de l'outil.
 * Une vue ne fait qu'écrire `parse` + `render` ; elle ne touche jamais au réseau (CSP vide) :
 * ses données arrivent par `ui/notifications/tool-result`, ou en rappelant un outil par l'hôte.
 */
import { Bridge, type HostContext, type ToolResult } from "./bridge.js";
import { h, icon, replace } from "./dom.js";
import { offerUrl, safeHttpUrl, todayIso } from "./format.js";

export const VIEW_VERSION = "1.0.0";

export interface ViewApi {
  bridge: Bridge;
  /** Arguments de l'appel qui a ouvert la vue (filtres affichés en tête). */
  input: Record<string, unknown>;
  /** Nom de l'outil qui a ouvert la vue, si l'hôte le dit. */
  toolName: string | undefined;
  /** AAAA-MM-JJ du jour dans le fuseau de la personne. */
  today: string;
  /** Rappelle un outil par l'hôte et rend son `structuredContent` (jette un message lisible sinon). */
  call(name: string, args: Record<string, unknown>): Promise<unknown>;
  /** Lien vers la fiche de l'offre dans l'app (ouvert par l'hôte), ou le titre seul si l'id est invalide. */
  offerLink(id: string, text: string, cls?: string): HTMLElement;
  /** Lien vers l'annonce d'origine (http/https seulement), sinon null. */
  annonceLink(url: string | null | undefined, text?: string): HTMLElement | null;
  /** Bouton « Plein écran » si l'hôte le propose, sinon null. */
  fullscreenButton(): HTMLElement | null;
}

export interface ViewSpec<T> {
  /** `appInfo.name` envoyé à l'hôte. */
  name: string;
  /** Titre affiché pendant l'attente. */
  title: string;
  parse(structured: unknown): T | null;
  render(root: HTMLElement, data: T, api: ViewApi): void;
}

/** Message lisible d'un résultat d'outil en erreur (le texte du serveur est déjà écrit pour la personne). */
export function resultError(r: ToolResult): string {
  const text = r.content?.find((c) => c.type === "text" && c.text)?.text;
  return text?.trim() || "Kairo n'a pas pu répondre.";
}

function applyHostContext(ctx: HostContext): void {
  const root = document.documentElement;
  root.dataset.theme = ctx.theme === "light" ? "light" : "dark";
  root.dataset.display = ctx.displayMode ?? "inline";
  // Police de l'hôte quand il la donne (cohérence avec la conversation) ; sinon la police système.
  const vars = ctx.styles?.variables ?? {};
  if (vars["--font-sans"]) root.style.setProperty("--font-ui", vars["--font-sans"]);
  if (vars["--font-mono"]) root.style.setProperty("--font-mono", vars["--font-mono"]);
  const fonts = ctx.styles?.css?.fonts;
  if (fonts && !document.getElementById("host-fonts")) document.head.append(h("style", { id: "host-fonts" }, fonts));
  const dim = ctx.containerDimensions;
  root.classList.toggle("fixed-height", dim?.height !== undefined);
  if (dim?.maxHeight) root.style.maxHeight = `${dim.maxHeight}px`;
  const inset = ctx.safeAreaInsets;
  if (inset) for (const side of ["top", "right", "bottom", "left"] as const) root.style.setProperty(`--inset-${side}`, `${inset[side]}px`);
}

function skeleton(title: string): HTMLElement {
  return h(
    "div",
    { class: "waiting", "aria-busy": "true" },
    h("p", { class: "view-title" }, title),
    ...[0, 1, 2].map(() =>
      h("div", { class: "sk-row", "aria-hidden": "true" }, h("span", { class: "sk sk-score" }), h("span", { class: "sk sk-line" })),
    ),
    h("p", { class: "sr-only", role: "status" }, "Chargement…"),
  );
}

export function notice(kind: "error" | "info", text: string): HTMLElement {
  return h(
    "div",
    { class: `notice notice-${kind}`, role: kind === "error" ? "alert" : "status" },
    kind === "error" ? icon("warning") : null,
    h("p", null, text),
  );
}

export function mount<T>(spec: ViewSpec<T>): void {
  const root = document.getElementById("app") ?? document.body.appendChild(h("main", { id: "app" }));
  root.classList.add("view");
  let input: Record<string, unknown> = {};
  let last: { data: T } | null = null;
  let layoutKey = "";
  replace(root, skeleton(spec.title));

  const bridge = new Bridge(window.parent, {
    context(ctx) {
      applyHostContext(ctx);
      // Le thème est du CSS seul ; on ne redessine que si ce qui est écrit change (mode, fuseau).
      const key = `${ctx.displayMode}|${ctx.timeZone}|${(ctx.availableDisplayModes ?? []).join(",")}`;
      if (key !== layoutKey && last) draw(last.data);
      layoutKey = key;
    },
    toolInput(args, partial) {
      if (!partial) input = args;
    },
    toolResult(r) {
      if (r.isError) return replace(root, notice("error", resultError(r)));
      const data = spec.parse(r.structuredContent);
      if (data === null) return replace(root, notice("error", "Cette réponse de Kairo ne s'affiche pas dans cette vue."));
      last = { data };
      draw(data);
    },
    toolCancelled() {
      if (!last) replace(root, notice("info", "Demande annulée."));
    },
  });

  const api = (): ViewApi => ({
    bridge,
    input,
    toolName: bridge.context.toolInfo?.tool?.name,
    today: todayIso(bridge.context.timeZone),
    async call(name, args) {
      const r = await bridge.callTool(name, args);
      if (r.isError) throw new Error(resultError(r));
      return r.structuredContent;
    },
    offerLink(id, text, cls = "olink") {
      const href = offerUrl(id);
      if (!href) return h("span", { class: cls }, text);
      return h(
        "a",
        {
          class: cls,
          href,
          target: "_blank",
          rel: "noopener noreferrer",
          title: "Ouvrir la fiche dans Kairo",
          onclick: (e: Event) => openVia(e, href),
        },
        text,
      );
    },
    annonceLink(url, text = "Annonce") {
      const href = safeHttpUrl(url);
      if (!href) return null;
      return h(
        "a",
        { class: "btn btn-ghost btn-sm", href, target: "_blank", rel: "noopener noreferrer", onclick: (e: Event) => openVia(e, href) },
        text,
        icon("external"),
      );
    },
    fullscreenButton() {
      const current = bridge.context.displayMode ?? "inline";
      const target = current === "fullscreen" ? "inline" : "fullscreen";
      if (!bridge.canDisplay(target)) return null;
      return h(
        "button",
        {
          type: "button",
          class: "btn btn-subtle btn-sm",
          onclick: () => void bridge.requestDisplayMode(target).catch(() => {}),
        },
        icon("expand"),
        target === "fullscreen" ? "Plein écran" : "Réduire",
      );
    },
  });

  // Lien natif gardé (vrai `href`) ; l'hôte l'ouvre s'il sait, sinon le navigateur fait le reste.
  function openVia(e: Event, href: string): void {
    if (!bridge.capabilities.openLinks) return;
    e.preventDefault();
    void bridge.openLink(href).catch(() => window.open(href, "_blank", "noopener,noreferrer"));
  }

  function draw(data: T): void {
    root.replaceChildren();
    spec.render(root, data, api());
  }

  applyHostContext({});
  void bridge.connect({ name: spec.name, version: VIEW_VERSION }).then((ok) => {
    if (ok) bridge.observeSize();
    else if (!last) replace(root, notice("info", "Cette vue s'affiche dans un client MCP qui prend en charge les MCP Apps."));
  });
}
