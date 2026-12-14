/**
 * Administration du propriétaire (/admin) — règles pures, sans réseau : état de l'abonnement d'un
 * compte, part mensuelle d'un abonnement Stripe, MRR, churn du mois, marge, libellés. Vocabulaire :
 * CONTEXT.md § Exploitation. Les données viennent des RPC gardées de la migration 241 et de Stripe.
 */

/** 1 € = 1,1206 $ (BCE, taux de référence retenu dans docs/PRICING-COSTS.md). */
export const USD_PER_EUR = 1.1206;
/** Plafond mensuel de dépense d'IA du worker (`KAIRO_SPEND_CAP_USD`, 50 $ par défaut : scoring/plans.py). */
export const DEFAULT_SPEND_CAP_USD = 50;

export function spendCapUsd(raw: string | undefined): number {
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : DEFAULT_SPEND_CAP_USD;
}

// ---------------------------------------------------------------------------------------------
// État de l'abonnement
// ---------------------------------------------------------------------------------------------
export type SubscriptionState = "active" | "gifted" | "cancel_scheduled" | "payment_failed" | "canceled" | "none";

export const STATE_LABELS: Record<SubscriptionState, string> = {
  active: "Actif",
  gifted: "Offert",
  cancel_scheduled: "Résiliation prévue",
  payment_failed: "Paiement échoué",
  canceled: "Annulé",
  none: "Aucun",
};

/** Ton de la pastille : la couleur dit l'état (DESIGN.md, « couleur = information »). */
export const STATE_TONES: Record<SubscriptionState, "ok" | "warn" | "fail" | "none"> = {
  active: "ok",
  gifted: "ok",
  cancel_scheduled: "warn",
  payment_failed: "fail",
  canceled: "none",
  none: "none",
};

export interface SubscriptionFacts {
  /** Statut Stripe recopié par le webhook (`subscription.status`), `none` sans ligne. */
  status: string;
  cancelAtPeriodEnd: boolean;
  /** Remise de 100 % en cours chez Stripe (mois offerts sur un abonnement qui paie). */
  fullyDiscounted?: boolean;
}

export function subscriptionState(facts: SubscriptionFacts): SubscriptionState {
  switch (facts.status) {
    case "past_due":
    case "unpaid":
    case "incomplete":
      return "payment_failed";
    case "trialing":
      // Kairo ne vend aucun essai : un abonnement en essai vient de mois offerts.
      return "gifted";
    case "active":
      if (facts.cancelAtPeriodEnd) return "cancel_scheduled";
      return facts.fullyDiscounted ? "gifted" : "active";
    case "canceled":
    case "incomplete_expired":
      return "canceled";
    default:
      return "none";
  }
}

// ---------------------------------------------------------------------------------------------
// Stripe : part mensuelle, MRR, churn
// ---------------------------------------------------------------------------------------------
export interface StripeItem {
  unitAmountCents: number;
  quantity: number;
  interval: "day" | "week" | "month" | "year";
  intervalCount: number;
}

export interface StripeSubscriptionFacts {
  id: string;
  customerId: string;
  userId: string | null;
  status: string;
  startedAt: number; // secondes
  endedAt: number | null;
  items: StripeItem[];
  percentOff: number | null;
  amountOffCents: number | null;
  discountEnd: number | null;
  /** Abonnement créé par « Offrir des mois » à un compte sans abonnement (jamais payé). */
  adminGift: boolean;
}

function monthsPer(item: StripeItem): number {
  const n = Math.max(1, item.intervalCount);
  switch (item.interval) {
    case "year":
      return 12 * n;
    case "week":
      return (12 / 52) * n;
    case "day":
      return (12 / 365) * n;
    default:
      return n;
  }
}

/** Remise encore en cours à `now` (secondes) ? */
function discountRunning(sub: StripeSubscriptionFacts, now: number): boolean {
  return (sub.percentOff !== null || sub.amountOffCents !== null) && (sub.discountEnd === null || sub.discountEnd > now);
}

export function fullyDiscounted(sub: StripeSubscriptionFacts, now: number): boolean {
  return discountRunning(sub, now) && (sub.percentOff ?? 0) >= 100;
}

/**
 * Part mensuelle d'un abonnement qui paie, remise en cours déduite, en centimes (79 € par an
 * comptent 658). Un abonnement en essai (mois offerts), résilié ou impayé compte zéro.
 */
export function monthlyShareCents(sub: StripeSubscriptionFacts, now: number): number {
  if (sub.adminGift || (sub.status !== "active" && sub.status !== "past_due")) return 0;
  let total = 0;
  for (const item of sub.items) {
    const months = monthsPer(item);
    let perMonth = (item.unitAmountCents * Math.max(1, item.quantity)) / months;
    if (discountRunning(sub, now)) {
      if (sub.percentOff !== null) perMonth *= Math.max(0, 1 - sub.percentOff / 100);
      // Une remise en montant s'applique à chaque facture : sa part mensuelle suit le rythme.
      else if (sub.amountOffCents !== null) perMonth -= sub.amountOffCents / months;
    }
    total += Math.max(0, perMonth);
  }
  return Math.round(total);
}

export function mrrCents(subs: StripeSubscriptionFacts[], now: number): number {
  return subs.reduce((sum, s) => sum + monthlyShareCents(s, now), 0);
}

export interface Churn {
  ended: number;
  atStart: number;
  /** Fraction (0,05 = 5 %), `null` sans abonnement en cours le 1er. */
  rate: number | null;
}

/**
 * Churn du mois : abonnements terminés depuis le 1er, parmi ceux qui étaient en cours le 1er.
 * Les mois offerts à un compte sans abonnement n'en font pas partie (jamais payés), ni un essai de
 * paiement resté incomplet.
 */
export function churnOfMonth(subs: StripeSubscriptionFacts[], monthStart: number): Churn {
  const counted = subs.filter((s) => !s.adminGift && s.status !== "incomplete" && s.status !== "incomplete_expired");
  const atStart = counted.filter((s) => s.startedAt < monthStart && (s.endedAt === null || s.endedAt >= monthStart));
  const ended = atStart.filter((s) => s.endedAt !== null && s.endedAt >= monthStart).length;
  return { ended, atStart: atStart.length, rate: atStart.length ? ended / atStart.length : null };
}

/**
 * Une ligne `subscription` enrichie par le webhook (migration 245) : le montant de la période, son
 * rythme, la remise en cours, les dates. Dates en secondes. Le SQL (`kairo_private.subscription_share_cents`,
 * `admin_overview()`) applique la même règle que `monthlyShareCents` à ces colonnes.
 */
export interface AdminSubscriptionRow {
  status: string;
  /** Prix d'une période, avant remise, en centimes ; null tant que le webhook ou le rattrapage ne l'a pas écrit. */
  amountCents: number | null;
  interval: StripeItem["interval"] | null;
  percentOff: number | null;
  amountOffCents: number | null;
  discountEnd: number | null;
  /** Abonnement offert par « Offrir des mois » à un compte sans abonnement (`metadata.gift = admin`). */
  gift: boolean;
  startedAt: number | null;
  endedAt: number | null;
}

/** La ligne vue comme un abonnement Stripe : MRR, churn et mois offerts gardent une seule règle. */
export function factsFromRow(row: AdminSubscriptionRow): StripeSubscriptionFacts {
  return {
    id: "",
    customerId: "",
    userId: null,
    status: row.status,
    // Sans date de début, l'abonnement est compté comme commencé « maintenant » (hors du stock du 1er).
    startedAt: row.startedAt ?? Number.MAX_SAFE_INTEGER,
    endedAt: row.endedAt,
    items: row.amountCents === null ? [] : [{ unitAmountCents: row.amountCents, quantity: 1, interval: row.interval ?? "month", intervalCount: 1 }],
    percentOff: row.percentOff,
    amountOffCents: row.amountOffCents,
    discountEnd: row.discountEnd,
    adminGift: row.gift,
  };
}

/** « mensuel » ou « annuel » pour un abonnement Stripe en cours ; null s'il est terminé ou inconnu. */
export function intervalLabel(sub: StripeSubscriptionFacts | null): "mensuel" | "annuel" | null {
  if (!sub || sub.endedAt !== null) return null;
  if (sub.items.some((i) => i.interval === "year")) return "annuel";
  if (sub.items.some((i) => i.interval === "month")) return "mensuel";
  return null;
}

/** Début du mois UTC en cours, en secondes (comme la base : `date_trunc('month', now() at time zone 'utc')`). */
export function monthStartSeconds(now: Date): number {
  return Math.floor(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1) / 1000);
}

// ---------------------------------------------------------------------------------------------
// Coût, revenu, marge
// ---------------------------------------------------------------------------------------------
export function usdToEurCents(usd: number): number {
  return Math.round((usd * 100) / USD_PER_EUR);
}

/** Marge en centimes d'euro : revenu moins coût IA converti, sur le même horizon. */
export function marginCents(revenueCents: number, costUsd: number): number {
  return revenueCents - usdToEurCents(costUsd);
}

/**
 * Coût d'IA du mois d'un compte rapporté à son revenu mensuel, en euros des deux côtés (0,44 = l'IA
 * coûte 44 % de ce qu'il paie ; > 1 = en perte). `null` sans revenu : un compte offert ne se divise pas.
 * Même calcul que `admin_overview() -> cost_ratio_top`.
 */
export function costRevenueRatio(costUsd: number, revenueCents: number): number | null {
  return revenueCents > 0 ? usdToEurCents(costUsd) / revenueCents : null;
}

export interface SpendProjection {
  projectedUsd: number;
  daysLeft: number;
  /** La projection atteint le plafond du mois. */
  alert: boolean;
}

/**
 * « Fin du mois, à ce rythme » : dépense du mois + moyenne des 7 derniers jours × jours restants
 * (jours civils UTC après aujourd'hui). Même règle que `admin_overview() -> ai.projection` (SQL `kairo_private.spend_projection`).
 */
export function spendProjection(input: { spentUsd: number; last7DaysUsd: number; now: Date }, capUsd: number): SpendProjection {
  const d = input.now;
  const lastDay = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  const daysLeft = lastDay - d.getUTCDate();
  const projectedUsd = input.spentUsd + (input.last7DaysUsd / 7) * daysLeft;
  return { projectedUsd, daysLeft, alert: projectedUsd >= capUsd };
}

// ---------------------------------------------------------------------------------------------
// Mouvements du MRR et variations
// ---------------------------------------------------------------------------------------------
/** Les six mouvements de ChartMogul (docs/plans/admin-v2-recherche.md § a). */
export type MrrMovement = "new" | "expansion" | "contraction" | "churn" | "reactivation" | "neutral";

export const MOVEMENT_LABELS: Record<MrrMovement, string> = {
  new: "Nouveaux",
  reactivation: "Revenus",
  churn: "Départs",
  expansion: "Hausses",
  contraction: "Baisses",
  neutral: "Sans effet",
};

/**
 * Mouvement d'un compte quand sa part mensuelle passe de `before` à `after` (centimes). `hadPaid` : le
 * compte a déjà eu une part positive (un retour est une réactivation, pas un nouveau). Même règle que
 * `kairo_private.mrr_movement` (245), qui l'écrit dans `subscription_mrr_event`.
 */
export function mrrMovement(before: number, after: number, hadPaid: boolean): MrrMovement {
  if (before === after) return "neutral";
  if (before === 0) return hadPaid ? "reactivation" : "new";
  if (after === 0) return "churn";
  return after > before ? "expansion" : "contraction";
}

export interface DayFigures {
  paying: number;
  mrrCents: number;
}

/** Ce qui a changé depuis l'instantané d'hier (`admin_daily`) ; `null` sans instantané. */
export function sinceYesterday(yesterday: DayFigures | null, today: DayFigures): DayFigures | null {
  return yesterday ? { paying: today.paying - yesterday.paying, mrrCents: today.mrrCents - yesterday.mrrCents } : null;
}

const signed = (n: number, text: string): string => `${n < 0 ? "−" : "+"}${text}`;

/** « +1 abonné, +6,58 € de MRR » ; vide sans instantané d'hier. */
export function deltaLabel(delta: DayFigures | null): string {
  if (!delta) return "";
  const n = Math.abs(delta.paying);
  return `${signed(delta.paying, `${n} abonné${n > 1 ? "s" : ""}`)}, ${signed(delta.mrrCents, eur(Math.abs(delta.mrrCents)))} de MRR`;
}

// ---------------------------------------------------------------------------------------------
// Mois offerts
// ---------------------------------------------------------------------------------------------
export const GIFT_MONTHS = [1, 2, 3, 6, 12] as const;
export type GiftMonths = (typeof GIFT_MONTHS)[number];

export function giftMonths(raw: unknown): GiftMonths | null {
  const n = Number(raw);
  return (GIFT_MONTHS as readonly number[]).includes(n) ? (n as GiftMonths) : null;
}

/**
 * Comment offrir des mois à un compte : l'échéance de l'abonnement en cours repoussée d'autant
 * (`extend`, mensuel ou annuel, ses remises gardées — un coupon les remplacerait) ; un abonnement
 * offert qui s'arrête à son terme pour un compte sans abonnement en cours (`trial`).
 */
export type GiftMode = "extend" | "trial";

/** Statuts Stripe d'un abonnement qu'on prolonge plutôt que d'en ouvrir un second. */
export const GIFT_EXTENDS: ReadonlySet<string> = new Set(["active", "trialing", "past_due", "unpaid"]);

export function giftMode(sub: StripeSubscriptionFacts | null): GiftMode {
  return sub && sub.endedAt === null && GIFT_EXTENDS.has(sub.status) ? "extend" : "trial";
}

/** Fin d'une période prolongée de `months` mois (calendaire, UTC), en secondes. */
export function addMonths(fromSeconds: number, months: number): number {
  const d = new Date(fromSeconds * 1000);
  const target = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + months, 1, d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds()));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d.getUTCDate(), lastDay));
  return Math.floor(target.getTime() / 1000);
}

// ---------------------------------------------------------------------------------------------
// Travaux et journal
// ---------------------------------------------------------------------------------------------
export const JOB_LABELS: Record<string, string> = {
  score: "Notation",
  rescore: "Notation des offres",
  rerank: "Classement",
  requirements: "Lecture de l’annonce",
  deadlines: "Dates limites",
  agenda_extract: "Échéances",
  capture_extract: "Capture",
  cv_chat: "Discussion du CV",
  cv_jury: "Jury du CV",
  cv_sheet: "Fiche du CV",
  apply_plan: "Plan de candidature",
  apply_policy_read: "Règles de candidature",
  lab_contact: "Contact d’un labo",
  interview_reference: "Réponse de référence",
  mail_classify: "Tri du courrier",
  mail_gmail: "Lecture de Gmail",
  research_read: "Lecture d’un programme",
};

export function jobLabel(kind: string): string {
  return JOB_LABELS[kind] ?? "Autre travail";
}

/**
 * « Bloqué : notation des offres ». L'état vient avant le libellé : il parle du travail et n'a pas à
 * s'accorder avec un nom féminin ou pluriel (« Notation », « Dates limites »).
 */
export function jobTrouble(kind: string, state: "stuck" | "failed"): string {
  const label = jobLabel(kind);
  return `${state === "stuck" ? "Bloqué" : "En échec"} : ${label.charAt(0).toLowerCase()}${label.slice(1)}`;
}

export const REPLAY_MESSAGES: Record<string, string> = {
  requeued: "Remis en file.",
  already_open: "Un travail du même type est déjà en file pour ce compte.",
  no_access: "Ce compte n’a plus accès : rien n’a été remis en file.",
  not_replayable: "Ce travail est terminé ou en cours.",
  not_found: "Ce travail n’existe plus.",
};

/** Les interrupteurs que l'administration bascule (248) ; mêmes mots que `SWITCHES` (health.ts). */
const SWITCH_LABELS: Record<string, string> = {
  scan: "Recherche d’offres",
  ai_scoring: "Notation par l’IA",
  gmail_sync: "Courrier",
  mcp_write: "Écritures de Claude",
};

export function auditLabel(action: string, detail: Record<string, unknown>): string {
  switch (action) {
    case "gift_months": {
      const months = Number(detail.months);
      const n = Number.isFinite(months) && months > 0 ? `${months} mois offert${months > 1 ? "s" : ""}` : "Mois offerts";
      const how = detail.mode === "extend" ? "échéance repoussée" : detail.mode === "trial" ? "abonnement offert" : null;
      return how ? `${n} (${how})` : n;
    }
    case "account_delete":
      return detail.result === "failed" ? "Suppression du compte arrêtée, compte gardé" : "Suppression du compte demandée";
    case "block":
      return "Accès suspendu";
    case "unblock":
      return "Accès rendu";
    case "view_as_start":
      return "Vue lecture seule ouverte";
    case "view_as_stop":
      return "Vue lecture seule fermée";
    case "job_replay":
      return `Travail rejoué : ${jobLabel(String(detail.kind ?? ""))}`;
    case "switch_set":
      return `Interrupteur ${detail.enabled === true ? "rallumé" : "coupé"} : ${SWITCH_LABELS[String(detail.name)] ?? "inconnu"}`;
    default:
      return "Action";
  }
}

// ---------------------------------------------------------------------------------------------
// Formats
// ---------------------------------------------------------------------------------------------
const EUR = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" });
// « 2,46 $ » plutôt que « 2,46 $US » : l'écran ne montre que des dollars américains.
const USD = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "USD", currencyDisplay: "narrowSymbol" });

/** « 1 compte », « 3 comptes » : le nombre et son mot accordé (seule règle de l'admin). */
export function plural(n: number, one: string, many: string): string {
  return `${n} ${Math.abs(n) > 1 ? many : one}`;
}

/**
 * Une lecture qui échoue se dit en une phrase, à la place de ce qu'elle aurait montré : jamais un zéro,
 * jamais une liste vide. Le participe porte l'accord (« Le journal … lu », « Les suppressions … lues »).
 */
export function notRead(what: string, participle: "lu" | "lue" | "lus" | "lues"): string {
  const many = participle.endsWith("s");
  return `${what} ${many ? "n’ont" : "n’a"} pas pu être ${participle}. Recharge la page dans un instant.`;
}

/** La même chose pour ce que cette base ne sait pas encore lire (fonction absente) : ni vide, ni en panne. */
export function notYet(what: string, participle: "lu" | "lue" | "lus" | "lues"): string {
  return `${what} ${participle.endsWith("s") ? "ne sont pas encore lisibles" : "n’est pas encore lisible"} en base.`;
}

// ---------------------------------------------------------------------------------------------
// Les trois états d'un bloc (admin v3, finition 1). Une lecture de la base est LUE (même vide),
// ABSENTE de cette base (fonction pas encore créée) ou RATÉE. Un bloc raté le dit à sa place : jamais
// un zéro, jamais la phrase du vide.
// ---------------------------------------------------------------------------------------------
export type Reading<T> = { kind: "read"; value: T } | { kind: "missing" } | { kind: "failed" };
export type ReadKind = Reading<unknown>["kind"];
/** Ce qu'un bloc sans valeur peut dire : pas encore lisible dans cette base, ou lecture ratée. Jamais « vide ». */
export type Unread = Exclude<ReadKind, "read">;

/** La fonction n'existe pas (encore) dans cette base : PostgREST 202, Postgres 42883. */
const MISSING_CODES = new Set(["PGRST202", "42883"]);

/** Ce qu'une réponse de la base veut dire. Une erreur l'emporte toujours sur les données qui l'accompagnent. */
export function rpcReading(r: { data: unknown; error: { code?: string } | null }): Reading<unknown> {
  if (!r.error) return { kind: "read", value: r.data };
  return MISSING_CODES.has(r.error.code ?? "") ? { kind: "missing" } : { kind: "failed" };
}

export function mapReading<T, U>(r: Reading<T>, fn: (value: T) => U): Reading<U> {
  return r.kind === "read" ? { kind: "read", value: fn(r.value) } : r;
}

/** La valeur lue, sinon le repli. À n'utiliser que là où l'écran dit par ailleurs l'état de la lecture. */
export function readOr<T>(r: Reading<T>, fallback: T): T {
  return r.kind === "read" ? r.value : fallback;
}

/**
 * Pourquoi un bloc n'a pas sa valeur : la lecture a raté, sinon cette base ne l'a pas encore (fonction
 * absente, ou lue sans la partie attendue). À n'appeler que pour un bloc qui n'a rien à montrer.
 */
export function unreadOf(r: { kind: ReadKind }): Unread {
  return r.kind === "failed" ? "failed" : "missing";
}

/** La phrase d'un bloc non lu, selon la raison : une seule règle pour toute l'administration. */
export function unreadLine(kind: Unread, what: string, participle: "lu" | "lue" | "lus" | "lues"): string {
  return kind === "failed" ? notRead(what, participle) : notYet(what, participle);
}

/** Sous le tiret d'un chiffre sans valeur (une case de « Les chiffres » n'est pas un bloc : elle garde sa place). */
export function cellNote(kind: Unread): string {
  return kind === "failed" ? "lecture ratée, recharge la page" : "pas encore lisible en base";
}

/** Le scan tourne chaque jour : au-delà de 36 h sans passage, il est en retard. Jamais relevé : rien à affirmer. */
export const SCAN_LATE_MS = 36 * 3600 * 1000;
export function scanLate(lastScanAt: string | null, now: Date): boolean {
  return lastScanAt !== null && now.getTime() - new Date(lastScanAt).getTime() > SCAN_LATE_MS;
}

export function eur(cents: number): string {
  return EUR.format(cents / 100);
}

export function usd(amount: number): string {
  return USD.format(amount);
}

export function percent(rate: number | null): string {
  if (rate === null) return "—";
  return `${new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 1 }).format(rate * 100)}\u202f%`;
}

/** « il y a 3 j », « il y a 5 h », « à l'instant » ; « jamais » sans date. */
export function ago(iso: string | null, now: Date): string {
  if (!iso) return "jamais";
  const s = Math.max(0, (now.getTime() - new Date(iso).getTime()) / 1000);
  if (s < 90) return "à l’instant";
  if (s < 3600) return `il y a ${Math.round(s / 60)} min`;
  if (s < 86400) return `il y a ${Math.round(s / 3600)} h`;
  if (s < 86400 * 60) return `il y a ${Math.round(s / 86400)} j`;
  return `il y a ${Math.round(s / (86400 * 30))} mois`;
}

/** Source d'acquisition lisible (191) : « linkedin / social », « lien de Léa », ou `null`. */
export function sourceLabel(a: { source: string | null; medium: string | null; ref: string | null }): string | null {
  if (a.ref) return `lien ${a.ref}`;
  if (a.source && a.medium) return `${a.source} · ${a.medium}`;
  return a.source ?? null;
}
