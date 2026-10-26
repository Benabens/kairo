/**
 * Fiche d'une offre (sortie de l'outil `offre`) : vue `ui://kairo/offre`, et version courte
 * dépliée sous une rangée de la vue des offres. Même ordre que la fiche de l'app : titre,
 * entreprise · lieu, état « retirée » hors de l'offre, note et propriétés, pourquoi ce score,
 * éligibilité (citations de l'annonce, jamais un verdict inventé), description en texte.
 */
import { append, h, icon, metaLine } from "./dom.js";
import { dateOnly, daysBetween, daysLabel, salaryText, shortDate, textBlocks } from "./format.js";
import { scorePill } from "./parts.js";
import type { ViewApi } from "./shell.js";
import type { OfferDetail } from "./types.js";

const LONG_TEXT = 1400;

function prop(label: string, value: Node | string | null): HTMLElement[] {
  if (value === null || value === "") return [];
  return [h("dt", null, label), h("dd", null, value)];
}

function description(text: string, compact: boolean): HTMLElement {
  const box = h("div", { class: "desc" });
  const blocks = textBlocks(text);
  const render = (limit: number) => {
    box.replaceChildren();
    let used = 0;
    for (const b of blocks) {
      if (used >= limit) break;
      if (b.kind === "p") {
        const t = used + b.text.length > limit ? `${b.text.slice(0, Math.max(0, limit - used)).trimEnd()}…` : b.text;
        box.append(h("p", null, t));
        used += b.text.length;
      } else {
        const ul = h("ul");
        for (const item of b.items) {
          if (used >= limit) break;
          ul.append(h("li", null, item));
          used += item.length;
        }
        box.append(ul);
      }
    }
    const total = blocks.reduce((n, b) => n + (b.kind === "p" ? b.text.length : b.items.join("").length), 0);
    if (total > limit) {
      box.append(
        h(
          "button",
          { type: "button", class: "btn btn-subtle btn-sm more", onclick: () => render(Number.POSITIVE_INFINITY) },
          "Lire la suite",
        ),
      );
    }
  };
  render(compact ? 420 : LONG_TEXT);
  return box;
}

function eligibility(e: NonNullable<OfferDetail["eligibilite"]>, today: string): HTMLElement {
  const verified = dateOnly(e.verifie_le);
  const points = e.points.filter((p) => p.niveau !== "ok");
  return h(
    "section",
    { class: "sec" },
    h("h2", { class: "sec-title" }, "Éligibilité"),
    h(
      "p",
      { class: `elig elig-${e.verdict}` },
      h("span", { class: "elig-label" }, e.libelle),
      verified ? h("span", { class: "elig-date" }, `vérifiée le ${shortDate(verified, today)}`) : null,
    ),
    points.length
      ? h(
          "ul",
          { class: "elig-points" },
          ...points.map((p) =>
            h(
              "li",
              { class: `elig-point lvl-${p.niveau}` },
              h("p", { class: "elig-req" }, p.exigence),
              p.note ? h("p", { class: "elig-note" }, p.note) : null,
              p.citation ? h("blockquote", { class: "quote" }, p.citation) : null,
            ),
          ),
        )
      : null,
  );
}

export function fiche(d: OfferDetail, api: ViewApi, opts: { compact?: boolean } = {}): HTMLElement {
  const compact = opts.compact === true;
  const today = api.today;
  const lieu = d.teletravail ? `${d.lieu} (télétravail)` : d.lieu;
  const deadline = d.echeance
    ? h("span", null, `${shortDate(d.echeance, today)} `, h("span", { class: "muted" }, `(${daysLabel(daysBetween(today, d.echeance))})`))
    : null;
  const event =
    d.evenement && (d.evenement.debut || d.evenement.fin)
      ? [dateOnly(d.evenement.debut), dateOnly(d.evenement.fin)]
          .filter((x): x is string => x !== null)
          .map((x) => shortDate(x, today))
          .join(" → ")
      : null;
  const posted = dateOnly(d.publiee_le);

  const side = h(
    "aside",
    { class: "fiche-side" },
    compact ? null : h("div", { class: "fiche-score" }, scorePill(d.score, "lg"), h("span", { class: "fiche-score-label" }, "note Kairo")),
    h(
      "dl",
      { class: "props" },
      ...prop("Date limite", deadline),
      ...prop("Type", d.type),
      ...prop("Événement", event),
      ...prop("Rémunération", d.salaire ? salaryText(d.salaire) : null),
      ...(compact ? [] : prop("Lieu", lieu)),
      ...(compact ? [] : prop("Publiée", posted ? shortDate(posted, today) : null)),
    ),
    h(
      "div",
      { class: "fiche-actions" },
      compact ? null : api.offerLink(d.id, "Ouvrir dans Kairo", "btn btn-primary btn-sm"),
      api.annonceLink(d.lien),
    ),
  );

  const main = h("div", { class: "fiche-main" });
  if (d.statut_annonce === "expiree") {
    const when = dateOnly(d.expiration?.constate_le);
    main.append(
      h(
        "p",
        { class: "retired" },
        icon("warning"),
        h(
          "span",
          null,
          "Annonce retirée",
          when ? ` (constaté le ${shortDate(when, today)})` : "",
          d.expiration?.raison ? ` : ${d.expiration.raison}` : ".",
        ),
      ),
    );
  }
  if (!compact || d.raison_score) {
    append(main, [
      h(
        "section",
        { class: "why" },
        h("h2", { class: "why-title" }, "Pourquoi ce score"),
        h("p", null, d.raison_score || "Pas de raison enregistrée pour cette note."),
      ),
    ]);
  }
  if (d.eligibilite) main.append(eligibility(d.eligibilite, today));
  if (d.description)
    main.append(h("section", { class: "sec" }, h("h2", { class: "sec-title" }, "Description"), description(d.description, compact)));

  if (compact) return h("div", { class: "fiche fiche-compact" }, main, side);
  return h(
    "article",
    { class: "fiche" },
    h(
      "header",
      { class: "fiche-head" },
      h(
        "div",
        { class: "view-head-text" },
        h("h1", { class: "fiche-title" }, d.titre),
        metaLine("fiche-meta", [h("span", { class: "row-company" }, d.entreprise), lieu]),
      ),
      api.fullscreenButton(),
    ),
    // Note, propriétés et actions d'abord en colonne étroite (DESIGN.md, ≤ 720 px) ; à droite au-delà.
    h("div", { class: "fiche-grid" }, side, main),
  );
}
