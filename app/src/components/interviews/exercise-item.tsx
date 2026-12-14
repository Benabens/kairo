"use client";

/**
 * Un exercice dans la fiche : sa question et sa consigne, puis deux réponses MASQUÉES, révélées
 * chacune d'un clic — « Ce que j'ai répondu » et « Réponse » (la Réponse de référence). Ajout et
 * modification en ligne.
 */
import Link from "next/link";
import { useId, useState, type FormEvent, type ReactNode } from "react";
import { toast } from "sonner";
import { addAnswerAction, addExerciseAction, deleteAnswerAction, deleteExerciseAction, updateExerciseAction } from "@/lib/interviews/actions";
import { DIFFICULTIES, DIFFICULTY_LABELS, type Answer, type Capture, type Exercise } from "@/lib/interviews/model";
import { hasCode } from "@/lib/interviews/practice";
import type { Reference } from "@/lib/interviews/transcript";
import { Fold } from "@/components/ui/fold";
import { Icon } from "@/components/ui/icons";
import { AnswerBody } from "@/components/questions/answer-body";
import { CaptureStrip } from "./capture-strip";
import { MetaItems } from "./meta-line";
import { ReferenceAnswer } from "./reference-answer";

/** Une liste titrée d'un exercice (règles, pièges, à retravailler), rien si elle est vide. */
export function List({ title, items, level: Title = "h3" }: { title: string; items: string[]; level?: "h3" | "h4" }) {
  if (items.length === 0) return null;
  return (
    <div className="iv-block">
      <Title>{title}</Title>
      <ul>{items.map((t, i) => <li key={i}>{t}</li>)}</ul>
    </div>
  );
}

/** Ce qui est masqué tant qu'on ne clique pas : sa réponse à soi, et la Réponse de référence. */
function Reveal({ label, open, onToggle, children }: { label: string; open: boolean; onToggle: () => void; children: ReactNode }) {
  const id = useId();
  return (
    <div className="iv-reveal">
      <button type="button" className="iv-reveal-btn" aria-expanded={open} aria-controls={id} onClick={onToggle}>
        <Icon name="chevronRight" size={15} className="iv-reveal-chev" />
        {label}
      </button>
      <div id={id}>
        <Fold open={open}><div className="iv-reveal-in">{children}</div></Fold>
      </div>
    </div>
  );
}

const MINE = "Ce que j'ai répondu";

export function ExerciseItem({
  exercise,
  index,
  answers,
  captures,
  urls,
  practiceHref,
  canPracticeIt,
  reference,
  onAsk,
  onChanged,
  onDeleted,
  onAnswers,
  captureProps,
}: {
  exercise: Exercise;
  /** Son rang dans la liste ; null quand il est seul. */
  index: number | null;
  answers: Answer[];
  captures: Capture[];
  urls: Record<string, string>;
  practiceHref: string;
  canPracticeIt: boolean;
  reference: Reference | undefined;
  /** Demander la Réponse de référence (`true` : une autre version) ; null si la base n'en a pas. */
  onAsk: ((again: boolean) => void) | null;
  onChanged: (e: Exercise) => void;
  onDeleted: (id: string) => void;
  onAnswers: (next: Answer[]) => void;
  captureProps: Omit<Parameters<typeof CaptureStrip>[0], "captures" | "urls" | "exerciseId">;
}) {
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [addingAnswer, setAddingAnswer] = useState(false);
  const [mine, setMine] = useState(false);
  const [theirs, setTheirs] = useState(false);
  const titleId = useId();
  const meta = [exercise.difficulty ? DIFFICULTY_LABELS[exercise.difficulty] : null, exercise.format, exercise.timeLimitMinutes ? `${exercise.timeLimitMinutes} min` : null]
    .filter((x): x is string => Boolean(x));

  async function remove() {
    if (!confirmDelete) return setConfirmDelete(true);
    const res = await deleteExerciseAction(exercise.id);
    if (!res.ok) return toast.error(res.error);
    onDeleted(exercise.id);
  }

  async function removeAnswer(id: string) {
    const res = await deleteAnswerAction(id);
    if (!res.ok) return toast.error(res.error);
    onAnswers(answers.filter((a) => a.id !== id));
  }

  function toggleReference() {
    if (!theirs && onAsk && !reference) onAsk(false);
    setTheirs(!theirs);
  }

  if (editing) {
    return (
      <article className="iv-q" data-pane-id={exercise.id} aria-label={exercise.title}>
        <ExerciseForm
          exercise={exercise}
          onCancel={() => setEditing(false)}
          onSaved={(e) => {
            setEditing(false);
            onChanged(e);
          }}
        />
      </article>
    );
  }

  return (
    <article className="iv-q" data-pane-id={exercise.id} aria-labelledby={titleId}>
      <header className="iv-q-head">
        <div className="iv-min0">
          <h3 id={titleId} tabIndex={-1} data-pane-title>
            {index !== null ? <span className="iv-q-n">{index + 1}.</span> : null} {exercise.title}
          </h3>
          {meta.length ? <p className="iv-q-meta"><MetaItems items={meta} /></p> : null}
        </div>
        {canPracticeIt ? (
          <Link className="btn btn-ghost btn-sm" href={practiceHref}>
            <Icon name="code" size={14} /> S&apos;entraîner
          </Link>
        ) : (
          <Link className="btn btn-ghost btn-sm" href={`/entrainement/questions/${exercise.id}?entretien=${exercise.interviewId}`}>
            <Icon name="play" size={14} /> Réviser
          </Link>
        )}
      </header>

      {exercise.summary ? <p className="iv-prose">{exercise.summary}</p> : null}
      {exercise.statement ? <p className="iv-prose">{exercise.statement}</p> : null}
      {exercise.signature ? (
        <div className="iv-block">
          <h4>Signature</h4>
          <code className="iv-sig">{exercise.signature}</code>
        </div>
      ) : null}
      {exercise.starterCode ? (
        <div className="iv-block">
          <h4>Code fourni</h4>
          <pre className="iv-code" tabIndex={0} aria-label="Code fourni par l'énoncé">{exercise.starterCode}</pre>
        </div>
      ) : null}
      <List title="Règles" items={exercise.rules} level="h4" />
      <List title="Pièges" items={exercise.pitfalls} level="h4" />
      <List title="À retravailler" items={exercise.toPractice} level="h4" />
      {exercise.oralPrompt ? (
        <div className="iv-block">
          <h4>Question orale</h4>
          <p>{exercise.oralPrompt}</p>
        </div>
      ) : null}
      {captures.length ? (
        <div className="iv-block">
          <h4>Captures</h4>
          <CaptureStrip captures={captures} urls={urls} exerciseId={exercise.id} {...captureProps} />
        </div>
      ) : null}

      <div className="iv-reveals">
        <Reveal label={MINE} open={mine} onToggle={() => setMine((o) => !o)}>
          {answers.length === 0 && !addingAnswer ? <p className="iv-empty-line">Rien de gardé pour cette question.</p> : null}
          {answers.map((a) => {
            const label = a.label === MINE ? null : a.label;
            return (
              <div key={a.id} className="iv-answer">
                <div className="iv-answer-head">
                  {label ? <b>{label}</b> : null}
                  {a.note ? <span className="note">{label ? "· " : ""}{a.note}</span> : null}
                  <button type="button" className="btn btn-subtle btn-sm spacer" onClick={() => void removeAnswer(a.id)} aria-label={`Supprimer la réponse « ${a.label ?? "Réponse"} »`}>
                    <Icon name="trash" size={14} />
                  </button>
                </div>
                <AnswerBody answer={a} />
              </div>
            );
          })}
          {addingAnswer ? (
            <AnswerForm
              exerciseId={exercise.id}
              oral={!hasCode(exercise)}
              onCancel={() => setAddingAnswer(false)}
              onSaved={(a) => {
                setAddingAnswer(false);
                onAnswers([...answers, a]);
              }}
            />
          ) : (
            <button type="button" className="btn btn-subtle btn-sm iv-add-answer" onClick={() => setAddingAnswer(true)}>
              <Icon name="plus" size={14} /> Ajouter une réponse
            </button>
          )}
        </Reveal>
        {onAsk ? (
          <Reveal label="Réponse" open={theirs} onToggle={toggleReference}>
            <ReferenceAnswer reference={reference} onAsk={onAsk} />
          </Reveal>
        ) : null}
      </div>

      <footer className="iv-q-foot">
        {captures.length === 0 ? <CaptureStrip captures={captures} urls={urls} exerciseId={exercise.id} {...captureProps} quiet /> : null}
        <button type="button" className="btn btn-subtle btn-sm" onClick={() => setEditing(true)}>Modifier</button>
        <button type="button" className={`btn btn-sm ${confirmDelete ? "btn-ghost iv-danger" : "btn-subtle"}`} onClick={() => void remove()} onBlur={() => setConfirmDelete(false)}>
          {confirmDelete ? "Confirmer la suppression" : "Supprimer"}
        </button>
        {confirmDelete ? <span className="hint">Ses captures, réponses et essais seront supprimés.</span> : null}
      </footer>
    </article>
  );
}

function AnswerForm({ exerciseId, oral, onSaved, onCancel }: { exerciseId: string; /** Une question sans code : la réponse s'écrit en prose. */ oral: boolean; onSaved: (a: Answer) => void; onCancel: () => void }) {
  const [label, setLabel] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (oral && !code.trim()) return setError("Écris ta réponse.");
    setBusy(true);
    const res = await addAnswerAction(exerciseId, { label, code }, oral);
    setBusy(false);
    if (!res.ok) return setError(res.error);
    onSaved(res.value);
  }
  return (
    <form className="iv-inline-form iv-flush" onSubmit={submit}>
      {oral ? null : (
        <label className="iv-field">
          <span>Intitulé <i>facultatif</i></span>
          <input className="field-in" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Réponse rendue" maxLength={200} />
        </label>
      )}
      <label className="iv-field">
        <span>{oral ? "Ta réponse" : "Code"}</span>
        <textarea className={oral ? "field-in" : "field-in iv-code"} value={code} onChange={(e) => setCode(e.target.value)} rows={oral ? 4 : 8} spellCheck={oral} autoFocus aria-invalid={error ? true : undefined} />
        {error ? <span className="err" role="alert">{error}</span> : null}
      </label>
      <div className="acts">
        <button type="button" className="btn btn-ghost btn-sm" onClick={onCancel}>Annuler</button>
        <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>Ajouter la réponse</button>
      </div>
    </form>
  );
}

type ExFields = Record<"title" | "difficulty" | "format" | "timeLimitMinutes" | "signature" | "starterCode" | "statement" | "rules" | "pitfalls" | "toPractice" | "oralPrompt", string>;

function exFields(e: Exercise | null): ExFields {
  return {
    title: e?.title ?? "",
    difficulty: e?.difficulty ?? "",
    format: e?.format ?? "",
    timeLimitMinutes: e?.timeLimitMinutes ? String(e.timeLimitMinutes) : "",
    signature: e?.signature ?? "",
    starterCode: e?.starterCode ?? "",
    statement: e?.statement ?? "",
    rules: (e?.rules ?? []).join("\n"),
    pitfalls: (e?.pitfalls ?? []).join("\n"),
    toPractice: (e?.toPractice ?? []).join("\n"),
    oralPrompt: e?.oralPrompt ?? "",
  };
}

/** Ajouter (avec `interviewId` et `position`) ou modifier (avec `exercise`) un exercice. */
export function ExerciseForm({
  exercise,
  interviewId,
  position = 0,
  onSaved,
  onCancel,
}: {
  exercise: Exercise | null;
  interviewId?: string;
  position?: number;
  onSaved: (e: Exercise) => void;
  onCancel: () => void;
}) {
  const [f, setF] = useState<ExFields>(() => exFields(exercise));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof ExFields) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setFailure(null);
    const input = { ...f, summary: exercise?.summary ?? "" };
    const res = exercise ? await updateExerciseAction(exercise.id, input) : await addExerciseAction(interviewId ?? "", input, position);
    setBusy(false);
    if (!res.ok) {
      setErrors(res.errors ?? {});
      if (!res.errors) setFailure(res.error);
      return;
    }
    onSaved(res.value);
  }

  return (
    <form className={exercise ? "iv-form iv-flush" : "iv-form"} onSubmit={submit} noValidate>
      {exercise ? null : <h2>Ajouter un exercice</h2>}
      <div className="iv-grid">
        <label className="iv-field wide">
          <span>Titre</span>
          <input className="field-in" value={f.title} onChange={set("title")} maxLength={200} autoFocus aria-invalid={errors.title ? true : undefined} aria-describedby={errors.title ? "ex-err-title" : undefined} />
          {errors.title ? <span className="err" id="ex-err-title">{errors.title}</span> : null}
        </label>
        <label className="iv-field">
          <span>Difficulté <i>facultatif</i></span>
          <select className="field-in iv-select" value={f.difficulty} onChange={set("difficulty")}>
            <option value="">Non précisée</option>
            {DIFFICULTIES.map((d) => <option key={d} value={d}>{DIFFICULTY_LABELS[d]}</option>)}
          </select>
        </label>
        <label className="iv-field">
          <span>Format <i>facultatif</i></span>
          <input className="field-in" value={f.format} onChange={set("format")} placeholder="Implémentation, débogage…" maxLength={80} />
        </label>
        <label className="iv-field">
          <span>Signature <i>facultatif</i></span>
          <input className="field-in mono" value={f.signature} onChange={set("signature")} placeholder="nom_de_fonction(argument) -> type" maxLength={500} spellCheck={false} />
        </label>
        <label className="iv-field">
          <span>Temps en minutes <i>pour S&apos;entraîner</i></span>
          <input className="field-in" inputMode="numeric" value={f.timeLimitMinutes} onChange={set("timeLimitMinutes")} placeholder="30" aria-invalid={errors.timeLimitMinutes ? true : undefined} />
          {errors.timeLimitMinutes ? <span className="err">{errors.timeLimitMinutes}</span> : null}
        </label>
        <label className="iv-field wide">
          <span>Consigne <i>facultatif</i></span>
          <textarea className="field-in" value={f.statement} onChange={set("statement")} rows={5} maxLength={50000} />
        </label>
        <label className="iv-field wide">
          <span>Code fourni <i>facultatif, le départ de S&apos;entraîner</i></span>
          <textarea className="field-in iv-code" value={f.starterCode} onChange={set("starterCode")} rows={5} maxLength={50000} spellCheck={false} />
        </label>
        <label className="iv-field">
          <span>Règles <i>une par ligne</i></span>
          <textarea className="field-in" value={f.rules} onChange={set("rules")} rows={4} />
        </label>
        <label className="iv-field">
          <span>Pièges <i>un par ligne</i></span>
          <textarea className="field-in" value={f.pitfalls} onChange={set("pitfalls")} rows={4} />
        </label>
        <label className="iv-field">
          <span>À retravailler <i>un par ligne</i></span>
          <textarea className="field-in" value={f.toPractice} onChange={set("toPractice")} rows={3} />
        </label>
        <label className="iv-field">
          <span>Question orale <i>facultatif</i></span>
          <textarea className="field-in" value={f.oralPrompt} onChange={set("oralPrompt")} rows={3} maxLength={2000} />
        </label>
      </div>
      {failure ? <p className="iv-form-error" role="alert">{failure}</p> : null}
      <div className="iv-form-actions">
        <button type="button" className="btn btn-ghost" onClick={onCancel} disabled={busy}>Annuler</button>
        <button type="submit" className="btn btn-primary" disabled={busy}>{exercise ? "Enregistrer" : "Ajouter l'exercice"}</button>
      </div>
    </form>
  );
}
