"use client";

/**
 * Préparer un entretien, depuis une candidature : les lignes du CV les plus utiles pour cette
 * offre (mots partagés avec l'annonce, épinglées ou écartées par la personne), les questions
 * probables de la Famille de poste avec les réponses préparées, et l'Entraînement.
 */
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Icon } from "@/components/ui/icons";
import { saveAnswerAction, savePrepAction } from "@/lib/cv/actions";
import { addAttempt, EMPTY_PREP, FAMILY_LABEL, practiceDeck, rankLines, roleFamily, toggleLine, type Card, type Family, type Prep } from "@/lib/cv/interview";
import { interviewMarkdown } from "@/lib/cv/markdown";
import { firstLine, newItemId, sheetView, STORY_LABEL, STORY_PARTS } from "@/lib/cv/sheet";
import { useAppState, useAppStore } from "@/lib/store";
import { Practice } from "./practice";
import { KIND_LABEL } from "./split-editor";
import { useCv } from "./use-cv";
import { annonceText } from "@/lib/annonce-text";
import "@/styles/cv.css";
import { read } from "@/lib/read";

const FAMILIES = Object.keys(FAMILY_LABEL) as Family[];

function AnswerField({ card, onSave }: { card: Card; onSave: (answer: string) => Promise<void> }) {
  const [draft, setDraft] = useState(card.prepared ?? "");
  useEffect(() => setDraft(card.prepared ?? ""), [card.prepared]);
  return (
    <label className="cv-field">
      <span>Ta réponse, gardée pour tous tes entretiens</span>
      <textarea
        className="field-in cv-text"
        rows={Math.max(2, Math.min(8, Math.ceil(draft.length / 80)))}
        value={draft}
        placeholder={card.hint ?? undefined}
        onChange={(e) => setDraft(e.currentTarget.value)}
        onBlur={() => {
          if (draft !== (card.prepared ?? "")) void onSave(draft);
        }}
      />
    </label>
  );
}

export function PrepPage({ applicationId }: { applicationId: string }) {
  const app = useAppState();
  const store = useAppStore();
  const cv = useCv();
  const application = Object.values(app.applications).find((a) => a.id === applicationId) ?? null;
  const opp = application ? app.opportunities[application.opportunityId] ?? null : null;
  const [prep, setPrep] = useState<Prep>(EMPTY_PREP);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [loaded, setLoaded] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [family, setFamily] = useState<Family | null>(null);
  const [practising, setPractising] = useState(false);
  const [newQuestion, setNewQuestion] = useState("");

  useEffect(() => {
    if (opp) void store.loadDescription(opp.id);
  }, [opp, store]);

  useEffect(() => {
    let alive = true;
    void read("prep", applicationId).then((got) => {
      if (!alive) return;
      if (got.ok) {
        setPrep(got.prep);
        setAnswers(got.answers);
      } else {
        setLoadFailed(true);
        toast.error(got.error);
      }
      setLoaded(true);
    });
    return () => {
      alive = false;
    };
  }, [applicationId]);

  // Le texte de l'annonce sans balise ni marque (il arrive tel que la source l'a donné : Markdown, HTML).
  const offer = useMemo(() => (opp ? { title: opp.title, company: opp.company, description: annonceText(opp.description) } : null), [opp]);
  const fam = family ?? (offer ? roleFamily(offer.title, offer.description) : "other");
  const lines = cv.state.lines;
  const live = useMemo(() => lines.filter((l) => !l.retiredAt), [lines]);
  const ranked = useMemo(() => (offer ? rankLines(live, offer, prep) : []), [live, offer, prep]);
  const chosen = useMemo(() => ranked.map((r) => live.find((l) => l.id === r.lineId)).filter((l) => l !== undefined), [ranked, live]);
  const proposals = useMemo(() => new Map(lines.map((l) => [l.id, l.proposal])), [lines]);
  const deck = useMemo(
    () => practiceDeck({ lines: chosen, proposals, all: lines, family: fam, answers, mine: prep.questions }),
    [chosen, proposals, lines, fam, answers, prep.questions],
  );

  // Rien ne s'écrit avant d'avoir lu la préparation enregistrée : l'écriture remplace la ligne
  // entière, elle effacerait les questions, réponses et essais déjà gardés.
  const writable = loaded && !loadFailed;
  const savePrep = async (next: Prep) => {
    if (!writable) return;
    const before = prep;
    setPrep(next);
    const res = await savePrepAction(applicationId, next);
    if (!res.ok) {
      setPrep(before);
      toast.error(res.error);
    }
  };
  const saveAnswer = async (key: string, answer: string): Promise<boolean> => {
    if (!writable) return false;
    const before = answers;
    setAnswers({ ...answers, [key]: answer });
    const res = await saveAnswerAction(key, answer);
    if (!res.ok) {
      setAnswers(before);
      toast.error(res.error);
      return false;
    }
    return true;
  };

  if (!application || !opp || !offer) {
    return (
      <div className="scroll">
        <main className="dash cv">
          <header className="cv-head">
            <h1>Préparer l&apos;entretien</h1>
          </header>
          <p className="dempty">
            Cette candidature n&apos;est pas dans ton Pipeline. Ouvre-la depuis le{" "}
            <Link className="cv-back" href="/pipeline">
              Pipeline
            </Link>
            .
          </p>
        </main>
      </div>
    );
  }

  const hidden = live.filter((l) => prep.hidden.includes(l.id));
  const cards = { lines: deck.filter((c) => c.lineId), bank: deck.filter((c) => !c.lineId && !c.key.startsWith("mine:")), mine: prep.questions };

  return (
    <div className="scroll">
      <main className="dash cv">
        <header className="cv-head">
          <div>
            <p className="cv-crumb">
              <Link className="cv-back" href="/cv">
                Mon CV
              </Link>
            </p>
            <h1>Préparer l&apos;entretien</h1>
            <p className="dash-sub">
              {offer.title}
              <span className="sep" aria-hidden="true">·</span>
              {offer.company}
            </p>
          </div>
          <div className="cv-toolbar">
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setPractising(true)} disabled={!writable || practising}>
              <Icon name="message" size={14} />
              S&apos;entraîner
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={async () => {
                const md = interviewMarkdown({ offer, family: fam, lines: chosen, all: lines, proposals, deck, today: new Date().toISOString(), forAgent: true });
                try {
                  await navigator.clipboard.writeText(md);
                  toast.success("Copié : colle-le dans ton agent IA.");
                } catch {
                  toast.error("Le presse-papiers est fermé dans ce navigateur.");
                }
              }}
            >
              <Icon name="copy" size={14} />
              Copier pour un agent IA
            </button>
            <a className="btn btn-ghost btn-sm" href={`/cv/imprimer?entretien=${applicationId}&theme=light`}>
              <Icon name="printer" size={14} />
              Imprimer ou PDF
            </a>
          </div>
        </header>

        <div className="cv-family" role="group" aria-label="Famille de poste">
          <span className="cv-hint">Famille de poste{family ? "" : ", lue dans l'offre"} :</span>
          <div className="seg">
            {FAMILIES.map((f) => (
              <button key={f} type="button" className={f === fam ? "on" : undefined} aria-pressed={f === fam} onClick={() => setFamily(f)}>
                {FAMILY_LABEL[f]}
              </button>
            ))}
          </div>
        </div>

        {practising ? (
          <Practice
            deck={deck}
            onExit={() => setPractising(false)}
            onAttempt={(card, answer) => void savePrep(addAttempt(prep, { key: card.key, answer, at: new Date().toISOString() }))}
            canKeep={(card) => !card.lineId}
            onKeep={async (card, answer) => {
              if (card.key.startsWith("mine:")) {
                const id = card.key.slice(5);
                await savePrep({ ...prep, questions: prep.questions.map((q) => (q.id === id ? { ...q, answer } : q)) });
                return true;
              }
              return saveAnswer(card.key, answer);
            }}
          />
        ) : !loaded ? (
          <div className="dcard sk cv-sk" aria-busy="true" />
        ) : loadFailed ? (
          <p className="dempty" role="alert">
            La préparation n&apos;a pas pu être lue : recharge la page avant de la modifier.
          </p>
        ) : cv.state.ready && live.length === 0 ? (
          <div className="dcard cv-empty-card">
            <p className="dempty">
              Ton CV n&apos;est pas encore découpé : commence par{" "}
              <Link className="cv-back" href="/cv">
                Mon CV
              </Link>
              , puis reviens préparer cet entretien.
            </p>
          </div>
        ) : (
          <div className="cv-board cv-board-prep">
            <section className="dcard" aria-labelledby="cv-prep-lines">
              <header className="dcard-head">
                <h2 id="cv-prep-lines">Les lignes à raconter</h2>
              </header>
              <p className="cv-hint cv-pad">Choisies par les mots qu&apos;elles partagent avec l&apos;annonce. Épingle celles que tu veux raconter, écarte les autres.</p>
              <ol className="cv-prep-lines">
                {ranked.map((r) => {
                  const line = live.find((l) => l.id === r.lineId)!;
                  const view = sheetView(line, line.proposal, lines);
                  const story = STORY_PARTS.map((p) => view.story[p]).filter((s) => s !== null);
                  return (
                    <li key={r.lineId} className="cv-prep-line">
                      <p className="cv-crumb">
                        {KIND_LABEL[line.kind]}
                        {r.pinned ? <span className="cv-badge">Épinglée</span> : null}
                      </p>
                      <p className="cv-prep-text">{firstLine(line.text)}</p>
                      <p className="cv-hint">{r.shared.length ? `Mots en commun : ${r.shared.slice(0, 6).join(", ")}` : r.pinned ? "Épinglée par toi" : "Histoire de base"}</p>
                      {story.length ? (
                        <dl className="cv-story cv-story-compact">
                          {story.map((s) => (
                            <div key={s.part} className="cv-story-row">
                              <dt>{STORY_LABEL[s.part]}</dt>
                              <dd>
                                {s.value}
                                {s.by === "model" ? <span className={`cv-badge${s.grounding.toConfirm ? " cv-badge-confirm" : ""}`}>{s.grounding.toConfirm ? "À confirmer" : "Proposition"}</span> : null}
                              </dd>
                            </div>
                          ))}
                        </dl>
                      ) : null}
                      <div className="cv-acts">
                        <Link className="btn btn-subtle btn-sm" href={`/cv?ligne=${line.id}`}>
                          Ouvrir la fiche
                        </Link>
                        {r.pinned ? (
                          <button type="button" className="btn btn-subtle btn-sm" onClick={() => void savePrep(toggleLine(prep, line.id, "reset"))}>
                            Désépingler
                          </button>
                        ) : (
                          <button type="button" className="btn btn-subtle btn-sm" onClick={() => void savePrep(toggleLine(prep, line.id, "pin"))}>
                            Épingler
                          </button>
                        )}
                        <button type="button" className="btn btn-subtle btn-sm" onClick={() => void savePrep(toggleLine(prep, line.id, "hide"))}>
                          Écarter
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ol>
              {hidden.length ? (
                <div className="cv-retired cv-pad">
                  <p className="cv-lines-section">Écartées</p>
                  <ul className="cv-items">
                    {hidden.map((l) => (
                      <li key={l.id} className="cv-hidden-line">
                        <span>{firstLine(l.text)}</span>
                        <button type="button" className="btn btn-subtle btn-sm" onClick={() => void savePrep(toggleLine(prep, l.id, "reset"))}>
                          Remettre
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </section>

            <section className="dcard" aria-labelledby="cv-prep-q">
              <header className="dcard-head">
                <h2 id="cv-prep-q">Questions probables</h2>
                <span className="dcard-hint">{deck.length} questions</span>
              </header>
              <div className="cv-sec">
                <div className="cv-sec-head">
                  <h3>Sur tes lignes</h3>
                </div>
                {cards.lines.length === 0 ? <p className="cv-empty">Prépare les lignes de ton CV pour avoir leurs questions ici.</p> : null}
                <ul className="cv-items">
                  {cards.lines.map((c) => (
                    <li key={c.key} className={`cv-item${c.proposed ? " is-model" : ""}`}>
                      <p className="cv-q">{c.question}</p>
                      {c.prepared ? <p className="cv-prose cv-sub cv-pre">{c.prepared}</p> : <p className="cv-empty">Pas encore de réponse préparée.</p>}
                      {c.proposed ? (
                        <div className="cv-marks">
                          <span className="cv-badge">Proposition</span>
                          {c.toConfirm ? <span className="cv-badge cv-badge-confirm">À confirmer</span> : null}
                        </div>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </div>
              <div className="cv-sec">
                <div className="cv-sec-head">
                  <h3>Communes et {FAMILY_LABEL[fam].toLowerCase()}</h3>
                </div>
                <ul className="cv-items">
                  {cards.bank.map((c) => (
                    <li key={c.key} className="cv-item">
                      <p className="cv-q">{c.question}</p>
                      <AnswerField card={c} onSave={async (a) => void (await saveAnswer(c.key, a))} />
                    </li>
                  ))}
                </ul>
              </div>
              <div className="cv-sec">
                <div className="cv-sec-head">
                  <h3>Tes questions pour cet entretien</h3>
                </div>
                <ul className="cv-items">
                  {cards.mine.map((q) => (
                    <li key={q.id} className="cv-item">
                      <p className="cv-q">{q.text}</p>
                      <label className="cv-field">
                        <span>Ta réponse</span>
                        <textarea
                          className="field-in cv-text"
                          rows={2}
                          defaultValue={q.answer}
                          onBlur={(e) => {
                            const answer = e.currentTarget.value;
                            if (answer !== q.answer) void savePrep({ ...prep, questions: prep.questions.map((x) => (x.id === q.id ? { ...x, answer } : x)) });
                          }}
                        />
                      </label>
                      <div className="cv-acts">
                        <button type="button" className="btn btn-subtle btn-sm cv-danger" onClick={() => void savePrep({ ...prep, questions: prep.questions.filter((x) => x.id !== q.id) })}>
                          Supprimer
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
                <form
                  className="cv-add-q"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const text = newQuestion.trim();
                    if (!text) return;
                    void savePrep({ ...prep, questions: [...prep.questions, { id: newItemId(), text, answer: "" }].slice(-60) });
                    setNewQuestion("");
                  }}
                >
                  <input className="field-in" value={newQuestion} maxLength={400} placeholder={`Pourquoi ${offer.company} ?`} aria-label="Nouvelle question pour cet entretien" onChange={(e) => setNewQuestion(e.currentTarget.value)} />
                  <button type="submit" className="btn btn-ghost btn-sm" disabled={!newQuestion.trim()}>
                    <Icon name="plus" size={14} />
                    Ajouter une question
                  </button>
                </form>
              </div>
            </section>
          </div>
        )}
      </main>
    </div>
  );
}
