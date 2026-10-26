/**
 * Vue `ui://kairo/echeances` — dates limites à venir (outil `echeances`), groupées par jour.
 * Le segment 7 · 14 · 30 jours rappelle l'outil par l'hôte avec les mêmes filtres.
 */
import { h } from "../dom.js";
import { dayHeading, daysLabel, urgency } from "../format.js";
import { offerRow, viewHeader } from "../parts.js";
import { mount, notice, type ViewApi } from "../shell.js";
import { type DeadlineItem, parseDeadlines } from "../types.js";

const WINDOWS = [7, 14, 30] as const;
/** Fenêtre choisie dans la vue (null = celle de l'appel d'origine) et sa réponse. */
let chosen: { jours: number; items: DeadlineItem[] } | null = null;

function windowOf(api: ViewApi): number {
  return chosen?.jours ?? (typeof api.input.jours === "number" ? api.input.jours : 14);
}

function segment(api: ViewApi, redraw: () => void): HTMLElement | null {
  if (!api.bridge.capabilities.serverTools) return null;
  const current = windowOf(api);
  const seg = h("div", { class: "seg", role: "group", "aria-label": "Fenêtre" });
  for (const jours of WINDOWS) {
    seg.append(
      h(
        "button",
        {
          type: "button",
          class: "seg-btn",
          "aria-pressed": String(jours === current),
          onclick: async () => {
            if (jours === windowOf(api)) return;
            seg.setAttribute("aria-busy", "true");
            try {
              const items = parseDeadlines(await api.call("echeances", { ...api.input, jours }));
              if (items) chosen = { jours, items };
              redraw();
            } catch (err) {
              seg.removeAttribute("aria-busy");
              seg.after(notice("error", err instanceof Error ? err.message : "Kairo n'a pas pu répondre."));
            }
          },
        },
        `${jours} j`,
      ),
    );
  }
  return seg;
}

mount({
  name: "kairo-echeances",
  title: "Échéances",
  parse: parseDeadlines,
  render(root, initial, api) {
    const items = chosen?.items ?? initial;
    const jours = windowOf(api);
    const pays = typeof api.input.pays === "string" ? api.input.pays : null;
    const redraw = () => {
      root.replaceChildren();
      this.render(root, initial, api);
    };
    root.append(viewHeader("Échéances", [`${jours} prochains jours`, pays], [segment(api, redraw), api.fullscreenButton()]));
    if (items.length === 0) {
      root.append(h("p", { class: "empty" }, `Aucune date limite dans les ${jours} prochains jours.`));
      return;
    }
    const byDay = new Map<string, DeadlineItem[]>();
    for (const it of items) byDay.set(it.echeance, [...(byDay.get(it.echeance) ?? []), it]);
    const wrap = h("div", { class: "days" });
    for (const [day, group] of byDay) {
      const n = group[0].jours_restants;
      const list = h("ol", { class: "rows" }, ...group.map((o) => offerRow(o, api, { showDue: false })));
      wrap.append(
        h(
          "section",
          { class: "day" },
          h(
            "h2",
            { class: "day-head" },
            h("time", { datetime: day }, dayHeading(day)),
            h("span", { class: `due-days due-${urgency(n)}` }, daysLabel(n)),
          ),
          list,
        ),
      );
    }
    root.append(wrap);
  },
});
