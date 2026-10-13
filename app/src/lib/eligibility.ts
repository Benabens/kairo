/**
 * Éligibilité d'une offre pour le compte : ce que l'annonce exige (niveau d'études,
 * inscription, droit au travail, pays, engagement), comparé à son profil.
 *
 * Écrite par le scraper (`scraper/fit.py` : `fit_verdict`, `fit_gaps`, `fit_checked_at`,
 * dans la lecture du compte). Ici, seulement la lecture : rien n'est inventé — pas de
 * verdict en base, pas d'éligibilité ; un verdict ou un état inconnu n'est pas traduit.
 * Purement informatif : un verdict ne retire jamais une offre.
 */

export type FitLevel = "ok" | "a_risque" | "hors_cible";
export type FitStatus = "acquis" | "partiel" | "manquant";

export interface FitGap {
  /** L'exigence, telle que le scraper la formule (« Niveau d'études : Master minimum »). */
  requirement: string;
  status: FitStatus;
  level: FitLevel;
  /** La phrase de l'annonce ; vide si l'extraction n'en a pas gardé. */
  quote: string;
  /** Ce que le profil du compte en dit (« toi : Bachelor »). */
  note: string;
}

export interface Eligibility {
  verdict: FitLevel;
  gaps: FitGap[];
  /** Date de la lecture de l'annonce (ISO), ou null. */
  checkedAt: string | null;
}

export const VERDICT_LABEL: Record<FitLevel, string> = {
  ok: "Rien ne bloque",
  a_risque: "À risque",
  hors_cible: "Hors cible",
};

export const STATUS_LABEL: Record<FitStatus, string> = {
  acquis: "Rempli",
  partiel: "En partie",
  manquant: "Manquant",
};

const LEVELS: readonly string[] = ["ok", "a_risque", "hors_cible"];
const STATUSES: readonly string[] = ["acquis", "partiel", "manquant"];
const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "");

function parseGap(raw: unknown): FitGap | null {
  if (!raw || typeof raw !== "object") return null;
  const g = raw as Record<string, unknown>;
  const requirement = text(g.exigence);
  if (!requirement || !STATUSES.includes(g.statut as string)) return null;
  // Avant le verdict à trois niveaux, un écart ne portait que `bloquant` / `preavis`.
  const level = LEVELS.includes(g.niveau as string)
    ? (g.niveau as FitLevel)
    : g.bloquant === true ? "hors_cible" : g.preavis === true ? "a_risque" : "ok";
  return { requirement, status: g.statut as FitStatus, level, quote: text(g.citation), note: text(g.note) };
}

/** La lecture du compte (`my_opportunity`) → l'éligibilité affichée, ou null si jamais analysée. */
export function parseEligibility(
  row: { fit_verdict?: unknown; fit_gaps?: unknown; fit_checked_at?: unknown } | null | undefined,
): Eligibility | null {
  if (!row || !LEVELS.includes(row.fit_verdict as string)) return null;
  const gaps = Array.isArray(row.fit_gaps)
    ? row.fit_gaps.map(parseGap).filter((g): g is FitGap => g !== null)
    : [];
  return { verdict: row.fit_verdict as FitLevel, gaps, checkedAt: text(row.fit_checked_at) || null };
}

const RANK: Record<FitLevel, number> = { hors_cible: 0, a_risque: 1, ok: 2 };

/**
 * Ce qui se discute (hors cible d'abord), puis le reste : les points sans difficulté, qu'ils
 * soient remplis ou seulement en partie (un temps partiel possible, une durée non précisée).
 */
export function splitGaps(e: Eligibility): { open: FitGap[]; met: FitGap[] } {
  const open = e.gaps
    .filter((g) => g.level !== "ok")
    .map((g, i) => ({ g, i }))
    .sort((a, b) => RANK[a.g.level] - RANK[b.g.level] || a.i - b.i)
    .map(({ g }) => g);
  return { open, met: e.gaps.filter((g) => g.level === "ok") };
}

/** La phrase sous le verdict. */
export function eligibilityLede(e: Eligibility): string {
  if (e.verdict === "ok") return "Rien dans l'annonce ne t'empêche de postuler.";
  const n = e.gaps.filter((g) => g.level === e.verdict).length;
  if (e.verdict === "a_risque") {
    const subject = n > 1 ? `${n} points se discutent` : `${n === 1 ? "1" : "Un"} point se discute`;
    return `${subject} : tu peux postuler, en le sachant.`;
  }
  return n > 1
    ? `${n} conditions de l'annonce ne sont pas remplies par ton profil.`
    : `${n === 1 ? "1" : "Une"} condition de l'annonce n'est pas remplie par ton profil.`;
}
