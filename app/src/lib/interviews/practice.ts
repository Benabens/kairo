/**
 * Mode « S'entraîner » — logique pure : le code de départ d'un exercice, le minuteur façon
 * examen et le temps donné par défaut. L'exécution (Pyodide) vit dans le navigateur.
 */

const SIGNATURE = /^([A-Za-z_][A-Za-z0-9_]*)\s*\((.*)\)\s*(->\s*\S.*)?$/;

/** Le code dans l'éditeur au premier essai : celui de l'énoncé, sinon une fonction vide à la signature de l'exercice. */
export function starterCode(ex: { starterCode: string | null; signature: string | null }, language: string | null): string {
  if (ex.starterCode?.trim()) return ex.starterCode;
  const signature = ex.signature?.trim() ?? "";
  if (!signature) return "# Ton code ici\n";
  if (!SIGNATURE.test(signature)) return `# Ton code ici\n# ${signature}\n`;
  const imports: string[] = [];
  if (/numpy/i.test(language ?? "") || /\bnp\./.test(signature)) imports.push("import numpy as np");
  if (/pandas/i.test(language ?? "") || /\bpd\./.test(signature)) imports.push("import pandas as pd");
  const head = imports.length ? `${imports.join("\n")}\n\n\n` : "";
  return `${head}def ${signature}:\n    # Ton code ici\n    raise NotImplementedError\n`;
}

/** Un exercice de CODE : un code fourni, une signature, ou des tests déjà écrits ; sinon une question orale ou un QCM. */
export function hasCode(ex: { starterCode: string | null; signature: string | null; tests: string | null }): boolean {
  return Boolean(ex.starterCode?.trim() || ex.signature?.trim() || ex.tests?.trim());
}

/** Le navigateur ne lance que du Python (Pyodide). Sans langage noté, on propose Python. */
export function canPractice(language: string | null): boolean {
  return !language || /python/i.test(language);
}

export type ClockPhase = "running" | "last_minutes" | "over";

export interface Clock {
  elapsedSeconds: number;
  /** null : sans limite. Négatif : dépassement. */
  remainingSeconds: number | null;
  phase: ClockPhase;
}

/** Les cinq dernières minutes sont signalées, comme dans une salle d'examen. */
export const LAST_MINUTES_SECONDS = 5 * 60;

export function clock(startedAtMs: number, limitSeconds: number | null, nowMs: number): Clock {
  const elapsedSeconds = Math.max(0, Math.floor((nowMs - startedAtMs) / 1000));
  if (limitSeconds === null) return { elapsedSeconds, remainingSeconds: null, phase: "running" };
  const remainingSeconds = limitSeconds - elapsedSeconds;
  const phase: ClockPhase = remainingSeconds <= 0 ? "over" : remainingSeconds <= LAST_MINUTES_SECONDS ? "last_minutes" : "running";
  return { elapsedSeconds, remainingSeconds, phase };
}

/** 20:00 · -01:00 · 1:02:05 */
export function formatClock(seconds: number): string {
  const sign = seconds < 0 ? "-" : "";
  const s = Math.abs(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${sign}${h}:${pad(m)}:${pad(r)}` : `${sign}${pad(m)}:${pad(r)}`;
}

export const DEFAULT_TIME_LIMIT_MINUTES = 30;

/** Le temps de l'exercice, sinon la durée du test partagée entre ses exercices, sinon 30 minutes. */
export function defaultTimeLimitMinutes(
  ex: { timeLimitMinutes: number | null },
  interview: { durationMinutes: number | null },
  exerciseCount: number,
): number {
  if (ex.timeLimitMinutes) return ex.timeLimitMinutes;
  if (interview.durationMinutes && exerciseCount > 0) return Math.max(1, Math.floor(interview.durationMinutes / exerciseCount));
  return DEFAULT_TIME_LIMIT_MINUTES;
}
