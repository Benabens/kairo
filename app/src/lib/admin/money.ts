/**
 * Administration › Argent — règles pures, sans réseau : la courbe du revenu mensuel sur 90 jours, les
 * chiffres de tête (revenu mensuel, abonnés payants, par abonné, départs du mois, revenu perdu), « Ce qui
 * a changé » sur 30 jours, les listes nommées (renouvellements, paiements refusés, offerts) et la source
 * des abonnés. Données : `admin_overview() -> money` (245) et `admin_money_detail()` (247). Lecture
 * défensive : une clé absente donne un état vide, jamais une exception.
 */

import { eur, percent, plural, sourceLabel } from "./admin-core";

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : null);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const num = (v: unknown): number => {
  const n = typeof v === "number" ? v : Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
};

const DAY_MS = 86_400_000;
/** « 2026-12-11 » : le jour civil UTC (celui d'`admin_daily.day`). */
const isoDay = (ms: number): string => new Date(ms).toISOString().slice(0, 10);
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

// ---------------------------------------------------------------------------------------------
// Courbe : le revenu mensuel jour par jour
// ---------------------------------------------------------------------------------------------
export interface SeriesPoint {
  /** Jour civil UTC, « 2026-12-11 ». */
  day: string;
  /** Revenu mensuel ce jour-là (centimes) ; `null` sans relevé (jamais une valeur inventée). */
  cents: number | null;
}

export const SERIES_DAYS = 90;

/**
 * `days` jours finissant aujourd'hui (UTC), un point par jour, depuis les instantanés `admin_daily`
 * (`money.mrr_90d`). Aujourd'hui prend le revenu en direct quand il est connu : l'instantané du jour
 * n'est écrit qu'au résumé du matin.
 */
export function mrrSeries(rows: unknown, todayCents: number | null, now: Date, days = SERIES_DAYS): SeriesPoint[] {
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const byDay = new Map<string, number>();
  for (const r of arr(rows)) {
    const o = obj(r);
    const day = typeof o?.day === "string" ? o.day.slice(0, 10) : "";
    if (ISO_DAY.test(day)) byDay.set(day, num(o?.mrr_cents));
  }
  const out: SeriesPoint[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const day = isoDay(today - i * DAY_MS);
    out.push({ day, cents: byDay.get(day) ?? null });
  }
  if (todayCents !== null && out.length) out[out.length - 1].cents = todayCents;
  return out;
}

// ---------------------------------------------------------------------------------------------
// Chiffres de tête (`admin_overview() -> money`, 245)
// ---------------------------------------------------------------------------------------------
/** Mouvements du revenu mensuel (ChartMogul, sans « sans effet ») : 245, `subscription_mrr_event`. */
export const MOVEMENTS = ["new", "reactivation", "churn", "expansion", "contraction"] as const;
export type Movement = (typeof MOVEMENTS)[number];

export interface MoneyOverview {
  mrrCents: number;
  paying: number;
  gifted: number;
  paymentFailed: number;
  renewals30d: number;
  /** Revenu mensuel du 1er (dernière part écrite avant le mois, par compte). */
  mrrAtStartCents: number;
  /** Abonnements payants terminés depuis le 1er, parmi ceux en cours le 1er (`churnOfMonth`). */
  churn: { ended: number; atStart: number };
  /** Comptes par mouvement depuis le 1er. */
  monthMoves: Record<Movement, number>;
  /** Revenu mensuel perdu depuis le 1er : départs et baisses (centimes). */
  lostCents: number;
  /** Les instantanés des 90 derniers jours, bruts (`mrrSeries`). */
  series: unknown;
}

export function readMoney(raw: unknown): MoneyOverview | null {
  const m = obj(obj(raw)?.money);
  if (!m) return null;
  const churn = obj(m.churn);
  const monthMoves = Object.fromEntries(MOVEMENTS.map((k) => [k, 0])) as Record<Movement, number>;
  for (const r of arr(m.movements)) {
    const o = obj(r);
    const k = o?.movement;
    if (typeof k === "string" && (MOVEMENTS as readonly string[]).includes(k)) monthMoves[k as Movement] = num(o?.accounts);
  }
  return {
    mrrCents: num(m.mrr_cents),
    paying: num(m.paying),
    gifted: num(m.gifted),
    paymentFailed: num(m.payment_failed),
    renewals30d: num(m.renewals_30d),
    mrrAtStartCents: num(m.mrr_at_month_start_cents),
    churn: { ended: num(churn?.ended), atStart: num(churn?.at_start) },
    monthMoves,
    lostCents: num(m.revenue_lost_cents),
    series: m.mrr_90d,
  };
}

export interface MoneyFigure {
  key: "revenue" | "paying" | "arpu" | "churn" | "lost";
  label: string;
  value: string;
  sub: string;
  /** Définition exacte, au survol du libellé. */
  definition: string;
  tone: "none" | "warn" | "fail";
}

const signedEur = (cents: number): string => `${cents < 0 ? "−" : "+"}${eur(Math.abs(cents))}`;
const signedInt = (n: number): string => `${n < 0 ? "−" : "+"}${Math.abs(n)}`;
const WAIT_30 = "variation dès 30 jours de relevés";

/** « 1 départ, aucune baisse » / « aucun départ, 2 baisses ». */
function lossParts(m: MoneyOverview): string {
  const c = m.monthMoves.churn;
  const d = m.monthMoves.contraction;
  return `${c ? plural(c, "départ", "départs") : "aucun départ"}, ${d ? plural(d, "baisse", "baisses") : "aucune baisse"}`;
}

/** Les cinq chiffres de l'onglet, chacun avec sa comparaison ; `since` = variation sur 30 jours (`admin_daily`). */
export function moneyFigures(m: MoneyOverview, since: { paying: number; mrrCents: number } | null): MoneyFigure[] {
  const { ended, atStart } = m.churn;
  const lost: Pick<MoneyFigure, "value" | "sub" | "tone"> =
    m.lostCents <= 0
      ? { value: "aucun", sub: "ni départ ni baisse ce mois-ci", tone: "none" }
      : m.mrrAtStartCents > 0
        ? { value: eur(m.lostCents), sub: `${percent(m.lostCents / m.mrrAtStartCents)} du revenu du 1er · ${lossParts(m)}`, tone: "warn" }
        : { value: eur(m.lostCents), sub: lossParts(m), tone: "warn" };
  return [
    {
      key: "revenue",
      label: "Revenu mensuel",
      value: eur(m.mrrCents),
      sub: since ? `${signedEur(since.mrrCents)} sur 30 jours` : WAIT_30,
      definition: "Part mensuelle des abonnements payants, remises déduites : 79 € par an comptent 6,58 €. Les mois offerts comptent zéro.",
      tone: "none",
    },
    {
      key: "paying",
      label: "Abonnés payants",
      value: String(m.paying),
      sub: !since ? WAIT_30 : since.paying === 0 ? "stable sur 30 jours" : `${signedInt(since.paying)} sur 30 jours`,
      definition: "Comptes dont l’abonnement rapporte quelque chose ce mois-ci (paiement refusé compris, mois offerts exclus).",
      tone: "none",
    },
    {
      key: "arpu",
      label: "Par abonné",
      value: m.paying > 0 ? eur(Math.round(m.mrrCents / m.paying)) : "—",
      sub: m.paying > 0 ? "par mois" : "aucun abonné payant",
      definition: "Revenu mensuel divisé par le nombre d’abonnés payants.",
      tone: "none",
    },
    {
      key: "churn",
      label: "Départs du mois",
      value: atStart > 0 ? `${ended} sur ${atStart}` : "—",
      sub: atStart > 0 ? `${percent(ended / atStart)} des abonnés du 1er` : "aucun abonné payant le 1er",
      definition:
        "Abonnements payants terminés depuis le 1er, parmi ceux en cours le 1er. Les nouveaux du mois n’entrent pas dans le compte ; un réabonnement dans le mois efface le départ.",
      tone: "none",
    },
    {
      key: "lost",
      label: "Revenu perdu du mois",
      ...lost,
      definition: "Revenu mensuel perdu depuis le 1er (départs et baisses) ; dessous, sa part du revenu mensuel du 1er.",
    },
  ];
}

// ---------------------------------------------------------------------------------------------
// Les listes nommées (`admin_money_detail()`, 247)
// ---------------------------------------------------------------------------------------------
const str = (v: unknown): string | null => (typeof v === "string" && v ? v : null);

export interface MovementRow {
  accountId: string;
  /** `null` : compte supprimé depuis (l'historique des mouvements lui survit). */
  email: string | null;
  at: string;
  movement: Movement;
  beforeCents: number;
  afterCents: number;
}

export interface RenewalRow {
  userId: string;
  email: string | null;
  renewsAt: string;
  /** Prix de l'année avant remise (centimes). */
  amountCents: number;
}

export interface FailedRow {
  userId: string;
  email: string | null;
  /** Statut Stripe : past_due, unpaid, incomplete. */
  status: string;
  shareCents: number;
}

export interface GiftRow {
  userId: string;
  email: string | null;
  /** Fin de la gratuité ; `null` : remise sans date de fin. */
  endsAt: string | null;
  /** « gift » : mois offerts par l'administration ; « trial » : essai ; « discount » : remise de 100 %. */
  how: "gift" | "trial" | "discount";
}

export interface SourceRow {
  source: string | null;
  medium: string | null;
  ref: string | null;
  shareCents: number;
}

export interface MoneyDetail {
  movements: MovementRow[];
  renewals: RenewalRow[];
  paymentFailed: FailedRow[];
  gifts: GiftRow[];
  sources: SourceRow[];
}

const byDateAsc = <T>(get: (x: T) => string | null) => (a: T, b: T): number => {
  const x = get(a);
  const y = get(b);
  if (x === y) return 0;
  if (x === null) return 1;
  if (y === null) return -1;
  return x < y ? -1 : 1;
};

export function readMoneyDetail(raw: unknown): MoneyDetail | null {
  const d = obj(raw);
  if (!d) return null;
  const rows = (k: string): Obj[] => arr(d[k]).map(obj).filter((o): o is Obj => o !== null);
  return {
    movements: rows("movements_30d").flatMap((o) => {
      const movement = o.movement;
      const accountId = str(o.account_id);
      const at = str(o.at);
      if (!accountId || !at || typeof movement !== "string" || !(MOVEMENTS as readonly string[]).includes(movement)) return [];
      return [{ accountId, email: str(o.email), at, movement: movement as Movement, beforeCents: num(o.mrr_before), afterCents: num(o.mrr_after) }];
    }),
    renewals: rows("renewals")
      .flatMap((o) => {
        const userId = str(o.user_id);
        const renewsAt = str(o.current_period_end);
        return userId && renewsAt ? [{ userId, email: str(o.email), renewsAt, amountCents: num(o.amount_cents) }] : [];
      })
      .sort(byDateAsc((r) => r.renewsAt)),
    paymentFailed: rows("payment_failed").flatMap((o) => {
      const userId = str(o.user_id);
      return userId ? [{ userId, email: str(o.email), status: str(o.status) ?? "past_due", shareCents: num(o.share_cents) }] : [];
    }),
    gifts: rows("gifts")
      .flatMap((o) => {
        const userId = str(o.user_id);
        if (!userId) return [];
        const how: GiftRow["how"] = o.gift === true ? "gift" : o.status === "trialing" ? "trial" : "discount";
        return [{ userId, email: str(o.email), endsAt: str(o.gift_ends_at), how }];
      })
      .sort(byDateAsc((g) => g.endsAt)),
    sources: rows("paying_sources").map((o) => ({ source: str(o.source), medium: str(o.medium), ref: str(o.ref), shareCents: num(o.share_cents) })),
  };
}

// ---------------------------------------------------------------------------------------------
// « Ce qui a changé » : cinq lignes qui déplient leurs comptes
// ---------------------------------------------------------------------------------------------
export const MOVEMENT_ROW_LABELS: Record<Movement, string> = {
  new: "Nouveaux",
  reactivation: "Réactivations",
  churn: "Départs",
  expansion: "Hausses",
  contraction: "Baisses",
};

export interface MovementItem {
  accountId: string;
  email: string | null;
  /** Le dernier mouvement de ce type pour ce compte. */
  at: string;
  deltaCents: number;
}

export interface MovementGroup {
  movement: Movement;
  label: string;
  accounts: number;
  deltaCents: number;
  items: MovementItem[];
}

/** Un groupe par mouvement (ordre fixe, même vide) ; un compte = une ligne par mouvement, ses montants additionnés. */
export function groupMovements(rows: MovementRow[]): { groups: MovementGroup[]; total: { accounts: number; deltaCents: number } } {
  const groups = MOVEMENTS.map((movement) => {
    const byAccount = new Map<string, MovementItem>();
    for (const r of rows) {
      if (r.movement !== movement) continue;
      const prev = byAccount.get(r.accountId);
      const delta = r.afterCents - r.beforeCents;
      byAccount.set(r.accountId, {
        accountId: r.accountId,
        email: prev?.email ?? r.email,
        at: prev && prev.at > r.at ? prev.at : r.at,
        deltaCents: (prev?.deltaCents ?? 0) + delta,
      });
    }
    const items = [...byAccount.values()].sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
    return { movement, label: MOVEMENT_ROW_LABELS[movement], accounts: items.length, deltaCents: items.reduce((s, i) => s + i.deltaCents, 0), items };
  });
  return {
    groups,
    total: {
      accounts: new Set(rows.map((r) => r.accountId)).size,
      deltaCents: groups.reduce((s, g) => s + g.deltaCents, 0),
    },
  };
}

// ---------------------------------------------------------------------------------------------
// D'où viennent les abonnés
// ---------------------------------------------------------------------------------------------
export function payingSources(rows: SourceRow[]): { label: string; accounts: number; mrrCents: number }[] {
  const by = new Map<string, { label: string; accounts: number; mrrCents: number }>();
  for (const r of rows) {
    const label = sourceLabel(r) ?? "Direct ou inconnue";
    const cur = by.get(label) ?? { label, accounts: 0, mrrCents: 0 };
    cur.accounts += 1;
    cur.mrrCents += r.shareCents;
    by.set(label, cur);
  }
  return [...by.values()].sort((a, b) => b.accounts - a.accounts || b.mrrCents - a.mrrCents || a.label.localeCompare(b.label));
}

// ---------------------------------------------------------------------------------------------
// Courbe : axe et tronçons
// ---------------------------------------------------------------------------------------------
/** Pas « ronds » de l'axe, en euros. */
const NICE_STEPS_EUR = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 2500, 5000, 10000, 20000, 50000];

/** Graduations de l'axe du revenu (centimes), de zéro au premier pas rond au-dessus du maximum, 4 intervalles au plus. */
export function chartTicks(maxCents: number): number[] {
  const maxEur = Math.max(0, maxCents) / 100;
  if (maxEur <= 0) return [0, 1000];
  const step = NICE_STEPS_EUR.find((s) => Math.ceil(maxEur / s) <= 4) ?? Math.ceil(maxEur / 4);
  const n = Math.max(1, Math.ceil(maxEur / step));
  return Array.from({ length: n + 1 }, (_, i) => i * step * 100);
}

/** Les suites de jours relevés, en index [début, fin] : un jour sans relevé coupe la ligne. */
export function seriesRuns(points: SeriesPoint[]): [number, number][] {
  const runs: [number, number][] = [];
  let start = -1;
  points.forEach((p, i) => {
    if (p.cents === null) {
      if (start >= 0) runs.push([start, i - 1]);
      start = -1;
    } else if (start < 0) start = i;
  });
  if (start >= 0) runs.push([start, points.length - 1]);
  return runs;
}

/**
 * Ce que dit la courbe quand elle n'a rien à tracer : aucun relevé, ou aucun tronçon de deux jours (un
 * relevé isolé est un point, pas une tendance). `null` : il y a une courbe, elle parle seule.
 */
export function curveNote(points: SeriesPoint[]): string | null {
  const runs = seriesRuns(points);
  if (runs.length === 0) return `Aucun relevé sur ces ${points.length} jours.`;
  if (runs.some(([a, b]) => b > a)) return null;
  return "Pas encore de courbe. Elle se trace dès deux jours de relevés qui se suivent.";
}

// ---------------------------------------------------------------------------------------------
// Détail des paiements (Stripe, à la demande)
// ---------------------------------------------------------------------------------------------
/** Ouverture des paiements : le détail Stripe part de ce jour (UTC), et le dit. */
export const PAYMENTS_SINCE = "2026-10-01";

/** Un montant daté (`at` en secondes Unix), tel que Stripe le donne. */
export interface DatedCents {
  at: number;
  cents: number;
}

export interface PaymentMonth {
  /** « 2026-12 » (mois UTC). */
  month: string;
  paidCents: number;
  payments: number;
  refundedCents: number;
}

/** Encaissé (factures payées) et remboursé, par mois, le plus récent d'abord. `at` en secondes Unix. */
export function paymentsByMonth(
  paid: DatedCents[],
  refunds: DatedCents[],
): { months: PaymentMonth[]; total: Omit<PaymentMonth, "month"> } {
  const by = new Map<string, PaymentMonth>();
  const row = (at: number): PaymentMonth => {
    const month = new Date(at * 1000).toISOString().slice(0, 7);
    const cur = by.get(month) ?? { month, paidCents: 0, payments: 0, refundedCents: 0 };
    by.set(month, cur);
    return cur;
  };
  for (const p of paid) {
    const r = row(p.at);
    r.paidCents += p.cents;
    r.payments += 1;
  }
  for (const p of refunds) row(p.at).refundedCents += p.cents;
  const months = [...by.values()].sort((a, b) => (a.month < b.month ? 1 : -1));
  return {
    months,
    total: {
      paidCents: months.reduce((s, m) => s + m.paidCents, 0),
      payments: months.reduce((s, m) => s + m.payments, 0),
      refundedCents: months.reduce((s, m) => s + m.refundedCents, 0),
    },
  };
}
