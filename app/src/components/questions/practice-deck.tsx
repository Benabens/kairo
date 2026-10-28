"use client";

/**
 * Entretiens › Questions › S'entraîner : une série tirée de la banque (à revoir d'abord), une
 * question à la fois. Tu réponds dans ta tête (ou à voix haute), tu révèles ta réponse et la
 * réponse modèle, tu marques où tu en es ; la suivante arrive. Une question de code s'écrit
 * dans « S'entraîner » (Python, dans le navigateur), ouvert dans un autre onglet.
 * Clavier : Espace révèle, 1 · 2 · 3 marquent, → passe, Échap quitte.
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { formatDateShort } from "@/lib/format";
import { isCodeQuestion } from "@/lib/questions/bank";
import { markQuestionAction } from "@/lib/questions/actions";
import { REVIEW_LABELS, REVIEW_STATUSES, type Question, type QuestionAnswer, type ReviewStatus } from "@/lib/questions/model";
import { Icon } from "@/components/ui/icons";
import { MetaItems } from "@/components/interviews/meta-line";
import { AnswerBody } from "./answer-body";
import { KindBadge, StateBadge } from "./badges";
import { TagChips } from "./tag-chips";
import { onControl, typingIn } from "@/lib/questions/keys";

export function PracticeDeck({
  series,
  answers,
  title,
  listHref,
  againHref,
  stateAvailable,
}: {
  series: Question[];
  answers: Record<string, QuestionAnswer[]>;
  /** Ce que la série travaille (« SQL », « Infosys »), ou null pour toutes les questions. */
  title: string | null;
  listHref: string;
  /** Une nouvelle série, avec le même filtre. */
  againHref: string;
  stateAvailable: boolean;
}) {
  const router = useRouter();
  const [at, setAt] = useState(0);
  const [shown, setShown] = useState(false);
  const [marks, setMarks] = useState<Record<string, ReviewStatus>>({});
  const [busy, setBusy] = useState(false);
  const done = at >= series.length;
  const q = done ? null : series[at];

  function advance() {
    setShown(false);
    setAt((n) => n + 1);
  }

  async function mark(status: ReviewStatus) {
    if (!q || busy) return;
    if (!stateAvailable) return advance();
    setBusy(true);
    const res = await markQuestionAction(q.id, status);
    setBusy(false);
    if (!res.ok) return toast.error(res.error);
    setMarks((m) => ({ ...m, [q.id]: status }));
    advance();
  }

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.metaKey || e.ctrlKey || e.altKey || typingIn(e.target)) return;
      if (e.key === "Escape") router.push(listHref);
      else if (done) return;
      // Sur un lien ou un bouton, Entrée et Espace l'actionnent (« Quitter », « Passer »…), pas le raccourci.
      else if ((e.key === " " || e.key === "Enter") && !shown && !onControl(e.target)) setShown(true);
      else if (shown && ["1", "2", "3"].includes(e.key)) void mark(REVIEW_STATUSES[Number(e.key) - 1]);
      else if (e.key === "ArrowRight") advance();
      else return;
      e.preventDefault();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const counts = REVIEW_STATUSES.map((s) => [s, Object.values(marks).filter((m) => m === s).length] as const);

  if (series.length === 0) {
    return (
      <div className="scroll">
        <div className="page iv-page ivq-practice">
          <section className="dcard ivq-card ivq-done" role="status">
            <h1 className="ivq-card-title">Aucune question à travailler{title ? ` · ${title}` : ""}</h1>
            <p className="iv-prose">Change de compétence ou retire un filtre.</p>
            <div className="ivq-reveal">
              <Link className="btn btn-ghost" href={listHref}>Retour aux questions</Link>
            </div>
          </section>
        </div>
      </div>
    );
  }

  return (
    <div className="scroll">
      <div className="page iv-page ivq-practice">
        <nav className="iv-crumbs" aria-label="Fil d'Ariane">
          <Link href={listHref}>Questions</Link>
          <span className="slash" aria-hidden="true">/</span>
          <span>S&apos;entraîner{title ? ` · ${title}` : ""}</span>
        </nav>
        <header className="ivq-deck-head">
          <h1>S&apos;entraîner{title ? <span> · {title}</span> : null}</h1>
          <div className="ivq-progress">
            <span className="mono" aria-hidden="true">{Math.min(at + 1, series.length)} / {series.length}</span>
            <span
              className="bar"
              role="progressbar"
              aria-label="Questions revues dans la série"
              aria-valuemin={0}
              aria-valuemax={series.length}
              aria-valuenow={Math.min(at, series.length)}
            >
              <span style={{ width: `${(Math.min(at, series.length) / series.length) * 100}%` }} />
            </span>
          </div>
          <Link className="btn btn-ghost btn-sm" href={listHref}>Quitter <kbd aria-hidden="true">Échap</kbd></Link>
        </header>

        {q ? (
          <section className="dcard ivq-card" aria-live="polite">
            <div className="ivq-card-meta">
              <MetaItems
                items={[
                  <b key="c">{q.interview.company}</b>,
                  <KindBadge key="k" kind={q.interview.kind} />,
                  formatDateShort(`${q.interview.heldOn}T12:00:00Z`),
                  `question ${q.rank} sur ${q.of}`,
                ]}
              />
              {stateAvailable ? <StateBadge status={q.review.status} /> : null}
            </div>
            <h2 className="ivq-card-title">{q.title}</h2>
            {q.tags.length ? <TagChips tags={q.tags} /> : null}
            {q.statement ? <p className="iv-prose ivq-card-text">{q.statement}</p> : null}
            {q.signature ? <code className="iv-sig">{q.signature}</code> : null}
            {q.starterCode ? <pre className="iv-code" tabIndex={0} aria-label="Code fourni par l'énoncé">{q.starterCode}</pre> : null}
            {isCodeQuestion(q) ? (
              <a className="btn btn-ghost btn-sm ivq-code-link" href={`/entretiens/${q.interview.id}/entrainement/${q.id}`} target="_blank" rel="noopener">
                <Icon name="code" size={14} /> Écrire le code dans S&apos;entraîner (nouvel onglet)
              </a>
            ) : null}

            {!shown ? (
              <div className="ivq-reveal">
                <button type="button" className="btn btn-primary" onClick={() => setShown(true)} autoFocus>
                  Révéler la réponse <kbd aria-hidden="true">Espace</kbd>
                </button>
                <button type="button" className="btn btn-subtle" onClick={advance}>
                  Passer <kbd aria-hidden="true">→</kbd>
                </button>
              </div>
            ) : (
              <div className="ivq-answer">
                {(answers[q.id] ?? []).map((a) => (
                  <div key={a.id} className="iv-block">
                    <h3>{a.label ?? "Ta réponse"}</h3>
                    <AnswerBody answer={a} />
                  </div>
                ))}
                {q.review.modelAnswer ? (
                  <div className="iv-block">
                    <h3>Réponse modèle</h3>
                    <p>{q.review.modelAnswer}</p>
                  </div>
                ) : null}
                {q.toPractice.length ? (
                  <div className="iv-block">
                    <h3>À retravailler</h3>
                    <ul>{q.toPractice.map((t, i) => <li key={i}>{t}</li>)}</ul>
                  </div>
                ) : null}
                {!(answers[q.id] ?? []).length && !q.review.modelAnswer && !q.toPractice.length ? (
                  <p className="iv-empty-line">
                    Rien de gardé pour cette question : écris ta réponse modèle dans{" "}
                    <Link href={`/entrainement/questions/${q.id}`}>sa fiche</Link>.
                  </p>
                ) : null}
                <div className="ivq-marks" role="group" aria-label="Où tu en es sur cette question">
                  {REVIEW_STATUSES.map((s, i) => (
                    <button key={s} type="button" className={`btn btn-ghost s-${s}`} onClick={() => void mark(s)} disabled={busy}>
                      {REVIEW_LABELS[s]} <kbd aria-hidden="true">{i + 1}</kbd>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </section>
        ) : (
          <section className="dcard ivq-card ivq-done" role="status">
            <h2 className="ivq-card-title">Série terminée</h2>
            <p className="iv-prose">
              {Object.keys(marks).length === 0
                ? "Aucune question marquée."
                : counts
                    .filter(([, n]) => n > 0)
                    .map(([s, n]) => `${n} ${REVIEW_LABELS[s].toLowerCase()}${n > 1 && s === "mastered" ? "s" : ""}`)
                    .join(" · ")}
            </p>
            <div className="ivq-reveal">
              <button
                type="button"
                className="btn btn-primary"
                // Une adresse neuve : la série se retire d'après les états qui viennent d'être marqués.
                onClick={() => router.push(`${againHref}${againHref.includes("?") ? "&" : "?"}serie=${Date.now()}`)}
              >
                <Icon name="refresh" size={14} /> Une autre série
              </button>
              <Link className="btn btn-ghost" href={listHref}>Retour aux questions</Link>
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
