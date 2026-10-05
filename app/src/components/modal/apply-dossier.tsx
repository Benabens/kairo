"use client";

/**
 * Dossier de candidature (« Candidater », Greenhouse) : ce que Ben doit régler d'abord,
 * puis ses réponses rangées par section (Identité, Études, Documents, Questions — choix de
 * Ben, labo épure), les facultatifs vides repliés. Un statut RÉEL (lib/dossier.ts) et
 * un statut par champ, en clair : aucune clé de profil, aucune confiance chiffrée,
 * aucun message d'exception (ils restent dans les journaux de l'exécuteur).
 * Chaque réponse se corrige en place (inline-field.tsx) ; une modification repasse le
 * dossier « à valider ». Questions sensibles (décision de Ben, 01/10/2026) : une question
 * FERMÉE (Oui / Non, liste) s'affiche pré-remplie depuis le profil local et se corrige ici
 * comme les autres ; une question OUVERTE reste dans apply/profile.yaml, lue à l'envoi.
 */
import { venueOf, type Venue } from "@/lib/user";
import { useEffect, useId, useRef, useState } from "react";
import {
  SECTION_LABELS,
  dossierSummary,
  dossierTarget,
  eligibilityNotice,
  groupBySection,
  isClosedSensitive,
  issueLabel,
  localHelp,
  sensitiveAnswer,
  valueText,
  type DossierTarget,
  type FieldView,
} from "@/lib/dossier";
import { fmtDay } from "@/lib/timeline";
import { useAppState, useAppStore } from "@/lib/store";
import type { Application, Opportunity } from "@/lib/types";
import { InlineField } from "./inline-field";

/** Le champ visé par l'action principale ; `n` change à chaque demande (un 2e clic rejoue). */
type RowTarget = DossierTarget & { n: number };

export function ApplyDossier({
  opp,
  app,
  focusRequest = 0,
}: {
  opp: Opportunity;
  app: Application | null;
  /** Compteur incrémenté par l'action principale de la fiche (« Compléter le dossier », « Voir ce qui manque »). */
  focusRequest?: number;
}) {
  const state = useAppState();
  const focus = state.resumeFocus;
  const venue = venueOf(state.user);
  const summary = app ? dossierSummary(app, venue) : null;
  const [target, setTarget] = useState<RowTarget | null>(null);
  const seen = useRef(0);

  // Le champ à régler est calculé (lib/dossier.ts), pas cherché dans la page : un champ que Ben
  // ne peut pas corriger ici (question sensible ouverte, document) est montré avec son explication.
  function goToIssue() {
    const t = summary ? dossierTarget(summary) : null;
    seen.current += 1;
    setTarget(t ? { ...t, n: seen.current } : null);
  }

  useEffect(() => {
    setTarget(null);
  }, [opp.id]);
  // « Reprendre » depuis le Pipeline ou Aujourd'hui : droit au premier champ à régler.
  useEffect(() => {
    if (focus === "dossier" && summary?.issues.length) goToIssue();
  }, [focus, opp.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (focusRequest > 0) goToIssue();
  }, [focusRequest]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!app || !summary) return null;
  const d = app.dossier;
  const issues = summary.views.filter((v) => v.issue);
  const groups = groupBySection(summary.views.filter((v) => !v.issue && !v.quiet));
  const quiet = summary.views.filter((v) => v.quiet);
  const run = d?.runner ?? null;
  const notice = d ? eligibilityNotice(d) : null;

  return (
    <section className="m-sect dossier" aria-labelledby="dossier-title">
      <h3 id="dossier-title">
        Candidature
        <span className={`dossier-state st-${summary.state}`}>{summary.label}</span>
      </h3>
      <p className="dossier-line">{summary.line}</p>
      {/* Deux annonces de même titre peuvent coexister (stage et poste) : dire d'emblée laquelle ce dossier vise. */}
      {d && targetJob(d.job) ? <p className="dossier-job">Annonce visée : {targetJob(d.job)}</p> : null}
      {notice ? (
        <div className="dossier-notice" data-level={notice.level} role="note">
          <strong>{notice.title}</strong>
          <ul>
            {notice.reasons.map((r) => <li key={r}>{r}</li>)}
          </ul>
        </div>
      ) : null}
      {d ? (
        <>
          {issues.length ? (
            <ul className="df-list df-list-issues" aria-label="À régler">
              {issues.map((v) => <DossierRow key={v.f.key} opp={opp} v={v} venue={venue} target={target?.key === v.f.key ? target : null} />)}
            </ul>
          ) : null}
          {groups.length === 1 ? (
            // Une seule section : l'intertitre n'apprendrait rien.
            <ul className="df-list" aria-label="Réponses">
              {groups[0].views.map((v) => <DossierRow key={v.f.key} opp={opp} v={v} venue={venue} target={target?.key === v.f.key ? target : null} />)}
            </ul>
          ) : (
            groups.map((g) => (
              <section key={g.section} className="df-group" aria-labelledby={`dossier-${g.section}`}>
                <h4 id={`dossier-${g.section}`}>{SECTION_LABELS[g.section]}</h4>
                <ul className="df-list" aria-labelledby={`dossier-${g.section}`}>
                  {g.views.map((v) => <DossierRow key={v.f.key} opp={opp} v={v} venue={venue} target={target?.key === v.f.key ? target : null} />)}
                </ul>
              </section>
            ))
          )}
          {quiet.length ? (
            <details className="df-quiet">
              <summary>
                {quiet.length} champ{quiet.length > 1 ? "s" : ""} facultatif{quiet.length > 1 ? "s" : ""} laissé{quiet.length > 1 ? "s" : ""} vide{quiet.length > 1 ? "s" : ""}
              </summary>
              <ul className="df-list">
                {quiet.map((v) => <DossierRow key={v.f.key} opp={opp} v={v} venue={venue} target={target?.key === v.f.key ? target : null} />)}
              </ul>
            </details>
          ) : null}
          {run ? (
            <p className="dossier-foot">
              Dernier essai à blanc le {fmtDay(run.at)}
              {run.captcha ? " · la page a une protection anti-robot : à l'envoi, tu finiras toi-même" : ""}
            </p>
          ) : null}
        </>
      ) : null}
    </section>
  );
}

/** « Summer Internship · June-September » : le type de contrat et la durée lus sur l'annonce. */
function targetJob(job: { employmentType: string | null; duration: string | null }): string {
  return [job.employmentType, job.duration].filter(Boolean).join(" · ");
}

function DossierRow({ opp, v, venue, target }: { opp: Opportunity; v: FieldView; venue: Venue; target: RowTarget | null }) {
  const store = useAppStore();
  const labelId = useId();
  const helpId = useId();
  const rowRef = useRef<HTMLLIElement>(null);
  const { f } = v;
  const shown = target?.mode === "local";

  // Action principale : la ligne vient au centre ; un champ « local » prend le focus lui-même
  // (rien à ouvrir), une attestation le donne à sa case, un champ modifiable à son éditeur.
  useEffect(() => {
    const row = rowRef.current;
    if (!target || !row) return;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    row.scrollIntoView({ block: "center", behavior: calm ? "auto" : "smooth" });
    if (target.mode === "local") row.focus({ preventScroll: true });
    else if (f.kind === "attestation") row.querySelector<HTMLInputElement>("input[type=checkbox]")?.focus({ preventScroll: true });
  }, [target?.n]); // eslint-disable-line react-hooks/exhaustive-deps

  const statusId = useId();
  const closed = isClosedSensitive(f);
  // Seule une question sensible OUVERTE garde sa réponse hors de l'app.
  const local = f.kind === "sensitive" && !closed;
  const display = closed
    ? sensitiveAnswer(f)
    : local
      ? f.answered === false
        ? "—"
        : `Rempli à l'envoi depuis ton profil ${venue === "cloud" ? "candidat" : "local"}`
      : f.kind === "free_text"
        ? valueText(f).replace(/([^\n])\n(?!\n)/g, "$1 ")
        : valueText(f);
  const status =
    v.issue === "no_option" && f.kind !== "sensitive" && !Array.isArray(f.value) && f.value
      ? `«\u00a0${String(f.value)}\u00a0» n'est pas dans la liste du formulaire : choisis`
      : v.issue
        ? issueLabel(v, venue)
        : v.note;
  const statusTitle =
    v.issue === "sensitive_missing" && local && f.profileKey && venue === "local"
      ? `À ajouter dans apply/profile.yaml (${f.profileKey}), puis re-préparer le dossier.`
      : undefined;

  return (
    <li
      ref={rowRef}
      className={`df${local ? " df-sensitive" : ""}`}
      data-issue={v.issue ?? undefined}
      data-target={shown ? "local" : undefined}
      tabIndex={shown ? -1 : undefined}
      aria-describedby={shown ? helpId : undefined}
    >
      <span className="df-label" id={labelId}>
        {f.label}
        {f.required ? <span className="df-req" aria-label="requis">*</span> : null}
      </span>
      <div className="df-main">
        {f.kind === "attestation" ? (
          <label className="df-attest">
            <input
              type="checkbox"
              aria-labelledby={labelId}
              checked={f.value === true}
              onChange={(e) => store.editDossierField(opp.id, f.key, e.target.checked)}
            />
            <span>Je coche moi-même</span>
          </label>
        ) : (
          <InlineField
            labelId={labelId}
            label={f.label}
            // Sensible fermée : UNE réponse, même si le formulaire accepte plusieurs choix (Race/Ethnicity).
            field={closed ? { ...f, type: "multi_value_single_select", value: sensitiveAnswer(f) } : f}
            display={display}
            options={v.options}
            editable={v.editable}
            required={f.required}
            describedBy={status ? statusId : undefined}
            autoEdit={v.editable && (v.issue === "required_empty" || v.issue === "no_option" || v.issue === "sensitive_missing")}
            openSignal={target?.mode === "edit" ? target.n : 0}
            onSave={(value) => store.editDossierField(opp.id, f.key, value)}
          />
        )}
        {status ? (
          <p id={statusId} className={`df-status${v.issue ? " is-issue" : ""}`} title={statusTitle}>
            {v.issue ? <span className="df-dot" aria-hidden="true" /> : null}
            {status}
          </p>
        ) : null}
        {/* Affichée à la demande (action principale) et annoncée : où cette réponse se règle. */}
        {shown ? (
          <p className="df-help" id={helpId} role="status">
            {localHelp(f, venue)}
          </p>
        ) : null}
      </div>
    </li>
  );
}
