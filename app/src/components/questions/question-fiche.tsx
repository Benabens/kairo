"use client";

/**
 * Entretiens › Questions — la fiche d'une question : l'énoncé et d'où il vient, ma réponse,
 * la réponse modèle, ce qu'il reste à retravailler, mes notes ; à droite, où j'en suis
 * (à revoir · en cours · maîtrisée) et les compétences. Clavier : j / k la suivante et la
 * précédente (dans la liste d'où l'on vient), 1 · 2 · 3 l'état, Échap revient à la liste.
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
import { Icon } from "@/components/ui/icons";
import { TextCard } from "@/components/interviews/interview-detail";
import { AnswerBody } from "./answer-body";
import { KindBadge } from "./badges";
import { TagEditor } from "./tag-editor";

function typingIn(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return Boolean(el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName)));
}

function List({ title, items }: { title: string; items: string[] }) {
  if (!items.length) return null;
  return (
    <div className="iv-block">
      <h3>{title}</h3>
      <ul>{items.map((t, i) => <li key={i}>{t}</li>)}</ul>
    </div>
  );
}

export function QuestionFiche({
  question,
  answers,
  prev,
  next,
  listHref,
  query,
  stateAvailable,
  suggestions,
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
}) {
  const router = useRouter();
  const q = question;
  const [review, setReview] = useState<Review>(q.review);
  const [busy, setBusy] = useState(false);
  const code = isCodeQuestion(q);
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
      if (e.key === "Escape") router.push(listHref);
      else if (e.key === "j" && next) router.push(`/entretiens/questions/${next.id}${query}`);
      else if (e.key === "k" && prev) router.push(`/entretiens/questions/${prev.id}${query}`);
      else if (["1", "2", "3"].includes(e.key)) void mark(REVIEW_STATUSES[Number(e.key) - 1]);
      else return;
      e.preventDefault();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  return (
    <>
      <nav className="iv-crumbs" aria-label="Fil d'Ariane">
        <Link href={listHref}>Questions</Link>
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
        </p>
      </header>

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
              <div className="ivq-states" role="radiogroup" aria-labelledby="ivq-state-h">
                {REVIEW_STATUSES.map((s, i) => (
                  <button
                    key={s}
                    type="button"
                    role="radio"
                    aria-checked={review.status === s}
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
                  <Link className="btn btn-ghost" href={`/entretiens/questions/entrainement?competence=${encodeURIComponent(firstTag.key)}`}>
                    <Icon name="play" size={14} /> S&apos;entraîner · {firstTag.label}
                  </Link>
                ) : null}
              </div>
            </div>
          </section>

          <nav className="ivq-pager" aria-label="Questions voisines">
            {prev ? (
              <Link href={`/entretiens/questions/${prev.id}${query}`} rel="prev">
                <kbd aria-hidden="true">k</kbd> <span>{prev.title}</span>
              </Link>
            ) : <span />}
            {next ? (
              <Link href={`/entretiens/questions/${next.id}${query}`} rel="next">
                <span>{next.title}</span> <kbd aria-hidden="true">j</kbd>
              </Link>
            ) : null}
          </nav>
        </aside>
      </div>
    </>
  );
}
