/**
 * La file « À envoyer » (chantier 3) — module pur.
 *
 * La Wishlist que le copilote sait ouvrir, dans l'ordre où la traiter : la personne les enchaîne
 * une par une, relit, et envoie elle-même. La file ne décide de rien d'autre que l'ordre et ce
 * qui part : ce que le copilote remplit vraiment se décide sur la page, par le worker
 * (`docs/COPILOT-PLATFORMS.md`).
 *
 * Ordre (décision de Ben du 13/10, après le test réel Millennium) : la note du compte — déjà
 * corrigée par la faisabilité (`docs/RANKING.md`) — puis l'échéance. Passent derrière : les
 * agrégateurs (rien n'y est rempli), puis ce qui exige un niveau d'études au-dessus du profil,
 * puis ce que le plafond de candidatures d'un employeur retient hors du lot.
 */
import { ficheActions } from "./actions";
import { AGGREGATOR_LABELS, aggregatorOf, FILLED_BY_COPILOT, loginFirst, PLATFORM_LABELS, platformOfOffer, postingOf, type Platform } from "./ats";
import { MAX_BATCH } from "./copilot";
import { isGreenhouse } from "./dossier";
import { currentStepOf, type Step } from "./timeline";
import type { ApplicationEvent, ApplyStatus, OpportunityWithApplication } from "./types";

/**
 * `full` : plateforme que le copilote remplit en entier. `basics` : formulaire qu'il ne connaît
 * pas — l'essentiel seulement, après le oui de la personne pour ce site. `detour` : agrégateur
 * (LinkedIn, Indeed) — rien n'y est rempli, elle passe d'abord par le site de l'employeur.
 */
export type QueueCoverage = "full" | "basics" | "detour";
export type QueueDossier = "ready" | "draft" | "none";

/**
 * Ce que la file lit d'une offre en plus de sa carte (`fetchQueueFacts`) : les relevés du
 * classement du compte (`opportunity_user.rank_flags`, migration 092) et le plafond de
 * candidatures que l'annonce énonce (`opportunity.apply_limit`, migration 111 — citation
 * vérifiée). Absent : la file n'en dit rien.
 */
export interface OfferFacts {
  rankFlags?: string[];
  applyLimit?: { max: number; quote: string } | null;
}
export type QueueFacts = Record<string, OfferFacts>;

/** Le plafond de candidatures de l'employeur, vu de cette ligne. */
export interface QueueLimit {
  max: number;
  /** La phrase de l'annonce, mot pour mot. */
  quote: string;
  /** Candidatures déjà envoyées chez cet employeur. */
  sent: number;
  /** Au-delà du plafond : cette ligne reste hors du lot. */
  over: boolean;
}

export interface QueueRow {
  /** L'offre (clé du store, celle qui ouvre la fiche). */
  id: string;
  applicationId: string;
  title: string;
  company: string;
  coverage: QueueCoverage;
  /** Le nom à montrer : la plateforme, l'agrégateur, ou « Site de l'employeur ». */
  platform: string;
  /** La plateforme reconnue, si elle l'est (`platformOfOffer`). */
  platformId: Platform | null;
  /** Le site demande un compte candidat avant le formulaire : la personne se connecte, jamais le copilote. */
  login: boolean;
  /** L'annonce exige un niveau d'études au-dessus de celui du profil (`niveau:trop-haut`). */
  overLevel: boolean;
  /** Présent quand l'employeur plafonne ses candidatures. */
  limit?: QueueLimit;
  dossier: QueueDossier;
  score: number | null;
  deadline: string | null;
}

const COVERAGE_RANK: Record<QueueCoverage, number> = { full: 0, basics: 1, detour: 2 };
const DOSSIER_RANK: Record<QueueDossier, number> = { ready: 0, draft: 1, none: 2 };
/** Relevé du classement : l'annonce demande, preuve à l'appui, un niveau au-dessus du profil (`scraper/scoring/feasibility.py`). */
const OVER_LEVEL_FLAG = "niveau:trop-haut";
/** Une candidature partie chez l'employeur — refusée ou sans réponse, elle a compté. */
const SENT_STEPS: readonly Step[] = ["sent", "followed_up", "replied", "oa", "phone_screen", "tech_interview", "final_round", "offer", "rejected", "ghosted"];

function coverageOf(opp: OpportunityWithApplication): Pick<QueueRow, "coverage" | "platform" | "platformId" | "login"> {
  if (isGreenhouse(opp)) return { coverage: "full", platform: PLATFORM_LABELS.greenhouse, platformId: "greenhouse", login: false };
  const posting = postingOf(opp.url);
  if (posting && FILLED_BY_COPILOT.includes(posting.provider)) return { coverage: "full", platform: PLATFORM_LABELS[posting.provider], platformId: posting.provider, login: false };
  const aggregator = aggregatorOf(opp.url);
  if (aggregator) return { coverage: "detour", platform: AGGREGATOR_LABELS[aggregator], platformId: null, login: false };
  // Ce que dit la SOURCE de l'offre d'abord : Eightfold sur le domaine de l'employeur ne se lit pas dans l'adresse.
  const platformId = platformOfOffer(opp);
  return { coverage: "basics", platform: PLATFORM_LABELS[platformId ?? "generic"], platformId, login: loginFirst(platformId) };
}

function dossierOf(status: ApplyStatus | null): QueueDossier {
  if (status === "approved" || status === "ready") return "ready";
  return status === "drafted" || status === "needs_human" ? "draft" : "none";
}

/** Le même employeur, écrit comme ses annonces l'écrivent : casse et espaces ne comptent pas. */
const employerKey = (company: string): string => company.trim().replace(/\s+/g, " ").toLowerCase();

/** Où se range une ligne : ce qui part d'abord, l'agrégateur, le niveau trop haut, puis ce que le plafond retient. */
const groupOf = (r: QueueRow): number => (r.limit?.over ? 3 : r.overLevel ? 2 : r.coverage === "detour" ? 1 : 0);

function byPriority(a: QueueRow, b: QueueRow): number {
  return (
    // La meilleure note d'abord ; sans note : après les notées.
    (b.score ?? -1) - (a.score ?? -1) ||
    // Échéance la plus proche d'abord ; sans échéance : après.
    (a.deadline ?? "9999").localeCompare(b.deadline ?? "9999") ||
    // À égalité, ce qui se traite le plus vite.
    COVERAGE_RANK[a.coverage] - COVERAGE_RANK[b.coverage] ||
    DOSSIER_RANK[a.dossier] - DOSSIER_RANK[b.dossier] ||
    a.title.localeCompare(b.title)
  );
}

/** Les candidatures de la file, dans l'ordre où les enchaîner. */
export function sendQueue(tracked: OpportunityWithApplication[], events: Record<string, ApplicationEvent[]>, facts: QueueFacts = {}): QueueRow[] {
  const rows: QueueRow[] = [];
  /** Par employeur : candidatures déjà envoyées, et le plafond le plus strict lu dans une de ses annonces. */
  const sent = new Map<string, number>();
  const caps = new Map<string, { max: number; quote: string }>();
  for (const opp of tracked) {
    const app = opp.application;
    if (!app) continue;
    const employer = employerKey(opp.company);
    const cap = facts[opp.id]?.applyLimit;
    if (cap && cap.max >= 1 && cap.max < (caps.get(employer)?.max ?? Infinity)) caps.set(employer, cap);
    if (SENT_STEPS.includes(currentStepOf(app, events[app.id] ?? []))) sent.set(employer, (sent.get(employer) ?? 0) + 1);
    // Même règle que le bouton de la fiche : avant l'envoi, sur une annonce à l'adresse sûre.
    if (!ficheActions(opp, app, events[app.id] ?? [], { canLinkNetwork: false }).copilot) continue;
    // Le cloud est en train d'envoyer, ou a envoyé : ce n'est plus à enchaîner.
    if (app.applyStatus === "submitting" || app.applyStatus === "submitted") continue;
    rows.push({
      id: opp.id,
      applicationId: app.id,
      title: opp.title,
      company: opp.company,
      ...coverageOf(opp),
      overLevel: facts[opp.id]?.rankFlags?.includes(OVER_LEVEL_FLAG) ?? false,
      dossier: dossierOf(app.applyStatus),
      score: opp.score,
      deadline: opp.deadline,
    });
  }
  rows.sort((a, b) => groupOf(a) - groupOf(b) || byPriority(a, b));
  // Le plafond d'un employeur : ses mieux classées prennent les places qui restent, les autres attendent.
  const taken = new Map<string, number>();
  for (const row of rows) {
    const employer = employerKey(row.company);
    const cap = caps.get(employer);
    if (!cap) continue;
    const already = sent.get(employer) ?? 0;
    const used = taken.get(employer) ?? 0;
    row.limit = { ...cap, sent: already, over: already + used >= cap.max };
    if (!row.limit.over) taken.set(employer, used + 1);
  }
  return rows.sort((a, b) => groupOf(a) - groupOf(b) || byPriority(a, b));
}

/** Ce qui peut partir : tout sauf ce que le plafond d'un employeur retient. */
const sendable = (rows: QueueRow[]): QueueRow[] => rows.filter((r) => !r.limit?.over);

/**
 * Ce qui part maintenant (un lot : `MAX_BATCH` au plus), combien attendent le tour suivant, et
 * combien le plafond d'un employeur retient hors de la file (`held`).
 */
export function queuePlan(rows: QueueRow[]): { now: string[]; later: number; held: number } {
  const open = sendable(rows);
  return { now: open.slice(0, MAX_BATCH).map((r) => r.applicationId), later: Math.max(0, open.length - MAX_BATCH), held: rows.length - open.length };
}

/** Les lignes que le plafond d'un employeur retient : montrées, jamais ouvertes par la file. */
export function heldRows(rows: QueueRow[]): QueueRow[] {
  return rows.filter((r) => r.limit?.over);
}

/** La file en une phrase : ce qui part, pas ce que le plafond d'un employeur retient. */
export function queueSummary(all: QueueRow[]): string {
  const rows = sendable(all);
  const n = rows.length;
  if (n === 0) {
    const held = all.length;
    return held === 0
      ? "Aucune candidature à enchaîner : ajoute des offres à ta Wishlist."
      : `Rien à enchaîner : ${held} candidature${held > 1 ? "s attendent" : " attend"} derrière le plafond de ${held > 1 ? "leur" : "son"} employeur.`;
  }
  const full = rows.filter((r) => r.coverage === "full").length;
  const head = `${n} candidature${n > 1 ? "s" : ""} prête${n > 1 ? "s" : ""} à enchaîner`;
  const filled = "sur une plateforme que le copilote remplit en entier";
  if (full === 0) return `${head}. Le copilote y remplit l'essentiel, le reste est à toi.`;
  if (full === n) return `${head}, ${n > 1 ? "toutes " : ""}${filled}.`;
  return `${head}, dont ${full} ${filled}.`;
}

/**
 * Ce que le site demande à la personne avant le formulaire, en mots ; null : rien. Eightfold :
 * après la connexion, une étape « crée ton profil » dont elle clique elle-même le bouton
 * (test réel du 13/10).
 */
function loginNote(row: QueueRow): string | null {
  if (!row.login) return null;
  return row.platformId === "eightfold" ? "connexion requise, puis 1 clic de toi" : "connexion requise";
}

/**
 * Ce qu'une ligne dit de sa candidature : où elle se remplit, ce que le site demande d'abord, où
 * en est son dossier, si l'IA n'y sera pas — et ce qui la fait passer derrière.
 */
export function queueRowNote(row: QueueRow | PlannedRow): string {
  if (row.limit?.over) return `Hors file · ${row.company.trim()} accepte ${row.limit.max} candidature${row.limit.max > 1 ? "s" : ""} au plus`;
  const parts: string[] = [row.platform];
  if (row.coverage === "detour") parts.push("passe par le site de l'employeur");
  else if (row.coverage === "basics") parts.push(...[loginNote(row), "l'essentiel seulement"].filter((p): p is string => p !== null));
  else {
    if (row.dossier !== "none") parts.push(row.dossier === "ready" ? "dossier prêt" : "dossier à compléter");
    if ("ai" in row && row.ai === "rules") parts.push("règles seules, sans IA");
  }
  if (row.overLevel) parts.push("niveau demandé au-dessus du tien");
  // Le plafond d'un employeur se dit une fois, au-dessus de la file (`limitLine`) : une ligne qui part n'a pas à le répéter.
  return parts.join(" · ");
}

/**
 * Le plafond de candidatures d'un employeur, dit avant de partir ; null : aucun ne joue ici.
 * Un seul employeur est nommé (le premier de la file) : les lignes disent le reste.
 */
export function limitLine(rows: QueueRow[]): string | null {
  const first = rows.find((r) => r.limit);
  if (!first?.limit) return null;
  const { max, quote, sent } = first.limit;
  const same = rows.filter((r) => r.limit && employerKey(r.company) === employerKey(first.company));
  const going = same.filter((r) => !r.limit!.over).length;
  const waiting = same.length - going;
  const s = (n: number): string => (n > 1 ? "s" : "");
  const head = `${first.company.trim()} accepte ${max} candidature${s(max)} au plus (son annonce : « ${quote} »)${sent > 0 ? ` et tu en as déjà envoyé ${sent}` : ""}`;
  if (waiting === 0) return `${head}.`;
  const go = going === 0 ? "aucune ne part" : going === 1 ? "la mieux classée part" : `les ${going} mieux classées partent`;
  const wait = waiting === 1 ? "l'autre attend" : `les ${waiting} autres attendent`;
  return `${head} : ${go}, ${wait}. Pour en choisir d'autres, ouvre leur fiche ou retire-les de ta Wishlist.`;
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
  // Seul ce qui part compte : une candidature retenue par le plafond d'un employeur ne consomme rien.
  const lot = sendable(rows).slice(0, MAX_BATCH);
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
