/**
 * Banc de l'entraînement (Entretiens v2, migration 221) : la base des capacités (`capDb` : deux
 * exercices de code Nova, sentinelles de notes et de code) + une question fit chez Acme (la plus
 * récente) et une question technique chez Nova,
 * un entretien Optiver À VENIR (firme visée), une ligne de projet dans Mon CV,
 * et les trois tables de la 221 (`training_review`, `skill_post`, `prep_entry`) avec ce que leurs
 * contraintes refusent (`skill_post_source_one`, `prep_entry_one`).
 */
import { fixedClock } from "../core/clock.js";
import { CAP, type CapDbOptions, capDb, TODAY } from "./capacites-db.js";
import { testCtx } from "./context.js";
import type { WriteDb } from "./write-db.js";

export { CAP, TODAY };
export const TR = {
  fit: "c7100000-0000-4000-8000-0000000000f1",
  technique: "c7100000-0000-4000-8000-0000000000e1",
  interviewOptiver: "c7000000-0000-4000-8000-0000000000a1",
} as const;
export const PROJECT_LINE = "Kairo — CRM de recherche de stage, Next.js + Supabase, 30 utilisateurs";

const plusDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

export function trainingDb(opts: CapDbOptions = {}): WriteDb {
  const w = capDb(TODAY, {
    ...opts,
    fault(op, table, payload, db) {
      if (op === "insert" && table === "skill_post") {
        for (const r of payload as Record<string, unknown>[]) {
          if (r.source_url && db.skill_post.some((p) => p.source_url === r.source_url)) {
            return { code: "23505", message: 'duplicate key value violates unique constraint "skill_post_source_one"' };
          }
        }
      }
      if (op === "insert" && table === "prep_entry") {
        for (const r of payload as Record<string, unknown>[]) {
          if (db.prep_entry.some((p) => p.company_key === r.company_key && p.round_slug === r.round_slug)) {
            return { code: "23505", message: 'duplicate key value violates unique constraint "prep_entry_one"' };
          }
        }
      }
      if (op === "insert" && table === "training_review") {
        // Déclencheur `training_review_guard` (221) : la base pose l'heure du passage.
        for (const r of payload as Record<string, unknown>[]) r.reviewed_at ??= new Date().toISOString();
      }
      return opts.fault?.(op, table, payload, db);
    },
  });
  if (opts.bare) return w;
  const { db } = w;
  for (const e of db.interview_exercise) Object.assign(e, { space: "code", space_by: "rule" });
  db.interview.push({
    id: TR.interviewOptiver,
    application_id: null,
    company: "Optiver",
    role: "Software Engineer Intern",
    title: null,
    kind: "technical",
    held_on: plusDays(TODAY, 4),
    platform: null,
    language: null,
    duration_minutes: null,
    outcome: "pending",
    notes: null,
    takeaways: null,
    prep_round_key: null,
  });
  db.interview_exercise.push(
    {
      id: TR.fit,
      interview_id: CAP.interviewAcme,
      position: 0,
      title: "Tell me about yourself",
      difficulty: null,
      format: "question orale",
      summary: null,
      statement: null,
      rules: [],
      pitfalls: [],
      to_practice: ["Finir par pourquoi Acme"],
      signature: null,
      starter_code: null,
      oral_prompt: "Présente-toi en deux minutes.",
      tests: null,
      time_limit_minutes: null,
      space: "fit",
      space_by: "rule",
    },
    {
      id: TR.technique,
      interview_id: CAP.interviewNova,
      position: 2,
      title: "Différence entre un processus et un thread",
      difficulty: "medium",
      format: "question orale",
      summary: null,
      statement: null,
      rules: [],
      pitfalls: [],
      to_practice: [],
      signature: null,
      starter_code: null,
      oral_prompt: null,
      tests: null,
      time_limit_minutes: null,
      space: "technique",
      space_by: "rule",
    },
  );
  db.interview_tag ??= [];
  db.cv_line = [
    { id: "cv-1", kind: "project", text: PROJECT_LINE, retired_at: null, position: 0 },
    { id: "cv-2", kind: "skill", text: "Python, SQL", retired_at: null, position: 1 },
    { id: "cv-3", kind: "project", text: "Ancien projet retiré", retired_at: "2026-01-01T00:00:00Z", position: 2 },
  ];
  if (!opts.withoutTables?.includes("training_review")) db.training_review = [];
  db.skill_post = [];
  db.skill_post_image_inbox = [];
  db.prep_entry = [];
  return w;
}

export const trainingCtx = (w: WriteDb, answers: Record<string, unknown> = {}, day = TODAY) =>
  testCtx({ db: w.client, answers, clock: fixedClock(day) });
