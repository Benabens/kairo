"use client";

/**
 * L'Entraînement : une question à la fois. La personne répond comme à l'oral, puis voit la
 * réponse qu'elle avait préparée. Chaque réponse donnée est gardée dans la Préparation.
 */
import { useEffect, useRef, useState } from "react";
import type { Card } from "@/lib/cv/interview";

export function Practice({
  deck,
  onAttempt,
  canKeep,
  onKeep,
  onExit,
}: {
  deck: Card[];
  onAttempt: (card: Card, answer: string) => void;
  /** Cette carte peut-elle garder la réponse donnée comme réponse préparée, ici même ? */
  canKeep: (card: Card) => boolean;
  onKeep: (card: Card, answer: string) => Promise<boolean>;
  onExit: () => void;
}) {
  const [index, setIndex] = useState(0);
  const [answer, setAnswer] = useState("");
  const [revealed, setRevealed] = useState(false);
  const [answered, setAnswered] = useState(0);
  const [kept, setKept] = useState(false);
  const [done, setDone] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const advance = useRef<HTMLButtonElement>(null);
  const card = deck[index];

  useEffect(() => {
    if (!done) field.current?.focus();
  }, [index, done]);

  const reveal = () => {
    if (revealed) return;
    if (answer.trim()) {
      onAttempt(card, answer.trim());
      setAnswered((n) => n + 1);
    }
    setRevealed(true);
    requestAnimationFrame(() => advance.current?.focus());
  };
  const next = () => {
    if (index + 1 >= deck.length) {
      setDone(true);
      return;
    }
    setIndex(index + 1);
    setAnswer("");
    setRevealed(false);
    setKept(false);
  };

  if (deck.length === 0) {
    return (
      <section className="dcard cv-practice">
        <p className="dempty">Pas encore de question : prépare quelques lignes de ton CV, puis reviens.</p>
        <div className="cv-edit-foot">
          <button type="button" className="btn btn-ghost" onClick={onExit}>Revenir à la préparation</button>
        </div>
      </section>
    );
  }

  if (done) {
    return (
      <section className="dcard cv-practice" aria-live="polite">
        <h2 className="cv-practice-q">Entraînement terminé</h2>
        <p className="cv-prose">{answered === 0 ? "Aucune réponse écrite cette fois." : `${answered} réponse${answered > 1 ? "s" : ""} : elles sont gardées dans cette préparation.`}</p>
        <div className="cv-edit-foot">
          <button type="button" className="btn btn-ghost" onClick={onExit}>Revenir à la préparation</button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              setIndex(0);
              setAnswer("");
              setRevealed(false);
              setAnswered(0);
              setDone(false);
            }}
          >
            Recommencer
          </button>
        </div>
      </section>
    );
  }

  const keepable = revealed && !card.prepared && answer.trim() !== "" && !kept && canKeep(card);
  return (
    <section
      className="dcard cv-practice"
      aria-labelledby="cv-practice-q"
      onKeyDown={(e) => {
        if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
          e.preventDefault();
          if (revealed) next();
          else reveal();
        }
      }}
    >
      <header className="cv-practice-head">
        <p className="cv-crumb" aria-live="polite">
          Question {index + 1} sur {deck.length}
        </p>
        <button type="button" className="btn btn-subtle btn-sm" onClick={onExit}>
          Arrêter
        </button>
      </header>
      <h2 id="cv-practice-q" className="cv-practice-q">
        {card.question}
      </h2>
      <label className="cv-field">
        <span>Ta réponse</span>
        <textarea
          ref={field}
          className="field-in cv-text"
          rows={6}
          value={answer}
          readOnly={revealed}
          placeholder="Réponds comme à l'oral, sans regarder ta fiche."
          onChange={(e) => setAnswer(e.currentTarget.value)}
        />
      </label>
      {revealed ? (
        <div className="cv-reveal" aria-live="polite">
          <h3>Ta réponse préparée</h3>
          {card.prepared ? (
            <p className="cv-prose">
              {card.prepared}
              {card.proposed ? <span className={`cv-badge${card.toConfirm ? " cv-badge-confirm" : ""}`}>{card.toConfirm ? "À confirmer" : "Proposition"}</span> : null}
            </p>
          ) : (
            <p className="cv-empty">Pas encore de réponse préparée.</p>
          )}
          {card.hint ? <p className="cv-hint">Ce que la question cherche : {card.hint}</p> : null}
          {keepable ? (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={async () => {
                const ok = await onKeep(card, answer.trim());
                if (ok) setKept(true);
                advance.current?.focus();
              }}
            >
              Garder ma réponse
            </button>
          ) : null}
          {kept ? <p className="cv-hint">Gardée comme réponse préparée.</p> : null}
        </div>
      ) : null}
      <div className="cv-edit-foot">
        {revealed ? (
          <button ref={advance} type="button" className="btn btn-primary" onClick={next}>
            {index + 1 >= deck.length ? "Terminer" : "Question suivante"}
          </button>
        ) : (
          <button type="button" className="btn btn-primary" onClick={reveal}>
            Voir ma réponse préparée
          </button>
        )}
      </div>
      <p className="cv-hint cv-kbd-hint">
        <kbd>⌘</kbd> <kbd>Entrée</kbd> pour avancer
      </p>
    </section>
  );
}
