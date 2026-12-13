/**
 * Administration › Ce matin — règles pures, sans réseau : la phrase-relevé (ce qui a bougé depuis hier,
 * le rouge d'abord), la file « À traiter » et les quatre chiffres, tirés du jsonb d'`admin_overview()`
 * (migration 245, docs/ADMIN.md § données v2). Les noms derrière un nombre (paiement refusé, offert qui
 * finit) viennent des listes déjà lues par la page (`admin_accounts`, `admin_jobs_health`) : aucune
 * requête par ligne. Lecture défensive : une clé absente (base sans la 245, compte vide) donne un état
 * vide, jamais une exception.
 */
import { ago, eur, jobTrouble, spendProjection, USD_PER_EUR, usdToEurCents, usd, type DayFigures } from "./admin-core";

// ---------------------------------------------------------------------------------------------
// Lecture du jsonb
// ---------------------------------------------------------------------------------------------
/** Variation sur une période : la même forme que `admin-core › DayFigures`. */
export type DayDelta = DayFigures;

/** Les adresses de l'administration, partagées avec les onglets (components/admin/admin-tabs.tsx).
 *  Support et Journal (admin v3) n'ont pas d'onglet : la palette, « Ce matin », Comptes et Santé y mènent. */
export const ADMIN_HREF = {
  matin: "/admin",
  comptes: "/admin/comptes",
  argent: "/admin/argent",
  ia: "/admin/ia",
  sante: "/admin/sante",
  support: "/admin/support",
  journal: "/admin/journal",
} as const;

export interface Morning {
  accounts: number;
  jobsFailed: number;
  jobsStuck: number;
  /** Comptes à l'instantané d'hier (`admin_daily`), `null` sans instantané. */
  accountsYesterday: number | null;
  sinceYesterday: DayDelta | null;
  sinceMonthAgo: DayDelta | null;
  /** L'argent depuis la base (245), `null` sur une base qui ne l'a pas. */
  money: {
    mrrCents: number;
    paying: number;
    gifted: number;
    giftsEnding7d: number;
    paymentFailed: number;
  } | null;
  ai: { spentUsd: number; last7DaysUsd: number };
  health: {
    sentinel: { ok: boolean; failed: number; at: string | null } | null;
    lastScanAt: string | null;
    soberMode: boolean;
  };
  signups30d: { signups: number; onboarded: number } | null;
}

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : null);
const num = (v: unknown): number => {
  const n = typeof v === "number" ? v : Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
};
const str = (v: unknown): string | null => (typeof v === "string" && v ? v : null);

function delta(v: unknown): DayDelta | null {
  const d = obj(v);
  return d ? { paying: num(d.paying), mrrCents: num(d.mrr_cents) } : null;
}

export function readOverview(raw: unknown): Morning {
  const o = obj(raw) ?? {};
  const morning = obj(o.morning);
  const money = obj(o.money);
  const ai = obj(o.ai);
  const health = obj(o.health);
  const sentinel = obj(health?.sentinel);
  const scan = obj(health?.last_scan);
  const totals = obj(obj(o.signups)?.totals);
  const yesterday = obj(morning?.yesterday);
  return {
    accounts: num(o.accounts),
    jobsFailed: num(o.jobs_failed_14d),
    jobsStuck: num(o.jobs_stuck),
    accountsYesterday: yesterday ? num(yesterday.accounts) : null,
    sinceYesterday: delta(morning?.since_yesterday),
    sinceMonthAgo: delta(morning?.since_month_ago),
    money: money
      ? {
          mrrCents: num(money.mrr_cents),
          paying: num(money.paying),
          gifted: num(money.gifted),
          giftsEnding7d: num(money.gifts_ending_7d),
          paymentFailed: num(money.payment_failed),
        }
      : null,
    // Sans la clé `ai` (base sans la 245), la dépense du mois de la 241.
    ai: ai
      ? { spentUsd: num(ai.spent_month_usd), last7DaysUsd: num(ai.last_7_days_usd) }
      : { spentUsd: num(o.ai_cost_month_usd), last7DaysUsd: 0 },
    health: {
      sentinel:
        sentinel && typeof sentinel.ok === "boolean"
          ? {
              ok: sentinel.ok,
              failed: Array.isArray(sentinel.failed) ? sentinel.failed.length : 0,
              at: str(sentinel.finished_at) ?? str(sentinel.started_at),
            }
          : null,
      lastScanAt: str(scan?.started_at),
      soberMode: obj(health?.quota)?.sober_mode === true,
    },
    signups30d: totals ? { signups: num(totals.signups), onboarded: num(totals.onboarded) } : null,
  };
}

export interface MorningContext {
  /** Plafond de dépense d'IA du worker (`spendCapUsd(KAIRO_SPEND_CAP_USD)`). */
  capUsd: number;
  now: Date;
}

/** Dépense du mois face au plafond : la projection est refaite avec le plafond réel (la base suppose 50 $). */
export function spendState(m: Morning, ctx: MorningContext) {
  const projection = spendProjection({ spentUsd: m.ai.spentUsd, last7DaysUsd: m.ai.last7DaysUsd, now: ctx.now }, ctx.capUsd);
  const tone: "ok" | "warn" | "fail" =
    m.ai.spentUsd >= ctx.capUsd ? "fail" : projection.alert || m.ai.spentUsd >= ctx.capUsd * 0.8 ? "warn" : "ok";
  return { spentUsd: m.ai.spentUsd, capUsd: ctx.capUsd, projectedUsd: projection.projectedUsd, tone, projectionOver: projection.alert };
}

/** Le dernier scan est en retard au-delà de 36 h (il tourne chaque jour). */
const SCAN_LATE_MS = 36 * 3600 * 1000;
function scanLate(m: Morning, now: Date): boolean {
  return m.health.lastScanAt !== null && now.getTime() - new Date(m.health.lastScanAt).getTime() > SCAN_LATE_MS;
}

// ---------------------------------------------------------------------------------------------
// La phrase du matin
// ---------------------------------------------------------------------------------------------
export interface Part {
  text: string;
  strong?: boolean;
}

export interface Summary {
  /** Ce qui est rouge, en une phrase (affichée en premier, couleur d'alerte) ; `null` si rien. */
  alert: string | null;
  /** Le reste du relevé, les nombres en gras. */
  parts: Part[];
}

export function plainText(parts: Part[]): string {
  return parts.map((p) => p.text).join("");
}

const plural = (n: number, one: string, many: string): string => (Math.abs(n) > 1 ? many : one);
const signedEur = (cents: number): string => `${cents < 0 ? "−" : "+"}${eur(Math.abs(cents))}`;

/** « A », « A et B », « A, B et C ». */
function joinFr(items: string[]): string {
  if (items.length <= 1) return items[0] ?? "";
  return `${items.slice(0, -1).join(", ")} et ${items[items.length - 1]}`;
}

/** « un paiement a été refusé » / « 2 paiements ont été refusés » ; `one` commence par l'article. */
function count(n: number, one: string, many: (n: number) => string): string {
  return n === 1 ? one : many(n);
}

function alerts(m: Morning, ctx: MorningContext): string[] {
  const out: string[] = [];
  const failedPay = m.money?.paymentFailed ?? 0;
  if (failedPay > 0) out.push(count(failedPay, "un paiement a été refusé", (n) => `${n} paiements ont été refusés`));
  if (m.jobsStuck > 0) out.push(count(m.jobsStuck, "un travail d’IA est bloqué", (n) => `${n} travaux d’IA sont bloqués`));
  if (m.jobsFailed > 0) out.push(count(m.jobsFailed, "un travail d’IA est en échec", (n) => `${n} travaux d’IA sont en échec`));
  if (m.health.sentinel?.ok === false) out.push("la sentinelle a vu une panne");
  const spend = spendState(m, ctx);
  if (spend.tone === "fail") out.push("l’IA a atteint son plafond du mois");
  else if (spend.projectionOver) out.push("l’IA dépassera son plafond à ce rythme");
  return out;
}

const capitalize = (s: string): string => (s ? s[0].toUpperCase() + s.slice(1) : s);

export function morningSummary(m: Morning, ctx: MorningContext): Summary {
  const red = alerts(m, ctx);
  const alert = red.length ? `${capitalize(joinFr(red))}.` : null;
  const parts: Part[] = [];

  if (m.accounts === 0 && m.accountsYesterday === null) {
    parts.push({ text: "Aucun compte pour l’instant : le relevé commence avec le premier inscrit." });
  } else if (m.sinceYesterday === null || m.accountsYesterday === null) {
    parts.push({ text: "Pas encore de relevé d’hier : les variations arrivent avec le prochain résumé du matin." });
  } else {
    // Solde des comptes depuis l'instantané d'hier (une suppression le fait baisser : jamais sous zéro).
    const signups = Math.max(0, m.accounts - m.accountsYesterday);
    parts.push({ text: "Depuis hier : " });
    parts.push(signups > 0 ? { text: `${signups} ${plural(signups, "inscrit", "inscrits")}`, strong: true } : { text: "aucun inscrit" });
    parts.push({ text: ", " });
    const d = m.sinceYesterday;
    if (d.paying !== 0) {
      const n = Math.abs(d.paying);
      const more = d.paying > 0 ? "de plus" : "de moins";
      parts.push({ text: `${n} ${plural(n, "abonné payant", "abonnés payants")} ${more}`, strong: true });
      if (d.mrrCents !== 0) parts.push({ text: ` (${signedEur(d.mrrCents)} par mois)` });
    } else if (d.mrrCents !== 0) {
      parts.push({ text: "revenu mensuel " }, { text: signedEur(d.mrrCents), strong: true });
    } else {
      parts.push({ text: "aucun changement d’abonnement" });
    }
    parts.push({ text: "." });
  }

  // « Tout tourne » seulement sur preuve : rien de rouge, sentinelle passée, scan à l'heure.
  if (!alert && m.health.sentinel?.ok === true && !scanLate(m, ctx.now) && !m.health.soberMode) {
    parts.push({ text: " Tout tourne." });
  }
  return { alert, parts };
}

// ---------------------------------------------------------------------------------------------
// À traiter
// ---------------------------------------------------------------------------------------------
/** Ce que la file lit d'une ligne d'`admin_accounts` (lib/admin/server.ts › AccountRow). */
export interface TreatAccount {
  user_id: string;
  email: string | null;
  is_owner: boolean;
  status: string;
  current_period_end: string | null;
  trial_end: string | null;
}

/** Ce que la file lit d'une ligne d'`admin_jobs_health` (JobRow). */
export interface TreatJob {
  id: string;
  user_id: string;
  email: string | null;
  kind: string;
  status: string;
  attempts: number;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
  run_after: string | null;
  stuck: boolean;
}

export type TreatAction = { kind: "link"; href: string; label: string } | { kind: "replay"; jobId: string };

export interface TreatItem {
  key: string;
  /** La couleur dit la gravité : rouge = un client ou un travail touché, orange = à surveiller. */
  tone: "fail" | "warn";
  topic: "Paiement" | "IA" | "Offert" | "Santé";
  title: string;
  detail: string;
  action: TreatAction;
}

/** Travaux nommés un par un ; au-delà, une seule ligne vers l'onglet IA. */
export const NAMED_JOBS = 3;
const GIFT_WINDOW_MS = 7 * 86400 * 1000;

const PAYMENT_DETAIL: Record<string, string> = {
  past_due: "Prélèvement refusé, Stripe le relance.",
  unpaid: "Prélèvement refusé, Stripe ne relance plus.",
  incomplete: "Premier paiement jamais abouti.",
};

const DAY_MONTH = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", timeZone: "Europe/Zurich" });
const EUR0 = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });

/** Un montant en dollars montré en euros entiers (une seule devise à l'écran). */
export function eurOfUsd(amountUsd: number): string {
  return EUR0.format(Math.round(usdToEurCents(amountUsd) / 100));
}

const who = (email: string | null): string => email ?? "compte sans adresse";
const fiche = (userId: string): TreatAction => ({ kind: "link", href: `${ADMIN_HREF.comptes}/${userId}`, label: "Ouvrir la fiche" });
const toComptes: TreatAction = { kind: "link", href: ADMIN_HREF.comptes, label: "Voir les comptes" };
const toSante: TreatAction = { kind: "link", href: ADMIN_HREF.sante, label: "Voir la santé" };

function jobItem(job: TreatJob, now: Date): TreatItem {
  if (job.stuck) {
    const running = job.status === "running";
    const since = running ? job.started_at ?? job.created_at : job.run_after ?? job.created_at;
    return {
      key: `job:${job.id}`,
      tone: "warn",
      topic: "IA",
      title: `${jobTrouble(job.kind, "stuck")} (${who(job.email)})`,
      detail: running ? `Lancé ${ago(since, now)}, toujours en cours.` : `Prévu ${ago(since, now)}, toujours en file.`,
      action: { kind: "replay", jobId: job.id },
    };
  }
  const when = job.finished_at ?? job.started_at ?? job.created_at;
  return {
    key: `job:${job.id}`,
    tone: "fail",
    topic: "IA",
    title: `${jobTrouble(job.kind, "failed")} (${who(job.email)})`,
    detail: `${job.attempts} ${plural(job.attempts, "essai", "essais")}, ${ago(when, now)}.`,
    action: { kind: "replay", jobId: job.id },
  };
}

/**
 * La file du matin : paiements refusés, travaux d'IA en échec ou bloqués, sentinelle, dépense d'IA,
 * offerts qui finissent sous 7 jours, scan en retard, mode sobre. Le rouge d'abord, l'ordre ci-dessus
 * ensuite. Les nombres de la base font foi : ce que les listes ne nomment pas tient en une ligne « autres ».
 */
export function toTreat(m: Morning, lists: { accounts: TreatAccount[]; jobs: TreatJob[] }, ctx: MorningContext): TreatItem[] {
  const items: TreatItem[] = [];
  const now = ctx.now;
  const others = lists.accounts.filter((a) => !a.is_owner);

  const failing = others.filter((a) => Object.hasOwn(PAYMENT_DETAIL, a.status));
  for (const a of failing) {
    items.push({ key: `pay:${a.user_id}`, tone: "fail", topic: "Paiement", title: `Paiement refusé : ${who(a.email)}`, detail: PAYMENT_DETAIL[a.status], action: fiche(a.user_id) });
  }
  const payRest = (m.money?.paymentFailed ?? 0) - failing.length;
  if (payRest > 0) {
    const n = failing.length ? `${payRest} ${plural(payRest, "autre paiement refusé", "autres paiements refusés")}` : `${payRest} ${plural(payRest, "paiement refusé", "paiements refusés")}`;
    items.push({ key: "pay:rest", tone: "fail", topic: "Paiement", title: n, detail: "Les comptes concernés sont dans l’onglet Comptes.", action: toComptes });
  }

  const named = lists.jobs.slice(0, NAMED_JOBS);
  for (const j of named) items.push(jobItem(j, now));
  const jobRest = Math.max(m.jobsFailed + m.jobsStuck, lists.jobs.length) - named.length;
  if (jobRest > 0) {
    items.push({
      key: "jobs:rest",
      tone: "fail",
      topic: "IA",
      title: named.length
        ? `${jobRest} ${plural(jobRest, "autre travail d’IA", "autres travaux d’IA")} à reprendre`
        : `${jobRest} ${plural(jobRest, "travail d’IA", "travaux d’IA")} à reprendre`,
      detail: "En échec ou bloqués depuis 14 jours, rejouables un par un.",
      action: { kind: "link", href: ADMIN_HREF.ia, label: "Voir les travaux" },
    });
  }

  const sentinel = m.health.sentinel;
  if (sentinel?.ok === false) {
    const steps = sentinel.failed > 0 ? `${sentinel.failed} ${plural(sentinel.failed, "étape", "étapes")} en échec` : "Une étape en échec";
    items.push({ key: "sentinel", tone: "fail", topic: "Santé", title: "La sentinelle a vu une panne", detail: sentinel.at ? `${steps}, ${ago(sentinel.at, now)}.` : `${steps}.`, action: toSante });
  }

  const spend = spendState(m, ctx);
  if (spend.tone !== "ok") {
    items.push({
      key: "spend",
      tone: spend.tone,
      topic: "IA",
      title: `Dépense d’IA : ${eurOfUsd(spend.spentUsd)} sur ${eurOfUsd(spend.capUsd)}`,
      detail: `À ce rythme, ${eurOfUsd(spend.projectedUsd)} en fin de mois.`,
      action: { kind: "link", href: ADMIN_HREF.ia, label: "Voir le détail" },
    });
  }

  const ending = others.filter((a) => {
    if (a.status !== "trialing") return false;
    const end = a.trial_end ?? a.current_period_end;
    const t = end ? new Date(end).getTime() : NaN;
    return t >= now.getTime() && t < now.getTime() + GIFT_WINDOW_MS;
  });
  for (const a of ending) {
    const end = (a.trial_end ?? a.current_period_end) as string;
    items.push({ key: `gift:${a.user_id}`, tone: "warn", topic: "Offert", title: `Offert qui se termine : ${who(a.email)}`, detail: `Les mois offerts s’arrêtent le ${DAY_MONTH.format(new Date(end))}.`, action: fiche(a.user_id) });
  }
  const giftRest = (m.money?.giftsEnding7d ?? 0) - ending.length;
  if (giftRest > 0) {
    const n = ending.length ? `${giftRest} ${plural(giftRest, "autre offert finit", "autres offerts finissent")}` : `${giftRest} ${plural(giftRest, "offert finit", "offerts finissent")}`;
    items.push({ key: "gift:rest", tone: "warn", topic: "Offert", title: `${n} sous 7 jours`, detail: "Les comptes concernés sont dans l’onglet Comptes.", action: toComptes });
  }

  if (scanLate(m, now)) {
    items.push({ key: "scan", tone: "warn", topic: "Santé", title: `Dernier scan des offres ${ago(m.health.lastScanAt, now)}`, detail: "Il passe chaque jour : le service de collecte est à vérifier.", action: toSante });
  }
  if (m.health.soberMode) {
    items.push({ key: "sober", tone: "warn", topic: "Santé", title: "Mode sobre allumé", detail: "La base approche de son quota du mois : Kairo lit moins souvent.", action: toSante });
  }

  // Le rouge d'abord ; l'ordre d'insertion ensuite (tri stable).
  return items.sort((a, b) => (a.tone === b.tone ? 0 : a.tone === "fail" ? -1 : 1));
}

// ---------------------------------------------------------------------------------------------
// Les quatre chiffres
// ---------------------------------------------------------------------------------------------
export interface Figure {
  key: "revenue" | "paying" | "signups" | "ai";
  /** Libellé à l'écran, en français courant (jamais un sigle). */
  label: string;
  value: string;
  /** Le repère du chiffre, en plus petit (« sur 45 € ») ; `null` sans repère. */
  of: string | null;
  /** Une ligne sous le chiffre : sa variation sur 30 jours, ou ce qui en tient lieu. */
  sub: string;
  /** Définition exacte, au survol du libellé. */
  definition: string;
  tone: "none" | "warn" | "fail";
}

const MISSING = "pas encore calculé par la base";
const signedInt = (n: number): string => `${n < 0 ? "−" : "+"}${Math.abs(n)}`;

export function morningFigures(m: Morning, ctx: MorningContext): Figure[] {
  const d = m.sinceMonthAgo;
  const spend = spendState(m, ctx);
  const signups = m.signups30d;
  return [
    {
      key: "revenue",
      label: "Revenu mensuel",
      value: m.money ? eur(m.money.mrrCents) : "—",
      of: null,
      sub: !m.money ? MISSING : d ? `${signedEur(d.mrrCents)} sur 30 jours` : "variation dès 30 jours de relevés",
      definition: "Part mensuelle des abonnements payants, remises déduites : 79 € par an comptent 6,58 €. Les mois offerts comptent zéro.",
      tone: "none",
    },
    {
      key: "paying",
      label: "Abonnés payants",
      value: m.money ? String(m.money.paying) : "—",
      of: null,
      sub: !m.money ? MISSING : d ? (d.paying === 0 ? "stable sur 30 jours" : `${signedInt(d.paying)} sur 30 jours`) : "variation dès 30 jours de relevés",
      definition: "Comptes dont l’abonnement rapporte quelque chose ce mois-ci (paiement refusé compris, mois offerts exclus).",
      tone: "none",
    },
    {
      key: "signups",
      label: "Inscrits, 30 jours",
      value: signups ? String(signups.signups) : "—",
      of: null,
      sub: !signups
        ? MISSING
        : signups.signups === 0
          ? "aucun sur les 30 derniers jours"
          : signups.onboarded === 0
            ? "aucun n’a encore fini l’accueil"
            : `dont ${signups.onboarded} ${plural(signups.onboarded, "a fini", "ont fini")} l’accueil`,
      definition: "Comptes créés sur les 30 derniers jours, hors propriétaire et comptes internes.",
      tone: "none",
    },
    {
      key: "ai",
      label: "IA ce mois-ci",
      value: eurOfUsd(spend.spentUsd),
      of: `sur ${eurOfUsd(spend.capUsd)}`,
      sub: `${eurOfUsd(spend.projectedUsd)} en fin de mois, à ce rythme`,
      definition: `Dépense d’IA du mois, tous comptes : ${usd(spend.spentUsd)} sur ${usd(spend.capUsd)} de plafond ; la fin de mois prolonge la moyenne des 7 derniers jours. 1 € = ${String(USD_PER_EUR).replace(".", ",")} $.`,
      tone: spend.tone === "ok" ? "none" : spend.tone,
    },
  ];
}
