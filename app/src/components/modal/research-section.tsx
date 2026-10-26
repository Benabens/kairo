"use client";

/**
 * Fiche d'un programme de recherche (CONTEXT.md) : ce que sa page officielle dit — date limite,
 * dates, financement, dossier académique —, chaque fait avec sa phrase, telle que le code l'a
 * vérifiée mot pour mot. Le dossier académique est une tâche de la personne : Kairo ne le rédige
 * pas (le copilote non plus). Lu à l'ouverture de la fiche ; rien n'est déduit.
 */
import { useEffect, useState } from "react";
import { fetchResearchFacts } from "@/lib/data-actions";
import { ACADEMIC_LABEL, deadlineLine, formatDay, FUNDING_LABEL, type ResearchFacts } from "@/lib/research";
import { agendaToday } from "@/components/agenda/use-agenda";
import type { Opportunity } from "@/lib/types";

export function ResearchSection({ opp }: { opp: Opportunity }) {
  const [facts, setFacts] = useState<ResearchFacts | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    void fetchResearchFacts(opp.id).then((f) => {
      if (live) setFacts(f);
    });
    return () => {
      live = false;
    };
  }, [opp.id]);
  if (facts === undefined) return null;
  const today = agendaToday();
  const period = facts?.period;
  return (
    <section className="m-sect research" aria-labelledby={`research-${opp.id}`}>
      <h3 id={`research-${opp.id}`}>Le programme</h3>
      {facts === null ? (
        <p className="elig-lede">Sa page officielle n&apos;a pas encore été lue : la date limite et les conditions arrivent après la prochaine lecture.</p>
      ) : (
        <dl className="research-facts">
          <dt>Date limite</dt>
          <dd>
            {deadlineLine(opp.deadline, facts, today)}
            {facts.deadline ? <blockquote className="elig-quote">{facts.deadline.quote}</blockquote> : null}
          </dd>
          <dt>Dates</dt>
          <dd>
            {period?.starts && period.ends ? `Du ${formatDay(period.starts)} au ${formatDay(period.ends)}` : period ? "À lire dans la phrase" : "Non dites"}
            {period?.weeks ? ` · ${period.weeks} semaines` : ""}
            {period ? <blockquote className="elig-quote">{period.quote}</blockquote> : null}
          </dd>
          <dt>Financement</dt>
          <dd>
            {facts.funding ? FUNDING_LABEL[facts.funding.value] : "Non dit sur la page"}
            {facts.funding ? <blockquote className="elig-quote">{facts.funding.quote}</blockquote> : null}
          </dd>
          {facts.academic.length > 0 ? (
            <>
              <dt>À préparer</dt>
              <dd>
                <ul className="research-tasks">
                  {facts.academic.map((a) => (
                    <li key={`${a.kind}-${a.quote}`}>
                      <b>{ACADEMIC_LABEL[a.kind]}</b>
                      <blockquote className="elig-quote">{a.quote}</blockquote>
                    </li>
                  ))}
                </ul>
                <p className="elig-foot">C&apos;est ton dossier : Kairo ne le rédige pas, le copilote n&apos;y écrit rien.</p>
              </dd>
            </>
          ) : null}
        </dl>
      )}
      {facts?.readAt ? <p className="elig-foot">Lu sur la page officielle le {formatDay(facts.readAt.slice(0, 10))}.</p> : null}
    </section>
  );
}
