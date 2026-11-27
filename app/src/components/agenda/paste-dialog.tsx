"use client";

/**
 * « Coller un bilan » (page Échéances). La personne colle son point de la semaine, tel quel ;
 * le texte part en file (`POST /api/agenda/bilan`, job `agenda_extract`) et le worker du compte
 * le lit — Vercel n'appelle aucune IA. La lecture revient en CITATIONS : cet écran les retrouve
 * dans le texte qu'il a gardé, calcule les dates dans le fuseau du compte et propose les
 * changements (lib/agenda/bilan.ts). Rien n'est écrit avant « Écrire ». Le job est fermé dès que
 * la lecture est là (bilan et lecture effacés de la file).
 */
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import { Icon } from "@/components/ui/icons";
import { useModalAccessibility } from "@/components/modal/use-modal-accessibility";
import { INTERVIEW_STEPS, readBilan, type AppRef, type BilanLine, type BilanStatus, type BilanStep } from "@/lib/agenda/bilan";
import { DEMO_BILAN } from "@/lib/agenda/demo";
import { KIND_LABEL, type Echeance, type EcheanceDraft } from "@/lib/agenda/echeance";
import { APPLICATION_STATUS_LABELS, KANBAN_ARCHIVED_STATUSES } from "@/lib/constants";
import { fold } from "@/lib/agenda/text";
import { KANBAN_OF_STEP, STEP_LABELS } from "@/lib/timeline";
import { fetchAliasGroups } from "@/lib/data-actions";
import { formatDateShort } from "@/lib/format";
import { useSpace } from "@/lib/space";
import { useAppState, useAppStore } from "@/lib/store";
import { supabaseConfigured } from "@/lib/supabase-env";
import { ACCOUNT_TIME_ZONE } from "./use-agenda";

/** Quelqu'un attend : passé ce délai, la lecture est abandonnée (le worker ne la lira plus). */
export const WAIT_MS = 90_000;
const POLL_MS = [1500, 1500, 2000, 2000, 3000];
const MAX_TEXT = 8000;

const STATUS_LABEL: Record<BilanStatus, string> = { a_venir: "À venir", fait: "Fait", en_attente: "En attente", refus: "Refus" };

const FAILURE: Record<string, string> = {
  quota: "Tu as utilisé tes lectures de bilan de ce mois-ci.",
  cap: "La lecture par l'IA est en pause pour ce mois-ci. Ajoute tes échéances à la main en attendant.",
  closed: "La lecture des bilans est fermée pour le moment. Ajoute tes échéances à la main.",
  expired: "La lecture n'est pas revenue à temps. Relance-la : ton texte est toujours là.",
  error: "La lecture a échoué. Relance-la ; si ça recommence, ajoute tes échéances à la main.",
};

type Phase = { kind: "edit"; error: string | null } | { kind: "reading" } | { kind: "preview"; lines: BilanLine[]; dropped: number };

const DAY_WITH_WEEKDAY = new Intl.DateTimeFormat("fr-FR", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

/** « mar. 20 oct. 13:00 », « jeu. 22 oct. avant ~11:50 », « sans date » : le jour de la semaine
 * d'abord, pour le comparer d'un coup d'œil à ce que le bilan dit. */
function whenOf(d: EcheanceDraft): string {
  if (!d.dueDay) return "sans date";
  const day = DAY_WITH_WEEKDAY.format(new Date(`${d.dueDay}T12:00:00Z`));
  const approx = d.precision === "approx" ? "~" : "";
  if (!d.dueAt) return `${approx}${day}`;
  const t = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: ACCOUNT_TIME_ZONE }).format(new Date(d.dueAt));
  return `${day} ${d.timing === "before" ? "avant " : ""}${approx}${t}`;
}

function failureText(reason: string, retryAt: string | null): string {
  const base = FAILURE[reason] ?? FAILURE.error;
  return reason === "quota" && retryAt ? `${base} Elles reviennent le ${formatDateShort(retryAt)}.` : base;
}

export function PasteDialog({ onClose, today }: { onClose: () => void; today: string }) {
  const state = useAppState();
  const store = useAppStore();
  const { space } = useSpace();
  const id = useId();
  const modalRef = useRef<HTMLDivElement>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState("");
  const [phase, setPhase] = useState<Phase>({ kind: "edit", error: null });
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  const [chosen, setChosen] = useState<Record<string, string>>({});
  const [titles, setTitles] = useState<Record<string, string>>({});
  const [steps, setSteps] = useState<Record<string, BilanStep>>({});
  const job = useRef<string | null>(null);
  const cancelled = useRef(false);
  useModalAccessibility({ open: true, containerRef: modalRef, initialFocusRef: textRef, onClose });

  // L'écran fermé pendant la lecture : le job est fermé (le worker ne paie pas une réponse que personne ne lira).
  useEffect(() => {
    cancelled.current = false;
    return () => {
      cancelled.current = true;
      if (job.current) void fetch(`/api/agenda/bilan/${job.current}`, { method: "DELETE" }).catch(() => {});
    };
  }, []);

  const applications: AppRef[] = useMemo(
    () =>
      Object.values(state.applications).flatMap((a) => {
        const o = state.opportunities[a.opportunityId];
        return o ? [{ applicationId: a.id, opportunityId: a.opportunityId, company: o.company, title: o.title, status: a.status }] : [];
      }),
    [state.applications, state.opportunities],
  );

  async function close(jobId: string) {
    job.current = null;
    await fetch(`/api/agenda/bilan/${jobId}`, { method: "DELETE" }).catch(() => {});
  }

  async function read() {
    const bilan = text.trim();
    if (!bilan) return setPhase({ kind: "edit", error: "Colle d'abord ton bilan." });
    setPhase({ kind: "reading" });
    try {
      const [res, aliasGroups] = await Promise.all([
        fetch("/api/agenda/bilan", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: bilan }) }),
        fetchAliasGroups().catch(() => [] as string[][]),
      ]);
      const body = (await res.json().catch(() => ({}))) as { id?: string; error?: string };
      if (!res.ok || !body.id) return setPhase({ kind: "edit", error: body.error ?? FAILURE.error });
      job.current = body.id;
      const started = Date.now();
      for (let i = 0; !cancelled.current; i++) {
        if (Date.now() - started > WAIT_MS) {
          await close(body.id);
          return setPhase({ kind: "edit", error: FAILURE.expired });
        }
        const poll = await fetch(`/api/agenda/bilan/${body.id}`, { cache: "no-store" });
        const view = (await poll.json().catch(() => ({}))) as { status?: string; reading?: unknown; reason?: string; retryAt?: string | null; error?: string };
        if (view.status === "done") {
          await close(body.id);
          const reading = readBilan(bilan, view.reading, { today, timeZone: ACCOUNT_TIME_ZONE, applications, aliasGroups, echeances: state.echeances ?? [] });
          if (reading.lines.length === 0) return setPhase({ kind: "edit", error: "Rien à proposer dans ce texte : il ne dit ni jour, ni test, ni entreprise que Kairo ait pu retrouver." });
          setPicked(Object.fromEntries(reading.lines.map((l) => [l.id, l.checked])));
          setChosen({});
          setTitles({});
          setSteps({});
          return setPhase({ kind: "preview", lines: reading.lines, dropped: reading.dropped });
        }
        if (view.status === "failed" || !poll.ok) {
          await close(body.id);
          return setPhase({ kind: "edit", error: view.status === "failed" ? failureText(view.reason ?? "error", view.retryAt ?? null) : (view.error ?? FAILURE.error) });
        }
        await new Promise((r) => setTimeout(r, POLL_MS[Math.min(i, POLL_MS.length - 1)]));
      }
    } catch {
      if (job.current) await close(job.current);
      setPhase({ kind: "edit", error: FAILURE.error });
    }
  }

  const lines = phase.kind === "preview" ? phase.lines : [];
  const target = (l: BilanLine) => chosen[l.id] ?? l.applicationId;
  /** L'étape à écrire : celle de la lecture, ou celle que la personne a choisie (entretien). */
  const stepOf = (l: BilanLine): BilanStep | null => ("step" in l.action ? l.action.step : null) ?? steps[l.id] ?? null;
  const ready = (l: BilanLine) => {
    if (l.action.type === "none") return false;
    if (l.action.type === "step") return !!target(l) && !!stepOf(l);
    if (l.action.type === "add") return !!titles[l.id]?.trim();
    return true;
  };
  const selected = lines.filter((l) => picked[l.id] && ready(l));

  function write() {
    let written = 0;
    for (const l of selected) {
      const appId = target(l);
      const ref = applications.find((a) => a.applicationId === appId) ?? null;
      const a = l.action;
      if (a.type === "create") store.addEcheance({ ...a.draft, applicationId: ref?.applicationId ?? null, company: ref?.company ?? a.draft.company });
      else if (a.type === "update") store.updateEcheance(a.id, { ...a.draft, applicationId: ref?.applicationId ?? a.draft.applicationId });
      else if (a.type === "done") {
        store.setEcheanceDone(a.id, true);
        const step = stepOf(l);
        if (step && ref) store.addEvent(ref.opportunityId, step, { note: "D'après ton bilan" });
      } else if (a.type === "step" && ref && stepOf(l)) store.addEvent(ref.opportunityId, stepOf(l)!, { note: "D'après ton bilan" });
      else if (a.type === "add") {
        void store
          .addManual({ title: titles[l.id].trim(), company: l.company ?? l.quote, location: "", url: "", space, status: a.status })
          .catch((err: unknown) => toast.error(`${l.company ?? "Candidature"} non ajoutée — ${err instanceof Error ? err.message : String(err)}`));
      } else continue;
      written += 1;
    }
    toast.success(`${written} changement${written > 1 ? "s" : ""} écrit${written > 1 ? "s" : ""}.`);
    onClose();
  }

  const f = (name: string) => `${id}-${name}`;
  // Hors du shell (`.app` devient inerte pendant la boîte), comme la fiche et le contact.
  return createPortal(
    <>
      <div className="scrim open" onClick={onClose} />
      <div className="modal-wrap open" onClick={(e) => e.target === e.currentTarget && onClose()}>
        <div ref={modalRef} className="modal ech-modal ech-paste" role="dialog" aria-modal="true" aria-labelledby={f("title")} tabIndex={-1}>
          <div className="modal-head">
            <h2 id={f("title")} className="ech-modal-title">{phase.kind === "preview" ? "Ce que Kairo a lu" : "Coller un bilan"}</h2>
            <div className="grow" />
            <button type="button" className="iconbtn" onClick={onClose} aria-label="Fermer (Échap)">
              <Icon name="x" size={16} strokeWidth={2} />
            </button>
          </div>

          {phase.kind !== "preview" ? (
            <form
              className="ech-form"
              onSubmit={(e) => {
                e.preventDefault();
                void read();
              }}
            >
              <p className="ech-help" id={f("help")}>
                Colle ton point de la semaine, tel quel : jours, heures, tests, « Fait », « En attente de réponse », « Refus ». Kairo propose les changements ; rien n&apos;est écrit avant que tu valides.
              </p>
              <label className="sr-only" htmlFor={f("text")}>
                Bilan
              </label>
              <textarea
                ref={textRef}
                id={f("text")}
                className="field-in ech-text"
                value={text}
                maxLength={MAX_TEXT}
                aria-describedby={f("help")}
                onChange={(e) => setText(e.currentTarget.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                    e.preventDefault();
                    void read();
                  }
                }}
                placeholder={"Mardi 20/10 :\n- 13h00–13h30 entretien Teams …\n- avant minuit : test en ligne …\nEn attente de réponse : …\nRefus : …"}
                disabled={phase.kind === "reading"}
                rows={12}
              />
              {phase.kind === "edit" && phase.error ? (
                <p className="ech-error" role="alert">
                  {phase.error}
                </p>
              ) : null}
              <div className="ech-foot">
                <span className="ech-count">
                  {text.length.toLocaleString("fr-FR")} / {MAX_TEXT.toLocaleString("fr-FR")}
                </span>
                {!supabaseConfigured && !text ? (
                  <button type="button" className="btn btn-subtle btn-sm" onClick={() => setText(DEMO_BILAN)}>
                    Coller l&apos;exemple
                  </button>
                ) : null}
                <div className="grow" />
                {phase.kind === "reading" ? (
                  <span className="ech-wait" role="status">
                    Lecture en cours… une minute au plus.
                  </span>
                ) : null}
                <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
                  Annuler
                </button>
                <button type="submit" className="btn btn-primary btn-sm" disabled={phase.kind === "reading" || !text.trim()}>
                  Lire le bilan
                </button>
              </div>
            </form>
          ) : (
            <div className="ech-form">
              <p className="ech-help">
                {lines.length} élément{lines.length > 1 ? "s" : ""} lu{lines.length > 1 ? "s" : ""}. Décoche ce que tu ne veux pas, puis écris.
                {phase.dropped ? ` ${phase.dropped} écarté${phase.dropped > 1 ? "s" : ""} : leur citation n'a pas été retrouvée dans ton texte.` : ""}
              </p>
              <ul className="bl-lines">
                {lines.map((l) => (
                  <Line
                    key={l.id}
                    l={l}
                    echeances={state.echeances ?? []}
                    picked={!!picked[l.id]}
                    ready={ready(l)}
                    target={target(l)}
                    title={titles[l.id] ?? ""}
                    step={stepOf(l)}
                    onStep={(step) => {
                      setSteps((m) => ({ ...m, [l.id]: step }));
                      setPicked((p) => ({ ...p, [l.id]: true }));
                    }}
                    onPick={(on) => setPicked((p) => ({ ...p, [l.id]: on }))}
                    onChoose={(appId) => {
                      setChosen((c) => ({ ...c, [l.id]: appId }));
                      if (appId) setPicked((p) => ({ ...p, [l.id]: true }));
                    }}
                    onTitle={(t) => {
                      setTitles((m) => ({ ...m, [l.id]: t }));
                      if (t.trim()) setPicked((p) => ({ ...p, [l.id]: true }));
                    }}
                  />
                ))}
              </ul>
              <div className="ech-foot">
                <button type="button" className="btn btn-subtle btn-sm" onClick={() => setPhase({ kind: "edit", error: null })}>
                  Revenir au texte
                </button>
                <div className="grow" />
                <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
                  Annuler
                </button>
                <button type="button" className="btn btn-primary btn-sm" onClick={write} disabled={selected.length === 0}>
                  {selected.length ? `Écrire ${selected.length} changement${selected.length > 1 ? "s" : ""}` : "Rien à écrire"}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </>,
    document.body,
  );
}

/** « · prévu mer. 21 oct. » : le jour où la personne compte la faire, s'il est dit. */
function planOf(d: EcheanceDraft): string {
  return d.planDay ? ` · prévu ${DAY_WITH_WEEKDAY.format(new Date(`${d.planDay}T12:00:00Z`))}` : "";
}

/** « Test en ligne · quiz en ligne », mais « entretien Teams » seul (le titre dit déjà le type). */
function whatOf(d: EcheanceDraft): string {
  const label = KIND_LABEL[d.kind];
  return fold(d.title).includes(fold(label.split(" ")[0])) ? d.title : `${label} · ${d.title}`;
}

/** « Test en ligne (Entretien) » : l'étape, et la colonne du Pipeline où elle range la carte. */
function stepText(step: BilanStep): string {
  const column = APPLICATION_STATUS_LABELS[KANBAN_OF_STEP[step]];
  return STEP_LABELS[step] === column ? column : `${STEP_LABELS[step]} (${column})`;
}

function actionText(l: BilanLine, target: string | null, echeances: Echeance[], step: BilanStep | null): string {
  const a = l.action;
  const ref = l.candidates.find((c) => c.applicationId === target) ?? null;
  const linked = ref ? ` · candidature ${ref.title} (${APPLICATION_STATUS_LABELS[ref.status]})` : "";
  const advance = step ? ` · puis la candidature passe à ${stepText(step)}` : l.stepChoice ? " · et la candidature avance si tu dis quel entretien" : "";
  switch (a.type) {
    case "create":
      return `Ajouter : ${whatOf(a.draft)}${a.draft.company ? ` · ${ref?.company ?? a.draft.company}` : ""} · ${whenOf(a.draft)}${a.draft.durationMin ? ` · ${a.draft.durationMin} min` : ""}${planOf(a.draft)}${linked}`;
    case "update": {
      const before = echeances.find((e) => e.id === a.id);
      const was = before ? ` (avant : ${before.dueDay ? DAY_WITH_WEEKDAY.format(new Date(`${before.dueDay}T12:00:00Z`)) : "sans date"})` : "";
      return `Mettre à jour : ${a.draft.title} · ${whenOf(a.draft)}${a.draft.durationMin ? ` · ${a.draft.durationMin} min` : ""}${was}`;
    }
    case "done": {
      const e = echeances.find((x) => x.id === a.id);
      return `${e ? `Cocher « fait » : ${e.title}${e.company ? ` · ${e.company}` : ""}` : "Cocher l'échéance « fait »"}${advance}`;
    }
    case "step":
      return step ? `Passer la candidature à ${stepText(step)}${linked}` : `Faire avancer la candidature${linked} : quel entretien ?`;
    case "add":
      return `Ajouter au Pipeline (${APPLICATION_STATUS_LABELS[a.status]})`;
    case "none":
      return a.why;
  }
}

function Line({
  l,
  echeances,
  picked,
  ready,
  target,
  title,
  step,
  onPick,
  onChoose,
  onTitle,
  onStep,
}: {
  l: BilanLine;
  echeances: Echeance[];
  picked: boolean;
  ready: boolean;
  target: string | null;
  title: string;
  step: BilanStep | null;
  onPick: (on: boolean) => void;
  onChoose: (appId: string) => void;
  onTitle: (t: string) => void;
  onStep: (step: BilanStep) => void;
}) {
  const inert = l.action.type === "none";
  const needsChoice = l.action.type !== "none" && l.action.type !== "add" && l.candidates.filter((c) => !KANBAN_ARCHIVED_STATUSES.includes(c.status)).length > 1;
  return (
    <li className={`bl-line${inert ? " inert" : ""}`}>
      <input
        type="checkbox"
        className="bl-pick"
        checked={picked && !inert}
        disabled={inert || !ready}
        aria-label={`Retenir : ${l.quote}`}
        onChange={(e) => onPick(e.currentTarget.checked)}
      />
      <div className="bl-body">
        <p className="bl-quote">« {l.quote} »</p>
        <p className="bl-action">{actionText(l, target, echeances, step)}</p>
        {l.issues.map((issue) => (
          <p key={issue} className="bl-issue">
            À vérifier : {issue}
          </p>
        ))}
        {needsChoice ? (
          <select className="field-in bl-choose" value={target ?? ""} onChange={(e) => onChoose(e.currentTarget.value)} aria-label={`Quelle candidature chez ${l.company ?? ""} ?`}>
            <option value="">Quelle candidature ?</option>
            {l.candidates.map((c) => (
              <option key={c.applicationId} value={c.applicationId}>
                {c.title} ({APPLICATION_STATUS_LABELS[c.status]})
              </option>
            ))}
          </select>
        ) : null}
        {l.stepChoice ? (
          <select className="field-in bl-choose" value={step ?? ""} onChange={(e) => e.currentTarget.value && onStep(e.currentTarget.value as BilanStep)} aria-label={`Quel entretien chez ${l.company ?? ""} ?`}>
            <option value="">Quel entretien ?</option>
            {INTERVIEW_STEPS.map((s) => (
              <option key={s} value={s}>
                {STEP_LABELS[s]}
              </option>
            ))}
          </select>
        ) : null}
        {l.action.type === "add" ? (
          <input className="field-in bl-title" value={title} maxLength={200} onChange={(e) => onTitle(e.currentTarget.value)} placeholder="Intitulé du poste, pour l'ajouter" aria-label={`Intitulé du poste chez ${l.company ?? ""}`} />
        ) : null}
      </div>
      <span className={`bl-status s-${l.status}`}>{STATUS_LABEL[l.status]}</span>
    </li>
  );
}
