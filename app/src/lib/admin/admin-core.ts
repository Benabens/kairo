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
  mail_classify: "Tri du courrier",
  mail_gmail: "Lecture de Gmail",
  research_read: "Lecture d’un programme",
};

export function jobLabel(kind: string): string {
  return JOB_LABELS[kind] ?? "Autre travail";
}

export const REPLAY_MESSAGES: Record<string, string> = {
  requeued: "Remis en file.",
  already_open: "Un travail du même type est déjà en file pour ce compte.",
  no_access: "Ce compte n’a plus accès : rien n’a été remis en file.",
  not_replayable: "Ce travail est terminé ou en cours.",
  not_found: "Ce travail n’existe plus.",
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

export function eur(cents: number): string {
  return EUR.format(cents / 100);
}

export function usd(amount: number): string {
  return USD.format(amount);
}

export function percent(rate: number | null): string {
  if (rate === null) return "—";
  return `${new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 1 }).format(rate * 100)} %`;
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
