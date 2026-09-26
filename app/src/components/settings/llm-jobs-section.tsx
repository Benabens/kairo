"use client";

import { formatDateShort, formatRelative } from "@/lib/format";
import { featuredJob, jobHeadline, jobMeta, jobState } from "@/lib/llm-jobs";
import { useAppState } from "@/lib/store";
import type { LlmJob } from "@/lib/types";

/**
 * Réglages → « Notation par l'IA » : l'état de la file `llm_job` (migrations 016 + 018).
 * Modifier l'intitulé ou les mots-clés enfile un job de re-notation (idempotent) ;
 * le worker du backend de l'utilisateur (abonnement Claude Code sur le Mac pour le
 * propriétaire, crédits API pour un externe) l'exécute — Vercel n'appelle jamais un LLM.
 */
export function LlmJobsSection() {
  const { llmJobs } = useAppState();
  const featured = featuredJob(llmJobs);
  const others = llmJobs.filter((j) => j.id !== featured?.id).slice(0, 4);

  return (
    <section className="set-sect">
      <h2>Notation par l&apos;IA</h2>
      <p className="set-intro">
        Modifier l&apos;intitulé ou les mots-clés rend les notes obsolètes : un job de re-notation est
        mis en file (un seul à la fois) et tourne sur le backend de ton compte — pour le propriétaire,
        l&apos;abonnement Claude Code du Mac, jamais l&apos;API payante. Rien n&apos;est appelé depuis le site.
      </p>
      {featured === null ? (
        <p className="block-empty">Aucun job pour l&apos;instant — les notes en base sont à jour.</p>
      ) : (
        <div className="runs" aria-live="polite">
          <JobRow job={featured} />
          {others.map((job) => (
            <JobRow job={job} key={job.id} />
          ))}
        </div>
      )}
    </section>
  );
}

function JobRow({ job }: { job: LlmJob }) {
  const state = jobState(job);
  const when =
    job.status === "done" || job.status === "failed"
      ? (job.finishedAt ?? job.createdAt)
      : (job.startedAt ?? job.createdAt);
  return (
    <div className="run-row" data-tone={state.tone}>
      <span className="when">{formatDateShort(when)}</span>
      <span className="what">
        {jobHeadline(job)} · {state.label}
      </span>
      <span className="trig">
        {jobMeta(job)} · {formatRelative(when)}
      </span>
    </div>
  );
}
