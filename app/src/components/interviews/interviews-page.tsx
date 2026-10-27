"use client";

/**
 * Entretiens — la liste : tes entretiens et tests passés, du plus récent au plus ancien,
 * regroupés par année (ou par type d'épreuve). Le type se lit sur chaque rangée et filtre la
 * liste (`?type=`), le rangement suit l'adresse (`?tri=type`). « Ajouter un entretien » ouvre
 * le formulaire en tête de liste.
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { companyHue, companyInitials } from "@/lib/logo";
import { formatDateShort } from "@/lib/format";
import { INTERVIEW_KINDS, KIND_LABELS, OUTCOME_LABELS, type InterviewKind, type InterviewSummary } from "@/lib/interviews/model";
import { useAppState, useAppStore } from "@/lib/store";
import { Icon } from "@/components/ui/icons";
import { InterviewForm } from "./interview-form";
import { MetaItems } from "./meta-line";
import { KindBadge } from "@/components/questions/badges";
import { EntretiensFrame } from "@/components/questions/entretiens-nav";

export type InterviewSort = "date" | "type";

/** Par année (du plus récent), ou par type d'épreuve (dans l'ordre des types, puis du plus récent). */
function groups(list: InterviewSummary[], sort: InterviewSort): [string, InterviewSummary[]][] {
  const out = new Map<string, InterviewSummary[]>();
  const ordered = sort === "type" ? [...list].sort((a, b) => INTERVIEW_KINDS.indexOf(a.kind) - INTERVIEW_KINDS.indexOf(b.kind)) : list;
  for (const i of ordered) {
    const key = sort === "type" ? KIND_LABELS[i.kind] : i.heldOn.slice(0, 4);
    out.set(key, [...(out.get(key) ?? []), i]);
  }
  return [...out.entries()];
}

export function meta(i: { platform: string | null; language: string | null; durationMinutes: number | null }): string[] {
  return [i.platform, i.language, i.durationMinutes ? `${i.durationMinutes} min` : null].filter((x): x is string => Boolean(x));
}

function listHref(kind: InterviewKind | null, sort: InterviewSort): string {
  const p = new URLSearchParams();
  if (kind) p.set("type", kind);
  if (sort === "type") p.set("tri", "type");
  const q = p.toString();
  return `/entretiens${q ? `?${q}` : ""}`;
}

export function OutcomeBadge({ outcome }: { outcome: InterviewSummary["outcome"] }) {
  return <span className={`iv-outcome ${outcome}`}>{OUTCOME_LABELS[outcome]}</span>;
}

export function InterviewsPage({
  initial,
  kind = null,
  sort = "date",
}: {
  initial: { available: true; value: InterviewSummary[] } | { available: false };
  kind?: InterviewKind | null;
  sort?: InterviewSort;
}) {
  const router = useRouter();
  const store = useAppStore();
  const state = useAppState();
  const [adding, setAdding] = useState(false);
  const all = initial.available ? initial.value : [];
  const list = kind ? all.filter((i) => i.kind === kind) : all;
  const kinds = INTERVIEW_KINDS.map((k) => [k, all.filter((i) => i.kind === k).length] as const).filter(([, n]) => n > 0);
  const questionCount = all.reduce((n, i) => n + i.exerciseCount, 0);
  // Le poste : celui saisi, sinon celui de la candidature rattachée, sinon l'intitulé du test.
  const roleOf = (i: InterviewSummary): string | null => {
    const linked = i.applicationId ? store.applicationById(i.applicationId) : null;
    return i.role ?? (linked ? state.opportunities[linked.opportunityId]?.title ?? null : null) ?? i.title;
  };

  return (
    <EntretiensFrame current="mine" counts={initial.available ? { mine: all.length, questions: questionCount } : undefined}>
      <header className="iv-head">
        <div>
          <h1>
            Entretiens {initial.available && all.length > 0 ? <span className="n">{kind ? `${list.length} sur ${all.length}` : all.length}</span> : null}
          </h1>
          <p className="page-sum">Tes entretiens et tests passés, du plus récent au plus ancien. Chaque exercice se retravaille dans « S&apos;entraîner ».</p>
        </div>
        <div className="iv-head-acts">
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

      {all.length > 1 ? (
        <div className="iv-kinds">
          <nav className="ivq-seg" aria-label="Type d'épreuve">
            <Link href={listHref(null, sort)} className={kind ? undefined : "on"} aria-current={kind ? undefined : "true"} scroll={false}>
              Tous <i>{all.length}</i>
            </Link>
            {kinds.map(([k, n]) => (
              <Link key={k} href={listHref(k, sort)} className={kind === k ? "on" : undefined} aria-current={kind === k ? "true" : undefined} scroll={false}>
                {KIND_LABELS[k]} <i>{n}</i>
              </Link>
            ))}
          </nav>
          <nav className="ivq-seg sort" aria-label="Ranger">
            {(["date", "type"] as const).map((s) => (
              <Link key={s} href={listHref(kind, s)} className={sort === s ? "on" : undefined} aria-current={sort === s ? "true" : undefined} scroll={false}>
                {s === "date" ? "Par date" : "Par type"}
              </Link>
            ))}
          </nav>
        </div>
      ) : null}

      {initial.available && all.length === 0 && !adding ? (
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
          {groups(list, sort).map(([group, items]) => (
            <div key={group} role="group" aria-label={group}>
              <div className="group-head" aria-hidden="true">
                {group} <span className="n">{items.length}</span>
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
                          <KindBadge key="k" kind={i.kind} />,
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
    </EntretiensFrame>
  );
}
