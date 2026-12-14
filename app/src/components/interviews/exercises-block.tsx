"use client";

/**
 * Les exercices d'un entretien (choix de Ben du 14/12) : une question de l'intervieweur = un exercice.
 * La liste des questions reste à gauche ; un clic fait remonter l'exercice dans le volet de droite.
 * Un seul exercice : pas de liste, il se lit dans la page.
 */
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { requestReferenceAction } from "@/lib/interviews/actions";
import type { Answer, Exercise, InterviewRecord } from "@/lib/interviews/model";
import { canPractice, hasCode } from "@/lib/interviews/practice";
import type { Reference } from "@/lib/interviews/transcript";
import { read } from "@/lib/read";
import { TRAINING } from "@/components/questions/space-nav";
import { Icon } from "@/components/ui/icons";
import type { CaptureStrip } from "./capture-strip";
import { ExerciseForm, ExerciseItem } from "./exercise-item";
import { FoldCard } from "./fold-card";
import { gesture, usePanes } from "./use-panes";

/** Une réponse s'écrit en quelques secondes : on relit tant qu'il en manque une, moins souvent si ça dure. */
const POLL_MS = 2500;
const POLL_SLOW_MS = 15_000;
const POLL_FAST_TRIES = 20;
const NEW = "new";

type CaptureProps = Omit<Parameters<typeof CaptureStrip>[0], "captures" | "urls" | "exerciseId">;

/** Les Réponses de référence de la fiche, relues tant que l'une d'elles s'écrit. */
function useReferences(interviewId: string, initial: Reference[]) {
  const [refs, setRefs] = useState<ReadonlyMap<string, Reference>>(() => new Map(initial.map((r) => [r.exerciseId, r])));
  const waiting = [...refs.values()].some((r) => r.status === "queued");

  useEffect(() => {
    if (!waiting) return;
    let timer = 0;
    let tries = 0;
    let gone = false;
    const next = () => {
      timer = window.setTimeout(look, tries++ < POLL_FAST_TRIES ? POLL_MS : POLL_SLOW_MS);
    };
    const look = async () => {
      const res = document.visibilityState === "visible" ? await read("interview-references", interviewId).catch(() => null) : null;
      if (gone) return;
      // Une demande à peine partie n'est pas encore en base : on garde celle de l'écran.
      if (res?.ok) setRefs((now) => new Map([...now, ...res.value.map((r) => [r.exerciseId, r] as const)]));
      next();
    };
    next();
    return () => {
      gone = true;
      window.clearTimeout(timer);
    };
  }, [waiting, interviewId]);

  const ask = useCallback(
    async (exerciseId: string, again: boolean) => {
      const before = refs.get(exerciseId);
      const put = (r: Reference | undefined) =>
        setRefs((now) => {
          const next = new Map(now);
          if (r) next.set(exerciseId, r);
          else next.delete(exerciseId);
          return next;
        });
      const asked: Reference = { exerciseId, status: "queued", body: before?.body ?? null, error: null, retryAt: null, requestedAt: new Date().toISOString() };
      put(asked);
      const res = await requestReferenceAction(exerciseId, again);
      // Reposée : une relecture partie avant la demande a pu remettre l'ancienne version.
      if (res.ok) return put(asked);
      toast.error(res.error);
      put(before ?? { exerciseId, status: "failed", body: null, error: "error", retryAt: null, requestedAt: "" });
    },
    [refs],
  );
  return { refs, ask };
}

export function ExercisesBlock({
  record,
  references,
  canAsk,
  urls,
  captureProps,
  onRecord,
}: {
  record: InterviewRecord;
  references: Reference[];
  /** Les Réponses de référence existent (base à jour) ; sinon l'exercice n'en parle pas. */
  canAsk: boolean;
  urls: Record<string, string>;
  captureProps: CaptureProps;
  onRecord: (change: (r: InterviewRecord) => InterviewRecord) => void;
}) {
  const { interview, exercises } = record;
  const [open, setOpen] = useState(true);
  const [adding, setAdding] = useState(false);
  const place = useRef(0);
  const { refs, ask } = useReferences(interview.id, references);
  const practicable = canPractice(interview.language);

  const items = exercises.map((ex, i) => (
    <ExerciseItem
      key={ex.id}
      exercise={ex}
      index={exercises.length > 1 ? i : null}
      answers={record.answers.filter((a) => a.exerciseId === ex.id)}
      captures={record.captures.filter((c) => c.exerciseId === ex.id)}
      urls={urls}
      practiceHref={`/entretiens/${interview.id}/entrainement/${ex.id}`}
      // Le code se retravaille dans S'entraîner ; une question sans code, dans la banque (« Réviser »).
      canPracticeIt={practicable && hasCode(ex)}
      reference={refs.get(ex.id)}
      onAsk={canAsk ? (again) => void ask(ex.id, again) : null}
      onChanged={(e: Exercise) => onRecord((r) => ({ ...r, exercises: r.exercises.map((x) => (x.id === e.id ? e : x)) }))}
      onDeleted={(id) => onRecord((r) => ({ ...r, exercises: r.exercises.filter((x) => x.id !== id), captures: r.captures.filter((c) => c.exerciseId !== id) }))}
      onAnswers={(next: Answer[]) => onRecord((r) => ({ ...r, answers: [...r.answers.filter((a) => a.exerciseId !== ex.id), ...next] }))}
      captureProps={captureProps}
    />
  ));
  const form = adding ? (
    <article className="iv-q" data-pane-id={NEW}>
      <ExerciseForm
        exercise={null}
        interviewId={interview.id}
        position={exercises.length}
        onCancel={() => setAdding(false)}
        onSaved={(e) => {
          setAdding(false);
          onRecord((r) => ({ ...r, exercises: [...r.exercises, e] }));
        }}
      />
    </article>
  ) : null;

  return (
    <FoldCard
      title="Exercices"
      icon="code"
      count={exercises.length}
      open={open}
      onToggle={() => setOpen((o) => !o)}
      actions={
        <>
          {/* Les questions de l'entretien se travaillent dans l'espace Entraînement (série tirée d'elles seules). */}
          {exercises.length ? (
            <Link className="btn btn-ghost btn-sm" href={`${TRAINING}/serie?entretien=${interview.id}`}>
              <Icon name="play" size={14} /> <span>S&apos;entraîner<span className="iv-wide"> sur {exercises.length > 1 ? `ces ${exercises.length} questions` : "cette question"}</span></span>
            </Link>
          ) : null}
          {!adding ? (
            <button type="button" className="btn btn-ghost btn-sm" aria-label="Ajouter un exercice" onClick={() => setAdding(true)}>
              <Icon name="plus" size={14} /> <span>Ajouter<span className="iv-wide"> un exercice</span></span>
            </button>
          ) : null}
        </>
      }
    >
      {exercises.length === 0 && !adding ? (
        <p className="dempty iv-dempty">
          Aucun exercice noté. Ajoute ceux dont tu te souviens : leur consigne, tes captures, ta réponse — puis entraîne-toi dessus.
        </p>
      ) : exercises.length > 1 ? (
        <Questions exercises={exercises} adding={adding} place={place}>
          {items}
          {form}
        </Questions>
      ) : (
        <>
          {items}
          {form}
        </>
      )}
      {!practicable && exercises.length > 0 ? (
        <p className="dcard-foot iv-danger-note">S&apos;entraîner lance du Python dans ton navigateur ; cet entretien est en {interview.language}.</p>
      ) : null}
    </FoldCard>
  );
}

function Questions({ exercises, adding, place, children }: { exercises: Exercise[]; adding: boolean; place: React.RefObject<number>; children: React.ReactNode }) {
  const { pane, list, current, bring } = usePanes({ first: exercises[0]?.id ?? null, place });

  // « Ajouter un exercice » : son formulaire vient sous les yeux, comme une question qu'on choisit.
  useEffect(() => {
    if (adding) bring(NEW);
  }, [adding, bring]);

  return (
    <div className="iv-panes">
      <nav ref={list} className="iv-panes-list" aria-label="Questions de l'entretien">
        {exercises.map((ex, i) => (
          <button key={ex.id} type="button" className="iv-pick" data-pane-for={ex.id} aria-current={current === ex.id ? "true" : undefined} onClick={(e) => bring(ex.id, gesture(e))}>
            <span className="n" aria-hidden="true">{i + 1}</span>
            <span className="t">{ex.title}</span>
          </button>
        ))}
        {adding ? (
          <button type="button" className="iv-pick" data-pane-for={NEW} aria-current={current === NEW ? "true" : undefined} onClick={(e) => bring(NEW, gesture(e))}>
            <span className="n" aria-hidden="true">{exercises.length + 1}</span>
            <span className="t">Nouvel exercice</span>
          </button>
        ) : null}
      </nav>
      <div ref={pane} className="iv-panes-body" role="region" aria-label="Contenu des questions" tabIndex={0}>
        {children}
      </div>
    </div>
  );
}
