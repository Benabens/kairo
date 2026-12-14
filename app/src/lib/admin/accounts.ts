/**
 * Administration › Comptes (le registre) — règles pures, sans réseau : la ligne d'un compte (état et
 * libellé de l'abonnement, coût et revenu du mois en euros, signaux), les vues enregistrées, le tri, les
 * totaux, la lecture de l'adresse (`?vue=`, `?tri=`, `?sens=`, `?compte=`) et la chronologie d'une fiche.
 * Les lignes viennent d'`admin_accounts` (241) ; l'argent par compte d'`admin_accounts_money` (246, miroir
 * du webhook, sans Stripe) ; `null` quand la base ne l'a pas encore : le revenu s'affiche « — ».
 */
import { auditLabel, eur, GIFT_EXTENDS, jobLabel, jobTrouble, plural, sourceLabel, subscriptionState, usdToEurCents, type ReadKind, type Reading, type SubscriptionState } from "./admin-core";

// ---------------------------------------------------------------------------------------------
// Une ligne
// ---------------------------------------------------------------------------------------------
/** L'argent d'un compte selon le miroir en base (`admin_accounts_money`, 246). */
export interface AccountMoney {
  /** Part mensuelle de l'abonnement, remise déduite, en centimes (0 : offert, arrêté, aucun). */
  shareCents: number;
  gifted: boolean;
  paymentFailed: boolean;
  interval: "day" | "week" | "month" | "year" | null;
  /** Fin de la gratuité (fin d'essai ou de remise), `null` sans date connue. */
  giftEndsAt: string | null;
}

/** Ce que le registre lit d'une ligne d'`admin_accounts` (lib/admin/server.ts › AccountRow), plus l'argent. */
export interface RegistryInput {
  user_id: string;
  email: string | null;
  is_owner: boolean;
  created_at: string;
  last_seen_at: string | null;
  last_sign_in_at: string | null;
  onboarded_at: string | null;
  source: string | null;
  medium: string | null;
  ref: string | null;
  status: string;
  subscribed: boolean;
  cancel_at_period_end: boolean;
  current_period_end: string | null;
  trial_end: string | null;
  blocked_at: string | null;
  ai_cost_month_usd: number;
  jobs_failed_14d: number;
  jobs_stuck: number;
  money: AccountMoney | null;
}

export type Tone = "ok" | "warn" | "fail" | "none";

export interface Signal {
  key: "payment" | "blocked" | "stuck" | "failed" | "loss";
  label: string;
  tone: "warn" | "fail";
}

export interface RegistryRow {
  id: string;
  email: string | null;
  isOwner: boolean;
  createdAt: string;
  onboarded: boolean;
  blocked: boolean;
  /** L'abonnement court (en cours, offert, en retard de paiement) : base de la vue « Inactifs ». */
  subscribed: boolean;
  state: SubscriptionState;
  subscription: { label: string; tone: Tone };
  /** Plus récente des deux dates (session active, dernière connexion), `null` si jamais. */
  lastActivity: string | null;
  /** Coût d'IA du mois converti en centimes d'euro. */
  costCents: number;
  /** Part mensuelle en centimes, `null` : propriétaire, ou argent inconnu (base sans la 246). */
  revenueCents: number | null;
  marginCents: number | null;
  /** Du plus grave au moins grave. */
  signals: Signal[];
}

const num = (v: unknown): number => {
  const n = typeof v === "number" ? v : Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
};
const time = (iso: string | null): number => (iso ? new Date(iso).getTime() : NaN);

const SHORT_DATE = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", timeZone: "Europe/Zurich" });
const GIFT_SOON_MS = 7 * 86400 * 1000;

function latest(a: string | null, b: string | null): string | null {
  if (!a) return b;
  if (!b) return a;
  return time(a) >= time(b) ? a : b;
}

function subscriptionLabel(a: RegistryInput, state: SubscriptionState, now: Date): { label: string; tone: Tone } {
  if (a.is_owner) return { label: "Propriétaire", tone: "none" };
  switch (state) {
    case "active": {
      const rhythm = a.money?.interval === "year" ? ", à l’année" : a.money?.interval === "month" ? ", au mois" : "";
      return { label: `Payant${rhythm}`, tone: "ok" };
    }
    case "gifted": {
      const end = a.money?.giftEndsAt ?? (a.status === "trialing" ? (a.trial_end ?? a.current_period_end) : null);
      const t = time(end);
      if (!end || !Number.isFinite(t)) return { label: "Offert", tone: "none" };
      const soon = t >= now.getTime() && t < now.getTime() + GIFT_SOON_MS;
      return { label: `Offert jusqu’au ${SHORT_DATE.format(new Date(end))}`, tone: soon ? "warn" : "none" };
    }
    case "cancel_scheduled":
      return a.current_period_end
        ? { label: `S’arrête le ${SHORT_DATE.format(new Date(a.current_period_end))}`, tone: "warn" }
        : { label: "Résiliation prévue", tone: "warn" };
    case "payment_failed":
      return { label: "Paiement refusé", tone: "fail" };
    case "canceled":
      return { label: "Arrêté", tone: "none" };
    default:
      return { label: "Sans abonnement", tone: "none" };
  }
}

export function registryRow(a: RegistryInput, now: Date): RegistryRow {
  const state = subscriptionState({
    status: a.status,
    cancelAtPeriodEnd: a.cancel_at_period_end,
    // Le miroir dit « offert » pour un actif à 100 % de remise ou ouvert par « Offrir des mois ».
    fullyDiscounted: a.money?.gifted === true,
  });
  const costCents = usdToEurCents(num(a.ai_cost_month_usd));
  const revenueCents = a.is_owner || !a.money ? null : num(a.money.shareCents);
  const marginCents = revenueCents === null ? null : revenueCents - costCents;
  const stuck = num(a.jobs_stuck);
  const failed = num(a.jobs_failed_14d);

  const signals: Signal[] = [];
  if (!a.is_owner && state === "payment_failed") signals.push({ key: "payment", label: "Paiement refusé", tone: "fail" });
  if (a.blocked_at) signals.push({ key: "blocked", label: "Suspendu", tone: "fail" });
  if (stuck > 0) signals.push({ key: "stuck", label: stuck > 1 ? `${stuck} travaux bloqués` : "Travail bloqué", tone: "warn" });
  if (failed > 0) signals.push({ key: "failed", label: failed > 1 ? `${failed} travaux en échec` : "Travail en échec", tone: "fail" });
  if (marginCents !== null && marginCents < 0) signals.push({ key: "loss", label: "En perte", tone: "warn" });

  return {
    id: a.user_id,
    email: a.email,
    isOwner: a.is_owner,
    createdAt: a.created_at,
    onboarded: Boolean(a.onboarded_at),
    blocked: Boolean(a.blocked_at),
    subscribed: a.subscribed,
    state,
    subscription: subscriptionLabel(a, state, now),
    lastActivity: latest(a.last_seen_at, a.last_sign_in_at),
    costCents,
    revenueCents,
    marginCents,
    signals,
  };
}

// ---------------------------------------------------------------------------------------------
// Vues enregistrées
// ---------------------------------------------------------------------------------------------
export const ACCOUNT_VIEWS = [
  { key: "tous", label: "Tous" },
  { key: "payants", label: "Payants" },
  { key: "offerts", label: "Offerts" },
  { key: "refuse", label: "Paiement refusé" },
  { key: "sans-accueil", label: "Sans accueil" },
  { key: "inactifs", label: "Inactifs 14 j" },
  { key: "en-perte", label: "En perte" },
] as const;

export type AccountView = (typeof ACCOUNT_VIEWS)[number]["key"];

const INACTIVE_MS = 14 * 86400 * 1000;
const PAYING_STATES: ReadonlySet<SubscriptionState> = new Set(["active", "cancel_scheduled", "payment_failed"]);

/** Payant = l'abonnement rapporte ce mois-ci (paiement refusé compris), comme « Ce matin ». */
function paying(r: RegistryRow): boolean {
  if (r.isOwner) return false;
  return r.revenueCents === null ? PAYING_STATES.has(r.state) : r.revenueCents > 0;
}

function inView(r: RegistryRow, view: AccountView, now: Date): boolean {
  switch (view) {
    case "tous":
      return true;
    case "payants":
      return paying(r);
    case "offerts":
      return !r.isOwner && r.state === "gifted";
    case "refuse":
      return !r.isOwner && r.state === "payment_failed";
    case "sans-accueil":
      return !r.isOwner && !r.onboarded;
    case "inactifs": {
      if (r.isOwner || !r.subscribed) return false;
      const t = time(r.lastActivity);
      return !Number.isFinite(t) || now.getTime() - t > INACTIVE_MS;
    }
    case "en-perte":
      return r.signals.some((s) => s.key === "loss");
  }
}

export function filterView(rows: RegistryRow[], view: AccountView, now: Date): RegistryRow[] {
  return rows.filter((r) => inView(r, view, now));
}

/** Les vues qui se lisent sur le revenu par compte : sans lui, elles ne se comptent pas. */
const MONEY_VIEWS: ReadonlySet<AccountView> = new Set(["en-perte"]);

/**
 * Le nombre de comptes de chaque vue. Sans le revenu par compte (lecture ratée, ou base qui ne l'a pas
 * encore), la marge est inconnue : « En perte » vaut `null`, jamais 0 (un zéro dirait « personne ne perd »).
 */
export function viewCounts(rows: RegistryRow[], now: Date, money: ReadKind = "read"): Record<AccountView, number | null> {
  const out = {} as Record<AccountView, number | null>;
  for (const v of ACCOUNT_VIEWS) out[v.key] = money !== "read" && MONEY_VIEWS.has(v.key) ? null : filterView(rows, v.key, now).length;
  return out;
}

/**
 * Ce que dit la liste quand elle n'a aucune ligne à montrer : un vrai vide (aucun compte, vue ou recherche
 * sans résultat), ou une vue qui ne peut pas se lire. « En perte » sans le revenu par compte n'est pas
 * vide : la marge est inconnue, et la liste le dit à la place de « aucun compte ».
 */
export function registryEmpty(s: {
  /** Les comptes lus, toutes vues confondues. */
  total: number;
  /** Les lignes que la vue et la recherche laissent. */
  shown: number;
  query: string;
  view: AccountView;
  money: ReadKind;
}): { kind: "empty" | "missing" | "failed"; text: string } | null {
  if (s.total === 0) return { kind: "empty", text: "Aucun compte pour l’instant : chaque inscription s’ajoute ici." };
  if (s.money !== "read" && MONEY_VIEWS.has(s.view)) return { kind: s.money, text: "Sans le revenu par compte, la marge de chaque compte est inconnue." };
  if (s.shown > 0) return null;
  const query = s.query.trim();
  return { kind: "empty", text: query ? `Aucune adresse ne contient « ${query} » dans cette vue.` : "Aucun compte dans cette vue." };
}

// ---------------------------------------------------------------------------------------------
// Totaux
// ---------------------------------------------------------------------------------------------
export interface RegistryTotals {
  /** Les comptes hors celui du propriétaire. */
  accounts: number;
  /** Le compte du propriétaire est dans la liste : la puce « Tous » le compte, la phrase le nomme à part. */
  owner: boolean;
  paying: number;
  gifted: number;
  paymentFailed: number;
}

/** Les totaux au-dessus de la liste, propriétaire exclu (comme « Ce matin »). */
export function registryTotals(rows: RegistryRow[]): RegistryTotals {
  const others = rows.filter((r) => !r.isOwner);
  return {
    accounts: others.length,
    owner: others.length < rows.length,
    paying: others.filter(paying).length,
    gifted: others.filter((r) => r.state === "gifted").length,
    paymentFailed: others.filter((r) => r.state === "payment_failed").length,
  };
}


/**
 * « 42 comptes et le tien · 17 payants · 1 offert · 1 paiement refusé » : un morceau par chiffre, le refusé
 * en rouge. Les chiffres excluent le propriétaire, la puce « Tous » le compte : « et le tien » dit l'écart.
 */
export function totalsParts(t: RegistryTotals): { text: string; tone?: "fail" }[] {
  const count = plural(t.accounts, "compte", "comptes");
  const accounts = !t.owner ? count : t.accounts === 0 ? "aucun compte hors le tien" : `${count} et le tien`;
  const parts: { text: string; tone?: "fail" }[] = [{ text: accounts }];
  parts.push({ text: t.paying ? plural(t.paying, "payant", "payants") : "aucun payant" });
  if (t.gifted) parts.push({ text: plural(t.gifted, "offert", "offerts") });
  if (t.paymentFailed) parts.push({ text: plural(t.paymentFailed, "paiement refusé", "paiements refusés"), tone: "fail" });
  return parts;
}

// ---------------------------------------------------------------------------------------------
// Tri
// ---------------------------------------------------------------------------------------------
export const SORT_KEYS = ["adresse", "abonnement", "activite", "ia", "revenu", "signal"] as const;
export type SortKey = (typeof SORT_KEYS)[number];
/** Les colonnes du registre, dans l'ordre de l'écran (le squelette de la page montre les mêmes en-têtes). */
export const ACCOUNT_COLUMNS: readonly { key: SortKey; label: string; num?: boolean }[] = [
  { key: "adresse", label: "Adresse" },
  { key: "abonnement", label: "Abonnement" },
  { key: "activite", label: "Dernière activité" },
  { key: "ia", label: "IA du mois", num: true },
  { key: "revenu", label: "Revenu du mois", num: true },
  { key: "signal", label: "Signal" },
];
export type SortDir = "asc" | "desc";
export interface Sort {
  key: SortKey;
  dir: SortDir;
}

/** Sens du premier clic sur un en-tête : l'alphabet monte, le reste descend (le plus grand d'abord). */
export function defaultDir(key: SortKey): SortDir {
  return key === "adresse" ? "asc" : "desc";
}

const STATE_RANK: Record<SubscriptionState, number> = {
  payment_failed: 6,
  cancel_scheduled: 5,
  active: 4,
  gifted: 3,
  canceled: 2,
  none: 1,
};
const SIGNAL_RANK: Record<Signal["key"], number> = { payment: 5, blocked: 4, stuck: 3, failed: 3, loss: 1 };

/** Valeur de tri ; `null` = inconnu, toujours en dernier quel que soit le sens. */
function sortValue(r: RegistryRow, key: Exclude<SortKey, "adresse">): number | null {
  switch (key) {
    case "abonnement":
      return r.isOwner ? 0 : STATE_RANK[r.state];
    case "activite": {
      const t = time(r.lastActivity);
      return Number.isFinite(t) ? t : null;
    }
    case "ia":
      return r.costCents;
    case "revenu":
      return r.revenueCents;
    case "signal":
      // Le plus grave d'abord, puis le nombre de signaux.
      return r.signals.length ? SIGNAL_RANK[r.signals[0].key] * 10 + r.signals.length : 0;
  }
}

const COLLATOR = new Intl.Collator("fr", { sensitivity: "base" });

/** Trie sans toucher à la liste reçue ; à égalité, l'ordre reçu est gardé. */
export function sortRows(rows: RegistryRow[], sort: Sort): RegistryRow[] {
  const sign = sort.dir === "asc" ? 1 : -1;
  if (sort.key === "adresse") {
    return [...rows].sort((a, b) => sign * COLLATOR.compare(a.email ?? "", b.email ?? ""));
  }
  const key = sort.key;
  return [...rows].sort((a, b) => {
    const va = sortValue(a, key);
    const vb = sortValue(b, key);
    if (va === null || vb === null) return va === vb ? 0 : va === null ? 1 : -1;
    return sign * (va - vb);
  });
}

// ---------------------------------------------------------------------------------------------
// Adresse
// ---------------------------------------------------------------------------------------------
export const ACCOUNTS_PATH = "/admin/comptes";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function isAccountId(v: unknown): v is string {
  return typeof v === "string" && UUID.test(v);
}

export interface RegistryState {
  view: AccountView;
  sort: Sort;
  /** Le compte dont la fiche est ouverte, `null` sinon. */
  account: string | null;
}

type Params = Record<string, string | string[] | undefined>;
const first = (v: string | string[] | undefined): string | undefined => (Array.isArray(v) ? v[0] : v);

/** Lit `?vue=`, `?tri=`, `?sens=`, `?compte=` ; une valeur inconnue retombe sur le défaut. */
export function readRegistryParams(params: Params): RegistryState {
  const vue = first(params.vue);
  const tri = first(params.tri);
  const sens = first(params.sens);
  const compte = first(params.compte);
  const view = ACCOUNT_VIEWS.find((v) => v.key === vue)?.key ?? "tous";
  const key = (SORT_KEYS as readonly string[]).includes(tri ?? "") ? (tri as SortKey) : "activite";
  const dir = sens === "asc" || sens === "desc" ? sens : defaultDir(key);
  return { view, sort: { key, dir }, account: isAccountId(compte) ? compte : null };
}

/** L'adresse d'un état du registre : seul ce qui diffère du défaut y est écrit. */
export function registryHref(state: RegistryState): string {
  const qs = new URLSearchParams();
  if (state.view !== "tous") qs.set("vue", state.view);
  if (state.sort.key !== "activite") qs.set("tri", state.sort.key);
  if (state.sort.dir !== defaultDir(state.sort.key)) qs.set("sens", state.sort.dir);
  if (state.account) qs.set("compte", state.account);
  const s = qs.toString();
  return s ? `${ACCOUNTS_PATH}?${s}` : ACCOUNTS_PATH;
}

/** La fiche d'un compte, ouverte sur le registre par défaut. */
export function accountHref(id: string): string {
  return registryHref({ ...readRegistryParams({}), account: id });
}

// ---------------------------------------------------------------------------------------------
// Fiche : chronologie, coût par travail
// ---------------------------------------------------------------------------------------------
/** La ligne `subscription` du compte (246, `admin_account_timeline`), dates ISO. */
export interface TimelineSubscription {
  status: string;
  interval: string | null;
  amount_cents: number | null;
  gift: boolean;
  started_at: string | null;
  ended_at: string | null;
}

export interface TimelineMrrEvent {
  at: string;
  movement: string;
  mrr_before: number;
  mrr_after: number;
}

export interface TimelineJob {
  kind: string;
  status: string;
  attempts: number;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
  stuck: boolean;
}

export interface TimelineInput {
  account: {
    created_at: string;
    onboarded_at: string | null;
    last_seen_at: string | null;
    last_sign_in_at: string | null;
    source: string | null;
    medium: string | null;
    ref: string | null;
  };
  subscription: TimelineSubscription | null;
  /** `null` : la base n'a pas les mouvements (sans la 246) ; l'abonnement se lit alors sur sa ligne. */
  mrrEvents: TimelineMrrEvent[] | null;
  /** Les 30 derniers travaux d'IA (`admin_account`). */
  jobs: TimelineJob[];
  /** Les actions du propriétaire sur ce compte (`admin_account`). */
  audit: { at: string; action: string; detail: Record<string, unknown> | null }[];
}

export interface TimelineEntry {
  key: string;
  at: string;
  title: string;
  detail: string | null;
  tone: "fail" | "warn" | "none";
}

const ZURICH_DAY = new Intl.DateTimeFormat("fr-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone: "Europe/Zurich" });

function perPeriod(cents: number | null, interval: string | null): string | null {
  if (cents === null || !Number.isFinite(Number(cents))) return null;
  return `${eur(Number(cents))} ${interval === "year" ? "par an" : "par mois"}`;
}

function mrrEntry(e: TimelineMrrEvent, i: number): TimelineEntry {
  const before = num(e.mrr_before);
  const after = num(e.mrr_after);
  const key = `mrr:${i}`;
  switch (e.movement) {
    case "new":
      return { key, at: e.at, title: "Abonnement payant ouvert", detail: `${eur(after)} par mois`, tone: "none" };
    case "reactivation":
      return { key, at: e.at, title: "Abonnement repris", detail: `${eur(after)} par mois`, tone: "none" };
    case "expansion":
      return { key, at: e.at, title: "Abonnement en hausse", detail: `${eur(before)} → ${eur(after)} par mois`, tone: "none" };
    case "contraction":
      return { key, at: e.at, title: "Abonnement en baisse", detail: `${eur(before)} → ${eur(after)} par mois`, tone: "none" };
    default:
      return { key, at: e.at, title: "Abonnement arrêté", detail: `−${eur(before)} par mois`, tone: "warn" };
  }
}

/**
 * La chronologie unique d'une fiche, du plus récent au plus ancien : inscription, accueil, abonnement
 * (mouvements du MRR, sinon sa ligne), travaux d'IA (échecs et blocages un par un, le reste groupé par
 * jour), actions du propriétaire, dernière visite. Rien n'est relu : tout vient des deux appels de la fiche.
 */
export function accountTimeline(input: TimelineInput): TimelineEntry[] {
  const out: TimelineEntry[] = [];
  const a = input.account;
  const source = sourceLabel(a);
  out.push({ key: "signup", at: a.created_at, title: "Inscription", detail: source ? `venu par ${source}` : null, tone: "none" });
  if (a.onboarded_at) out.push({ key: "onboarded", at: a.onboarded_at, title: "Accueil fini", detail: null, tone: "none" });

  const sub = input.subscription;
  const events = input.mrrEvents ?? [];
  if (sub?.gift && sub.started_at) {
    out.push({ key: "gift", at: sub.started_at, title: "Mois offerts ouverts", detail: null, tone: "none" });
  } else if (sub && events.length === 0) {
    if (sub.started_at) out.push({ key: "sub-start", at: sub.started_at, title: "Abonnement ouvert", detail: perPeriod(sub.amount_cents, sub.interval), tone: "none" });
    if (sub.ended_at) out.push({ key: "sub-end", at: sub.ended_at, title: "Abonnement terminé", detail: null, tone: "none" });
  }
  events.forEach((e, i) => out.push(mrrEntry(e, i)));

  // Travaux : un échec ou un blocage = une ligne ; le reste, une ligne par jour.
  const days = new Map<string, { at: string; labels: { t: number; label: string }[]; n: number }>();
  input.jobs.forEach((j, i) => {
    const label = jobLabel(j.kind);
    if (j.stuck) {
      out.push({ key: `job:${i}`, at: j.started_at ?? j.created_at, title: jobTrouble(j.kind, "stuck"), detail: null, tone: "warn" });
      return;
    }
    if (j.status === "failed") {
      const n = num(j.attempts);
      out.push({ key: `job:${i}`, at: j.finished_at ?? j.started_at ?? j.created_at, title: jobTrouble(j.kind, "failed"), detail: `${n} essai${n > 1 ? "s" : ""}`, tone: "fail" });
      return;
    }
    const at = j.finished_at ?? j.started_at ?? j.created_at;
    const t = time(at);
    if (!Number.isFinite(t)) return;
    const day = ZURICH_DAY.format(new Date(t));
    const g = days.get(day) ?? { at, labels: [], n: 0 };
    g.n += 1;
    if (t > time(g.at)) g.at = at;
    g.labels.push({ t, label });
    days.set(day, g);
  });
  for (const [day, g] of days) {
    // Les libellés dans l'ordre où ils sont arrivés ce jour-là, sans doublon.
    const labels = [...new Set(g.labels.sort((x, y) => x.t - y.t).map((x) => x.label))];
    out.push({
      key: `jobs:${day}`,
      at: g.at,
      title: `${g.n} ${g.n > 1 ? "travaux" : "travail"} d’IA`,
      detail: labels.length > 3 ? `${labels.slice(0, 3).join(", ")}…` : labels.join(", "),
      tone: "none",
    });
  }

  input.audit.forEach((e, i) => out.push({ key: `audit:${i}`, at: e.at, title: auditLabel(e.action, e.detail ?? {}), detail: null, tone: "none" }));

  const seen = latest(a.last_seen_at, a.last_sign_in_at);
  if (seen) out.push({ key: "seen", at: seen, title: "Dernière visite", detail: null, tone: "none" });

  // Du plus récent au plus ancien ; à égalité, l'entrée ajoutée après passe devant.
  return out
    .map((e, order) => ({ e, order, t: time(e.at) }))
    .filter((x) => Number.isFinite(x.t))
    .sort((x, y) => y.t - x.t || y.order - x.order)
    .map((x) => x.e);
}

/** Le coût d'IA du mois par travail, en centimes d'euro, du plus cher au moins cher. */
export function costByJob(rows: { kind: string; usd: number; calls: number }[]): { label: string; calls: number; cents: number }[] {
  const byLabel = new Map<string, { usd: number; calls: number }>();
  for (const r of rows) {
    const label = jobLabel(r.kind);
    const cur = byLabel.get(label) ?? { usd: 0, calls: 0 };
    byLabel.set(label, { usd: cur.usd + num(r.usd), calls: cur.calls + num(r.calls) });
  }
  return [...byLabel]
    .map(([label, v]) => ({ label, calls: v.calls, cents: usdToEurCents(v.usd) }))
    .sort((a, b) => b.cents - a.cents || COLLATOR.compare(a.label, b.label));
}

/** Où mène une ligne du journal : la fiche du compte, ou rien s'il a été supprimé. */
export function journalTarget(row: { target_user: string | null; email: string | null }): { href: string | null; label: string } | null {
  if (!row.target_user) return null;
  if (!row.email) return { href: null, label: "compte supprimé" };
  return { href: accountHref(row.target_user), label: row.email };
}

// ---------------------------------------------------------------------------------------------
// Fiche : ce que la page et le panneau affichent, lu des deux appels
// ---------------------------------------------------------------------------------------------
/** Ce que la fiche lit d'`admin_account(p_user)` (241/245) ; les nombres peuvent arriver en chaîne. */
export interface PanelCard {
  account: {
    user_id: string;
    email: string | null;
    is_owner: boolean;
    created_at: string;
    last_seen_at: string | null;
    last_sign_in_at: string | null;
    onboarded_at: string | null;
    source: string | null;
    medium: string | null;
    ref: string | null;
    status: string;
    scored_offers: number | string;
    applications: number | string;
    mcp_calls_30d: number | string;
    ai_cost_total_usd: number | string;
    stripe_customer_id: string | null;
  };
  block_reason: string | null;
  jobs: TimelineJob[] | null;
  cost_by_kind_month: { kind: string; usd: number | string; calls: number | string }[] | null;
  audit: TimelineInput["audit"] | null;
}

/** Ce que rend `admin_account_timeline(p_user)` (246) ; `null` : la base ne l'a pas encore. */
export interface PanelTimeline {
  subscription: TimelineSubscription | null;
  mrr_events: TimelineMrrEvent[] | null;
}

export interface AccountPanel {
  id: string;
  email: string | null;
  isOwner: boolean;
  blockReason: string | null;
  source: string | null;
  scoredOffers: number;
  applications: number;
  claudeCalls30d: number;
  /** Coût d'IA depuis l'inscription, en centimes d'euro. */
  costTotalCents: number;
  costByJob: { label: string; calls: number; cents: number }[];
  /** « Offrir des mois » repousse l'échéance d'un abonnement en cours ; sinon ouvre un abonnement offert. */
  giftExtends: boolean;
  hasStripeCustomer: boolean;
  /** Lien vers le client chez Stripe, posé par le serveur (clé de test ou réelle), `null` sans client. */
  stripeUrl: string | null;
  timeline: TimelineEntry[];
  /** Les mouvements d'abonnement : lus, absents de cette base (246), ou illisibles cette fois. */
  timelineMoves: ReadKind;
  loadedAt: string;
}

/** La fiche d'un compte, ou `null` s'il n'existe plus. Rien n'est relu ailleurs. */
export function accountPanel(card: PanelCard | null, moves: Reading<PanelTimeline | null>, now: Date): AccountPanel | null {
  if (!card?.account) return null;
  const a = card.account;
  const timeline = moves.kind === "read" ? moves.value : null;
  return {
    id: a.user_id,
    email: a.email,
    isOwner: a.is_owner,
    blockReason: card.block_reason,
    source: sourceLabel(a),
    scoredOffers: num(a.scored_offers),
    applications: num(a.applications),
    claudeCalls30d: num(a.mcp_calls_30d),
    costTotalCents: usdToEurCents(num(a.ai_cost_total_usd)),
    costByJob: costByJob((card.cost_by_kind_month ?? []).map((k) => ({ kind: k.kind, usd: num(k.usd), calls: num(k.calls) }))),
    giftExtends: GIFT_EXTENDS.has(a.status),
    hasStripeCustomer: Boolean(a.stripe_customer_id),
    stripeUrl: null,
    timeline: accountTimeline({
      account: a,
      subscription: timeline?.subscription ?? null,
      mrrEvents: timeline ? (timeline.mrr_events ?? []) : null,
      jobs: card.jobs ?? [],
      audit: card.audit ?? [],
    }),
    timelineMoves: moves.kind === "read" && timeline === null ? "missing" : moves.kind,
    loadedAt: now.toISOString(),
  };
}
