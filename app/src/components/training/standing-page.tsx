/**
 * Entraînement › Où j'en suis : ce qui revient aujourd'hui, l'état par espace et par compétence,
 * les questions fragiles, les dernières notes (de l'app ou de Claude). Le même état que l'outil
 * MCP `ou_j_en_suis` : un seul moteur (`lib/training/plan.ts`). Rien d'interactif ici : des liens.
 */
import Link from "next/link";
import type { ReactNode } from "react";
import { formatDateShort } from "@/lib/format";
import { MCP_PAGE_URL_FR } from "@/lib/mcp/page";
import type { Question } from "@/lib/questions/model";
import { tagLabel } from "@/lib/questions/tags";
import { itemState, GRADE_LABELS, SPACE_LABELS, SPACES, type Counts, type Standing, type TrainingItem } from "@/lib/training/plan";
import type { RealQuestion } from "@/lib/training/real-questions";
import type { PassageView } from "@/lib/training/rows";
import { Icon } from "@/components/ui/icons";
import { TRAINING } from "@/components/questions/space-nav";

const day = (d: string) => formatDateShort(`${d}T12:00:00Z`);
const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;
/** « … le 17 nov. » + « . » : pas de double point après une abréviation. */
const stop = (text: string) => (text.endsWith(".") ? text : `${text}.`);

/** « 2 à revoir aujourd'hui · 5 jamais travaillées · 1 fragile · prochain retour le 18 nov. » */
export function StandingLine({ counts }: { counts: Counts }) {
  const parts = [
    counts.due ? <b key="d">{counts.due} à revoir aujourd&apos;hui</b> : null,
    counts.new ? `${counts.new} jamais travaillée${counts.new > 1 ? "s" : ""}` : null,
    counts.weak ? `${plural(counts.weak, "fragile", "fragiles")}` : null,
    counts.mastered ? `${counts.mastered} maîtrisée${counts.mastered > 1 ? "s" : ""}` : null,
    counts.nextDueOn && !counts.due ? `prochain retour le ${day(counts.nextDueOn)}` : null,
  ].filter(Boolean);
  if (!parts.length) return null;
  return (
    <p className="trs-line">
      {parts.map((p, i) => (
        <span key={i}>
          {i ? <span className="sep" aria-hidden="true"> · </span> : null}
          {p}
        </span>
      ))}
    </p>
  );
}

function Num({ n, tone }: { n: number; tone?: "due" | "weak" | "ok" }) {
  return <td className={`num${n && tone ? ` t-${tone}` : ""}`}>{n || <span className="z">0</span>}</td>;
}

function CountsRow({ head, href, c }: { head: ReactNode; href: string; c: Counts }) {
  return (
    <tr>
      <th scope="row">
        <Link href={href}>{head}</Link>
      </th>
      <td className="num">{c.questions}</td>
      <Num n={c.due} tone="due" />
      <Num n={c.new} />
      <Num n={c.learning} />
      <Num n={c.mastered} tone="ok" />
      <Num n={c.weak} tone="weak" />
      <td className="num trt-next">{c.nextDueOn ? day(c.nextDueOn) : "—"}</td>
    </tr>
  );
}

function CountsHead({ first }: { first: string }) {
  return (
    <thead>
      <tr>
        <th scope="col">{first}</th>
        <th scope="col" className="num">Questions</th>
        <th scope="col" className="num">À revoir</th>
        <th scope="col" className="num">Jamais travaillées</th>
        <th scope="col" className="num">En cours</th>
        <th scope="col" className="num">Maîtrisées</th>
        <th scope="col" className="num">Fragiles</th>
        <th scope="col" className="num trt-next">Prochain retour</th>
      </tr>
    </thead>
  );
}

export interface ItemView {
  title: string;
  /** « Globex · technique » ou « Vue en vrai · Optiver ». */
  from: string;
  href: string | null;
}

export function StandingPage({
  st,
  items,
  views,
  passages,
  today,
  unseenReal,
  sessionCount,
}: {
  st: Standing;
  items: readonly TrainingItem[];
  views: Map<string, ItemView>;
  passages: readonly PassageView[];
  today: string;
  /** Les questions vues en vrai jamais travaillées. */
  unseenReal: number;
  sessionCount: number;
}) {
  const t = st.total;
  const passed = items.filter((i) => i.last);
  const due = passed.filter((i) => itemState(i, today).due).sort((a, b) => a.last!.dueOn.localeCompare(b.last!.dueOn)).slice(0, 10);
  const weak = passed.filter((i) => itemState(i, today).level === "weak").sort((a, b) => b.last!.on.localeCompare(a.last!.on)).slice(0, 10);
  const history = [...passages]
    .sort((a, b) => b.reviewedOn.localeCompare(a.reviewedOn) || b.reviewedAt.localeCompare(a.reviewedAt))
    .slice(0, 12);
  const keyOf = (p: PassageView) => p.exerciseId ?? p.realKey ?? "";

  return (
    <>
      <header className="iv-head ivq-head">
        <div>
          <h1>Où j&apos;en suis</h1>
          <p className="page-sum">
            Chaque réponse notée de 1 à 4 fixe le jour où la question revient : tôt si tu as raté, plus tard si c&apos;était facile. Ici, ce
            qui revient aujourd&apos;hui et ce qui reste fragile.
          </p>
        </div>
        {sessionCount ? (
          <Link className="btn btn-primary" href={`${TRAINING}/serie`}>
            <Icon name="play" size={14} /> {t.due ? `Revoir ${plural(Math.min(t.due, sessionCount), "question", "questions")}` : "Lancer une séance"}
          </Link>
        ) : null}
      </header>

      <p className="trs-today" role="status">
        {t.due ? (
          <>
            Aujourd&apos;hui, <b>{plural(t.due, "question revient", "questions reviennent")}</b>.
          </>
        ) : passed.length ? (
          <>{stop(`Rien ne revient aujourd'hui${t.nextDueOn ? `, prochain retour le ${day(t.nextDueOn)}` : ""}`)}</>
        ) : (
          <>Tu n&apos;as encore noté aucune réponse.</>
        )}{" "}
        {t.new ? `${plural(t.new, "de tes questions n'a", "de tes questions n'ont")} jamais été travaillée${t.new > 1 ? "s" : ""}` : "Toutes tes questions ont été travaillées"}
        {unseenReal ? `, ${plural(unseenReal, "question vue en vrai attend", "questions vues en vrai attendent")}` : ""}.
      </p>

      {!passed.length ? (
        <section className="dcard trs-first">
          <h2>Comment ça marche</h2>
          <p className="iv-prose">
            Lance une séance : Kairo te pose d&apos;abord tes propres questions (celles de tes entretiens), puis celles vues en vrai chez les
            firmes que tu vises. Réponds à voix haute, révèle ce que tu avais gardé, note-toi de 1 (raté) à 4 (facile). Depuis Claude ou
            ChatGPT, dis simplement « entraîne-moi pour mon entretien chez Optiver » : il pose la question, juge ta réponse et note pour toi.
          </p>
          <div className="dcard-foot">
            <a className="btn btn-ghost btn-sm" href={`${MCP_PAGE_URL_FR}#space-entretiens`} target="_blank" rel="noopener">
              <Icon name="help" size={14} /> S&apos;entraîner avec Claude ou ChatGPT
            </a>
          </div>
        </section>
      ) : null}

      <section className="panel trt" aria-labelledby="trt-spaces">
        <h2 className="trt-h" id="trt-spaces">Par espace</h2>
        <div className="trt-scroll">
          <table className="trt-table">
            <CountsHead first="Espace" />
            <tbody>
              {SPACES.map((s) => (
                <CountsRow key={s} head={SPACE_LABELS[s]} href={`${TRAINING}/${s}`} c={st.bySpace[s]} />
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {st.bySkill.length ? (
        <section className="panel trt" aria-labelledby="trt-skills">
          <h2 className="trt-h" id="trt-skills">Par compétence</h2>
          <div className="trt-scroll">
            <table className="trt-table">
              <CountsHead first="Compétence" />
              <tbody>
                {st.bySkill.slice(0, 15).map((c) => (
                  <CountsRow key={c.skill} head={tagLabel(c.skill)} href={`${TRAINING}/questions?competence=${encodeURIComponent(c.skill)}`} c={c} />
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {due.length || weak.length ? (
        <div className="trs-cols">
          {due.length ? <ItemList title="À revoir aujourd'hui" items={due} views={views} note={(i) => `prévue le ${day(i.last!.dueOn)}`} /> : null}
          {weak.length ? <ItemList title="Fragiles" items={weak} views={views} note={(i) => `${GRADE_LABELS[i.last!.grade]} le ${day(i.last!.on)}`} /> : null}
        </div>
      ) : null}

      {history.length ? (
        <section className="panel feed trs-hist" aria-labelledby="trs-hist-h">
          <div className="group-head">
            <span id="trs-hist-h">Dernières notes</span>
          </div>
          {history.map((p) => {
            const v = views.get(keyOf(p));
            return (
              <div key={p.id} className="feed-row trs-hrow">
                <span className={`trg-chip g-${p.grade}`}>{GRADE_LABELS[p.grade]}</span>
                <span className="f-body">
                  <span className="f-title">{v?.href ? <Link href={v.href}>{v.title}</Link> : (v?.title ?? "Question retirée")}</span>
                  {p.feedback ? <span className="trs-fb">{p.feedback}</span> : null}
                </span>
                <span className="iv-date">
                  {day(p.reviewedOn)}
                  {p.origin === "mcp" ? " · Claude" : ""}
                </span>
              </div>
            );
          })}
        </section>
      ) : null}
    </>
  );
}

function ItemList({
  title,
  items,
  views,
  note,
}: {
  title: string;
  items: readonly TrainingItem[];
  views: Map<string, ItemView>;
  note: (i: TrainingItem) => string;
}) {
  return (
    <section className="panel feed trs-list" aria-label={title}>
      <div className="group-head">
        <span>{title}</span>
        <span className="n">{items.length}</span>
      </div>
      {items.map((i) => {
          const v = views.get(i.key);
          const body = (
            <>
              <span className="f-body">
                <span className="f-title">{v?.title ?? i.key}</span>
                <span className="f-meta">
                  {v?.from ?? SPACE_LABELS[i.space]} · {note(i)}
                </span>
              </span>
            </>
          );
          return v?.href ? (
            <Link key={i.key} href={v.href} className="feed-row trs-irow">
              {body}
            </Link>
          ) : (
            <div key={i.key} className="feed-row trs-irow">
              {body}
            </div>
          );
        })}
    </section>
  );
}

/** Le titre et le lien de chaque question d'entraînement (les miennes, celles vues en vrai). */
export function itemViews(questions: readonly Question[], real: readonly RealQuestion[]): Map<string, ItemView> {
  const out = new Map<string, ItemView>();
  for (const q of questions) {
    out.set(q.id, { title: q.title, from: `${q.interview.company} · ${SPACE_LABELS[q.space]}`, href: `${TRAINING}/questions/${q.id}` });
  }
  for (const r of real) {
    const firms = [...new Set(r.seenAt.map((s) => s.company))];
    out.set(r.key, { title: r.title, from: `Vue en vrai · ${firms.slice(0, 2).join(", ")}`, href: `${TRAINING}/${r.space}` });
  }
  return out;
}
