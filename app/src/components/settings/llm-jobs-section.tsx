"use client";

import { formatDateShort, formatRelative } from "@/lib/format";
import { aiJobs, featuredJob, jobHeadline, jobMeta, jobState } from "@/lib/llm-jobs";
import { useAppState } from "@/lib/store";
import type { LlmJob } from "@/lib/types";

/**
 * Réglages → « Notation par l'IA » : l'état de la file `llm_job` (migrations 016 + 018).
 * Modifier l'intitulé ou les mots-clés enfile une re-notation (idempotente) ; le worker
 * du backend de l'utilisateur (abonnement Claude Code pour le propriétaire, crédits API
 * pour un externe) l'exécute — Vercel n'appelle jamais un LLM. Glossaire DESIGN.md :
 * « offre » pour l'objet noté ; « job » est réservé à l'espace des postes salariés.
 */
export function LlmJobsSection() {
  const { llmJobs, owner } = useAppState();
  // Le recalcul du classement n'appelle aucune IA : son état se lit sous « Faisabilité ».
  const jobs = aiJobs(llmJobs);
  const featured = featuredJob(jobs);
  const others = jobs.filter((j) => j.id !== featured?.id).slice(0, 4);

  return (
    <section className="set-sect">
      <h2>Notation par l&apos;IA</h2>
      <p className="set-intro">
        {owner
          ? "Modifier l'intitulé ou les mots-clés rend les notes obsolètes : une re-notation des offres est mise en file (une seule à la fois) et tourne avec ton abonnement Claude Code, jamais depuis l'app. Ce qui suit est l'état de cette file."
          : "Modifier ta recherche ou tes mots-clés rend les notes obsolètes : une re-notation de tes offres est mise en file (une seule à la fois), dans la limite de ton quota du jour. Ce qui suit est l'état de cette file."}
      </p>
      {featured === null ? (
        <p className="block-empty">Aucune re-notation en attente — les notes sont à jour.</p>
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
        {[jobMeta(job), formatRelative(when)].filter(Boolean).join(" · ")}
      </span>
    </div>
  );
}
