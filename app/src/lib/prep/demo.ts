/**
 * Démonstration de la préparation sans base (mode fixtures) : plans, séances, tours et essais en
 * mémoire du serveur de développement. Aucune donnée réelle.
 */
import type { AttemptInput } from "../interviews/input";
import type { Attempt } from "../interviews/model";
import type { Plan, PlanSession, Variant, VariantRecord } from "./db";

const plans = new Map<string, Plan>();
const rounds = new Map<string, string | null>();
const ready = new Map<string, string | null>();
const tests = new Map<string, string | null>();
const attempts: Attempt[] = [];

export const demoPlan = (companyKey: string): Plan | null => plans.get(companyKey) ?? null;

export function demoReminders(): { companyKey: string; remindOn: string }[] {
  return [...plans.values()].flatMap((p) => (p.remindOn ? [{ companyKey: p.companyKey, remindOn: p.remindOn }] : []));
}

export function demoCreatePlan(companyKey: string, remindOn: string | null, items: { text: string; perWeek: number | null }[]): void {
  if (plans.has(companyKey)) return;
  plans.set(companyKey, {
    id: crypto.randomUUID(),
    companyKey,
    remindOn,
    items: items.map((i, position) => ({ id: crypto.randomUUID(), text: i.text, perWeek: i.perWeek, position })),
    sessions: [],
  });
}

const planOf = (pred: (p: Plan) => boolean) => [...plans.values()].find(pred) ?? null;

export function demoSetReminder(planId: string, remindOn: string | null): void {
  const p = planOf((x) => x.id === planId);
  if (p) p.remindOn = remindOn;
}

export function demoDeletePlan(planId: string): void {
  const p = planOf((x) => x.id === planId);
  if (p) plans.delete(p.companyKey);
}

export function demoAddItem(planId: string, text: string, perWeek: number | null, position: number): void {
  planOf((x) => x.id === planId)?.items.push({ id: crypto.randomUUID(), text, perWeek, position });
}

export function demoDeleteItem(itemId: string): void {
  const p = planOf((x) => x.items.some((i) => i.id === itemId));
  if (!p) return;
  p.items = p.items.filter((i) => i.id !== itemId);
  p.sessions = p.sessions.filter((s) => s.itemId !== itemId);
}

export function demoAddSession(itemId: string, doneOn: string): PlanSession | null {
  const p = planOf((x) => x.items.some((i) => i.id === itemId));
  if (!p) return null;
  const s = { id: crypto.randomUUID(), itemId, doneOn };
  p.sessions.unshift(s);
  return s;
}

export function demoDeleteSession(sessionId: string): void {
  const p = planOf((x) => x.sessions.some((s) => s.id === sessionId));
  if (p) p.sessions = p.sessions.filter((s) => s.id !== sessionId);
}

export const demoRound = (interviewId: string): string | null => rounds.get(interviewId) ?? null;
export const demoSetRound = (interviewId: string, key: string | null): void => void rounds.set(interviewId, key);
export const demoReady = (exerciseId: string): string | null => ready.get(exerciseId) ?? null;
export const demoSetReady = (exerciseId: string, on: boolean): void => void ready.set(exerciseId, on ? new Date().toISOString() : null);

export const demoTests = (key: string): string | null => tests.get(key) ?? null;
export const demoSetTests = (key: string, value: string | null): void => void tests.set(key, value);
export const demoAttempts = (key: string): Attempt[] => attempts.filter((a) => a.exerciseId === key).sort((a, b) => b.createdAt.localeCompare(a.createdAt));

export function demoAddAttempt(key: string, input: AttemptInput): Attempt {
  const a: Attempt = { ...input, id: crypto.randomUUID(), exerciseId: key, createdAt: new Date().toISOString() };
  attempts.push(a);
  return a;
}

/** Une variante inventée de l'exercice de démonstration « Compter les suites de signes ». */
const variants: VariantRecord[] = [
  {
    id: "7d1f2a10-0000-4000-8000-0000000000f1",
    sourceExerciseId: "7d1f2a10-0000-4000-8000-0000000000e3",
    title: "Plus longue série de hausses",
    difficulty: "easy",
    summary: "La plus longue suite de rendements strictement positifs.",
    timeLimitMinutes: 10,
    createdAt: "2026-10-20T08:00:00.000Z",
    statement: "Écris longest_up_run(returns) qui rend la longueur de la plus longue suite de rendements strictement positifs.",
    rules: ["Une liste vide rend 0.", "Un rendement nul coupe la série."],
    signature: "longest_up_run(returns: list) -> int",
    imports: [],
    exampleTests:
      "def test_une_serie():\n    assert longest_up_run([0.1, 0.2, -0.1, 0.3]) == 2\n\n\ndef test_vide():\n    assert longest_up_run([]) == 0\n",
    source: { title: "Compter les suites de signes", interviewId: "7d1f2a10-0000-4000-8000-000000000003", company: "Optiver" },
  },
];

export const demoVariants = (sourceIds: string[]): Variant[] => variants.filter((v) => sourceIds.includes(v.sourceExerciseId));
export const demoVariant = (id: string): VariantRecord | null => variants.find((v) => v.id === id) ?? null;
