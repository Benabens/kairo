"use client";

/**
 * Fiche → « Essai et envoi » : les travaux que l'exécuteur du cloud fait sur CETTE candidature
 * (table `apply_job`, migration 051). Montrée aux comptes dont Candidater tourne dans le cloud ;
 * le propriétaire garde sa commande locale.
 *
 * Trois gestes, jamais un bouton voué à l'échec (lib/apply-cloud.ts) : relancer la préparation,
 * lancer un essai à blanc (rien n'est envoyé), envoyer — proposé seulement quand le dossier est
 * validé et que l'essai de ce dossier est passé, et confirmé une seconde fois. La base revérifie
 * tout. Pendant qu'un travail tourne, la fiche le suit ; à sa fin, la candidature est relue
 * (dossier préparé, rapport d'essai par champ).
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { cloudActions, isActive, jobView, type ApplyJob, type ApplyJobKind } from "@/lib/apply-cloud";
import { cancelApplyJob, captureLink, requestApplyJob } from "@/lib/apply-cloud-actions";
import { useAppStore } from "@/lib/store";
import type { Application, Opportunity } from "@/lib/types";
import { read } from "@/lib/read";

const POLL_MS = 2500;

/** « 6 oct. », au jour de l'utilisateur (pas en UTC : un essai lancé à 1 h du matin est d'aujourd'hui). */
const dayOf = (iso: string): string => new Date(iso).toLocaleDateString("fr-FR", { day: "numeric", month: "short" });

export function ApplyCloud({
  opp,
  app,
  dryRunRequest = 0,
  onCopilot,
}: {
  opp: Opportunity;
  app: Application;
  /** Compteur incrémenté par l'action principale de la fiche (« Lancer un essai à blanc »). */
  dryRunRequest?: number;
  /** « Finir avec le copilote » : rouvre l'annonce dans le navigateur de la personne, dossier prêt. */
  onCopilot?: () => void;
}) {
  const store = useAppStore();
  const [jobs, setJobs] = useState<ApplyJob[] | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState(false);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const sectionRef = useRef<HTMLElement>(null);
  const wasBusy = useRef(false);
  const seenRequest = useRef(dryRunRequest);

  const refresh = useCallback(async () => {
    // Lecture refusée ou réseau coupé : rien en cours connu, le panneau reste affiché.
    setJobs(await read("apply-jobs", app.id).catch(() => []));
  }, [app.id]);

  useEffect(() => {
    setJobs(null);
    setConfirming(false);
    void refresh();
  }, [refresh]);

  const busy = jobs?.find(isActive) ?? null;
  // La préparation est demandée par le store (« Préparer la candidature ») : on la suit aussi.
  const waiting = busy !== null || app.applyStatus === "queued";
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => void refresh(), POLL_MS);
    return () => clearInterval(timer);
  }, [waiting, refresh]);

  // Un travail vient de finir : la candidature en base a changé (dossier, rapport d'essai).
  useEffect(() => {
    if (wasBusy.current && !busy) void store.syncApplication(opp.id);
    wasBusy.current = busy !== null;
  }, [busy, opp.id, store]);

  useEffect(() => {
    if (confirming) confirmRef.current?.focus();
  }, [confirming]);

  const actions = cloudActions(app, jobs ?? []);

  const request = useCallback(
    async (kind: ApplyJobKind) => {
      setPending(true);
      setConfirming(false);
      // Une correction du dossier encore en file doit être en base avant que la demande parte.
      await store.whenPersisted();
      const r = await requestApplyJob(app.id, kind, store.getState().applications[opp.id]?.dossierHash ?? null);
      setPending(false);
      if (!r.ok) toast.error(r.error);
      await refresh();
    },
    [app.id, opp.id, refresh, store],
  );

  useEffect(() => {
    if (dryRunRequest === seenRequest.current) return;
    seenRequest.current = dryRunRequest;
    sectionRef.current?.scrollIntoView({ block: "center", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    if (actions.canDryRun && !pending) void request("dry_run");
  }, [dryRunRequest]); // eslint-disable-line react-hooks/exhaustive-deps

  async function cancel(job: ApplyJob) {
    const r = await cancelApplyJob(job.id);
    if (!r.ok) toast(r.error);
    await refresh();
  }

  async function openCapture(job: ApplyJob) {
    // Fenêtre ouverte dans le geste de l'utilisateur (sinon bloquée), adresse posée ensuite.
    const tab = window.open("", "_blank");
    const r = await captureLink(job.id);
    if (!r.ok) {
      tab?.close();
      return void toast(r.error);
    }
    if (tab) {
      tab.opener = null;
      tab.location.href = r.url;
    }
  }

  if (jobs === null) return null;
  const latest = jobs[0] ?? null;
  const prepared = Boolean(app.dossier) && app.applyStatus !== "queued";
  // Rien à dire ni à proposer : pas de dossier, pas de travail (la fiche propose déjà « Préparer »).
  if (!latest && !prepared) return null;
  const view = latest ? jobView(latest) : null;
  const sent = app.applyStatus === "submitted";

  return (
    <section ref={sectionRef} className="m-sect cloud" aria-labelledby="cloud-title">
      <h3 id="cloud-title">Essai et envoi</h3>
      <div aria-live="polite">
        {view && latest ? (
          <p className="cloud-line" data-tone={view.tone}>
            <span className="cloud-dot" aria-hidden="true" />
            <span>
              <strong>{view.title}</strong>
              {!isActive(latest) ? ` du ${dayOf(latest.finishedAt ?? latest.createdAt)}` : ""} · {view.line}
            </span>
          </p>
        ) : (
          <p className="cloud-line" data-tone="muted">
            <span>Aucun essai pour l&apos;instant. Un essai à blanc remplit le formulaire de l&apos;annonce sans rien envoyer.</span>
          </p>
        )}
      </div>

      {confirming ? (
        <div className="cloud-confirm" role="group" aria-label="Confirmer l'envoi">
          <p>
            Envoyer cette candidature à {opp.company} ? Le dossier part tel que tu l&apos;as validé. Un envoi ne
            s&apos;annule pas.
          </p>
          <div className="cloud-actions">
            <button type="button" className="btn btn-primary btn-sm" onClick={() => void request("send")}>
              Envoyer la candidature
            </button>
            {/* Geste définitif : le focus arrive sur le refus, pas sur l'envoi. */}
            <button ref={confirmRef} type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirming(false)}>
              Ne pas envoyer
            </button>
          </div>
        </div>
      ) : (
        <div className="cloud-actions">
          {actions.copilot && onCopilot ? (
            <button type="button" className="btn btn-primary btn-sm" disabled={pending} onClick={onCopilot}>
              Finir avec le copilote
            </button>
          ) : null}
          {actions.canSend ? (
            <button type="button" className="btn btn-primary btn-sm" disabled={pending} onClick={() => setConfirming(true)}>
              Envoyer la candidature…
            </button>
          ) : null}
          {actions.canDryRun ? (
            <button type="button" className={`btn btn-sm ${actions.canSend || (actions.copilot && onCopilot) ? "btn-ghost" : "btn-primary"}`} disabled={pending} onClick={() => void request("dry_run")}>
              {actions.lastDryRun ? "Relancer un essai à blanc" : "Lancer un essai à blanc"}
            </button>
          ) : null}
          {busy?.status === "queued" ? (
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => void cancel(busy)}>
              Annuler
            </button>
          ) : null}
          {actions.lastDryRun && actions.lastDryRun.captures.length > 0 ? (
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => void openCapture(actions.lastDryRun!)}>
              Voir la capture<span className="sr-only"> (nouvel onglet)</span>
            </button>
          ) : null}
          {prepared && !busy && !sent ? (
            <button type="button" className="btn btn-subtle btn-sm" disabled={pending} onClick={() => void request("plan")} title="À faire après avoir changé ton profil candidat. Tes réponses déjà saisies sont gardées.">
              Préparer à nouveau
            </button>
          ) : null}
        </div>
      )}
      {/* La phrase du copilote, sauf si la ligne du dernier travail la dit déjà. */}
      {actions.copilot && onCopilot && !confirming && actions.copilot.line !== view?.line ? <p className="cloud-hint">{actions.copilot.line}</p> : null}
      {actions.sendHint && !confirming ? <p className="cloud-hint">{actions.sendHint}</p> : null}
    </section>
  );
}
