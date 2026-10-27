/**
 * Compteur de lancement (Réglages, propriétaire) — module pur. Lit ce que rend
 * `launch_stats` (migration 191) : des agrégats seulement, jamais un compte nommé.
 * Testé par `__tests__/launch-stats.test.mts`.
 */

export interface LaunchTotals {
  signups: number;
  onboarded: number;
  activated: number;
  eligibleJ7: number;
  activeJ7: number;
}
export interface LaunchDay {
  day: string;
  signups: number;
  onboarded: number;
  activated: number;
}
export interface LaunchSource {
  source: string;
  campaign: string;
  signups: number;
  activated: number;
  eligibleJ7: number;
  activeJ7: number;
}
export interface LaunchStats {
  since: string;
  totals: LaunchTotals;
  days: LaunchDay[];
  sources: LaunchSource[];
}

/** Début du lancement public (inscriptions ouvertes le 11/10/2026 au soir). */
export const LAUNCH_SINCE = "2026-10-11";

/** Définitions affichées sous le tableau (les mêmes qu'en SQL, migration 191). */
export const DEFINITIONS = {
  activated: "Activé : a suivi ou ignoré au moins une offre dans les 24 h après l’inscription.",
  activeJ7:
    "Actif à J7 : une connexion ou une action (offre suivie ou ignorée, candidature déplacée, copilote) 7 jours ou plus après l’inscription. Seuls les comptes de 7 jours et plus comptent.",
  source: "Source : le paramètre utm_source du lien suivi avant l’inscription ; « direct » sans lien de campagne. Ton compte n’est jamais compté.",
} as const;

const int = (v: unknown): number => {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 0;
};
const str = (v: unknown): string => (typeof v === "string" ? v : "");

/** Lit la réponse de la RPC ; une forme inattendue donne des zéros, jamais une erreur. */
export function parseLaunchStats(raw: unknown): LaunchStats {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const t = (o.totals && typeof o.totals === "object" ? o.totals : {}) as Record<string, unknown>;
  const list = (v: unknown): Record<string, unknown>[] =>
    Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => !!x && typeof x === "object") : [];
  return {
    since: str(o.since) || LAUNCH_SINCE,
    totals: {
      signups: int(t.signups),
      onboarded: int(t.onboarded),
      activated: int(t.activated),
      eligibleJ7: int(t.eligible_j7),
      activeJ7: int(t.active_j7),
    },
    days: list(o.by_day)
      .map((d) => ({ day: str(d.day), signups: int(d.signups), onboarded: int(d.onboarded), activated: int(d.activated) }))
      .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d.day))
      .sort((a, b) => b.day.localeCompare(a.day)),
    sources: list(o.by_source).map((s) => ({
      source: str(s.source) || "direct",
      campaign: str(s.campaign),
      signups: int(s.signups),
      activated: int(s.activated),
      eligibleJ7: int(s.eligible_j7),
      activeJ7: int(s.active_j7),
    })),
  };
}

/** « 3 / 5 · 60 % » ; « — » quand le dénominateur est nul. */
export function ratio(part: number, whole: number): string {
  if (whole <= 0) return "—";
  return `${part} / ${whole} · ${Math.round((100 * part) / whole)} %`;
}

/** « 18 oct. » pour une date AAAA-MM-JJ. */
export function dayLabel(day: string): string {
  const months = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
  const [, m, d] = day.split("-").map(Number);
  return m >= 1 && m <= 12 && d ? `${d} ${months[m - 1]}` : day;
}

/** Chiffres d'exemple de l'app sans Supabase (fixtures), jamais affichés en prod. */
export const MOCK_LAUNCH_STATS = {
  since: LAUNCH_SINCE,
  totals: { signups: 4, onboarded: 3, activated: 2, eligible_j7: 1, active_j7: 1 },
  by_day: [
    { day: "2026-10-12", signups: 1, onboarded: 1, activated: 1 },
    { day: "2026-10-20", signups: 3, onboarded: 2, activated: 1 },
  ],
  by_source: [
    { source: "amis", campaign: "lancement-oct26", signups: 2, activated: 1, eligible_j7: 0, active_j7: 0 },
    { source: "direct", campaign: "", signups: 2, activated: 1, eligible_j7: 1, active_j7: 1 },
  ],
} as const;
