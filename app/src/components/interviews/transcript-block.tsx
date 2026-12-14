"use client";

/**
 * La transcription d'un entretien (choix de Ben du 14/12) : fermée par défaut. Ouverte, les moments
 * restent à gauche, le texte défile à droite ; un clic sur un moment fait remonter son passage.
 */
import { useDeferredValue, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { toast } from "sonner";
import { deleteTranscriptAction } from "@/lib/interviews/actions";
import { formatClock } from "@/lib/interviews/practice";
import { SEARCH_MIN, WHO_LABELS, joinTranscripts, paragraphs, searchTranscript, sections, textParts, type Hit, type Section, type Transcript, type Turn } from "@/lib/interviews/transcript";
import { Icon } from "@/components/ui/icons";
import { FoldCard } from "./fold-card";
import { gesture, usePanes } from "./use-panes";

export function TranscriptBlock({ transcripts, onDeleted }: { transcripts: Transcript[]; onDeleted: () => void }) {
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const place = useRef(0);
  const minutes = Math.round(transcripts.reduce((sum, t) => sum + t.durationSeconds, 0) / 60);

  async function remove() {
    if (!confirming) return setConfirming(true);
    for (const t of transcripts) {
      const res = await deleteTranscriptAction(t.id);
      if (!res.ok) return toast.error(res.error);
    }
    toast.success("Transcription supprimée. Tes exercices et tes réponses restent.");
    onDeleted();
  }

  return (
    <FoldCard
      title="Transcription"
      icon="message"
      hint={minutes > 0 ? `${minutes} min` : null}
      open={open}
      onToggle={() => setOpen((o) => !o)}
      actions={
        <button type="button" className={`btn btn-sm ${confirming ? "btn-ghost iv-danger" : "btn-subtle"}`} onClick={() => void remove()} onBlur={() => setConfirming(false)}>
          {confirming ? "Confirmer la suppression" : "Supprimer"}
        </button>
      }
    >
      <Reader transcripts={transcripts} place={place} />
    </FoldCard>
  );
}

const span = (s: Section): [number, number] => [s.turns[0].lines[0].index, s.turns.at(-1)?.lines.at(-1)?.index ?? 0];

function Reader({ transcripts, place }: { transcripts: Transcript[]; place: React.RefObject<number> }) {
  const all = useMemo(() => joinTranscripts(transcripts), [transcripts]);
  const parts = useMemo(() => sections(all), [all]);
  const named = parts.filter((s) => s.moment !== null);
  const { pane, list, current, bring, show } = usePanes({ first: named[0]?.moment?.id ?? null, place });

  const [query, setQuery] = useState("");
  const [at, setAt] = useState(0);
  const wanted = useDeferredValue(query);
  const hits = useMemo(() => searchTranscript(all.lines, wanted), [all, wanted]);
  const searching = wanted.trim().length >= SEARCH_MIN;
  const fieldId = useId();

  // Le résultat choisi vient sous les yeux, dans le volet : la page ne bouge pas.
  useEffect(() => {
    const mark = hits.length ? pane.current?.querySelector<HTMLElement>(`[data-hit="${at}"]`) : null;
    if (mark) show(mark);
  }, [hits, at, pane, show]);

  const step = (by: number) => {
    if (hits.length) setAt((i) => (i + by + hits.length) % hits.length);
  };
  function onKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter") {
      e.preventDefault();
      step(e.shiftKey ? -1 : 1);
    } else if (e.key === "Escape" && query) {
      e.preventDefault();
      e.stopPropagation();
      setQuery("");
    }
  }

  return (
    <>
      <div className="iv-tr-bar">
        <div className="iv-tr-search">
          <Icon name="search" size={15} />
          <input
            id={fieldId}
            type="search"
            className="field-in"
            placeholder="Chercher dans la transcription"
            aria-label="Chercher dans la transcription"
            autoComplete="off"
            spellCheck={false}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setAt(0);
            }}
            onKeyDown={onKey}
          />
        </div>
        {searching ? (
          <div className="iv-tr-found">
            <span role="status">{hits.length ? `${at + 1} sur ${hits.length}` : "Aucun résultat"}</span>
            <button type="button" className="iconbtn" disabled={hits.length < 2} onClick={() => step(-1)} aria-label="Résultat précédent">
              <Icon name="chevron" size={15} className="iv-up" />
            </button>
            <button type="button" className="iconbtn" disabled={hits.length < 2} onClick={() => step(1)} aria-label="Résultat suivant">
              <Icon name="chevron" size={15} />
            </button>
          </div>
        ) : null}
      </div>
      <div className={named.length ? "iv-panes" : "iv-panes solo"}>
        {named.length ? (
          <nav ref={list} className="iv-panes-list" aria-label="Moments de l'entretien">
            {named.map((s) => {
              const m = s.moment!;
              const [from, to] = span(s);
              const found = searching ? hits.filter((h) => h.line >= from && h.line <= to).length : 0;
              return (
                <button
                  key={m.id}
                  type="button"
                  className={`iv-pick${searching && !found ? " off" : ""}`}
                  data-pane-for={m.id}
                  aria-current={current === m.id ? "true" : undefined}
                  onClick={(e) => bring(m.id, gesture(e))}
                >
                  <span className="n">{formatClock(s.at)}</span>
                  <span className="t">{m.title}</span>
                  {found ? <span className="c">{found}<span className="sr-only"> {found > 1 ? "résultats" : "résultat"}</span></span> : null}
                </button>
              );
            })}
          </nav>
        ) : null}
        <div ref={pane} className="iv-panes-body iv-tr" role="region" aria-label="Texte de la transcription" tabIndex={0}>
          {parts.map((s) => (
            <section key={s.moment?.id ?? "start"} className="iv-tr-part" data-pane-id={s.moment?.id}>
              {s.moment ? (
                <h3 tabIndex={-1} data-pane-title>
                  {s.moment.title}
                  <span>{formatClock(s.at)}</span>
                </h3>
              ) : null}
              {s.turns.map((turn) => (
                <TurnText key={turn.lines[0].index} turn={turn} hits={hits} at={at} />
              ))}
            </section>
          ))}
        </div>
      </div>
    </>
  );
}

function TurnText({ turn, hits, at }: { turn: Turn; hits: Hit[]; at: number }) {
  return (
    <div className={`iv-turn ${turn.who}`}>
      <b>{WHO_LABELS[turn.who]}</b>
      <div>
        {paragraphs(turn.lines).map((lines) => (
          <p key={lines[0].index}>
            {lines.map((l, i) => {
              const first = hits.findIndex((h) => h.line === l.index);
              const mine = first < 0 ? [] : hits.filter((h) => h.line === l.index);
              return (
                <span key={l.index}>
                  {i > 0 ? " " : null}
                  {textParts(l.text, mine).map((part, k) =>
                    part.hit === null ? part.text : (
                      <mark key={k} data-hit={first + part.hit} className={first + part.hit === at ? "on" : undefined}>{part.text}</mark>
                    ),
                  )}
                </span>
              );
            })}
          </p>
        ))}
      </div>
    </div>
  );
}
