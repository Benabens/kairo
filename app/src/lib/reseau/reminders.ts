/**
 * Rappels du Réseau — stockés (reseau.reminder) et DÉRIVÉS à la lecture, sans
 * cron ni ligne en base (un rappel reporté reste en attente, un retard se dit en jours) :
 *   - anniversaire dans les 14 jours (person.birthday) ;
 *   - relance quand la cadence du contact (`follow_up_every_months`) est
 *     dépassée ou le sera dans la semaine. PAS de cadence par défaut
 *     (décision de Ben) : sans cadence, aucune relance dérivée.
 * Un rappel stocké du même type pour le même contact masque le dérivé.
 */
import { addDays, dayDiff, dayMonth, dueLabel } from "./dates";
import type { Contact, ReminderKind, StoredReminder } from "./types";

/** now = en retard ou aujourd'hui ; soon = dans les 7 jours ; later = au-delà. */
export type ReminderSection = "now" | "soon" | "later";

export interface ReminderItem {
  /** id du rappel stocké, ou `derived:<kind>:<personId>` */
  id: string;
  personId: string;
  kind: ReminderKind;
  derived: boolean;
  /** « Anniversaire de Paul », « Relancer Paul », « Rappel · Paul » */
  title: string;
  /** L'angle proposé (« Lui souhaiter bonne chance pour le GMAT »), la cadence… */
  detail: string;
  dueDate: string;
  /** Jours avant l'échéance (négatif = en retard). */
  days: number;
  when: string;
  section: ReminderSection;
}

export const isDerivedReminder = (id: string): boolean => id.startsWith("derived:");

const BIRTHDAY_WINDOW = 14;
const FOLLOW_UP_LEAD = 7;

function sectionOf(days: number): ReminderSection {
  if (days <= 0) return "now";
  if (days <= 7) return "soon";
  return "later";
}

/** Prochaine occurrence d'un anniversaire (jour même compris), en ISO. */
export function nextBirthday(birthdayIso: string, todayIso: string): string {
  const md = birthdayIso.slice(5, 10);
  const year = Number(todayIso.slice(0, 4));
  // 29 février hors année bissextile : fêté le 1er mars.
  const at = (y: number) => {
    const iso = `${y}-${md}`;
    return md === "02-29" && !(y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0)) ? `${y}-03-01` : iso;
  };
  const thisYear = at(year);
  return dayDiff(todayIso, thisYear) >= 0 ? thisYear : at(year + 1);
}

const TITLE: Record<ReminderKind, (name: string) => string> = {
  birthday: (n) => `Anniversaire de ${n}`,
  follow_up: (n) => `Relancer ${n}`,
  event: (n) => `Rappel · ${n}`,
};

/**
 * Tous les rappels à venir du Réseau, triés par échéance. `stored` = rappels
 * EN ATTENTE ; un rappel sans date n'a pas d'échéance à montrer (ignoré).
 */
export function buildReminders(
  contacts: Contact[],
  stored: StoredReminder[],
  todayIso: string,
): ReminderItem[] {
  const byId = new Map(contacts.map((c) => [c.id, c]));
  const out: ReminderItem[] = [];
  const storedKeys = new Set<string>();

  for (const r of stored) {
    const c = byId.get(r.personId);
    if (!c || r.status !== "pending" || !r.dueDate) continue;
    storedKeys.add(`${r.kind}:${r.personId}`);
    const days = dayDiff(todayIso, r.dueDate);
    out.push({
      id: r.id,
      personId: c.id,
      kind: r.kind,
      derived: false,
      title: TITLE[r.kind](c.name),
      detail: r.angle ?? "",
      dueDate: r.dueDate,
      days,
      when: dueLabel(r.dueDate, todayIso),
      section: sectionOf(days),
    });
  }

  for (const c of contacts) {
    if (c.birthday && !storedKeys.has(`birthday:${c.id}`)) {
      const due = nextBirthday(c.birthday, todayIso);
      const days = dayDiff(todayIso, due);
      if (days <= BIRTHDAY_WINDOW) {
        out.push({
          id: `derived:birthday:${c.id}`,
          personId: c.id,
          kind: "birthday",
          derived: true,
          title: TITLE.birthday(c.name),
          detail: dayMonth(c.birthday, false),
          dueDate: due,
          days,
          when: dueLabel(due, todayIso),
          section: sectionOf(days),
        });
      }
    }
    if (c.followUpEveryMonths && c.lastContactAt && !storedKeys.has(`follow_up:${c.id}`)) {
      const due = addDays(c.lastContactAt, c.followUpEveryMonths * 30);
      const days = dayDiff(todayIso, due);
      if (days <= FOLLOW_UP_LEAD) {
        out.push({
          id: `derived:follow_up:${c.id}`,
          personId: c.id,
          kind: "follow_up",
          derived: true,
          title: TITLE.follow_up(c.name),
          detail: c.followUpEveryMonths === 1 ? "Tous les mois" : `Tous les ${c.followUpEveryMonths} mois`,
          dueDate: due,
          days,
          when: dueLabel(due, todayIso),
          section: sectionOf(days),
        });
      }
    }
  }

  return out.sort((a, b) => a.days - b.days || a.title.localeCompare(b.title, "fr"));
}

/** « Plus tard » = demain, le rappel reste en attente (un `snoozed` sans date disparaissait pour toujours). */
export function snoozeDate(todayIso: string): string {
  return addDays(todayIso, 1);
}
