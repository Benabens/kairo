"use client";

/**
 * Un tour de la fiche d'une entreprise. Un tour vérifié (source officielle, ou passé par moi) et
 * un tour non officiel n'ont jamais la même carte : bord plein contre bord pointillé sur fond
 * creusé, et leur étiquette. Dans un tour vérifié, les retours de candidats restent à part.
 * Sa zone d'entraînement : mes exercices de ce tour et ceux que l'IA de Kairo a inventés sur leur
 * modèle (pour moi seul), les exercices inventés du catalogue, et — pour les tours qui reviennent
 * sur le test — mes exercices à savoir réexpliquer.
 */
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { formatDateShort } from "@/lib/format";
import { DIFFICULTY_LABELS, KIND_LABELS } from "@/lib/interviews/model";
import { exercisesFor } from "@/lib/prep/catalog";
import { linkRoundAction, setReadyAction } from "@/lib/prep/actions";
import type { MyCompanyWork, Variant } from "@/lib/prep/db";
import type { Standing } from "@/lib/prep/logic";
import type { Round } from "@/lib/prep/types";
import { Icon } from "@/components/ui/icons";
import { LevelBadge, Quotes, SourceLinks } from "./levels";

const day = (iso: string) => formatDateShort(`${iso.slice(0, 10)}T12:00:00Z`);
const NO_CODE_KINDS = new Set(["phone_screen", "behavioral"]);

export function RoundCard({
  companyKey,
  round,
  index,
  standing,
  work,
  explainIds,
  variants,
  onWorkChange,
}: {
  companyKey: string;
  round: Round;
  index: number;
  standing: Standing;
  work: MyCompanyWork;
  /** Mes exercices à savoir réexpliquer (ceux de mes tests chez cette entreprise). */
  explainIds: string[];
  /** Mes exercices inventés sur le modèle des miens (privés). */
  variants: Variant[];
  onWorkChange: (next: MyCompanyWork) => void;
}) {
  const key = `${companyKey}:${round.slug}`;
  const verified = standing.level !== "candidates";
  const official = round.facts.filter((f) => f.reliability === "official");
  const reported = round.facts.filter((f) => f.reliability === "candidates");
  const exercises = exercisesFor(round.practiceTags);
  const mine = standing.level === "passed" ? work.exercises.filter((e) => e.interviewId === standing.interviewId) : [];
  const modelled = variants.filter((v) => mine.some((e) => e.id === v.sourceExerciseId));
  const titleOf = (exerciseId: string) => mine.find((e) => e.id === exerciseId)?.title ?? "";
  const explain = round.explainOwnTest ? work.exercises.filter((e) => explainIds.includes(e.id)) : [];
  // Un de mes entretiens chez eux, du même type, pas encore rattaché : je peux le relier à ce tour.
  const candidateLink = standing.level === "passed"
    ? null
    : work.interviews.find((i) => !i.prepRoundKey && i.kind === round.kind) ?? null;
  const allSources = [...round.sources, ...round.facts.flatMap((f) => f.sources)];
  // Le type du tour, quand le titre ne le dit pas déjà ; « pas toujours » quand il est optionnel.
  const kindLabel = KIND_LABELS[round.kind];
  const kindLine = [!round.title.toLowerCase().includes(kindLabel.toLowerCase()) && round.kind !== "other" ? kindLabel : null, round.optional ? "Pas toujours" : null]
    .filter(Boolean)
    .join(" · ");
  const [busy, setBusy] = useState(false);

  async function link(interviewId: string, roundKey: string | null) {
    setBusy(true);
    const res = await linkRoundAction(interviewId, roundKey);
    setBusy(false);
    if (!res.ok) return toast.error(res.error);
    onWorkChange({ ...work, interviews: work.interviews.map((i) => (i.id === interviewId ? { ...i, prepRoundKey: roundKey } : i)) });
  }

  async function toggleReady(exerciseId: string, ready: boolean) {
    onWorkChange({ ...work, exercises: work.exercises.map((e) => (e.id === exerciseId ? { ...e, readyAt: ready ? new Date().toISOString() : null } : e)) });
    const res = await setReadyAction(exerciseId, ready);
    if (!res.ok) {
      toast.error(res.error);
      onWorkChange(work);
    }
  }

  return (
    <li className="prep-round">
      <span className="prep-round-n" aria-hidden="true">{index + 1}</span>
      <article className={`prep-card${verified ? "" : " unofficial"}${standing.level === "passed" ? " passed" : ""}`} aria-labelledby={`round-${round.slug}`}>
        <header className="prep-card-head">
          <div className="prep-card-title">
            <h3 id={`round-${round.slug}`}>
              <span className="sr-only">Tour {index + 1} : </span>
              {round.title}
            </h3>
            {kindLine ? <span className="prep-kind">{kindLine}</span> : null}
          </div>
          <LevelBadge standing={standing} />
        </header>

        <p className="prep-summary">{round.summary}</p>
        {round.sources.length ? <SourceLinks sources={round.sources} /> : null}

        {verified && official.length ? (
          <ul className="prep-facts">
            {official.map((f) => (
              <li key={f.text}>
                <span>{f.text}</span>
                <SourceLinks sources={f.sources} />
              </li>
            ))}
          </ul>
        ) : null}

        {reported.length ? (
          <div className={verified ? "prep-reported" : undefined}>
            {verified ? (
              <p className="prep-reported-title">
                <Icon name="users" size={13} /> D&apos;après des retours de candidats (non officiel)
              </p>
            ) : null}
            <ul className="prep-facts">
              {reported.map((f) => (
                <li key={f.text}>
                  <span>{f.text}</span>
                  <SourceLinks sources={f.sources} />
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        <Quotes sources={allSources} />

        {standing.level === "passed" ? (
          <p className="prep-passed">
            <Link href={`/entretiens/${standing.interviewId}`}>Ta fiche de ce tour</Link>
            <button type="button" className="btn btn-subtle btn-sm" disabled={busy} onClick={() => void link(standing.interviewId, null)}>
              Ce n&apos;est pas ce tour
            </button>
          </p>
        ) : candidateLink ? (
          <p className="prep-link">
            Tu as passé ce tour ?
            <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => void link(candidateLink.id, key)}>
              <Icon name="link" size={13} /> Relier ton entretien du {day(candidateLink.heldOn)}
            </button>
          </p>
        ) : null}

        {round.final ? null : (
          <section className="prep-practice" aria-label={`S'entraîner pour ${round.title}`}>
            {mine.length ? (
              <>
                <h4>Tes exercices de ce tour</h4>
                <ul className="prep-ex-list">
                  {mine.map((e) => (
                    <li key={e.id}>
                      <span className="t">{e.title}</span>
                      <Link className="btn btn-ghost btn-sm" href={`/entretiens/${e.interviewId}/entrainement/${e.id}`}>
                        <Icon name="code" size={13} /> S&apos;entraîner
                      </Link>
                    </li>
                  ))}
                </ul>
              </>
            ) : null}
            {modelled.length ? (
              <>
                <h4>Sur le modèle des tiens <span className="prep-badge">Inventés pour toi par l&apos;IA de Kairo</span></h4>
                <ul className="prep-ex-list">
                  {modelled.map((v) => (
                    <li key={v.id}>
                      <span className="t">
                        {v.title}
                        <span className="hint">D&apos;après « {titleOf(v.sourceExerciseId)} »</span>
                      </span>
                      <span className="hint">
                        {[v.difficulty ? DIFFICULTY_LABELS[v.difficulty] : null, v.timeLimitMinutes ? `${v.timeLimitMinutes} min` : null].filter(Boolean).join(" · ")}
                      </span>
                      <Link className="btn btn-ghost btn-sm" href={`/entretiens/preparation/variantes/${v.id}`}>
                        <Icon name="code" size={13} /> S&apos;entraîner
                      </Link>
                    </li>
                  ))}
                </ul>
              </>
            ) : null}
            {round.explainOwnTest ? (
              <>
                <h4>À savoir réexpliquer</h4>
                {explain.length ? (
                  <ul className="prep-ex-list">
                    {explain.map((e) => (
                      <li key={e.id}>
                        <label className="prep-ready">
                          <input type="checkbox" checked={Boolean(e.readyAt)} onChange={(ev) => void toggleReady(e.id, ev.target.checked)} />
                          <span className="t">{e.title}</span>
                        </label>
                        <span className="hint">{e.readyAt ? "Je sais l'expliquer" : (e.oralPrompt ?? "Tes choix, tes compromis")}</span>
                        <Link className="btn btn-subtle btn-sm" href={`/entretiens/${e.interviewId}`}>Revoir</Link>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="prep-empty">Quand tu auras noté ton test chez eux, ses exercices apparaîtront ici, à savoir réexpliquer.</p>
                )}
              </>
            ) : null}
            {exercises.length ? (
              <>
                <h4>Pour t&apos;y préparer <span className="prep-badge">Inventés par Kairo</span></h4>
                <ul className="prep-ex-list">
                  {exercises.map((e) => (
                    <li key={e.key}>
                      <span className="t">{e.title}</span>
                      <span className="hint">{DIFFICULTY_LABELS[e.difficulty]} · {e.timeLimitMinutes} min</span>
                      <Link className="btn btn-ghost btn-sm" href={`/entretiens/preparation/exercices/${e.key}?de=${companyKey}`}>
                        <Icon name="code" size={13} /> S&apos;entraîner
                      </Link>
                    </li>
                  ))}
                </ul>
              </>
            ) : !mine.length && !round.explainOwnTest && NO_CODE_KINDS.has(round.kind) ? (
              <p className="prep-empty">Rien à coder : prépare ton parcours, ta motivation, tes dates.</p>
            ) : null}
          </section>
        )}
      </article>
    </li>
  );
}
