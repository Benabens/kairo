"use client";

/**
 * « Parcours » d'une candidature : timeline des étapes datées + ajout d'une étape en
 * deux clics (OA reçu, entretien fixé le…, réponse, refus, offre, relance) + Reprendre.
 * Le kanban se déduit de l'étape (lib/timeline.ts) — aucun second tracker.
 */
import { useState } from "react";
import { toast } from "sonner";
import { useAppState, useAppStore } from "@/lib/store";
import { POST_SEND_STEPS, STEP_LABELS, currentStepOf, fmtDay, nextActionFor, stepLabelFor, type Step } from "@/lib/timeline";
import type { Application, Opportunity } from "@/lib/types";
import { formatRelative } from "@/lib/format";

const SOURCE_LABEL = { manual: "", runner: "exécuteur", email: "email" } as const;

export function TimelineSection({ opp, app }: { opp: Opportunity; app: Application }) {
  const state = useAppState();
  const store = useAppStore();
  const events = state.events[app.id] ?? [];
  const step = currentStepOf(app, events);
  const today = new Date().toISOString().slice(0, 10);
  const next = nextActionFor(app, events, today);
  const [adding, setAdding] = useState<Step | null>(null);
  const [date, setDate] = useState(today);
  const [due, setDue] = useState("");
  const [note, setNote] = useState("");
  const [link, setLink] = useState("");

  const sorted = [...events].sort((a, b) => (b.occurredAt + b.createdAt).localeCompare(a.occurredAt + a.createdAt));

  function submit() {
    if (!adding) return;
    store.addEvent(opp.id, adding, {
      occurredAt: `${date}T12:00:00.000Z`,
      dueAt: due ? `${due}T00:00:00.000Z` : null,
      note,
      link,
    });
    toast(`${STEP_LABELS[adding]} · ${opp.company}`);
    setAdding(null);
    setNote("");
    setLink("");
    setDue("");
  }

  return (
    <div className="m-sect tl-sect">
      <h3>Parcours <span className="tl-step">{STEP_LABELS[step]}</span></h3>
      {next ? (
        <p className="tl-next">
          <b>Prochaine action :</b> {next.label}
          {next.dueAt ? <span className="dim"> · {fmtDay(next.dueAt)}</span> : null}
          {next.resume === "link" && next.link ? (
            <a className="btn btn-ghost btn-sm" href={next.link} target="_blank" rel="noreferrer">Ouvrir</a>
          ) : next.resume === "dossier" || next.resume === "runner" ? (
            <button className="btn btn-ghost btn-sm" onClick={() => store.resume(opp.id, next.resume as "dossier" | "runner")}>Reprendre</button>
          ) : null}
        </p>
      ) : null}
      <div className="timeline">
        {sorted.length === 0 ? (
          <div className="tl-event fresh"><b>{STEP_LABELS[step]}</b><p>Aucune étape datée pour l&apos;instant.</p></div>
        ) : (
          sorted.map((e, i) => (
            <div key={e.id} className={`tl-event${i === 0 ? " fresh" : ""}`}>
              <b>{stepLabelFor(events, e)}{SOURCE_LABEL[e.source] ? <span className="dim"> · {SOURCE_LABEL[e.source]}</span> : null}</b>
              <time dateTime={e.occurredAt}>{formatRelative(e.occurredAt)}</time>
              {e.dueAt ? <p>Échéance : {fmtDay(e.dueAt)}</p> : null}
              {e.note ? <p>{e.note}</p> : null}
              {e.link ? <p><a href={e.link} target="_blank" rel="noreferrer">{e.link}</a></p> : null}
            </div>
          ))
        )}
      </div>
      <div className="tl-add">
        {adding === null ? (
          <div className="tl-quick" role="group" aria-label="Ajouter une étape">
            {(step === "wishlist" || step.startsWith("prep_") ? (["sent"] as Step[]) : POST_SEND_STEPS).map((s) => (
              <button key={s} className="btn btn-ghost btn-sm" onClick={() => setAdding(s)}>
                {s === "sent" ? "J'ai postulé" : STEP_LABELS[s]}
              </button>
            ))}
          </div>
        ) : (
          <form
            className="tl-form"
            onSubmit={(ev) => {
              ev.preventDefault();
              submit();
            }}
          >
            <b>{STEP_LABELS[adding]}</b>
            <label>Date <input className="field-in" type="date" value={date} onChange={(e) => setDate(e.target.value)} required /></label>
            {adding === "oa" || adding === "offer" ? (
              <label>À faire avant le <input className="field-in" type="date" value={due} onChange={(e) => setDue(e.target.value)} /></label>
            ) : null}
            <label>Lien <input className="field-in" type="url" placeholder="https://…" value={link} onChange={(e) => setLink(e.target.value)} /></label>
            <label>Note <input className="field-in" type="text" placeholder="facultatif" value={note} onChange={(e) => setNote(e.target.value)} /></label>
            <div className="row">
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAdding(null)}>Annuler</button>
              <button type="submit" className="btn btn-primary btn-sm">Ajouter</button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
