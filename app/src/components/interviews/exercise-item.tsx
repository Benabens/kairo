"use client";

/**
 * Un exercice dans la fiche : une rangée dépliable (numéro, titre, difficulté, « S'entraîner »),
 * puis sa consigne, ses règles, ses captures et mes réponses. Ajout et modification en ligne.
 */
import Link from "next/link";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { addAnswerAction, addExerciseAction, deleteAnswerAction, deleteExerciseAction, updateExerciseAction } from "@/lib/interviews/actions";
import { DIFFICULTIES, DIFFICULTY_LABELS, type Answer, type Capture, type Exercise } from "@/lib/interviews/model";
import { Icon } from "@/components/ui/icons";
import { AnswerBody } from "@/components/questions/answer-body";
import { CaptureStrip } from "./capture-strip";
import { MetaItems } from "./meta-line";

/** Une liste titrée d'un exercice (règles, pièges, à retravailler), rien si elle est vide. */
export function List({ title, items }: { title: string; items: string[] }) {
  if (items.length === 0) return null;
  return (
    <div className="iv-block">
      <h3>{title}</h3>
      <ul>{items.map((t, i) => <li key={i}>{t}</li>)}</ul>
    </div>
  );
}

export function ExerciseItem({
  exercise,
  index,
  open,
  answers,
  captures,
  urls,
  practiceHref,
  canPracticeIt,
  onChanged,
  onDeleted,
  onAnswers,
  captureProps,
}: {
  exercise: Exercise;
  index: number;
  open: boolean;
  answers: Answer[];
  captures: Capture[];
  urls: Record<string, string>;
  practiceHref: string;
  canPracticeIt: boolean;
  onChanged: (e: Exercise) => void;
  onDeleted: (id: string) => void;
  onAnswers: (next: Answer[]) => void;
  captureProps: Omit<Parameters<typeof CaptureStrip>[0], "captures" | "urls" | "exerciseId">;
}) {
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [addingAnswer, setAddingAnswer] = useState(false);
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

  return (
    <details className="iv-ex" open={open}>
      <summary>
        <span className="iv-ex-n" aria-hidden="true">{index + 1}</span>
        <span className="iv-ex-title">
          <b>{exercise.title}</b>
          {meta.length ? (
            <span><MetaItems items={meta} /></span>
          ) : null}
        </span>
        <span className="iv-ex-acts">
          {canPracticeIt ? (
            <Link className="btn btn-ghost btn-sm" href={practiceHref} onClick={(e) => e.stopPropagation()}>
              <Icon name="code" size={14} /> S&apos;entraîner
            </Link>
          ) : (
            <Link className="btn btn-ghost btn-sm" href={`/entrainement/questions/${exercise.id}?entretien=${exercise.interviewId}`} onClick={(e) => e.stopPropagation()}>
              <Icon name="play" size={14} /> Réviser
            </Link>
          )}
        </span>
      </summary>
      <div className="iv-ex-body">
        {editing ? (
          <ExerciseForm
            exercise={exercise}
            onCancel={() => setEditing(false)}
            onSaved={(e) => {
              setEditing(false);
              onChanged(e);
            }}
          />
        ) : (
          <>
            {exercise.summary ? <p className="iv-prose">{exercise.summary}</p> : null}
            {exercise.signature ? (
              <div className="iv-block">
                <h3>Signature</h3>
                <code className="iv-sig">{exercise.signature}</code>
              </div>
            ) : null}
            {exercise.statement ? (
              <div className="iv-block">
                <h3>Consigne</h3>
                <p>{exercise.statement}</p>
              </div>
            ) : null}
            {exercise.starterCode ? (
              <div className="iv-block">
                <h3>Code fourni</h3>
                <pre className="iv-code" tabIndex={0} aria-label="Code fourni par l'énoncé">{exercise.starterCode}</pre>
              </div>
            ) : null}
            <List title="Règles" items={exercise.rules} />
            <List title="Pièges" items={exercise.pitfalls} />
            <List title="À retravailler" items={exercise.toPractice} />
            {exercise.oralPrompt ? (
              <div className="iv-block">
                <h3>Question orale</h3>
                <p>{exercise.oralPrompt}</p>
              </div>
            ) : null}
            <div className="iv-block">
              <h3>Captures</h3>
              <CaptureStrip captures={captures} urls={urls} exerciseId={exercise.id} {...captureProps} />
            </div>
            <div className="iv-block">
              <h3>Mes réponses</h3>
              {answers.length === 0 && !addingAnswer ? <p className="iv-empty-line">Aucune réponse gardée pour cet exercice.</p> : null}
              {answers.map((a) => (
                <div key={a.id} className="iv-answer">
                  <div className="iv-answer-head">
                    <b>{a.label ?? "Réponse"}</b>
                    {a.note ? <span className="note">· {a.note}</span> : null}
                    <button type="button" className="btn btn-subtle btn-sm spacer" onClick={() => void removeAnswer(a.id)} aria-label={`Supprimer la réponse « ${a.label ?? "Réponse"} »`}>
                      <Icon name="trash" size={14} />
                    </button>
                  </div>
                  <AnswerBody answer={a} />
                </div>
              ))}
              {addingAnswer ? (
                <AnswerForm
                  exerciseId={exercise.id}
                  onCancel={() => setAddingAnswer(false)}
                  onSaved={(a) => {
                    setAddingAnswer(false);
                    onAnswers([...answers, a]);
                  }}
                />
              ) : (
                <button type="button" className="btn btn-ghost btn-sm iv-add-answer" onClick={() => setAddingAnswer(true)}>
                  <Icon name="plus" size={14} /> Ajouter une réponse
                </button>
              )}
            </div>
            <div className="iv-shots-acts">
              <button type="button" className="btn btn-subtle btn-sm" onClick={() => setEditing(true)}>Modifier l&apos;exercice</button>
              <button type="button" className={`btn btn-sm ${confirmDelete ? "btn-ghost iv-danger" : "btn-subtle"}`} onClick={() => void remove()} onBlur={() => setConfirmDelete(false)}>
                {confirmDelete ? "Confirmer la suppression" : "Supprimer l'exercice"}
              </button>
              {confirmDelete ? <span className="hint">Ses captures, réponses et essais seront supprimés.</span> : null}
            </div>
          </>
        )}
      </div>
    </details>
  );
}

function AnswerForm({ exerciseId, onSaved, onCancel }: { exerciseId: string; onSaved: (a: Answer) => void; onCancel: () => void }) {
  const [label, setLabel] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    const res = await addAnswerAction(exerciseId, { label, code });
    setBusy(false);
    if (!res.ok) return setError(res.error);
    onSaved(res.value);
  }
  return (
    <form className="iv-inline-form iv-flush" onSubmit={submit}>
      <label className="iv-field">
        <span>Intitulé <i>facultatif</i></span>
        <input className="field-in" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Réponse rendue" maxLength={200} />
      </label>
      <label className="iv-field">
        <span>Code</span>
        <textarea className="field-in iv-code" value={code} onChange={(e) => setCode(e.target.value)} rows={8} spellCheck={false} aria-invalid={error ? true : undefined} />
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
