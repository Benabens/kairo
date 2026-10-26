/**
 * Vue `ui://kairo/offres` — liste rendue par `meilleures_offres` ou `chercher`. Une rangée par
 * offre (note, titre = lien vers la fiche dans l'app, entreprise · lieu · type, raison, échéance) ;
 * « Détail » rappelle l'outil `offre` par l'hôte et déplie la fiche courte sous la rangée.
 */
import { h, icon, replace } from "../dom.js";
import { fiche } from "../fiche.js";
import { filtersOf, offerRow, viewHeader } from "../parts.js";
import { mount, notice, type ViewApi } from "../shell.js";
import { type OfferSummary, parseOffer, parseOfferList } from "../types.js";

/** Fiches déjà lues (gardées au redessin : mode d'affichage, fuseau). */
const details = new Map<string, unknown>();
const open = new Set<string>();

function detailToggle(o: OfferSummary, api: ViewApi, panel: HTMLElement): HTMLElement | null {
  if (!api.bridge.capabilities.serverTools) return null;
  const panelId = `detail-${o.id}`;
  panel.id = panelId;
  const btn = h(
    "button",
    { type: "button", class: "btn btn-subtle btn-sm row-toggle", "aria-expanded": "false", "aria-controls": panelId },
    h("span", { class: "sr-only" }, `${o.entreprise}, ${o.titre} : `),
    "Détail",
    icon("chevron"),
  );
  const show = async (expanded: boolean) => {
    btn.setAttribute("aria-expanded", String(expanded));
    panel.hidden = !expanded;
    if (expanded) open.add(o.id);
    else open.delete(o.id);
    if (!expanded) return;
    const cached = details.get(o.id);
    const d = cached ? parseOffer(cached) : null;
    if (d) return replace(panel, fiche(d, api, { compact: true }));
    replace(panel, h("div", { class: "sk-row", "aria-busy": "true" }, h("span", { class: "sk sk-line" })));
    try {
      const sc = await api.call("offre", { id: o.id });
      const parsed = parseOffer(sc);
      if (!parsed) throw new Error("Fiche illisible.");
      details.set(o.id, sc);
      replace(panel, fiche(parsed, api, { compact: true }));
    } catch (err) {
      replace(panel, notice("error", err instanceof Error ? err.message : "Kairo n'a pas pu lire cette offre."));
    }
  };
  btn.addEventListener("click", () => void show(btn.getAttribute("aria-expanded") !== "true"));
  if (open.has(o.id)) void show(true);
  return btn;
}

mount({
  name: "kairo-offres",
  title: "Offres",
  parse: parseOfferList,
  render(root, { tool, offres }, api) {
    const texte = typeof api.input.texte === "string" ? api.input.texte : null;
    const title = tool === "chercher" ? (texte ? `Recherche : « ${texte} »` : "Recherche") : "Meilleures offres";
    root.append(viewHeader(title, filtersOf(api.input), [api.fullscreenButton()]));
    if (offres.length === 0) {
      root.append(h("p", { class: "empty" }, tool === "chercher" ? "Aucun résultat." : "Aucune offre ne correspond à ces filtres."));
      return;
    }
    const list = h("ol", { class: "rows", "aria-label": title });
    for (const o of offres) {
      const panel = h("div", { class: "row-detail", hidden: true });
      const li = offerRow(o, api, { extra: detailToggle(o, api, panel) });
      li.append(panel);
      list.append(li);
    }
    root.append(list);
  },
});
