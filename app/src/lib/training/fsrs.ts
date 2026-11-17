/**
 * Entraînement — le moteur de répétition espacée, pur : FSRS-6 (open-spaced-repetition), poids
 * par défaut, rétention visée 0,9, en JOURS (pas d'étapes en minutes), sans « fuzz ».
 *
 * Pourquoi FSRS et pas SM-2 : `docs/plans/entretiens-v2.md` § Décisions. Écrit ici plutôt que
 * pris à `ts-fsrs` (la 6.0 exige Node ≥ 24, le MCP tourne en Node 22) ; la parité est prouvée par
 * des vecteurs générés depuis ts-fsrs 6.0.0 (`__tests__/fixtures/fsrs6-vectors.json`).
 *
 * Le MCP en garde une copie générée (`npm run sync:training`) : ne jamais l'éditer là-bas.
 */

/** La note d'un passage : 1 Raté, 2 Difficile, 3 Bien, 4 Facile. */
export type Grade = 1 | 2 | 3 | 4;

/** La mémoire d'une question après un passage (FSRS) : stabilité en jours, difficulté 1-10. */
export interface Memory {
  stability: number;
  difficulty: number;
}

/** Les 21 poids par défaut de FSRS-6. */
export const W = [
  0.212, 1.2931, 2.3065, 8.2956, 6.4133, 0.8334, 3.0194, 0.001, 1.8722, 0.1666, 0.796, 1.4835, 0.0614, 0.2629, 1.6483,
  0.6014, 1.8729, 0.5425, 0.0912, 0.0658, 0.1542,
] as const;

export const RETENTION = 0.9;
/** Horizon d'une saison de recrutement : une question ne s'éloigne jamais de plus d'un an. */
export const MAX_INTERVAL = 365;
const S_MIN = 0.001;
const S_MAX = 36500;

const round8 = (x: number) => Math.round(x * 1e8) / 1e8;
const clamp = (x: number, lo: number, hi: number) => Math.min(Math.max(x, lo), hi);

const DECAY = -W[20];
const FACTOR = round8(Math.exp(Math.log(0.9) / DECAY) - 1);

function initDifficulty(g: Grade): number {
  return round8(W[4] - Math.exp((g - 1) * W[5]) + 1);
}

function initMemory(g: Grade): Memory {
  return { stability: clamp(W[g - 1], S_MIN, S_MAX), difficulty: clamp(initDifficulty(g), 1, 10) };
}

/** Probabilité de se souvenir après `t` jours d'une mémoire de stabilité `s`. */
export function retrievability(t: number, s: number): number {
  return round8(Math.pow(1 + (FACTOR * t) / s, DECAY));
}

function nextDifficulty(d: number, g: Grade): number {
  const delta = -W[6] * (g - 3);
  const damped = d + round8((delta * (10 - d)) / 9);
  return clamp(round8(W[7] * initDifficulty(4) + (1 - W[7]) * damped), 1, 10);
}

function recallStability(d: number, s: number, r: number, g: Grade): number {
  const hard = g === 2 ? W[15] : 1;
  const easy = g === 4 ? W[16] : 1;
  const inc = Math.exp(W[8]) * (11 - d) * Math.pow(s, -W[9]) * (Math.exp((1 - r) * W[10]) - 1) * hard * easy;
  return round8(clamp(s * (1 + inc), S_MIN, S_MAX));
}

function forgetStability(d: number, s: number, r: number): number {
  return round8(clamp(W[11] * Math.pow(d, -W[12]) * (Math.pow(s + 1, W[13]) - 1) * Math.exp((1 - r) * W[14]), S_MIN, S_MAX));
}

/** La mémoire après un passage noté `g`, `t` jours après le précédent (mode long terme). */
function reviewMemory(m: Memory, t: number, g: Grade): Memory {
  const r = retrievability(t, m.stability);
  // Mode long terme : un oubli ne fait jamais monter la stabilité (w17, w18 inactifs).
  const stability = g === 1 ? clamp(round8(m.stability), S_MIN, forgetStability(m.difficulty, m.stability, r)) : recallStability(m.difficulty, m.stability, r, g);
  return { stability, difficulty: nextDifficulty(m.difficulty, g) };
}

function nextIntervalRaw(s: number): number {
  return Math.max(Math.round((s / FACTOR) * (Math.pow(RETENTION, 1 / DECAY) - 1)), 1);
}

/** Jours entre deux dates `AAAA-MM-JJ` (calendrier, sans fuseau). */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

export function addDays(day: string, n: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
}

/** Quatre intervalles ordonnés comme ts-fsrs : Raté < Difficile < Bien < Facile, plafonnés. */
function orderedIntervals(raw: readonly number[]): number[] {
  const out: number[] = [];
  for (const [i, r] of raw.entries()) {
    const floor = i === 0 || out[i - 1] === 0 ? 0 : out[i - 1] + 1;
    out.push(Math.min(i === 0 ? r : Math.max(r, floor), MAX_INTERVAL));
  }
  return out;
}

export interface Scheduled {
  memory: Memory;
  intervalDays: number;
  /** Le jour de retour (`AAAA-MM-JJ`). */
  dueOn: string;
  /** Jours écoulés depuis le passage précédent (0 pour une question nouvelle). */
  elapsedDays: number;
}

/** Le passage précédent d'une question : son jour et la mémoire qui en est sortie. */
export interface Previous {
  on: string;
  memory: Memory;
}

/**
 * Le passage d'une question notée `grade` le jour `on` : la mémoire qui en sort et son jour de
 * retour. `prev` = le passage précédent (null pour une question nouvelle).
 */
export function schedule(prev: Previous | null, grade: Grade, on: string): Scheduled {
  const elapsedDays = prev ? daysBetween(prev.on, on) : 0;
  if (elapsedDays < 0) throw new RangeError(`passage du ${on} avant le précédent (${prev?.on})`);
  const candidates = ([1, 2, 3, 4] as const).map((g) => (prev ? reviewMemory(prev.memory, elapsedDays, g) : initMemory(g)));
  const intervals = orderedIntervals(candidates.map((m) => nextIntervalRaw(m.stability)));
  const intervalDays = intervals[grade - 1];
  return { memory: candidates[grade - 1], intervalDays, dueOn: addDays(on, intervalDays), elapsedDays };
}
