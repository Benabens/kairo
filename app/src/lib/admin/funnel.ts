/**
 * Administration › Argent › « Parcours des inscrits » (admin v2, lot 5) : l'entonnoir par semaine
 * d'inscription de `kairo_funnel()` (237, définitions dans `docs/ANALYTICS.md`), déjà lu par
 * `admin_overview().funnel` (245) : aucun appel de plus. Des marches en mots et en parts des inscrits,
 * jamais un « taux d'activation » de tête : « Ont gardé une offre » n'est qu'une marche tant que la règle
 * de PostHog (les activés restent nettement plus que les autres) n'est pas vérifiée
 * (admin-v2-recherche § d-4). Lecture défensive. Testé dans `lib/__tests__/admin-funnel.test.mts`.
 */
import { percent } from "./admin-core";

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : null);
const num = (v: unknown): number => {
  const n = typeof v === "number" ? v : Number(v ?? 0);
  return Number.isFinite(n) && n > 0 ? n : 0;
};
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 86_400_000;

export interface FunnelWeek {
  /** Le lundi de la semaine d'inscription (heure de Zurich), « 2026-12-07 ». */
  week: string;
  signups: number;
  onboarded: number;
  subscribed: number;
  payingNow: number;
  kept: number;
  applied: number;
  assistant: number;
  cancelled: number;
}

export interface Funnel {
  since: string | null;
  weeks: FunnelWeek[];
}

/** `admin_overview().funnel` ; `null` si la clé manque ou ne se lit pas. */
export function readFunnel(raw: unknown): Funnel | null {
  const r = obj(raw);
  if (!r || !Array.isArray(r.semaines)) return null;
  const weeks = r.semaines.flatMap((x): FunnelWeek[] => {
    const w = obj(x);
    const week = typeof w?.semaine === "string" ? w.semaine.slice(0, 10) : "";
    if (!w || !ISO_DAY.test(week)) return [];
    return [
      {
        week,
        signups: num(w.inscrits),
        onboarded: num(w.profil_rempli),
        subscribed: num(w.abonnes),
        payingNow: num(w.payants_aujourd_hui),
        kept: num(w.offre_retenue),
        applied: num(w.candidature),
        assistant: num(w.assistant_connecte),
        cancelled: num(w.resilies),
      },
    ];
  });
  return { since: typeof r.depuis === "string" ? r.depuis : null, weeks };
}

type StepKey = "signups" | "onboarded" | "subscribed" | "kept" | "applied" | "assistant";

/** Les marches, dans l'ordre du parcours (`docs/ANALYTICS.md`) ; l'offre notée, automatique, n'en est pas une. */
export const FUNNEL_STEPS: readonly { key: StepKey; label: string; hint: string }[] = [
  { key: "signups", label: "Inscrits", hint: "Comptes créés sur la période (semaine par semaine dans le tableau), toi exclu." },
  { key: "onboarded", label: "Profil rempli", hint: "Ont fini l’accueil (la page de bienvenue)." },
  { key: "subscribed", label: "Abonnés", hint: "Ont souscrit au moins une fois, même s’ils ont résilié depuis." },
  {
    key: "kept",
    label: "Ont gardé une offre",
    hint: "Au moins une offre gardée dans leur suivi : le premier vrai geste dans Kairo. Candidate pour mesurer l’activation, pas encore vérifiée.",
  },
  { key: "applied", label: "Ont candidaté", hint: "Au moins une candidature marquée envoyée." },
  { key: "assistant", label: "Ont relié Claude", hint: "Ont autorisé Claude à lire leur Kairo, même s’ils l’ont retiré depuis." },
];

export interface FunnelStep {
  key: StepKey;
  label: string;
  hint: string;
  count: number;
  /** Part des inscrits (0 à 1) ; 0 sans inscrit. */
  ratio: number;
  /** « 30 % », « — » sans inscrit. */
  share: string;
}

type CountKey = { [K in keyof FunnelWeek]: FunnelWeek[K] extends number ? K : never }[keyof FunnelWeek];
const sum = (weeks: FunnelWeek[], key: CountKey): number => weeks.reduce((s, w) => s + w[key], 0);

/** Les six marches sur toute la fenêtre (12 semaines), chacune en part des inscrits. */
export function funnelSteps(f: Funnel): FunnelStep[] {
  const signups = sum(f.weeks, "signups");
  return FUNNEL_STEPS.map((s) => {
    const count = sum(f.weeks, s.key);
    return { ...s, count, ratio: signups ? count / signups : 0, share: signups ? percent(count / signups) : "—" };
  });
}

/** Ce qui n'est pas une marche : les payants d'aujourd'hui et les résiliés, parmi ces inscrits. */
export function funnelAside(f: Funnel): { payingNow: number; cancelled: number } {
  return { payingNow: sum(f.weeks, "payingNow"), cancelled: sum(f.weeks, "cancelled") };
}

const WEEK = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", timeZone: "UTC" });
/** Une cohorte de moins de 14 jours n'a pas fini son parcours : on la lit, sans la juger. */
const RECENT_MS = 14 * DAY_MS;

export interface FunnelWeekRow {
  week: string;
  /** « 7 déc. » : le lundi de la semaine. */
  label: string;
  signups: number;
  /** Les marches après « Inscrits », dans l'ordre de `FUNNEL_STEPS`. */
  cells: { key: StepKey; count: number; share: string }[];
  recent: boolean;
}

export function funnelWeeks(f: Funnel, now: Date): FunnelWeekRow[] {
  return [...f.weeks]
    .sort((a, b) => b.week.localeCompare(a.week))
    .map((w) => {
      const monday = new Date(`${w.week}T00:00:00Z`);
      return {
        week: w.week,
        label: WEEK.format(monday),
        signups: w.signups,
        cells: FUNNEL_STEPS.slice(1).map((s) => ({ key: s.key, count: w[s.key], share: !w.signups ? "—" : w[s.key] ? percent(w[s.key] / w.signups) : "" })),
        recent: now.getTime() - monday.getTime() < RECENT_MS,
      };
    });
}
