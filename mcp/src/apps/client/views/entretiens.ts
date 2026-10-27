/**
 * Vue `ui://kairo/entretiens` — entretiens et tests passés (outil `entretiens`), une carte par
 * entretien, barre 3 px teintée au résultat (réussi, en attente, refus / sans nouvelles). Le segment
 * filtre sur le résultat ; « Exercices » rappelle l'outil `entretien` par l'hôte et déplie la liste
 * (titre, difficulté, pièges, à retravailler). Lecture seule.
 */
import { h, icon, metaLine, replace } from "../dom.js";
import { shortDate } from "../format.js";
import { viewHeader } from "../parts.js";
import { mount, notice, type ViewApi } from "../shell.js";
import { type InterviewDetail, type InterviewSummary, parseInterviewDetail, parseInterviews } from "../types.js";

const TONE: Record<string, string> = {
  réussi: "offer",
  "en attente": "interview",
  refus: "archived",
  "sans nouvelles": "archived",
  annulé: "archived",
};

type Filter = "tous" | "en attente" | "réussi" | "refus";
const FILTERS: Filter[] = ["tous", "en attente", "réussi", "refus"];
let filter: Filter = "tous";
const details = new Map<string, InterviewDetail>();
const open = new Set<string>();

function exercises(d: InterviewDetail): HTMLElement {
  if (d.liste_exercices.length === 0) return h("p", { class: "empty" }, "Aucun exercice noté.");
  return h(
    "ol",
    { class: "ex-list" },
    ...d.liste_exercices.map((e) =>
      h(
        "li",
        { class: "ex" },
        h("p", { class: "ex-title" }, e.titre),
        metaLine("row-meta", [
          e.difficulte,
          e.temps_limite_minutes ? `${e.temps_limite_minutes} min` : null,
          e.entrainement.essais > 0
            ? `${e.entrainement.essais} essai${e.entrainement.essais > 1 ? "s" : ""} · ${e.entrainement.dernier_statut}`
            : "pas encore d'essai",
        ]),
        e.pieges.length ? h("p", { class: "row-reason" }, `Pièges : ${e.pieges.join(" · ")}`) : null,
        e.a_retravailler.length ? h("p", { class: "row-reason" }, `À retravailler : ${e.a_retravailler.join(" · ")}`) : null,
      ),
    ),
  );
}

function toggle(i: InterviewSummary, api: ViewApi, panel: HTMLElement): HTMLElement | null {
  if (!api.bridge.capabilities.serverTools || i.exercices === 0) return null;
  panel.id = `ex-${i.id}`;
  const btn = h(
    "button",
    { type: "button", class: "btn btn-subtle btn-sm row-toggle", "aria-expanded": "false", "aria-controls": panel.id },
    h("span", { class: "sr-only" }, `${i.entreprise}, ${i.type} : `),
    `Exercices (${i.exercices})`,
    icon("chevron"),
  );
  const show = async (expanded: boolean) => {
    btn.setAttribute("aria-expanded", String(expanded));
    panel.hidden = !expanded;
    if (expanded) open.add(i.id);
    else open.delete(i.id);
    if (!expanded) return;
    const cached = details.get(i.id);
    if (cached) return replace(panel, exercises(cached));
    replace(panel, h("div", { class: "sk-row", "aria-busy": "true" }, h("span", { class: "sk sk-line" })));
    try {
      const d = parseInterviewDetail(await api.call("entretien", { id: i.id }));
      if (!d) throw new Error("Fiche illisible.");
      details.set(i.id, d);
      replace(panel, exercises(d));
    } catch (err) {
      replace(panel, notice("error", err instanceof Error ? err.message : "Kairo n'a pas pu lire cet entretien."));
    }
  };
  btn.addEventListener("click", () => void show(btn.getAttribute("aria-expanded") !== "true"));
  if (open.has(i.id)) void show(true);
  return btn;
}

function card(i: InterviewSummary, api: ViewApi): HTMLElement {
  const panel = h("div", { class: "row-detail", hidden: true });
  return h(
    "li",
    { class: `card st-${TONE[i.resultat] ?? "archived"}` },
    h("p", { class: "card-title" }, i.poste ? `${i.entreprise} — ${i.poste}` : i.entreprise),
    metaLine("card-meta", [i.type, i.plateforme, i.langage, i.duree_minutes ? `${i.duree_minutes} min` : null]),
    i.retenu ? h("p", { class: "row-reason", title: i.retenu }, i.retenu) : null,
    h(
      "div",
      { class: "card-foot" },
      h("time", { class: "card-date", datetime: i.date }, shortDate(i.date, api.today)),
      h("span", { class: "card-date" }, i.resultat),
      toggle(i, api, panel),
    ),
    panel,
  );
}

mount({
  name: "kairo-entretiens",
  title: "Entretiens",
  parse: parseInterviews,
  render(root, data, api) {
    const redraw = () => {
      root.replaceChildren();
      this.render(root, data, api);
    };
    const seg = h("div", { class: "seg", role: "group", "aria-label": "Résultat" });
    for (const f of FILTERS) {
      const n = f === "tous" ? data.entretiens.length : data.entretiens.filter((i) => i.resultat === f).length;
      seg.append(
        h(
          "button",
          {
            type: "button",
            class: "seg-btn",
            "aria-pressed": String(f === filter),
            onclick: () => {
              filter = f;
              redraw();
            },
          },
          f.charAt(0).toUpperCase() + f.slice(1),
          h("span", { class: "seg-count" }, String(n)),
        ),
      );
    }
    const ent = typeof api.input.entreprise === "string" ? api.input.entreprise : null;
    root.append(viewHeader("Entretiens et tests", [ent ? `entreprise : ${ent}` : null], [seg, api.fullscreenButton()]));
    if (!data.disponible) {
      root.append(h("p", { class: "empty" }, "La page Entretiens n'est pas encore ouverte sur ce compte."));
      return;
    }
    const shown = filter === "tous" ? data.entretiens : data.entretiens.filter((i) => i.resultat === filter);
    if (shown.length === 0) {
      root.append(h("p", { class: "empty" }, data.entretiens.length === 0 ? "Aucun entretien noté." : "Aucun entretien pour ce filtre."));
      return;
    }
    root.append(h("ol", { class: "cards", "aria-label": "Entretiens" }, ...shown.map((i) => card(i, api))));
  },
});
