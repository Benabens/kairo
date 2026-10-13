"use client";

import { useEffect, useState } from "react";
import { forgetRetainedAnswer, retainedAnswers, type RetainedAnswer } from "@/lib/copilot-client";

/**
 * Réglages › Copilote › « Réponses retenues » (décision du 13/10, migration 115) : ce que la
 * personne a répondu dans le panneau du copilote et demandé de garder. Kairo ne devine plus un
 * fait sur elle : il le lui demande une fois, puis réutilise ce qu'elle a retenu. Ici elle
 * relit ces réponses et en oublie — la question lui sera alors reposée. Jamais une réponse
 * sensible : celles-là se règlent dans « Questions de diversité » et « Droit au travail ».
 */
const keyOf = (a: RetainedAnswer): string => `${a.scope}\u0000${a.question}`;

/** La vue seule : la liste, et le geste pour oublier. Aucune donnée lue ici. */
export function RetainedAnswersView({ answers, forgetting, onForget }: { answers: RetainedAnswer[]; forgetting: string | null; onForget: (answer: RetainedAnswer) => void }) {
  if (answers.length === 0) {
    return (
      <p className="set-intro">
        Aucune réponse retenue pour l&apos;instant. Dans le panneau du copilote, réponds à une question, puis
        clique sur «{" "}Retenir pour mes prochaines candidatures{" "}».
      </p>
    );
  }
  return (
    <>
      <p className="set-intro">
        Ce que tu as demandé à Kairo de retenir. Il réutilise ces réponses sans te reposer la question.
      </p>
      <ul className="kept-list">
        {answers.map((a) => (
          <li className="kept-row" key={keyOf(a)}>
            <span className="kept-question">{a.label}</span>
            <span className="kept-answer">
              {a.value}
              {a.scope ? <span className="kept-scope"> · chez {a.scope}</span> : null}
            </span>
            <button type="button" className="btn btn-subtle btn-sm" disabled={forgetting === keyOf(a)} aria-label={`Oublier la réponse à « ${a.label} »`} onClick={() => onForget(a)}>
              Oublier
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}

export function RetainedAnswers() {
  const [answers, setAnswers] = useState<RetainedAnswer[] | null>(null);
  const [available, setAvailable] = useState(true);
  const [forgetting, setForgetting] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void retainedAnswers().then((reply) => {
      if (!reply.ok) return setError(reply.message);
      setAvailable(reply.available);
      setAnswers(reply.answers);
    });
  }, []);

  async function forget(answer: RetainedAnswer) {
    if (!answers) return;
    setError(null);
    setForgetting(keyOf(answer));
    const reply = await forgetRetainedAnswer(answer);
    setForgetting(null);
    // Rien n'a été oublié : la liste reste telle que la base la porte.
    if (!reply.ok) return setError(reply.message);
    setAnswers(answers.filter((a) => keyOf(a) !== keyOf(answer)));
  }

  return (
    <>
      {!available ? (
        <p className="set-intro">Kairo ne retient pas encore de réponse sur ce compte. Cette rubrique se remplira bientôt.</p>
      ) : answers ? (
        <RetainedAnswersView answers={answers} forgetting={forgetting} onForget={(a) => void forget(a)} />
      ) : error ? null : (
        <p className="block-empty" role="status">Lecture de tes réponses…</p>
      )}
      {error ? <p className="login-msg error" role="alert">{error}</p> : null}
    </>
  );
}
