"use client";

/**
 * Entraînement › Séance : une question à la fois, dans l'ordre du moteur (à revoir, puis tes
 * questions jamais travaillées, puis celles vues en vrai, firmes visées d'abord). Tu réponds à
 * voix haute, tu révèles ce que tu as gardé (ou d'où vient la question), tu notes de 1 à 4 : la
 * question revient le jour que calcule le moteur. Une note s'annule tout de suite.
 * Une fois la réponse révélée, « Mon cours » (c) ouvre à côté le cours du sujet (224).
 * Clavier : Espace révèle, 1 · 2 · 3 · 4 notent, c ouvre Mon cours, → passe, Échap quitte.
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { formatDateShort } from "@/lib/format";
import { isCodeQuestion } from "@/lib/questions/bank";
import { markQuestionAction } from "@/lib/questions/actions";
import type { QuestionAnswer, ReviewStatus } from "@/lib/questions/model";
import { gradeAction, undoGradeAction } from "@/lib/training/actions";
import type { Grade } from "@/lib/training/fsrs";
import { GRADE_LABELS, GRADES, type LastPassage, type PickReason } from "@/lib/training/plan";
import type { SessionCard } from "@/lib/training/session";
import { Icon } from "@/components/ui/icons";
import { MetaItems } from "@/components/interviews/meta-line";
import { GradeButtons, intervalLabel } from "@/components/training/grade-buttons";
import { RealSightings } from "@/components/training/real-list";
import { AnswerBody } from "./answer-body";
import { KindBadge, StateBadge } from "./badges";
import { TagChips } from "./tag-chips";
import { onControl, typingIn } from "@/lib/questions/keys";
import { tagLabel } from "@/lib/questions/tags";
import type { Course } from "@/lib/courses/model";
import { CourseSheet } from "@/components/courses/course-sheet";

const REASON: Record<PickReason, string> = {
  due: "À revoir aujourd'hui",
  "new-mine": "Jamais travaillée",
  "new-real": "Vue en vrai",
};

/** Sans la 221 (ou en démonstration) : la note marque l'état d'avant, comme les anciennes séries. */
const STATUS_OF_GRADE: Record<Grade, ReviewStatus> = { 1: "to_review", 2: "to_review", 3: "learning", 4: "mastered" };

interface Done {
  at: number;
  grade: Grade;
  passageId: string | null;
  dueOn: string | null;
}

export function PracticeDeck({
  cards,
  answers,
  lastOf,
  today,
  title,
  listHref,
  againHref,
  trainingAvailable,
  stateAvailable,
  courses,
  coursesAvailable,
}: {
  cards: SessionCard[];
  answers: Record<string, QuestionAnswer[]>;
  /** Le dernier passage de chaque carte (pour « revient dans… » sous chaque note). */
  lastOf: Record<string, LastPassage | null>;
  today: string;
  /** Ce que la séance travaille (« Entretien fit », « SQL », « Infosys »), ou null. */
  title: string | null;
  listHref: string;
  /** Une nouvelle séance, avec le même filtre. */
  againHref: string;
  trainingAvailable: boolean;
  stateAvailable: boolean;
  courses: Course[];
  coursesAvailable: boolean;
}) {
  const router = useRouter();
  const [at, setAt] = useState(0);
  const [shown, setShown] = useState(false);
  const [done, setDone] = useState<Done[]>([]);
  const [busy, setBusy] = useState(false);
  // Le cours ne s'ouvre qu'après la réponse (il la donnerait), et se ferme à la carte suivante.
  const [courseOpen, setCourseOpen] = useState(false);
  const finished = at >= cards.length;
  const card = finished ? null : cards[at];

  function advance() {
    setShown(false);
    setCourseOpen(false);
    setAt((n) => n + 1);
  }

  async function undo(entry: Done) {
    if (entry.passageId) {
      const res = await undoGradeAction(entry.passageId);
      if (!res.ok) return toast.error(res.error);
    }
    setDone((d) => d.filter((x) => x !== entry));
    setShown(true);
    setAt(entry.at);
  }

  async function grade(g: Grade) {
    if (!card || busy) return;
    setBusy(true);
    let entry: Done = { at, grade: g, passageId: null, dueOn: null };
    if (trainingAvailable) {
      const res = await gradeAction(card.key, g);
      if (!res.ok) {
        setBusy(false);
        return toast.error(res.error);
      }
      entry = { ...entry, passageId: res.value.id, dueOn: res.value.dueOn };
      toast(`${GRADE_LABELS[g]} · revient ${intervalLabel(res.value.intervalDays)}`, {
        action: { label: "Annuler", onClick: () => void undo(entry) },
      });
    } else if (stateAvailable && card.kind === "mine") {
      const res = await markQuestionAction(card.key, STATUS_OF_GRADE[g]);
      if (!res.ok) {
        setBusy(false);
        return toast.error(res.error);
      }
    }
    setBusy(false);
    setDone((d) => [...d, entry]);
    advance();
  }

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.metaKey || e.ctrlKey || e.altKey || typingIn(e.target)) return;
      if (e.key === "Escape") router.push(listHref);
      else if (finished) return;
      // Sur un lien ou un bouton, Entrée et Espace l'actionnent (« Quitter », « Passer »…), pas le raccourci.
      else if ((e.key === " " || e.key === "Enter") && !shown && !onControl(e.target)) setShown(true);
      else if (shown && ["1", "2", "3", "4"].includes(e.key)) void grade(Number(e.key) as Grade);
      else if (shown && e.key === "c") setCourseOpen((o) => !o);
      else if (e.key === "ArrowRight") advance();
      else return;
      e.preventDefault();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  if (cards.length === 0) {
    return (
      <div className="scroll">
        <div className="page iv-page ivq-practice">
          <section className="dcard ivq-card ivq-done" role="status">
            <h1 className="ivq-card-title">Rien à travailler{title ? ` · ${title}` : ""}</h1>
            <p className="iv-prose">Aucune question ne revient aujourd&apos;hui dans ce filtre, et toutes ont déjà été travaillées. Change d&apos;espace ou retire un filtre.</p>
            <div className="ivq-reveal">
              <Link className="btn btn-ghost" href={listHref}>Retour</Link>
            </div>
          </section>
        </div>
      </div>
    );
  }

  const nextBack = done.map((d) => d.dueOn).filter((d): d is string => Boolean(d)).sort()[0];
  const mine = card?.kind === "mine" ? card.question : null;
  const real = card?.kind === "real" ? card.real : null;
  const kept = mine ? (answers[mine.id] ?? []) : [];

  return (
    <div className="scroll">
      <div className="page iv-page ivq-practice">
        <nav className="iv-crumbs" aria-label="Fil d'Ariane">
          <Link href={listHref}>{title ?? "Entraînement"}</Link>
          <span className="slash" aria-hidden="true">/</span>
          <span>Séance</span>
        </nav>
        <header className="ivq-deck-head">
          <h1>Séance{title ? <span> · {title}</span> : null}</h1>
          <div className="ivq-progress">
            <span className="mono" aria-hidden="true">{Math.min(at + 1, cards.length)} / {cards.length}</span>
            <span
              className="bar"
              role="progressbar"
              aria-label="Questions passées dans la séance"
              aria-valuemin={0}
              aria-valuemax={cards.length}
              aria-valuenow={Math.min(at, cards.length)}
            >
              <span style={{ width: `${(Math.min(at, cards.length) / cards.length) * 100}%` }} />
            </span>
          </div>
          <Link className="btn btn-ghost btn-sm" href={listHref}>Quitter <kbd aria-hidden="true">Échap</kbd></Link>
        </header>

        {card ? (
          <CourseSheet
            key={card.key}
            questionId={mine?.id ?? null}
            holder={mine ?? { tags: (real?.skills ?? []).map((k) => ({ key: k, label: tagLabel(k) })) }}
            courses={courses}
            available={coursesAvailable}
            open={shown && courseOpen}
            onClose={() => setCourseOpen(false)}
          />
        ) : null}
        {card ? (
          <section className="dcard ivq-card" aria-live="polite">
            <div className="ivq-card-meta">
              {mine ? (
                <MetaItems
                  items={[
                    <b key="c">{mine.interview.company}</b>,
                    <KindBadge key="k" kind={mine.interview.kind} />,
                    formatDateShort(`${mine.interview.heldOn}T12:00:00Z`),
                    `question ${mine.rank} sur ${mine.of}`,
                  ]}
                />
              ) : real ? (
                <MetaItems
                  items={[
                    <b key="c">{real.seenAt.map((s) => s.company).filter((c, i, all) => all.indexOf(c) === i).slice(0, 3).join(", ")}</b>,
                    ...(real.difficulty ? [{ easy: "facile", medium: "moyenne", hard: "difficile" }[real.difficulty]] : []),
                  ]}
                />
              ) : null}
              <span className={`trs r-${card.reason}`}>{REASON[card.reason]}</span>
              {mine && stateAvailable && !trainingAvailable ? <StateBadge status={mine.review.status} /> : null}
            </div>
            <h2 className="ivq-card-title">{mine?.title ?? real?.title}</h2>
            {mine?.tags.length ? <TagChips tags={mine.tags} /> : null}
            {mine?.oralPrompt ? <p className="iv-prose ivq-card-text">{mine.oralPrompt}</p> : null}
            {mine?.statement ? <p className="iv-prose ivq-card-text">{mine.statement}</p> : null}
            {real ? <p className="iv-prose ivq-card-text">{real.summary}</p> : null}
            {mine?.signature ? <code className="iv-sig">{mine.signature}</code> : null}
            {mine?.starterCode ? <pre className="iv-code" tabIndex={0} aria-label="Code fourni par l'énoncé">{mine.starterCode}</pre> : null}
            {mine && isCodeQuestion(mine) ? (
              <a className="btn btn-ghost btn-sm ivq-code-link" href={`/entretiens/${mine.interview.id}/entrainement/${mine.id}`} target="_blank" rel="noopener">
                <Icon name="code" size={14} /> Écrire le code dans S&apos;entraîner (nouvel onglet)
              </a>
            ) : null}
            {real?.platform ? (
              <a className="btn btn-ghost btn-sm ivq-code-link" href={real.platform.url} target="_blank" rel="noopener noreferrer">
                <Icon name="external" size={14} /> L&apos;énoncé et l&apos;éditeur sur {real.platform.label}
              </a>
            ) : null}

            {!shown ? (
              <div className="ivq-reveal">
                <button type="button" className="btn btn-primary" onClick={() => setShown(true)} autoFocus>
                  {real ? "J'ai répondu" : "Révéler la réponse"} <kbd aria-hidden="true">Espace</kbd>
                </button>
                <button type="button" className="btn btn-subtle" onClick={advance}>
                  Passer <kbd aria-hidden="true">→</kbd>
                </button>
              </div>
            ) : (
              <div className="ivq-answer">
                {kept.map((a) => (
                  <div key={a.id} className="iv-block">
                    <h3>{a.label ?? "Ta réponse"}</h3>
                    <AnswerBody answer={a} />
                  </div>
                ))}
                {mine?.review.modelAnswer ? (
                  <div className="iv-block">
                    <h3>Réponse modèle</h3>
                    <p>{mine.review.modelAnswer}</p>
                  </div>
                ) : null}
                {mine?.toPractice.length ? (
                  <div className="iv-block">
                    <h3>À retravailler</h3>
                    <ul>{mine.toPractice.map((t, i) => <li key={i}>{t}</li>)}</ul>
                  </div>
                ) : null}
                {mine && !kept.length && !mine.review.modelAnswer && !mine.toPractice.length ? (
                  <p className="iv-empty-line">
                    Rien de gardé pour cette question : écris ta réponse modèle dans{" "}
                    <Link href={`/entrainement/questions/${mine.id}`}>sa fiche</Link>.
                  </p>
                ) : null}
                {real ? (
                  <div className="iv-block">
                    <h3>Où elle a été posée</h3>
                    <RealSightings question={real} />
                  </div>
                ) : null}
                <button
                  type="button"
                  className="btn btn-ghost btn-sm crs-toggle"
                  aria-pressed={courseOpen}
                  aria-keyshortcuts="c"
                  onClick={() => setCourseOpen((o) => !o)}
                >
                  <Icon name="note" size={14} /> Mon cours <kbd aria-hidden="true">c</kbd>
                </button>
                <GradeButtons last={lastOf[card.key] ?? null} today={today} onGrade={(g) => void grade(g)} disabled={busy} />
                {!trainingAvailable ? (
                  <p className="ivq-note-inline">Le calendrier de révision n&apos;est pas encore disponible : la note marque l&apos;état de la question.</p>
                ) : null}
              </div>
            )}
          </section>
        ) : (
          <section className="dcard ivq-card ivq-done" role="status">
            <h2 className="ivq-card-title">Séance terminée</h2>
            <p className="iv-prose">
              {done.length === 0
                ? "Aucune question notée."
                : GRADES.map((g) => [g, done.filter((d) => d.grade === g).length] as const)
                    .filter(([, n]) => n > 0)
                    .map(([g, n]) => `${n} ${GRADE_LABELS[g].toLowerCase()}`)
                    .join(" · ")}
              {nextBack ? ` · prochain retour le ${formatDateShort(`${nextBack}T12:00:00Z`)}` : ""}
            </p>
            <div className="ivq-reveal">
              <button
                type="button"
                className="btn btn-primary"
                // Une adresse neuve : la séance se retire d'après les notes qui viennent d'être posées.
                onClick={() => router.push(`${againHref}${againHref.includes("?") ? "&" : "?"}serie=${Date.now()}`)}
              >
                <Icon name="refresh" size={14} /> Une autre séance
              </button>
              <Link className="btn btn-ghost" href="/entrainement">Où j&apos;en suis</Link>
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
