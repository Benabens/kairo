"use client";

/**
 * « Mon CV » à imprimer ou à enregistrer en PDF : toute la préparation, ou celle d'un
 * entretien (`?entretien=<candidature>`). À l'impression, la page passe au thème clair le temps
 * du dialogue (fond blanc, encre sombre), puis revient au thème choisi.
 */
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { loadPrepAction } from "@/lib/cv/actions";
import type { CvRow } from "@/lib/cv/db";
import { EMPTY_PREP, FAMILY_LABEL, practiceDeck, rankLines, roleFamily, type Prep } from "@/lib/cv/interview";
import { sheetView, STORY_PARTS, type Shown } from "@/lib/cv/sheet";
import { useAppState } from "@/lib/store";
import { MermaidView } from "./mermaid";
import { QUESTION_LABEL, STORY_LABEL } from "./sheet-panel";
import { useCv } from "./use-cv";
import "@/styles/cv.css";

const DATE = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", year: "numeric" });

function mark(s: Shown<unknown>): string | null {
  if (s.by === "cv") return "lu dans le CV";
  if (s.by !== "model") return null;
  return s.grounding.toConfirm ? "proposition, à confirmer" : "proposition";
}

function Mark({ s }: { s: Shown<unknown> }) {
  const m = mark(s);
  return m ? <span className="cv-print-mark"> ({m})</span> : null;
}

function LineBlock({ line, lines }: { line: CvRow; lines: CvRow[] }) {
  const view = sheetView(line, line.proposal, lines);
  const story = STORY_PARTS.map((p) => view.story[p]).filter((s) => s !== null);
  return (
    <article className={`cv-print-line${line.kind === "bullet" ? " is-bullet" : ""}`}>
      <h3>{line.text.split("\n").join(" · ")}</h3>
      {line.sheet.notes.trim() ? <p><b>Ce que je sais :</b> {line.sheet.notes}</p> : null}
      {story.length ? (
        <dl>
          {story.map((s) => (
            <div key={s.part}>
              <dt>{STORY_LABEL[s.part]}<Mark s={s} /></dt>
              <dd>{s.value}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      {view.figures.length ? (
        <>
          <h4>Chiffres</h4>
          <ul>{view.figures.map((f) => <li key={f.key}><b>{f.value.value}</b> — {f.value.what}{f.value.defend ? `. Pour le défendre : ${f.value.defend}` : ""}<Mark s={f} /></li>)}</ul>
        </>
      ) : null}
      {view.links.length ? (
        <>
          <h4>Liens</h4>
          <ul>{view.links.map((l) => <li key={l.key}>{l.value.label || l.value.url} — {l.value.url}<Mark s={l} /></li>)}</ul>
        </>
      ) : null}
      {view.diagram ? (
        <>
          <h4>Diagramme{view.diagram.value.title ? ` — ${view.diagram.value.title}` : ""}<Mark s={view.diagram} /></h4>
          <MermaidView source={view.diagram.value.mermaid} title={view.diagram.value.title} />
        </>
      ) : null}
      {view.questions.length ? (
        <>
          <h4>Questions probables</h4>
          <ul>{view.questions.map((q) => <li key={q.key}><b>{q.value.question}</b> ({QUESTION_LABEL[q.value.kind].toLowerCase()})<Mark s={q} />{q.value.answer ? <><br />{q.value.answer}</> : null}</li>)}</ul>
        </>
      ) : null}
      {view.pitfalls.length ? (
        <>
          <h4>Pièges</h4>
          <ul>{view.pitfalls.map((p) => <li key={p.key}>Ne dis pas « {p.value.avoid} », dis « {p.value.say} »{p.value.why ? ` — ${p.value.why}` : ""}<Mark s={p} /></li>)}</ul>
        </>
      ) : null}
      {view.dontClaim.length ? (
        <>
          <h4>À ne pas affirmer</h4>
          <ul>{view.dontClaim.map((d) => <li key={d.key}>{d.value.text}{d.value.why ? ` — ${d.value.why}` : ""}<Mark s={d} /></li>)}</ul>
        </>
      ) : null}
    </article>
  );
}

export function CvPrint() {
  const cv = useCv();
  const app = useAppState();
  const params = useSearchParams();
  const applicationId = params.get("entretien");
  const [prep, setPrep] = useState<Prep>(EMPTY_PREP);
  const [answers, setAnswers] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!applicationId) return;
    void loadPrepAction(applicationId).then((got) => {
      if (got.ok) {
        setPrep(got.prep);
        setAnswers(got.answers);
      }
    });
  }, [applicationId]);

  // Fond blanc et encre sombre sur le papier : le thème clair le temps de l'impression.
  useEffect(() => {
    const root = document.documentElement;
    let before: string | undefined;
    const light = () => {
      before = root.dataset.theme;
      root.dataset.theme = "light";
    };
    const restore = () => {
      if (before === undefined) delete root.dataset.theme;
      else root.dataset.theme = before;
    };
    window.addEventListener("beforeprint", light);
    window.addEventListener("afterprint", restore);
    return () => {
      window.removeEventListener("beforeprint", light);
      window.removeEventListener("afterprint", restore);
    };
  }, []);

  const lines = cv.state.lines;
  const live = useMemo(() => lines.filter((l) => !l.retiredAt), [lines]);
  const application = applicationId ? Object.values(app.applications).find((a) => a.id === applicationId) : undefined;
  const opp = application ? app.opportunities[application.opportunityId] : undefined;
  const offer = opp ? { title: opp.title, company: opp.company, description: opp.description ?? "" } : null;
  const family = offer ? roleFamily(offer.title, offer.description) : "other";
  const chosen = offer ? rankLines(live, offer, prep).map((r) => live.find((l) => l.id === r.lineId)).filter((l) => l !== undefined) : live;
  const deck = offer ? practiceDeck({ lines: chosen, proposals: new Map(lines.map((l) => [l.id, l.proposal])), all: lines, family, answers, mine: prep.questions }) : [];

  let section: string | null = null;
  return (
    <div className="scroll">
      <main className="cv-print">
        <div className="cv-print-bar">
          <Link className="btn btn-ghost btn-sm" href={applicationId ? `/cv/entretien/${applicationId}` : "/cv"}>
            Retour
          </Link>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => window.print()} disabled={!cv.state.ready}>
            Imprimer ou enregistrer en PDF
          </button>
        </div>
        <header className="cv-print-head">
          <h1>{offer ? `Entretien — ${offer.title}, ${offer.company}` : "Mon CV — préparation aux entretiens"}</h1>
          <p>
            {DATE.format(new Date())}
            {offer ? ` · Famille de poste : ${FAMILY_LABEL[family]}` : ""}
          </p>
          <p className="cv-print-legend">Sans marque : écrit par moi. « Proposition » : écrit par un modèle, pas encore repris. « À confirmer » : aucune source vérifiée.</p>
        </header>
        {!cv.state.ready ? <p className="dempty">Chargement…</p> : null}
        {chosen.map((line) => {
          const title = !offer && line.section !== section ? line.section : null;
          section = line.section;
          return (
            <div key={line.id}>
              {title ? <h2>{title}</h2> : null}
              <LineBlock line={line} lines={lines} />
            </div>
          );
        })}
        {offer && deck.length ? (
          <section className="cv-print-deck">
            <h2>Questions et réponses préparées</h2>
            {deck.map((c) => (
              <div key={c.key} className="cv-print-card">
                <p><b>{c.question}</b></p>
                <p>{c.prepared ?? "Pas encore de réponse préparée."}{c.proposed ? " (proposition)" : ""}</p>
              </div>
            ))}
          </section>
        ) : null}
      </main>
    </div>
  );
}
