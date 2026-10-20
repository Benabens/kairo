/**
 * Préparation — logique pure : le niveau qu'un tour affiche POUR UN COMPTE, la date du rappel
 * avant les candidatures de l'an prochain, la progression de la semaine.
 */
import type { Round } from "./types";

export type Standing =
  | { level: "passed"; interviewId: string; heldOn: string }
  | { level: "official" }
  | { level: "candidates" };

/**
 * « Tu l'as passé » ne vient que d'un entretien du compte rattaché à CE tour ; sinon le niveau du
 * catalogue (officiel, ou d'après des retours de candidats). Les deux ne se confondent jamais.
 */
/** La clé d'un tour : « entreprise:tour » (c'est elle que garde `interview.prep_round_key`). */
export const roundKey = (companyKey: string, round: Pick<Round, "slug">): string => `${companyKey}:${round.slug}`;

export function roundStanding(
  round: Round,
  companyKey: string,
  myInterviews: readonly { id: string; heldOn: string; prepRoundKey: string | null }[],
): Standing {
  const key = roundKey(companyKey, round);
  const passed = myInterviews.filter((i) => i.prepRoundKey === key).sort((a, b) => b.heldOn.localeCompare(a.heldOn))[0];
  if (passed) return { level: "passed", interviewId: passed.id, heldOn: passed.heldOn };
  return { level: round.reliability };
}

const DAY_MS = 86_400_000;
const toMs = (day: string) => Date.parse(`${day}T00:00:00Z`);
const toDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const addDays = (day: string, n: number) => toDay(toMs(day) + n * DAY_MS);
function addYears(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCFullYear(d.getUTCFullYear() + n);
  return toDay(d.getTime());
}

/** Le rappel tombe deux semaines avant l'ouverture attendue. */
export const REMINDER_LEAD_DAYS = 14;
/** Un test en ligne arrive environ un mois après l'ouverture des candidatures. */
export const TEST_AFTER_OPENING_DAYS = 30;

export interface Reminder {
  /** AAAA-MM-JJ : quand prévenir. */
  date: string;
  /** D'où vient l'ouverture attendue : la date officielle, l'ouverture de ton offre, ou la date de ton test. */
  basis: "official" | "opening" | "test";
  /** La date de référence (ouverture officielle attendue, ouverture de l'offre, ou date du test). */
  from: string;
}

/**
 * Le rappel avant les candidatures de l'an prochain. L'ouverture attendue : la date officielle
 * de l'entreprise si le catalogue la donne, sinon un an après l'ouverture de l'offre de cette
 * année, sinon un an après ton test moins un mois. Jamais une date déjà passée.
 */
export function reminderFor(input: { opensOn?: string; openings: string[]; tests: string[] }, today: string): Reminder | null {
  if (input.opensOn) {
    let opening = `${today.slice(0, 4)}-${input.opensOn}`;
    while (addDays(opening, -REMINDER_LEAD_DAYS) <= today) opening = addYears(opening, 1);
    return { date: addDays(opening, -REMINDER_LEAD_DAYS), basis: "official", from: opening };
  }
  const latest = (days: string[]) => [...days].sort().at(-1) ?? null;
  const opening = latest(input.openings);
  const tested = latest(input.tests);
  if (!opening && !tested) return null;
  const from = (opening ?? tested)!;
  let expected = opening ? addYears(opening, 1) : addDays(addYears(tested!, 1), -TEST_AFTER_OPENING_DAYS);
  while (addDays(expected, -REMINDER_LEAD_DAYS) <= today) expected = addYears(expected, 1);
  return { date: addDays(expected, -REMINDER_LEAD_DAYS), basis: opening ? "opening" : "test", from };
}

/** Lundi de la semaine d'un jour (AAAA-MM-JJ). */
export function weekStartOf(day: string): string {
  const weekday = (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7; // lundi = 0
  return addDays(day, -weekday);
}

export interface WeekProgress {
  weekStart: string;
  items: Record<string, { done: number; target: number | null }>;
  /** Séances cochées cette semaine. */
  done: number;
  /** Séances prévues cette semaine (les choses sans rythme ne comptent pas). */
  target: number;
  /** Toutes les séances cochées depuis le début. */
  total: number;
}

export function weekProgress(
  items: readonly { id: string; perWeek: number | null }[],
  sessions: readonly { itemId: string; doneOn: string }[],
  today: string,
): WeekProgress {
  const weekStart = weekStartOf(today);
  const weekEnd = addDays(weekStart, 6);
  const out: WeekProgress["items"] = {};
  for (const item of items) out[item.id] = { done: 0, target: item.perWeek };
  let done = 0;
  for (const s of sessions) {
    if (!out[s.itemId] || s.doneOn < weekStart || s.doneOn > weekEnd) continue;
    out[s.itemId].done++;
    done++;
  }
  return {
    weekStart,
    items: out,
    done,
    target: items.reduce((sum, i) => sum + (i.perWeek ?? 0), 0),
    total: sessions.filter((s) => out[s.itemId]).length,
  };
}

/** Un délai du rappel tel que l'écran le dit (« deux semaines avant… »). */
export function daysInWords(days: number): string {
  const words: Record<number, string> = { 7: "une semaine", 14: "deux semaines", 30: "un mois" };
  return words[days] ?? `${days} jours`;
}
