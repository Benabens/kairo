"use client";

/**
 * Entretiens — la liste : tes entretiens et tests passés, du plus récent au plus ancien,
 * regroupés par année. « Ajouter un entretien » ouvre le formulaire en tête de liste.
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { companyHue, companyInitials } from "@/lib/logo";
import { formatDateShort } from "@/lib/format";
import { KIND_LABELS, OUTCOME_LABELS, type InterviewSummary } from "@/lib/interviews/model";
import { useAppState, useAppStore } from "@/lib/store";
import { Icon } from "@/components/ui/icons";
import { InterviewForm } from "./interview-form";
import { MetaItems } from "./meta-line";
import { PrepTabs } from "@/components/prep/prep-tabs";

function byYear(list: InterviewSummary[]): [string, InterviewSummary[]][] {
  const groups = new Map<string, InterviewSummary[]>();
  for (const i of list) {
    const year = i.heldOn.slice(0, 4);
    groups.set(year, [...(groups.get(year) ?? []), i]);
  }
  return [...groups.entries()];
}

export function meta(i: { kind: InterviewSummary["kind"]; platform: string | null; language: string | null; durationMinutes: number | null }): string[] {
  return [KIND_LABELS[i.kind], i.platform, i.language, i.durationMinutes ? `${i.durationMinutes} min` : null].filter((x): x is string => Boolean(x));
}

export function OutcomeBadge({ outcome }: { outcome: InterviewSummary["outcome"] }) {
  return <span className={`iv-outcome ${outcome}`}>{OUTCOME_LABELS[outcome]}</span>;
}

export function InterviewsPage({ initial }: { initial: { available: true; value: InterviewSummary[] } | { available: false } }) {
  const router = useRouter();
  const store = useAppStore();
  const state = useAppState();
  const [adding, setAdding] = useState(false);
  const list = initial.available ? initial.value : [];
  // Le poste : celui saisi, sinon celui de la candidature rattachée, sinon l'intitulé du test.
  const roleOf = (i: InterviewSummary): string | null => {
    const linked = i.applicationId ? store.applicationById(i.applicationId) : null;
    return i.role ?? (linked ? state.opportunities[linked.opportunityId]?.title ?? null : null) ?? i.title;
  };

  return (
    <div className="scroll">
      <div className="page iv-page">
        <header className="iv-head">
          <div>
            <h1>
              Entretiens {initial.available && list.length > 0 ? <span className="n">{list.length}</span> : null}
            </h1>
            <p className="page-sum">Tes entretiens et tests passés, du plus récent au plus ancien. Chaque exercice se retravaille dans « S&apos;entraîner ».</p>
          </div>
          <div className="iv-head-acts">
            <PrepTabs current="mine" />
            {initial.available && !adding ? (
              <button type="button" className="btn btn-primary" onClick={() => setAdding(true)}>
                <Icon name="plus" size={15} /> Ajouter un entretien
              </button>
            ) : null}
          </div>
        </header>

        {!initial.available ? (
          <section className="panel">
            <p className="iv-unavail" role="status">Les entretiens ne sont pas encore disponibles. Réessaie plus tard.</p>
          </section>
        ) : null}

        {adding ? (
          <section className="panel iv-adding" aria-label="Ajouter un entretien">
            <InterviewForm
              interview={null}
              onCancel={() => setAdding(false)}
              onDone={(saved) => router.push(`/entretiens/${saved.id}`)}
            />
          </section>
        ) : null}

        {initial.available && list.length === 0 && !adding ? (
          <section className="dcard">
            <p className="dempty">
              Aucun entretien noté pour l&apos;instant. Ajoute ton prochain test ou entretien : tu y retrouveras ses exercices, et tu
              pourras t&apos;y entraîner.
            </p>
            <div className="dcard-foot">
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAdding(true)}>
                <Icon name="plus" size={14} /> Ajouter un entretien
              </button>
            </div>
          </section>
        ) : null}

        {list.length > 0 ? (
          <section className="panel feed" aria-label="Tes entretiens">
            {byYear(list).map(([year, items]) => (
              <div key={year} role="group" aria-label={year}>
                <div className="group-head" aria-hidden="true">
                  {year} <span className="n">{items.length}</span>
                </div>
                {items.map((i) => (
                  <Link key={i.id} href={`/entretiens/${i.id}`} className="feed-row iv-row">
                    <span className="tile" style={{ ["--th" as string]: companyHue(i.company) }} aria-hidden="true">
                      {companyInitials(i.company)}
                    </span>
                    <span className="f-body">
                      <span className="f-title">
                        <b>{i.company}</b>
                        {roleOf(i) ? <span className="role"> · {roleOf(i)}</span> : null}
                      </span>
                      <span className="f-meta">
                        <MetaItems
                          items={[
                            ...meta(i),
                            ...(i.exerciseCount > 0 ? [`${i.exerciseCount} exercice${i.exerciseCount > 1 ? "s" : ""}`] : []),
                            ...(i.applicationId ? [<span key="c" className="iv-linked"><Icon name="link" size={12} /> Candidature</span>] : []),
                          ]}
                        />
                      </span>
                      {i.notes ? <span className="iv-note">{i.notes}</span> : null}
                    </span>
                    <span className="iv-right">
                      <OutcomeBadge outcome={i.outcome} />
                      <span className="iv-date">{formatDateShort(`${i.heldOn}T12:00:00Z`)}</span>
                    </span>
                  </Link>
                ))}
              </div>
            ))}
          </section>
        ) : null}
      </div>
    </div>
  );
}
