/**
 * Les questions vues en vrai (catalogue sourcé de Kairo, `lib/training/real-questions.ts`) :
 * chacune dit chez qui elle a été posée, avec la page qui le dit et le jour où elle a été lue.
 * Jamais une question de test d'un compte : seulement des retours publiés.
 */
import { formatDateShort } from "@/lib/format";
import { lastPassages, type ReviewRow } from "@/lib/training/items";
import { GRADE_LABELS } from "@/lib/training/plan";
import type { RealQuestion } from "@/lib/training/real-questions";
import { Icon } from "@/components/ui/icons";

const DIFFICULTY = { easy: "facile", medium: "moyenne", hard: "difficile" } as const;
const day = (d: string) => formatDateShort(`${d}T12:00:00Z`);

export function RealSightings({ question }: { question: RealQuestion }) {
  return (
    <ul className="trr-seen">
      {question.seenAt.map((s, i) => (
        <li key={i}>
          <b>{s.company}</b>
          {s.context ? <span> · {s.context}</span> : null}
          <span className="trr-src">
            <a href={s.source.url} target="_blank" rel="noopener noreferrer">
              {s.source.label}
              <Icon name="external" size={12} />
            </a>
            <span> · lue le {day(s.source.checkedOn)}</span>
          </span>
          <q>{s.source.quote}</q>
        </li>
      ))}
    </ul>
  );
}

export function RealList({ questions, passages, today }: { questions: readonly RealQuestion[]; passages: readonly ReviewRow[]; today: string }) {
  if (!questions.length) return null;
  const last = lastPassages(passages);
  return (
    <section className="panel feed trr" aria-labelledby="trr-h">
      <div className="group-head trr-head">
        <span id="trr-h">Vues en vrai</span>
        <span className="n">{questions.length}</span>
      </div>
      <p className="trr-sum">
        Posées chez de vraies firmes, d&apos;après des retours de candidats publiés : chaque question cite sa page. Elles arrivent dans
        tes séances après tes propres questions, celles des firmes que tu vises d&apos;abord.
      </p>
      {questions.map((q) => {
        const firms = [...new Set(q.seenAt.map((s) => s.company))];
        const l = last.get(q.key);
        return (
          <article key={q.key} className="feed-row trr-row">
            <span className="f-body">
              <span className="f-title">{q.title}</span>
              <span className="f-meta">
                <b>{firms.slice(0, 3).join(", ")}</b>
                {firms.length > 3 ? <span> +{firms.length - 3}</span> : null}
                {q.difficulty ? <span> · {DIFFICULTY[q.difficulty]}</span> : null}
              </span>
              <span className="trr-sum-line">{q.summary}</span>
            </span>
            <span className="iv-right trr-right">
              {l ? (
                <span className="iv-date">
                  {GRADE_LABELS[l.grade]} · {l.dueOn <= today ? "à revoir aujourd'hui" : `revient le ${day(l.dueOn)}`}
                </span>
              ) : (
                <span className="iv-date">jamais travaillée</span>
              )}
              <span className="trr-links">
                {q.platform ? (
                  <a href={q.platform.url} target="_blank" rel="noopener noreferrer">
                    {q.platform.label}
                    <Icon name="external" size={12} />
                  </a>
                ) : null}
                <a href={q.seenAt[0].source.url} target="_blank" rel="noopener noreferrer" title={`« ${q.seenAt[0].source.quote} »`}>
                  Source
                  <Icon name="external" size={12} />
                </a>
              </span>
            </span>
          </article>
        );
      })}
    </section>
  );
}
