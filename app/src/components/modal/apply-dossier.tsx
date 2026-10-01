"use client";

/**
 * Dossier de candidature (« Candidater », Greenhouse) : ce que Ben doit régler d'abord,
 * puis ses réponses rangées par section (Identité, Études, Documents, Questions — choix de
 * Ben, labo épure), les facultatifs vides repliés. Un statut RÉEL (lib/dossier.ts) et
 * un statut par champ, en clair : aucune clé de profil, aucune confiance chiffrée,
 * aucun message d'exception (ils restent dans les journaux de l'exécuteur).
 * Chaque réponse se corrige en place (inline-field.tsx) ; une modification repasse le
 * dossier « à valider ». Les réponses sensibles ne s'affichent ni ne s'éditent jamais
 * ici : elles vivent dans apply/profile.yaml et ne sont lues qu'à l'envoi.
 */
import { useEffect, useId, useRef, useState } from "react";
import {
  ISSUE_LABELS,
  SECTION_LABELS,
  dossierSummary,
  dossierTarget,
  groupBySection,
  localHelp,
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
  const focus = useAppState().resumeFocus;
  const summary = app ? dossierSummary(app) : null;
  const [target, setTarget] = useState<RowTarget | null>(null);
  const seen = useRef(0);

  // Le champ à régler est calculé (lib/dossier.ts), pas cherché dans la page : un champ que Ben
  // ne peut pas corriger ici (réponse sensible) est montré avec son explication, jamais ignoré.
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

  return (
    <section className="m-sect dossier" aria-labelledby="dossier-title">
      <h3 id="dossier-title">
        Candidature
        <span className={`dossier-state st-${summary.state}`}>{summary.label}</span>
      </h3>
      <p className="dossier-line">{summary.line}</p>
      {d ? (
        <>
          {issues.length ? (
            <ul className="df-list df-list-issues" aria-label="À régler">
              {issues.map((v) => <DossierRow key={v.f.key} opp={opp} v={v} target={target?.key === v.f.key ? target : null} />)}
            </ul>
          ) : null}
          {groups.length === 1 ? (
            // Une seule section : l'intertitre n'apprendrait rien.
            <ul className="df-list" aria-label="Réponses">
              {groups[0].views.map((v) => <DossierRow key={v.f.key} opp={opp} v={v} target={target?.key === v.f.key ? target : null} />)}
            </ul>
          ) : (
            groups.map((g) => (
              <section key={g.section} className="df-group" aria-labelledby={`dossier-${g.section}`}>
                <h4 id={`dossier-${g.section}`}>{SECTION_LABELS[g.section]}</h4>
                <ul className="df-list" aria-labelledby={`dossier-${g.section}`}>
                  {g.views.map((v) => <DossierRow key={v.f.key} opp={opp} v={v} target={target?.key === v.f.key ? target : null} />)}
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
                {quiet.map((v) => <DossierRow key={v.f.key} opp={opp} v={v} target={target?.key === v.f.key ? target : null} />)}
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

function DossierRow({ opp, v, target }: { opp: Opportunity; v: FieldView; target: RowTarget | null }) {
  const store = useAppStore();
  const labelId = useId();
  const helpId = useId();
  const rowRef = useRef<HTMLLIElement>(null);
  const { f } = v;
  const local = target?.mode === "local";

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

  const sensitive = f.kind === "sensitive";
  const display =
    sensitive
      ? f.answered === false
        ? "—"
        : "Rempli à l'envoi depuis ton profil local"
      : f.kind === "free_text"
        ? valueText(f).replace(/([^\n])\n(?!\n)/g, "$1 ")
        : valueText(f);
  const status =
    v.issue === "no_option" && !Array.isArray(f.value) && f.value
      ? `«\u00a0${String(f.value)}\u00a0» n'est pas dans la liste du formulaire : choisis`
      : v.issue
        ? ISSUE_LABELS[v.issue]
        : v.note;
  const statusTitle =
    v.issue === "sensitive_missing" && f.profileKey
      ? `À ajouter dans apply/profile.yaml (${f.profileKey}), puis re-préparer le dossier.`
      : undefined;

  return (
    <li
      ref={rowRef}
      className={`df${sensitive ? " df-sensitive" : ""}`}
      data-issue={v.issue ?? undefined}
      data-target={local ? "local" : undefined}
      tabIndex={local ? -1 : undefined}
      aria-describedby={local ? helpId : undefined}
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
            field={f}
            display={display}
            options={v.options}
            editable={v.editable}
            autoEdit={v.editable && (v.issue === "required_empty" || v.issue === "no_option")}
            openSignal={target?.mode === "edit" ? target.n : 0}
            onSave={(value) => store.editDossierField(opp.id, f.key, value)}
          />
        )}
        {status ? (
          <p className={`df-status${v.issue ? " is-issue" : ""}`} title={statusTitle}>
            {v.issue ? <span className="df-dot" aria-hidden="true" /> : null}
            {status}
          </p>
        ) : null}
        {/* Affichée à la demande (action principale) et annoncée : où cette réponse se règle. */}
        {local ? (
          <p className="df-help" id={helpId} role="status">
            {localHelp(f)}
          </p>
        ) : null}
      </div>
    </li>
  );
}
