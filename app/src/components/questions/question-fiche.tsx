"use client";

/**
 * Entraînement — la fiche d'une question : l'énoncé et d'où il vient, ma réponse, la réponse
 * modèle, ce qu'il reste à retravailler, mes notes ; à droite, où j'en suis (noter de 1 à 4 :
 * le jour où elle revient), son espace et ses compétences. Clavier : j / k la suivante et la
 * précédente (dans la liste d'où l'on vient), 1 · 2 · 3 · 4 noter, Échap revient à la liste.
 * Sans la 221 : les trois états d'avant (à revoir · en cours · maîtrisée). « Mon cours » (c) ouvre
 * à côté le cours du sujet de la question (224).
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { formatDateFull, formatDateShort } from "@/lib/format";
import { companyHue, companyInitials } from "@/lib/logo";
import { isCodeQuestion } from "@/lib/questions/bank";
import { markQuestionAction, saveQuestionTextAction } from "@/lib/questions/actions";
import { REVIEW_LABELS, REVIEW_STATUSES, type Question, type QuestionAnswer, type Review, type ReviewStatus } from "@/lib/questions/model";
import { gradeAction, moveSpaceAction, undoGradeAction } from "@/lib/training/actions";
import type { Grade } from "@/lib/training/fsrs";
import { GRADE_LABELS, SPACE_LABELS, SPACES, type LastPassage, type Space } from "@/lib/training/plan";
import { GradeButtons, intervalLabel } from "@/components/training/grade-buttons";
import { Icon } from "@/components/ui/icons";
import { TextCard } from "@/components/interviews/interview-detail";
import { List } from "@/components/interviews/exercise-item";
import { typingIn } from "@/lib/questions/keys";
import { AnswerBody } from "./answer-body";
import { KindBadge, StateBadge } from "./badges";
import { TagEditor } from "./tag-editor";
import type { Course } from "@/lib/courses/model";
import { CourseSheet } from "@/components/courses/course-sheet";

export function QuestionFiche({
  question,
  answers,
  prev,
  next,
  listHref,
  query,
  stateAvailable,
  suggestions,
  last,
  today,
  trainingAvailable,
  courses,
  coursesAvailable,
}: {
  question: Question;
  answers: QuestionAnswer[];
  prev: { id: string; title: string } | null;
  next: { id: string; title: string } | null;
  /** La liste d'où l'on vient, avec ses filtres. */
  listHref: string;
  /** Les filtres à garder d'une fiche à l'autre (`?competence=…`). */
  query: string;
  stateAvailable: boolean;
  suggestions: string[];
  /** Son dernier passage dans l'entraînement (221). */
  last: LastPassage | null;
  today: string;
  trainingAvailable: boolean;
  courses: Course[];
  coursesAvailable: boolean;
}) {
  const router = useRouter();
  const q = question;
  const [review, setReview] = useState<Review>(q.review);
  const [busy, setBusy] = useState(false);
  const [space, setSpace] = useState<{ value: Space; by: "rule" | "person" }>({ value: q.space, by: q.spaceBy });
  const code = isCodeQuestion(q);
  const [courseOpen, setCourseOpen] = useState(false);

  async function grade(g: Grade) {
    if (!trainingAvailable || busy) return;
    setBusy(true);
    const res = await gradeAction(q.id, g);
    setBusy(false);
    if (!res.ok) return toast.error(res.error);
    toast(`${GRADE_LABELS[g]} · revient ${intervalLabel(res.value.intervalDays)}`, {
      action: {
        label: "Annuler",
        onClick: () =>
          void undoGradeAction(res.value.id).then((u) => (u.ok ? router.refresh() : toast.error(u.error))),
      },
    });
    router.refresh();
  }

  async function move(value: Space | null) {
    const before = space;
    if (value) setSpace({ value, by: "person" });
    const res = await moveSpaceAction(q.id, value);
    if (!res.ok) {
      setSpace(before);
      return toast.error(res.error);
    }
    setSpace({ value: res.value, by: value ? "person" : "rule" });
    router.refresh();
  }
  const firstTag = q.tags[0];

  async function mark(status: ReviewStatus) {
    if (!stateAvailable || busy) return;
    setBusy(true);
    const before = review;
    setReview({ ...review, status });
    const res = await markQuestionAction(q.id, status);
    setBusy(false);
    if (!res.ok) {
      setReview(before);
      return toast.error(res.error);
    }
    setReview((r) => ({ ...r, ...res.value }));
    router.refresh();
  }

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.metaKey || e.ctrlKey || e.altKey || typingIn(e.target)) return;
      if (e.key === "Escape") {
        if (!courseOpen) router.push(listHref);
      }
      else if (e.key === "j" && next) router.push(`/entrainement/questions/${next.id}${query}`);
      else if (e.key === "k" && prev) router.push(`/entrainement/questions/${prev.id}${query}`);
      else if (e.key === "c") setCourseOpen((o) => !o);
      else if (trainingAvailable && ["1", "2", "3", "4"].includes(e.key)) void grade(Number(e.key) as Grade);
      else if (!trainingAvailable && ["1", "2", "3"].includes(e.key)) void mark(REVIEW_STATUSES[Number(e.key) - 1]);
      else return;
      e.preventDefault();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  return (
    <>
      <nav className="iv-crumbs" aria-label="Fil d'Ariane">
        <Link href={listHref}>{SPACE_LABELS[space.value]}</Link>
        <span className="slash" aria-hidden="true">/</span>
        <span>{q.interview.company}</span>
      </nav>
      <header className="ivq-qhead">
        <h1>{q.title}</h1>
        <p className="ivq-source">
          <span className="tile tile-20" style={{ ["--th" as string]: companyHue(q.interview.company) }} aria-hidden="true">
            {companyInitials(q.interview.company)}
          </span>
          <b>{q.interview.company}</b>
          <KindBadge kind={q.interview.kind} />
          <span>{formatDateFull(`${q.interview.heldOn}T12:00:00Z`)}</span>
          <span className="sep" aria-hidden="true">·</span>
          <span>
            question {q.rank} sur {q.of}
            {q.format ? ` · ${q.format}` : ""}
          </span>
          <Link className="ivq-linkbtn" href={`/entretiens/${q.interview.id}`}>
            Voir l&apos;entretien
          </Link>
          <button
            type="button"
            className="btn btn-ghost btn-sm crs-toggle"
            aria-pressed={courseOpen}
            aria-keyshortcuts="c"
            onClick={() => setCourseOpen((o) => !o)}
          >
            <Icon name="note" size={14} /> Mon cours <kbd aria-hidden="true">c</kbd>
          </button>
        </p>
      </header>
      <CourseSheet
        questionId={q.id}
        holder={q}
        courses={courses}
        available={coursesAvailable}
        open={courseOpen}
        onClose={() => setCourseOpen(false)}
      />

      <div className="iv-detail">
        <div className="iv-main">
          {/* Une question orale tient souvent dans son titre : pas de carte vide. */}
          {q.summary || q.signature || q.statement || q.starterCode || q.rules.length || q.oralPrompt ? (
            <section className="dcard" aria-labelledby="ivq-q-h">
              <div className="dcard-head">
                <Icon name="interview" size={16} className="dcard-ico" />
                <h2 id="ivq-q-h">Énoncé</h2>
                {q.format ? <span className="hint iv-push">{q.format}</span> : null}
              </div>
              <div className="ivq-body">
                {q.summary ? <p className="iv-prose ivq-summary">{q.summary}</p> : null}
                {q.signature ? (
                  <div className="iv-block">
                    <h3>Signature</h3>
                    <code className="iv-sig">{q.signature}</code>
                  </div>
                ) : null}
                {q.statement ? (
                  <div className="iv-block">
                    <h3>Consigne</h3>
                    <p>{q.statement}</p>
                  </div>
                ) : null}
                {q.starterCode ? (
                  <div className="iv-block">
                    <h3>Code fourni</h3>
                    <pre className="iv-code" tabIndex={0} aria-label="Code fourni par l'énoncé">{q.starterCode}</pre>
                  </div>
                ) : null}
                <List title="Règles" items={q.rules} />
                {q.oralPrompt ? (
                  <div className="iv-block">
                    <h3>Question orale</h3>
                    <p>{q.oralPrompt}</p>
                  </div>
                ) : null}
              </div>
            </section>
          ) : null}

          <section className="dcard" aria-labelledby="ivq-a-h">
            <div className="dcard-head">
              <Icon name="message" size={16} className="dcard-ico" />
              <h2 id="ivq-a-h">Ta réponse</h2>
              {answers.length > 1 ? <span className="dcount">{answers.length}</span> : null}
            </div>
            <div className="ivq-body">
              {answers.length === 0 ? (
                <p className="iv-empty-line">Aucune réponse gardée. Ajoute-la depuis l&apos;entretien, ou écris la réponse modèle ci-dessous.</p>
              ) : (
                answers.map((a) => (
                  <div key={a.id} className="iv-block">
                    <h3>
                      {a.label ?? "Réponse"}
                      {a.note ? <span className="ivq-note-inline"> · {a.note}</span> : null}
                    </h3>
                    <AnswerBody answer={a} />
                  </div>
                ))
              )}
            </div>
          </section>

          {q.toPractice.length || q.pitfalls.length ? (
            <section className="dcard" aria-labelledby="ivq-p-h">
              <div className="dcard-head">
                <Icon name="flag" size={16} className="dcard-ico" />
                <h2 id="ivq-p-h">À retravailler</h2>
              </div>
              <div className="ivq-body">
                <List title="Points" items={q.toPractice} />
                <List title="Pièges" items={q.pitfalls} />
              </div>
            </section>
          ) : null}

          {stateAvailable ? (
            <>
              <TextCard
                title="Réponse modèle"
                icon="check"
                value={review.modelAnswer}
                placeholder="Ce que tu répondrais aujourd'hui, en quelques phrases"
                save={(v) => saveQuestionTextAction(q.id, "modelAnswer", v)}
                onSaved={(modelAnswer) => setReview((r) => ({ ...r, modelAnswer }))}
              />
              <TextCard
                title="Notes"
                icon="note"
                value={review.notes}
                placeholder="Ce qui bloque, une ressource, un exemple à préparer"
                save={(v) => saveQuestionTextAction(q.id, "notes", v)}
                onSaved={(notes) => setReview((r) => ({ ...r, notes }))}
              />
            </>
          ) : null}
        </div>

        <aside className="iv-side" aria-label="Révision de la question">
          <section className="dcard">
            <div className="iv-side-body ivq-side">
              <h2 className="ivq-side-h" id="ivq-state-h">Où tu en es</h2>
              {trainingAvailable ? (
                <>
                  <p className="ivq-last trs-state" role="status">
                    <StateBadge status={review.status} />
                    <span>
                      {last
                        ? `${last.dueOn <= today ? "À revoir aujourd'hui" : `Revient le ${formatDateShort(`${last.dueOn}T12:00:00Z`)}`} · ${GRADE_LABELS[last.grade].toLowerCase()} le ${formatDateShort(`${last.on}T12:00:00Z`)} · ${last.count} passage${last.count > 1 ? "s" : ""}`
                        : "Jamais travaillée."}
                    </span>
                  </p>
                  <GradeButtons last={last} today={today} onGrade={(g) => void grade(g)} disabled={busy} label="Noter ta réponse d'aujourd'hui" />
                </>
              ) : (
                <>
              <div className="ivq-states" role="group" aria-labelledby="ivq-state-h">
                {REVIEW_STATUSES.map((s, i) => (
                  <button
                    key={s}
                    type="button"
                    aria-pressed={review.status === s}
                    className={`s-${s}${review.status === s ? " on" : ""}`}
                    onClick={() => void mark(s)}
                    disabled={!stateAvailable || busy}
                    aria-keyshortcuts={String(i + 1)}
                  >
                    {REVIEW_LABELS[s]}
                    <kbd aria-hidden="true">{i + 1}</kbd>
                  </button>
                ))}
              </div>
              <p className="ivq-last" role="status">
                {!stateAvailable
                  ? "Le suivi n'est pas encore disponible."
                  : review.reviewedAt
                    ? `Dernière révision le ${formatDateShort(review.reviewedAt)} · ${review.reviewCount} révision${review.reviewCount > 1 ? "s" : ""}`
                    : "Jamais révisée."}
              </p>
                </>
              )}

              <h2 className="ivq-side-h" id="ivq-space-h">Espace</h2>
              <div className="trs-space">
                <select
                  className="field-in"
                  aria-labelledby="ivq-space-h"
                  value={space.value}
                  disabled={!trainingAvailable}
                  onChange={(e) => void move(e.target.value as Space)}
                >
                  {SPACES.map((s) => (
                    <option key={s} value={s}>{SPACE_LABELS[s]}</option>
                  ))}
                </select>
                <p className="ivq-last">
                  {space.by === "person" ? (
                    <>
                      Rangée par toi.{" "}
                      <button type="button" className="ivq-linkbtn" onClick={() => void move(null)}>
                        Revenir à l&apos;espace proposé
                      </button>
                    </>
                  ) : (
                    "Proposé par Kairo d'après la question ; change-le si besoin."
                  )}
                </p>
              </div>

              <h2 className="ivq-side-h">Compétences</h2>
              <TagEditor
                key={q.id}
                exerciseId={q.id}
                initialTags={q.tags}
                initialRemoved={q.removed}
                suggestions={suggestions}
                disabled={!stateAvailable}
              />

              <div className="ivq-side-acts">
                {code ? (
                  <Link className="btn btn-ghost" href={`/entretiens/${q.interview.id}/entrainement/${q.id}`}>
                    <Icon name="code" size={14} /> Écrire le code
                  </Link>
                ) : null}
                {firstTag ? (
                  <Link className="btn btn-ghost" href={`/entrainement/serie?espace=${space.value}&competence=${encodeURIComponent(firstTag.key)}`}>
                    <Icon name="play" size={14} /> S&apos;entraîner · {firstTag.label}
                  </Link>
                ) : null}
              </div>
            </div>
          </section>

          <nav className="ivq-pager" aria-label="Questions voisines">
            {prev ? (
              <Link href={`/entrainement/questions/${prev.id}${query}`} rel="prev">
                <kbd aria-hidden="true">k</kbd> <span>{prev.title}</span>
              </Link>
            ) : <span />}
            {next ? (
              <Link href={`/entrainement/questions/${next.id}${query}`} rel="next">
                <span>{next.title}</span> <kbd aria-hidden="true">j</kbd>
              </Link>
            ) : null}
          </nav>
        </aside>
      </div>
    </>
  );
}
