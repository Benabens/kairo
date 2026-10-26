/** Morceaux partagés par les vues : pastille de score, échéance, en-tête, rangée d'offre. */
import { h, metaLine } from "./dom.js";
import { daysBetween, daysLabel, scoreTier, shortDate, urgency } from "./format.js";
import type { ViewApi } from "./shell.js";
import type { OfferSummary } from "./types.js";

/** Note telle que Kairo l'a calculée, teintée à son palier ; « — » si pas encore notée. */
export function scorePill(score: number | null, size: "sm" | "lg" = "sm"): HTMLElement {
  const tier = scoreTier(score);
  return h(
    "span",
    { class: `score score-${size} t-${tier}`, title: score === null ? "Pas encore notée" : `Note Kairo : ${score} sur 100` },
    score === null ? "—" : String(score),
  );
}

/** Échéance à droite d'une rangée : jours restants (teinte d'urgence) et date. */
export function deadlineCell(iso: string | null, today: string, days?: number): HTMLElement | null {
  if (!iso) return null;
  const n = days ?? daysBetween(today, iso);
  return h(
    "span",
    { class: `due due-${urgency(n)}` },
    h("span", { class: "due-days" }, daysLabel(n)),
    h("time", { class: "due-date", datetime: iso }, shortDate(iso, today)),
  );
}

/** En-tête de vue : titre, méta (filtres), actions à droite. */
export function viewHeader(title: string, meta: (string | null | undefined)[], actions: (HTMLElement | null)[]): HTMLElement {
  return h(
    "header",
    { class: "view-head" },
    h("div", { class: "view-head-text" }, h("h1", { class: "view-title" }, title), metaLine("view-meta", meta)),
    h("div", { class: "view-actions" }, ...actions),
  );
}

/** Rangée dense d'une offre (même grille que l'Inbox de l'app). */
export function offerRow(
  o: OfferSummary,
  api: ViewApi,
  opts: { days?: number; showDue?: boolean; extra?: HTMLElement | null } = {},
): HTMLLIElement {
  const lieu = o.teletravail ? `${o.lieu} (télétravail)` : o.lieu;
  return h(
    "li",
    { class: "row" },
    scorePill(o.score),
    h(
      "div",
      { class: "row-main" },
      h("p", { class: "row-title" }, api.offerLink(o.id, o.titre)),
      metaLine("row-meta", [h("span", { class: "row-company" }, o.entreprise), lieu, o.type]),
      o.raison_score ? h("p", { class: "row-reason", title: o.raison_score }, o.raison_score) : null,
    ),
    // Cellule toujours posée (vide sans date) : le bouton de la rangée reste aligné d'une rangée à l'autre.
    opts.showDue === false ? null : (deadlineCell(o.echeance, api.today, opts.days) ?? h("span", { class: "due", "aria-hidden": "true" })),
    opts.extra ?? null,
  );
}

/** Filtres de l'appel en clair : « Stage · Suisse · note ≥ 70 ». */
export function filtersOf(input: Record<string, unknown>): string[] {
  const out: string[] = [];
  const str = (k: string) => (typeof input[k] === "string" && (input[k] as string).trim() ? (input[k] as string).trim() : null);
  const type = str("type");
  if (type) out.push(type.charAt(0).toUpperCase() + type.slice(1));
  const pays = str("pays");
  if (pays) out.push(pays);
  const ent = str("entreprise");
  if (ent) out.push(`entreprise : ${ent}`);
  if (typeof input.score_min === "number" && input.score_min > 1) out.push(`note ≥ ${input.score_min}`);
  return out;
}
