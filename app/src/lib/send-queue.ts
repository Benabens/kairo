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
 *
 * Historique par entreprise (20/10) : une candidature avant la fin du délai de recandidature
 * (ou malgré une règle de saison) reste hors du lot — le copilote la demande à la personne, la
 * fiche la pose ; une candidature dans une entreprise où une autre est en cours est SIGNALÉE et
 * part quand même (double candidature : on prévient, on ne bloque pas).
 */
import { ficheActions } from "./actions";
import { AGGREGATOR_LABELS, aggregatorOf, FILLED_BY_COPILOT, loginFirst, notFilled, PLATFORM_LABELS, platformOfOffer, postingOf, profileStepAfterLogin, type Platform } from "./ats";
import { MAX_BATCH } from "./copilot";
import { isGreenhouse } from "./dossier";
import { heldLine, processOf, type CompanyProcess } from "./company-process";
import { doubleLine, offerMark, reapplyQuestion, standingOf, tooEarlyLine, type HistoryIndex, type OfferStanding, type PostingRule } from "./company-history";
import { employerCaps, employerKey, isSentStep } from "./employer-limit";
import type { OfferExpiry } from "./offer-health";
import { currentStepOf } from "./timeline";
import type { ApplicationEvent, ApplyStatus, OpportunityWithApplication } from "./types";

/**
 * `full` : plateforme que le copilote remplit en entier. `basics` : formulaire qu'il ne connaît
 * pas — l'essentiel seulement, après le oui de la personne pour ce site. `detour` : agrégateur
 * (LinkedIn, Indeed) — rien n'y est rempli, elle passe d'abord par le site de l'employeur.
 */
export type QueueCoverage = "full" | "basics" | "detour" | "none";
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
  /**
   * Le formulaire officiel d'une offre vue sur un agrégateur, quand il est connu (donné par la
   * personne, ou la même annonce tenue d'une page carrière — `lib/official-form.ts`).
   */
  official?: { url: string; source: string | null } | null;
  /** L'annonce est retirée (migration 125) : l'offre sort de la file. */
  expired?: OfferExpiry | null;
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
  /** La personne est déjà en process dans l'entreprise (126) : la ligne reste hors du lot. */
  inProcess?: CompanyProcess;
  /** Trop tôt pour repostuler (ou une candidature par saison déjà partie) : hors du lot, la fiche demande. */
  tooEarly?: OfferStanding;
  /** Une autre candidature est en cours dans l'entreprise : dit sur la ligne, elle part quand même. */
  double?: string;
  /** Ce que l'historique de l'entreprise dit d'autre (« refus le 12/03 pour SDE Intern ») : dit sur la ligne. */
  past?: string;
  dossier: QueueDossier;
  score: number | null;
  deadline: string | null;
}

const COVERAGE_RANK: Record<QueueCoverage, number> = { full: 0, basics: 1, detour: 2, none: 3 };
const DOSSIER_RANK: Record<QueueDossier, number> = { ready: 0, draft: 1, none: 2 };
/** Relevé du classement : l'annonce demande, preuve à l'appui, un niveau au-dessus du profil (`scraper/scoring/feasibility.py`). */
const OVER_LEVEL_FLAG = "niveau:trop-haut";

function coverageOf(opp: OpportunityWithApplication): Pick<QueueRow, "coverage" | "platform" | "platformId" | "login"> {
  if (isGreenhouse(opp)) return { coverage: "full", platform: PLATFORM_LABELS.greenhouse, platformId: "greenhouse", login: false };
  const posting = postingOf(opp.url);
  if (posting && FILLED_BY_COPILOT.includes(posting.provider)) return { coverage: "full", platform: PLATFORM_LABELS[posting.provider], platformId: posting.provider, login: false };
  const aggregator = aggregatorOf(opp.url);
  if (aggregator) return { coverage: "detour", platform: AGGREGATOR_LABELS[aggregator], platformId: null, login: false };
  // Ce que dit la SOURCE de l'offre d'abord : Eightfold sur le domaine de l'employeur ne se lit pas dans l'adresse.
  const platformId = platformOfOffer(opp);
  const coverage: QueueCoverage = notFilled(platformId) ? "none" : "basics";
  return { coverage, platform: PLATFORM_LABELS[platformId ?? "generic"], platformId, login: loginFirst(platformId) };
}

function dossierOf(status: ApplyStatus | null): QueueDossier {
  if (status === "approved" || status === "ready") return "ready";
  return status === "drafted" || status === "needs_human" ? "draft" : "none";
}

/** Retenue hors du lot : le plafond de l'employeur, une entreprise où la personne est déjà en process, ou trop tôt pour y repostuler. */
const isHeld = (r: QueueRow): boolean => Boolean(r.limit?.over || r.inProcess || r.tooEarly);

/** Où se range une ligne : ce qui part d'abord, l'agrégateur, le niveau trop haut, puis ce qui est retenu. */
const groupOf = (r: QueueRow): number => (isHeld(r) ? 3 : r.overLevel ? 2 : r.coverage === "detour" ? 1 : 0);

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

/**
 * Les candidatures de la file, dans l'ordre où les enchaîner. `tracked` : les cartes de l'écran.
 * `everything` : TOUTES les offres suivies du compte (autres espaces et archivées comprises) —
 * le plafond d'un employeur se compte sur elles, comme le fait le serveur ; défaut : `tracked`.
 * `processes` : les entreprises où le compte est déjà en process (`company_process_list`).
 * `history` : l'historique par entreprise du compte (`lib/company-history.ts`) et le jour.
 */
export function sendQueue(
  tracked: OpportunityWithApplication[],
  events: Record<string, ApplicationEvent[]>,
  facts: QueueFacts = {},
  everything: OpportunityWithApplication[] = tracked,
  processes: readonly CompanyProcess[] = [],
  history: { index: HistoryIndex; today: string; rules?: Readonly<Record<string, PostingRule>> } | null = null,
): QueueRow[] {
  const caps = employerCaps(
    everything.flatMap((opp) =>
      opp.application ? [{ company: opp.company, applyLimit: facts[opp.id]?.applyLimit, sent: isSentStep(currentStepOf(opp.application, events[opp.application.id] ?? [])) }] : [],
    ),
  );
  const rows: QueueRow[] = [];
  for (const opp of tracked) {
    const app = opp.application;
    // Même règle que le bouton de la fiche : avant l'envoi, sur une annonce à l'adresse sûre.
    if (!app || !ficheActions(opp, app, events[app.id] ?? [], { canLinkNetwork: false }).copilot) continue;
    // Le cloud est en train d'envoyer, ou a envoyé : ce n'est plus à enchaîner.
    if (app.applyStatus === "submitting" || app.applyStatus === "submitted") continue;
    // L'annonce est retirée (passe de nuit, 125) : plus rien à remplir.
    if (facts[opp.id]?.expired) continue;
    const inProcess = processOf(opp.company, processes);
    const standing = history ? standingOf(opp.company, opp.id, history.index, history.rules?.[opp.id], { title: opp.title, kind: opp.kind }) : null;
    const tooEarly = standing && reapplyQuestion(standing, history!.today) ? standing : null;
    const double = standing ? doubleLine(standing) : null;
    const mark = standing && !double && !tooEarly ? offerMark(standing, history!.today) : null;
    const past = mark ? `${mark.text.charAt(0).toLowerCase()}${mark.text.slice(1)}` : null;
    rows.push({
      id: opp.id,
      applicationId: app.id,
      title: opp.title,
      company: opp.company,
      // Offre d'agrégateur au formulaire officiel connu : c'est lui que le copilote ouvrira.
      ...coverageOf(facts[opp.id]?.official ? { ...opp, url: facts[opp.id]!.official!.url, source: facts[opp.id]!.official!.source ?? "" } : opp),
      overLevel: facts[opp.id]?.rankFlags?.includes(OVER_LEVEL_FLAG) ?? false,
      dossier: dossierOf(app.applyStatus),
      score: opp.score,
      deadline: opp.deadline,
      ...(inProcess ? { inProcess } : {}),
      ...(tooEarly ? { tooEarly } : {}),
      ...(double ? { double } : {}),
      ...(past ? { past } : {}),
    });
  }
  rows.sort((a, b) => groupOf(a) - groupOf(b) || byPriority(a, b));
  // Le plafond d'un employeur : ses mieux classées prennent les places qui restent, les autres attendent.
  const taken = new Map<string, number>();
  for (const row of rows) {
    if (row.inProcess || row.tooEarly) continue; // déjà retenue : elle ne prend pas de place sous le plafond
    const employer = employerKey(row.company);
    const cap = caps.get(employer);
    if (!cap) continue;
    const used = taken.get(employer) ?? 0;
    row.limit = { max: cap.max, quote: cap.quote, sent: cap.sent, over: cap.sent + used >= cap.max };
    if (!row.limit.over) taken.set(employer, used + 1);
  }
  return rows.sort((a, b) => groupOf(a) - groupOf(b) || byPriority(a, b));
}

/** Ce qui peut partir : tout sauf ce que le plafond d'un employeur ou un process en cours retient. */
const sendable = (rows: QueueRow[]): QueueRow[] => rows.filter((r) => !isHeld(r));

/**
 * Ce qui part maintenant (un lot : `MAX_BATCH` au plus), combien attendent le tour suivant, et
 * combien le plafond d'un employeur retient hors de la file (`held`).
 */
export function queuePlan(rows: QueueRow[]): { now: string[]; later: number; held: number } {
  const open = sendable(rows);
  return { now: open.slice(0, MAX_BATCH).map((r) => r.applicationId), later: Math.max(0, open.length - MAX_BATCH), held: rows.length - open.length };
}

/** Les lignes retenues (plafond d'un employeur, process en cours) : montrées, jamais ouvertes par la file. */
export function heldRows(rows: QueueRow[]): QueueRow[] {
  return rows.filter(isHeld);
}

/** La file en une phrase : ce qui part, pas ce que le plafond d'un employeur retient. */
export function queueSummary(all: QueueRow[]): string {
  const rows = sendable(all);
  const n = rows.length;
  if (n === 0) {
    const held = all.length;
    if (held === 0) return "Aucune candidature à enchaîner : ajoute des offres à ta Wishlist.";
    const waits = `${held} candidature${held > 1 ? "s attendent" : " attend"}`;
    return all.every((r) => r.limit?.over)
      ? `Rien à enchaîner : ${waits} derrière le plafond de ${held > 1 ? "leur" : "son"} employeur.`
      : `Rien à enchaîner : ${waits} hors de la file.`;
  }
  const full = rows.filter((r) => r.coverage === "full").length;
  const head = `${n} candidature${n > 1 ? "s" : ""} prête${n > 1 ? "s" : ""} à enchaîner`;
  const filled = "sur une plateforme que le copilote remplit en entier";
  if (full === 0) return `${head}. Le copilote y remplit l'essentiel, le reste est à toi.`;
  if (full === n) return `${head}, ${n > 1 ? "toutes " : ""}${filled}.`;
  return `${head}, dont ${full} ${filled}.`;
}

/** Ce que le site demande à la personne avant le formulaire, en mots ; null : rien (`lib/ats.ts`, `LOGIN_FIRST`). */
function loginNote(row: QueueRow): string | null {
  if (!row.login) return null;
  return profileStepAfterLogin(row.platformId) ? "connexion requise, puis 1 clic de toi" : "connexion requise";
}

/**
 * Ce qu'une ligne dit de sa candidature : où elle se remplit, ce que le site demande d'abord, où
 * en est son dossier, si l'IA n'y sera pas — et ce qui la fait passer derrière.
 */
export function queueRowNote(row: QueueRow | PlannedRow): string {
  if (row.inProcess) return `Hors file · ${heldLine(row.inProcess)}`;
  if (row.tooEarly) return `Hors file · ${tooEarlyLine(row.tooEarly)}`;
  if (row.limit?.over) return `Hors file · ${row.company.trim()} accepte ${row.limit.max} candidature${row.limit.max > 1 ? "s" : ""} au plus`;
  const parts: string[] = [row.platform];
  if (row.coverage === "detour") parts.push("passe par le site de l'employeur");
  else if (row.coverage === "basics") parts.push(...[loginNote(row), "l'essentiel seulement"].filter((p): p is string => p !== null));
  else if (row.coverage === "none") parts.push(...[loginNote(row), "pas encore pris en charge, à remplir toi-même"].filter((p): p is string => p !== null));
  else {
    if (row.dossier !== "none") parts.push(row.dossier === "ready" ? "dossier prêt" : "dossier à compléter");
    if ("ai" in row && row.ai === "rules") parts.push("règles seules, sans IA");
  }
  if (row.overLevel) parts.push("niveau demandé au-dessus du tien");
  if (row.double) parts.push(row.double);
  if (row.past) parts.push(row.past);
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
