/**
 * Vue `ui://kairo/pipeline` — candidatures suivies (outil `suivi`), une colonne par étape du
 * Pipeline, barre de statut 3 px à gauche des cartes (comme l'app). Lecture seule : aucune
 * carte ne se déplace ici. Le segment Toutes · Oui · Non · En attente filtre sur la réponse,
 * dérivée du statut par le serveur (jamais devinée).
 */
import { h, metaLine } from "../dom.js";
import { dateOnly, shortDate } from "../format.js";
import { deadlineCell, viewHeader } from "../parts.js";
import { mount, type ViewApi } from "../shell.js";
import { type Application, parseApplications } from "../types.js";

/** Ordre et teinte des étapes (libellés de `APPLICATION_STATUS_LABELS`, côté serveur). */
const STAGES: { label: string; tone: string }[] = [
  { label: "Repéré", tone: "wishlist" },
  { label: "Candidaté", tone: "applied" },
  { label: "Relancé", tone: "applied" },
  { label: "Réponse", tone: "response" },
  { label: "Entretien", tone: "interview" },
  { label: "Offre", tone: "offer" },
  { label: "Refusé", tone: "archived" },
  { label: "Sans nouvelles", tone: "archived" },
];

type Filter = "toutes" | "oui" | "non" | "en_attente";
const FILTERS: { key: Filter; label: string }[] = [
  { key: "toutes", label: "Toutes" },
  { key: "oui", label: "Oui" },
  { key: "non", label: "Non" },
  { key: "en_attente", label: "En attente" },
];
let filter: Filter = "toutes";

function card(c: Application, tone: string, api: ViewApi): HTMLElement {
  const o = c.offre;
  const applied = dateOnly(c.candidate_le);
  const next = dateOnly(c.prochaine_echeance);
  return h(
    "li",
    { class: `card st-${tone}` },
    h("p", { class: "card-title" }, o ? api.offerLink(o.id, o.titre) : h("span", { class: "muted" }, "Offre indisponible")),
    o ? metaLine("card-meta", [h("span", { class: "row-company" }, o.entreprise), o.lieu]) : null,
    h(
      "div",
      { class: "card-foot" },
      applied ? h("span", { class: "card-date" }, `Candidaté le ${shortDate(applied, api.today)}`) : null,
      next ? deadlineCell(next, api.today) : null,
    ),
  );
}

mount({
  name: "kairo-pipeline",
  title: "Candidatures",
  parse: parseApplications,
  render(root, all, api) {
    const redraw = () => {
      root.replaceChildren();
      this.render(root, all, api);
    };
    const seg = h("div", { class: "seg", role: "group", "aria-label": "Réponse" });
    for (const f of FILTERS) {
      const n = f.key === "toutes" ? all.length : all.filter((c) => c.reponse === f.key).length;
      seg.append(
        h(
          "button",
          {
            type: "button",
            class: "seg-btn",
            "aria-pressed": String(filter === f.key),
            onclick: () => {
              filter = f.key;
              redraw();
            },
          },
          f.label,
          h("span", { class: "seg-count" }, String(n)),
        ),
      );
    }
    root.append(viewHeader("Candidatures", [], [seg, api.fullscreenButton()]));
    const shown = filter === "toutes" ? all : all.filter((c) => c.reponse === filter);
    if (shown.length === 0) {
      root.append(h("p", { class: "empty" }, all.length === 0 ? "Aucune candidature suivie." : "Aucune candidature pour ce filtre."));
      return;
    }
    const known = new Set(STAGES.map((s) => s.label));
    const stages = [
      ...STAGES,
      ...[...new Set(shown.map((c) => c.statut))].filter((s) => !known.has(s)).map((label) => ({ label, tone: "archived" })),
    ];
    const board = h("div", { class: "board" });
    for (const s of stages) {
      const items = shown.filter((c) => c.statut === s.label);
      if (items.length === 0) continue;
      const headId = `col-${s.label.replace(/\W+/g, "-")}`;
      board.append(
        h(
          "section",
          { class: "col", "aria-labelledby": headId },
          h(
            "h2",
            { class: "col-head", id: headId },
            h("span", { class: `dot st-${s.tone}`, "aria-hidden": "true" }),
            s.label,
            h("span", { class: "col-count" }, String(items.length)),
          ),
          h("ol", { class: "cards" }, ...items.map((c) => card(c, s.tone, api))),
        ),
      );
    }
    root.append(board);
  },
});
