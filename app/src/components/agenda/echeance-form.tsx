"use client";

/**
 * Ajouter ou modifier une échéance (page Échéances). Le « quand » se dit en clair : un jour, une
 * heure s'il y en a une, « approximatif » quand on ne sait pas mieux, ou rien (sans date). Une
 * échéance se rattache à une candidature du compte, ou porte seulement le nom de l'entreprise.
 */
import { useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "@/components/ui/icons";
import { Switch } from "@/components/ui/switch";
import { useModalAccessibility } from "@/components/modal/use-modal-accessibility";
import { DEFAULT_TIMING, ECHEANCE_KINDS, KIND_LABEL, NOTE_MAX, TITLE_MAX, type Echeance, type EcheanceDraft, type EcheanceKind, type Timing } from "@/lib/agenda/echeance";
import { zonedInstant, type Precision } from "@/lib/agenda/when";
import { APPLICATION_STATUS_LABELS } from "@/lib/constants";
import { useAppState, useAppStore } from "@/lib/store";
import { ACCOUNT_TIME_ZONE } from "./use-agenda";

function localTime(iso: string | null): string {
  if (!iso) return "";
  return new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: ACCOUNT_TIME_ZONE }).format(new Date(iso));
}

export function EcheanceForm({ initial, today, onClose }: { initial: Echeance | null; today: string; onClose: () => void }) {
  const state = useAppState();
  const store = useAppStore();
  const id = useId();
  const modalRef = useRef<HTMLDivElement>(null);
  const firstRef = useRef<HTMLSelectElement>(null);
  useModalAccessibility({ open: true, containerRef: modalRef, initialFocusRef: firstRef, onClose });

  const [kind, setKind] = useState<EcheanceKind>(initial?.kind ?? "interview");
  const [timing, setTiming] = useState<Timing>(initial?.timing ?? DEFAULT_TIMING[initial?.kind ?? "interview"]);
  const [title, setTitle] = useState(initial?.title ?? "");
  const [company, setCompany] = useState(initial?.company ?? "");
  const [applicationId, setApplicationId] = useState(initial?.applicationId ?? "");
  const [day, setDay] = useState(initial?.dueDay ?? "");
  const [time, setTime] = useState(localTime(initial?.dueAt ?? null));
  const [approx, setApprox] = useState(initial?.precision === "approx");
  const [duration, setDuration] = useState(initial?.durationMin ? String(initial.durationMin) : "");
  const [planDay, setPlanDay] = useState(initial?.planDay ?? "");
  const [platform, setPlatform] = useState(initial?.platform ?? "");
  const [language, setLanguage] = useState(initial?.language ?? "");
  const [link, setLink] = useState(initial?.link ?? "");
  const [note, setNote] = useState(initial?.note ?? "");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const applications = useMemo(
    () =>
      Object.values(state.applications)
        .map((a) => ({ a, o: state.opportunities[a.opportunityId] }))
        .filter((x) => !!x.o)
        .sort((x, y) => x.o.company.localeCompare(y.o.company, "fr")),
    [state.applications, state.opportunities],
  );

  function submit() {
    const name = title.trim();
    if (!name) return setError("Donne un titre à l'échéance (« Entretien technique », « HackerRank »…).");
    if (link.trim() && !/^https?:\/\/\S+$/i.test(link.trim())) return setError("Le lien commence par https://.");
    const minutes = duration.trim() ? Number(duration) : null;
    if (minutes !== null && !(Number.isInteger(minutes) && minutes >= 1 && minutes <= 1440)) return setError("La durée est un nombre de minutes, de 1 à 1 440.");
    const precision: Precision = !day ? "none" : approx ? "approx" : time ? "time" : "day";
    const linked = applicationId ? state.opportunities[applications.find((x) => x.a.id === applicationId)?.a.opportunityId ?? ""] : null;
    const draft: EcheanceDraft = {
      kind,
      title: name.slice(0, TITLE_MAX),
      company: company.trim() || linked?.company || null,
      applicationId: applicationId || null,
      timing,
      precision,
      dueDay: day || null,
      dueAt: day && time ? zonedInstant(day, time, ACCOUNT_TIME_ZONE) : null,
      durationMin: minutes,
      planDay: timing === "before" && planDay ? planDay : null,
      platform: platform.trim() || null,
      language: language.trim() || null,
      link: link.trim() || null,
      note: note.trim().slice(0, NOTE_MAX) || null,
      source: initial?.source ?? "manual",
      sourceKey: initial?.sourceKey ?? null,
      quote: initial?.quote ?? null,
    };
    if (initial) store.updateEcheance(initial.id, draft);
    else store.addEcheance(draft);
    onClose();
  }

  const f = (name: string) => `${id}-${name}`;
  // Hors du shell (`.app` devient inerte pendant la boîte), comme la fiche et le contact.
  return createPortal(
    <>
      <div className="scrim open" onClick={onClose} />
      <div className="modal-wrap open" onClick={(e) => e.target === e.currentTarget && onClose()}>
        <div ref={modalRef} className="modal ech-modal" role="dialog" aria-modal="true" aria-labelledby={f("title")} tabIndex={-1}>
          <div className="modal-head">
            <h2 id={f("title")} className="ech-modal-title">{initial ? "Modifier l'échéance" : "Nouvelle échéance"}</h2>
            <div className="grow" />
            <button type="button" className="iconbtn" onClick={onClose} aria-label="Fermer (Échap)">
              <Icon name="x" size={16} strokeWidth={2} />
            </button>
          </div>
          <form
            className="ech-form"
            onSubmit={(e) => {
              e.preventDefault();
              submit();
            }}
          >
            <div className="ech-fields">
              <label className="ech-field">
                <span>Type</span>
                <select
                  ref={firstRef}
                  className="field-in"
                  value={kind}
                  onChange={(e) => {
                    const k = e.currentTarget.value as EcheanceKind;
                    setKind(k);
                    setTiming(DEFAULT_TIMING[k]);
                  }}
                >
                  {ECHEANCE_KINDS.map((k) => (
                    <option key={k} value={k}>
                      {KIND_LABEL[k]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="ech-field ech-wide">
                <span>Titre</span>
                <input className="field-in" value={title} maxLength={TITLE_MAX} onChange={(e) => setTitle(e.currentTarget.value)} placeholder="Entretien technique, HackerRank…" required />
              </label>
              <label className="ech-field">
                <span>Candidature</span>
                <select className="field-in" value={applicationId} onChange={(e) => setApplicationId(e.currentTarget.value)}>
                  <option value="">Aucune</option>
                  {applications.map(({ a, o }) => (
                    <option key={a.id} value={a.id}>
                      {o.company} — {o.title} ({APPLICATION_STATUS_LABELS[a.status]})
                    </option>
                  ))}
                </select>
              </label>
              <label className="ech-field">
                <span>Entreprise</span>
                <input className="field-in" value={company} maxLength={TITLE_MAX} onChange={(e) => setCompany(e.currentTarget.value)} placeholder={applicationId ? "celle de la candidature" : "facultatif"} />
              </label>

              <fieldset className="ech-field ech-wide ech-timing">
                <legend>Quand</legend>
                <div className="ech-radios">
                  <label>
                    <input type="radio" name={f("timing")} checked={timing === "at"} onChange={() => setTiming("at")} /> Rendez-vous (commence à l&apos;heure dite)
                  </label>
                  <label>
                    <input type="radio" name={f("timing")} checked={timing === "before"} onChange={() => setTiming("before")} /> À rendre avant (date limite)
                  </label>
                </div>
              </fieldset>
              <label className="ech-field">
                <span>Jour</span>
                <input className="field-in" type="date" value={day} onChange={(e) => setDay(e.currentTarget.value)} />
              </label>
              <label className="ech-field">
                <span>Heure</span>
                <input className="field-in" type="time" value={time} onChange={(e) => setTime(e.currentTarget.value)} disabled={!day} />
              </label>
              <Switch className="ech-wide" label="Date approximative" hint="affichée « ~ », jamais arrondie" checked={approx} onChange={(e) => setApprox(e.currentTarget.checked)} disabled={!day} />
              <label className="ech-field">
                <span>Durée (min)</span>
                <input className="field-in" inputMode="numeric" value={duration} onChange={(e) => setDuration(e.currentTarget.value.replace(/\D/g, ""))} placeholder="80" />
              </label>
              {timing === "before" ? (
                <label className="ech-field">
                  <span>Jour prévu pour le faire</span>
                  <input className="field-in" type="date" value={planDay} min={today} max={day || undefined} onChange={(e) => setPlanDay(e.currentTarget.value)} />
                </label>
              ) : null}

              <label className="ech-field">
                <span>Plateforme</span>
                <input className="field-in" value={platform} maxLength={120} onChange={(e) => setPlatform(e.currentTarget.value)} placeholder="Teams, HackerRank…" />
              </label>
              <label className="ech-field">
                <span>Langage</span>
                <input className="field-in" value={language} maxLength={60} onChange={(e) => setLanguage(e.currentTarget.value)} placeholder="C++, Python…" />
              </label>
              <label className="ech-field ech-wide">
                <span>Lien</span>
                <input className="field-in" type="url" value={link} onChange={(e) => setLink(e.currentTarget.value)} placeholder="https://…" />
              </label>
              <label className="ech-field ech-wide">
                <span>Note</span>
                <input className="field-in" value={note} maxLength={NOTE_MAX} onChange={(e) => setNote(e.currentTarget.value)} placeholder="idéalement 14h–16h30, résultats au fil de l'eau…" />
              </label>
              {initial?.quote ? (
                <p className="ech-quote ech-wide">
                  <span className="dim">Cité :</span> « {initial.quote} »
                </p>
              ) : null}
            </div>
            {error ? (
              <p className="ech-error" role="alert">
                {error}
              </p>
            ) : null}
            <div className="ech-foot">
              {initial ? (
                confirmDelete ? (
                  <span className="ech-confirm">
                    Supprimer « {initial.title} » ?
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm ech-danger"
                      onClick={() => {
                        store.removeEcheance(initial.id);
                        onClose();
                      }}
                    >
                      Supprimer
                    </button>
                    <button type="button" className="btn btn-subtle btn-sm" onClick={() => setConfirmDelete(false)}>
                      Garder
                    </button>
                  </span>
                ) : (
                  <button type="button" className="btn btn-subtle btn-sm" onClick={() => setConfirmDelete(true)}>
                    Supprimer l&apos;échéance
                  </button>
                )
              ) : null}
              <div className="grow" />
              <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
                Annuler
              </button>
              <button type="submit" className="btn btn-primary btn-sm">
                {initial ? "Enregistrer" : "Ajouter"}
              </button>
            </div>
          </form>
        </div>
      </div>
    </>,
    document.body,
  );
}
