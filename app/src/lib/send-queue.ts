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

/** Ce qu'une ligne dit de sa candidature : où elle se remplit, où en est son dossier, et si l'IA n'y sera pas. */
export function queueRowNote(row: QueueRow | PlannedRow): string {
  if (row.coverage === "detour") return `${row.platform} · passe par le site de l'employeur`;
  if (row.coverage === "basics") return `${row.platform} · l'essentiel seulement`;
  const base = row.dossier === "ready" ? `${row.platform} · dossier prêt` : row.dossier === "draft" ? `${row.platform} · dossier à compléter` : row.platform;
  return "ai" in row && row.ai === "rules" ? `${base} · règles seules, sans IA` : base;
}

/* ------------------------------------------------------------------ */
/* Qui aura l'IA ce mois-ci (décision de Ben du 12/10)                  */
/* Hors quota : le formulaire est rempli par les règles seules, sans   */
/* modèle — jamais refusé. La file le dit AVANT de partir.              */
/* Même règle que le worker (`scraper/copilot_worker.py`, `_budget`) :  */
/* une candidature déjà aidée ce mois-ci garde l'IA sans rien          */
/* consommer ; les autres prennent une unité tant qu'il en reste.       */
/* ------------------------------------------------------------------ */

/** Le quota du compte pour le mois en cours. `aided` : les candidatures déjà aidées par l'IA ce mois-ci. */
export interface AiQuota {
  /** Compte sans quota (le propriétaire, servi par son abonnement). */
  unlimited: boolean;
  /** Candidatures aidées par l'IA par mois, d'après le plan. */
  limit: number;
  aided: string[];
}

/**
 * `ai` : l'IA aidera. `rules` : hors quota — règles seules. `none` : formulaire que le copilote
 * ne connaît pas, il n'y appelle jamais l'IA (et n'y consomme rien). `unknown` : quota illisible.
 */
export type QueueAi = "ai" | "rules" | "none" | "unknown";
export interface PlannedRow extends QueueRow {
  ai: QueueAi;
}

export interface AiPlan {
  /** Le lot qui part (`MAX_BATCH` au plus), chaque ligne avec ce qu'elle aura. */
  rows: PlannedRow[];
  withAi: number;
  rulesOnly: number;
  /** Unités restantes ce mois-ci AVANT ce lot ; null : sans quota, ou quota inconnu. */
  left: number | null;
}

export function aiPlan(rows: QueueRow[], quota: AiQuota | null): AiPlan {
  const lot = rows.slice(0, MAX_BATCH);
  if (!quota) return { rows: lot.map((r) => ({ ...r, ai: "unknown" as const })), withAi: 0, rulesOnly: 0, left: null };
  const aided = new Set(quota.aided);
  const left = quota.unlimited ? null : Math.max(0, quota.limit - aided.size);
  let remaining = left ?? Number.POSITIVE_INFINITY;
  const planned = lot.map((r): PlannedRow => {
    if (r.coverage !== "full") return { ...r, ai: "none" };
    if (quota.unlimited || aided.has(r.applicationId)) return { ...r, ai: "ai" };
    if (remaining <= 0) return { ...r, ai: "rules" };
    remaining -= 1;
    return { ...r, ai: "ai" };
  });
  const count = (ai: QueueAi): number => planned.filter((r) => r.ai === ai).length;
  return { rows: planned, withAi: count("ai"), rulesOnly: count("rules"), left };
}

const NEVER_REFUSED = "remplies quand même, jamais refusées";

/** La phrase à lire avant de partir ; null : rien à dire (sans quota, quota inconnu, aucun formulaire où l'IA sert). */
export function aiLine(plan: AiPlan, limit: number): string | null {
  const { withAi, rulesOnly, left } = plan;
  if (left === null || withAi + rulesOnly === 0) return null;
  const s = (n: number): string => (n > 1 ? "s" : "");
  const still = `L'IA aide encore ${left} candidature${s(left)} ce mois-ci (${limit} par mois avec ton abonnement)`;
  const rules = (n: number, which: string): string =>
    n > 1 ? `${which} seront remplies par les règles seules, sans IA — ${NEVER_REFUSED}.` : `${which} sera remplie par les règles seules, sans IA — remplie quand même, jamais refusée.`;
  if (rulesOnly === 0) {
    // Ce lot prend exactement ce qui reste : le dire. Sinon, une phrase courte suffit.
    const fresh = plan.rows.filter((r) => r.ai === "ai").length;
    if (left <= fresh) return `${still} : ${withAi > 1 ? `ces ${withAi} candidatures` : "celle-ci"}.`;
    return withAi > 1 ? `L'IA aide ces ${withAi} candidatures (il t'en reste ${left} ce mois-ci).` : `L'IA aide cette candidature (il t'en reste ${left} ce mois-ci).`;
  }
  if (withAi === 0) {
    return `Tu as utilisé tes ${limit} candidatures aidées par l'IA ce mois-ci : ${rules(rulesOnly, rulesOnly > 1 ? `ces ${rulesOnly} candidatures` : "cette candidature")}`;
  }
  // Des candidatures déjà aidées ce mois-ci gardent l'IA : elles ne sont pas forcément les premières.
  if (withAi !== left) {
    return `L'IA aide ${withAi} des ${withAi + rulesOnly} candidatures de cette file, chaque ligne le dit. ${rules(rulesOnly, rulesOnly > 1 ? `Les ${rulesOnly} autres` : "L'autre")}`;
  }
  const first = left > 1 ? `les ${left} premières de la file` : "la première de la file";
  return `${still} : ${first}. ${rules(rulesOnly, rulesOnly > 1 ? `Les ${rulesOnly} suivantes` : "La suivante")}`;
}
