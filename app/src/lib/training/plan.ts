/**
 * Entraînement — l'état des questions et le choix de la prochaine, pur (glossaire : `CONTEXT.md`
 * § Entraînement : répétition espacée).
 *
 * Une question d'entraînement est soit une des MIENNES (un exercice de mes entretiens, 142), soit
 * une question VUE EN VRAI du catalogue public (`lib/training/real-questions`). Son état vient de
 * son dernier passage (`training_review`, migration 221) ; le moteur FSRS est dans `fsrs.ts`.
 *
 * Le MCP en garde une copie générée (`npm run sync:training`) : ne jamais l'éditer là-bas.
 */
import type { Grade, Memory } from "./fsrs";

export const SPACES = ["technique", "fit", "code"] as const;
export type Space = (typeof SPACES)[number];

export const SPACE_LABELS: Record<Space, string> = {
  technique: "Entretien technique",
  fit: "Entretien fit",
  code: "Code",
};

export function isSpace(v: unknown): v is Space {
  return typeof v === "string" && (SPACES as readonly string[]).includes(v);
}

export const GRADES = [1, 2, 3, 4] as const;

/** Les quatre notes d'un passage (glossaire : Note). */
export const GRADE_LABELS: Record<Grade, string> = { 1: "Raté", 2: "Difficile", 3: "Bien", 4: "Facile" };

export function isGrade(v: unknown): v is Grade {
  return v === 1 || v === 2 || v === 3 || v === 4;
}

/** Une mémoire qui tient trois semaines : au-delà, une question bien notée est maîtrisée. */
export const MASTERED_STABILITY = 21;

/** Le dernier passage d'une question. */
export interface LastPassage {
  on: string;
  grade: Grade;
  dueOn: string;
  memory: Memory;
  /** Nombre de passages. */
  count: number;
}

export interface TrainingItem {
  /** Identifiant stable : l'id de l'exercice, ou la clé de la question vue en vrai. */
  key: string;
  space: Space;
  source: "mine" | "catalogue";
  /** Clés d'entreprise normalisées (la mienne, ou les firmes où elle a été vue en vrai). */
  companies: string[];
  skills: string[];
  /** Le jour de l'entretien où je l'ai eue (null pour une question vue en vrai). */
  seenOn: string | null;
  last: LastPassage | null;
}

export type Level = "new" | "learning" | "mastered" | "weak";

export interface ItemState {
  /** Son jour de retour est aujourd'hui ou passé. */
  due: boolean;
  /** Jamais passée. */
  fresh: boolean;
  level: Level;
}

export function itemState(item: TrainingItem, today: string): ItemState {
  const last = item.last;
  if (!last) return { due: false, fresh: true, level: "new" };
  const level: Level = last.grade <= 2 ? "weak" : last.memory.stability >= MASTERED_STABILITY ? "mastered" : "learning";
  return { due: last.dueOn <= today, fresh: false, level };
}

export interface PickFilter {
  space?: Space | null;
  /** Clé d'entreprise normalisée : seulement ses questions. */
  company?: string | null;
  /** Les firmes visées (candidatures en cours) : leurs questions vues en vrai passent d'abord. */
  targets?: readonly string[];
  /** Questions déjà servies dans la séance (passées sans note, ou à sauter). */
  exclude?: readonly string[];
}

export type PickReason = "due" | "new-mine" | "new-real";

export interface Pick {
  item: TrainingItem;
  reason: PickReason;
  /** Ce qui reste dans le filtre après celle-ci. */
  remaining: { due: number; new: number };
}

const daysLate = (dueOn: string, today: string) => Date.parse(`${today}T00:00:00Z`) - Date.parse(`${dueOn}T00:00:00Z`);

/**
 * La prochaine question d'une séance : d'abord celles qui reviennent (la plus en retard, puis la
 * moins stable ; les miennes avant celles vues en vrai à égalité), puis mes questions jamais
 * passées (l'entretien le plus récent d'abord), puis les questions vues en vrai (firmes visées
 * d'abord, puis celles vues chez le plus de firmes). Null : rien dans ce filtre.
 */
export function pickNext(items: readonly TrainingItem[], today: string, filter: PickFilter): Pick | null {
  const skip = new Set(filter.exclude ?? []);
  const pool = items.filter(
    (i) => !skip.has(i.key) && (!filter.space || i.space === filter.space) && (!filter.company || i.companies.includes(filter.company)),
  );
  const due = pool
    .filter((i) => i.last && i.last.dueOn <= today)
    .sort(
      (a, b) =>
        daysLate(b.last!.dueOn, today) - daysLate(a.last!.dueOn, today) ||
        a.last!.memory.stability - b.last!.memory.stability ||
        Number(a.source === "catalogue") - Number(b.source === "catalogue"),
    );
  const mine = pool.filter((i) => !i.last && i.source === "mine").sort((a, b) => (b.seenOn ?? "").localeCompare(a.seenOn ?? ""));
  const targets = new Set(filter.targets ?? []);
  const targeted = (i: TrainingItem) => i.companies.some((c) => targets.has(c));
  const real = pool
    .filter((i) => !i.last && i.source === "catalogue")
    .sort((a, b) => Number(targeted(b)) - Number(targeted(a)) || b.companies.length - a.companies.length);
  const remaining = (taken: number, isDue: boolean) => ({
    due: due.length - (isDue ? taken : 0),
    new: mine.length + real.length - (isDue ? 0 : taken),
  });
  if (due.length) return { item: due[0], reason: "due", remaining: remaining(1, true) };
  if (mine.length) return { item: mine[0], reason: "new-mine", remaining: remaining(1, false) };
  if (real.length) return { item: real[0], reason: "new-real", remaining: remaining(1, false) };
  return null;
}

export interface Counts {
  questions: number;
  due: number;
  new: number;
  mastered: number;
  weak: number;
  learning: number;
  /** Le prochain jour de retour après aujourd'hui (null : aucun). */
  nextDueOn: string | null;
}

export interface SkillCounts extends Counts {
  skill: string;
}

export interface Standing {
  total: Counts;
  bySpace: Record<Space, Counts>;
  /** Par compétence, la plus fournie d'abord. */
  bySkill: SkillCounts[];
}

const empty = (): Counts => ({ questions: 0, due: 0, new: 0, mastered: 0, weak: 0, learning: 0, nextDueOn: null });

function add(c: Counts, item: TrainingItem, s: ItemState, today: string): void {
  c.questions += 1;
  if (s.due) c.due += 1;
  c[s.level] += 1;
  const dueOn = item.last?.dueOn;
  if (dueOn && dueOn > today && (c.nextDueOn === null || dueOn < c.nextDueOn)) c.nextDueOn = dueOn;
}

/**
 * Où j'en suis : mes questions, et les questions vues en vrai que j'ai déjà passées (une question
 * du catalogue jamais travaillée n'est pas « à moi »).
 */
export function standing(items: readonly TrainingItem[], today: string): Standing {
  const total = empty();
  const bySpace = { technique: empty(), fit: empty(), code: empty() } satisfies Record<Space, Counts>;
  const skills = new Map<string, SkillCounts>();
  for (const item of items) {
    if (item.source === "catalogue" && !item.last) continue;
    const s = itemState(item, today);
    add(total, item, s, today);
    add(bySpace[item.space], item, s, today);
    for (const skill of new Set(item.skills)) {
      let c = skills.get(skill);
      if (!c) skills.set(skill, (c = { skill, ...empty() }));
      add(c, item, s, today);
    }
  }
  const bySkill = [...skills.values()].sort((a, b) => b.questions - a.questions || a.skill.localeCompare(b.skill));
  return { total, bySpace, bySkill };
}
