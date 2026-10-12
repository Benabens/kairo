/**
 * La file « À envoyer » (chantier 3) — module pur.
 *
 * La Wishlist que le copilote sait ouvrir, dans l'ordre où elle se traite le plus vite : la
 * personne les enchaîne une par une, relit, et envoie elle-même. La file ne décide de rien
 * d'autre que l'ordre : ce que le copilote remplit vraiment se décide sur la page, par le
 * worker (`docs/COPILOT-PLATFORMS.md`).
 */
import { ficheActions } from "./actions";
import { AGGREGATOR_LABELS, aggregatorOf, FILLED_BY_COPILOT, PLATFORM_LABELS, platformOf, postingOf } from "./ats";
import { MAX_BATCH } from "./copilot";
import { isGreenhouse } from "./dossier";
import type { ApplicationEvent, ApplyStatus, OpportunityWithApplication } from "./types";

/**
 * `full` : plateforme que le copilote remplit en entier. `basics` : formulaire qu'il ne connaît
 * pas — l'essentiel seulement, après le oui de la personne pour ce site. `detour` : agrégateur
 * (LinkedIn, Indeed) — rien n'y est rempli, elle passe d'abord par le site de l'employeur.
 */
export type QueueCoverage = "full" | "basics" | "detour";
export type QueueDossier = "ready" | "draft" | "none";

export interface QueueRow {
  /** L'offre (clé du store, celle qui ouvre la fiche). */
  id: string;
  applicationId: string;
  title: string;
  company: string;
  coverage: QueueCoverage;
  /** Le nom à montrer : la plateforme, l'agrégateur, ou « Site de l'employeur ». */
  platform: string;
  dossier: QueueDossier;
  score: number | null;
  deadline: string | null;
}

const COVERAGE_RANK: Record<QueueCoverage, number> = { full: 0, basics: 1, detour: 2 };
const DOSSIER_RANK: Record<QueueDossier, number> = { ready: 0, draft: 1, none: 2 };

function coverageOf(opp: OpportunityWithApplication): Pick<QueueRow, "coverage" | "platform"> {
  if (isGreenhouse(opp)) return { coverage: "full", platform: PLATFORM_LABELS.greenhouse };
  const posting = postingOf(opp.url);
  if (posting && FILLED_BY_COPILOT.includes(posting.provider)) return { coverage: "full", platform: PLATFORM_LABELS[posting.provider] };
  const aggregator = aggregatorOf(opp.url);
  if (aggregator) return { coverage: "detour", platform: AGGREGATOR_LABELS[aggregator] };
  return { coverage: "basics", platform: PLATFORM_LABELS[platformOf(opp.url) ?? "generic"] };
}

function dossierOf(status: ApplyStatus | null): QueueDossier {
  if (status === "approved" || status === "ready") return "ready";
  return status === "drafted" || status === "needs_human" ? "draft" : "none";
}

/** Les candidatures de la file, dans l'ordre où les enchaîner. */
export function sendQueue(tracked: OpportunityWithApplication[], events: Record<string, ApplicationEvent[]>): QueueRow[] {
  const rows: QueueRow[] = [];
  for (const opp of tracked) {
    const app = opp.application;
    // Même règle que le bouton de la fiche : avant l'envoi, sur une annonce à l'adresse sûre.
    if (!app || !ficheActions(opp, app, events[app.id] ?? [], { canLinkNetwork: false }).copilot) continue;
    // Le cloud est en train d'envoyer, ou a envoyé : ce n'est plus à enchaîner.
    if (app.applyStatus === "submitting" || app.applyStatus === "submitted") continue;
    rows.push({
      id: opp.id,
      applicationId: app.id,
      title: opp.title,
      company: opp.company,
      ...coverageOf(opp),
      dossier: dossierOf(app.applyStatus),
      score: opp.score,
      deadline: opp.deadline,
    });
  }
  return rows.sort(
    (a, b) =>
      COVERAGE_RANK[a.coverage] - COVERAGE_RANK[b.coverage] ||
      DOSSIER_RANK[a.dossier] - DOSSIER_RANK[b.dossier] ||
      // Échéance la plus proche d'abord ; sans échéance : après.
      (a.deadline ?? "9999").localeCompare(b.deadline ?? "9999") ||
      (b.score ?? -1) - (a.score ?? -1) ||
      a.title.localeCompare(b.title),
  );
}

/** Ce qui part maintenant (un lot : `MAX_BATCH` au plus), et combien attendent le tour suivant. */
export function queuePlan(rows: QueueRow[]): { now: string[]; later: number } {
  return { now: rows.slice(0, MAX_BATCH).map((r) => r.applicationId), later: Math.max(0, rows.length - MAX_BATCH) };
}

/** La file en une phrase. */
export function queueSummary(rows: QueueRow[]): string {
  const n = rows.length;
  if (n === 0) return "Aucune candidature à enchaîner : ajoute des offres à ta Wishlist.";
  const full = rows.filter((r) => r.coverage === "full").length;
  const head = `${n} candidature${n > 1 ? "s" : ""} prête${n > 1 ? "s" : ""} à enchaîner`;
  const filled = "sur une plateforme que le copilote remplit en entier";
  if (full === 0) return `${head}. Le copilote y remplit l'essentiel, le reste est à toi.`;
  if (full === n) return `${head}, ${n > 1 ? "toutes " : ""}${filled}.`;
  return `${head}, dont ${full} ${filled}.`;
}

/** Ce qu'une ligne dit de sa candidature : où elle se remplit, et où en est son dossier. */
export function queueRowNote(row: QueueRow): string {
  if (row.coverage === "detour") return `${row.platform} · passe par le site de l'employeur`;
  if (row.coverage === "basics") return `${row.platform} · l'essentiel seulement`;
  return row.dossier === "ready" ? `${row.platform} · dossier prêt` : row.dossier === "draft" ? `${row.platform} · dossier à compléter` : row.platform;
}
