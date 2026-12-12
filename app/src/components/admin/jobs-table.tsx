"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { ago, jobLabel } from "@/lib/admin/admin-core";
import { replayJobAction } from "@/app/admin/actions";

export interface JobView {
  id: string;
  user_id?: string;
  email?: string | null;
  kind: string;
  status: string;
  attempts: number;
  last_error: string | null;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
  run_after: string | null;
  stuck: boolean;
}

/** L'état d'un travail en mots : la couleur dit la gravité. */
function jobState(job: JobView): { label: string; tone: "fail" | "warn" | "ok" | "none" } {
  if (job.stuck) return { label: job.status === "running" ? "Bloqué en cours" : "Bloqué en file", tone: "warn" };
  if (job.status === "failed") return { label: "En échec", tone: "fail" };
  if (job.status === "done") return { label: "Fait", tone: "ok" };
  if (job.status === "running") return { label: "En cours", tone: "none" };
  if (job.status === "queued" || job.status === "waiting") return { label: "En file", tone: "none" };
  return { label: "Inconnu", tone: "none" };
}

function since(job: JobView): string | null {
  return job.finished_at ?? job.started_at ?? job.run_after ?? job.created_at;
}

function ReplayButton({ job }: { job: JobView }) {
  const [pending, start] = useTransition();
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  if (job.status !== "failed" && !job.stuck) return null;
  if (result?.ok) {
    return (
      <span className="adm-done" role="status">
        {result.message}
      </span>
    );
  }
  return (
    <span className="adm-replay">
      <button
        type="button"
        className="btn btn-ghost btn-sm"
        disabled={pending}
        onClick={() => start(async () => setResult(await replayJobAction(job.id)))}
      >
        {pending ? "Remise en file…" : "Rejouer"}
      </button>
      {result ? (
        <span className="adm-error" role="alert">
          {result.message}
        </span>
      ) : null}
    </span>
  );
}

export function JobsTable({
  jobs,
  now,
  showAccount = false,
  label = "Travaux",
}: {
  jobs: JobView[];
  now: string;
  showAccount?: boolean;
  /** Nom de la région, quand la page en montre plusieurs. */
  label?: string;
}) {
  const at = new Date(now);
  return (
    // Au téléphone (≤ 640 px), chaque travail devient une ligne empilée (admin-finition.css › .adm-stack).
    <div className="stats-scroll adm-stack adm-jobs" tabIndex={0} role="region" aria-label={label}>
      <table className="stats adm-table">
        <thead>
          <tr>
            {showAccount ? <th scope="col">Compte</th> : null}
            <th scope="col">Travail</th>
            <th scope="col">État</th>
            <th scope="col" className="num">
              Essais
            </th>
            <th scope="col">Depuis</th>
            <th scope="col">Erreur</th>
            <th scope="col">
              <span className="sr-only">Action</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {jobs.map((job) => {
            const state = jobState(job);
            const when = since(job);
            return (
              <tr key={job.id}>
                {showAccount ? (
                  <th scope="row">
                    {job.user_id ? <Link href={`/admin/comptes/${job.user_id}`}>{job.email ?? "compte sans adresse"}</Link> : "—"}
                  </th>
                ) : null}
                <td className="adm-job-kind">{jobLabel(job.kind)}</td>
                <td className="adm-job-state">
                  <span className={`health-mark${state.tone === "none" ? "" : ` is-${state.tone}`}`}>{state.label}</span>
                </td>
                <td className="num" data-label="Essais">
                  {job.attempts}
                </td>
                <td data-label="Depuis">{when ? <time dateTime={when}>{ago(when, at)}</time> : "—"}</td>
                <td className={job.last_error ? "adm-err-cell" : "adm-err-cell is-empty"} data-label="Erreur">{job.last_error ? <span title={job.last_error}>{job.last_error}</span> : "—"}</td>
                <td className="adm-act-cell">
                  <ReplayButton job={job} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
