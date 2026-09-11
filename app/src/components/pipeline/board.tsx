"use client";

import { useEffect, useState, type CSSProperties } from "react";
import {
  DndContext,
  PointerSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragOverEvent,
} from "@dnd-kit/core";
import { toast } from "sonner";
import { Tile, ScoreBadge } from "@/components/ui/atoms";
import {
  APPLICATION_STATUS_LABELS,
  KANBAN_ARCHIVED_STATUSES,
  KANBAN_COLUMNS,
  SPACES,
} from "@/lib/constants";
import { daysSince, formatDateShort, daysUntil } from "@/lib/format";
import { selectTracked, useAppState, useAppStore } from "@/lib/store";
import { useSpace } from "@/lib/space";
import type { ApplicationStatus, OpportunityWithApplication, Space } from "@/lib/types";

const SPACE_LABEL = Object.fromEntries(SPACES.map((s) => [s.id, s.label])) as Record<Space, string>;

const CLOCK = (
  <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7.5v5l3 1.6" />
  </svg>
);
const NOTE_GLYPH = (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7v5l3 2" />
  </svg>
);

function stageAge(o: OpportunityWithApplication): number {
  const a = o.application!;
  return daysSince(a.lastContactAt ?? a.appliedAt ?? o.scrapedAt);
}

// Lieu compact sur les cartes : ville seule (ou « Remote ») pour ne pas
// rogner le nom de l'entreprise dans la colonne étroite.
function shortLoc(o: OpportunityWithApplication): string {
  return o.remote ? "Remote" : o.location.split(",")[0].trim();
}

export function Board() {
  const state = useAppState();
  const store = useAppStore();
  const { space } = useSpace();
  const [overCol, setOverCol] = useState<string | null>(null);
  const [archOpen, setArchOpen] = useState(false);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
  );

  const tracked = selectTracked(state, space);
  const active = tracked.filter((o) =>
    KANBAN_COLUMNS.some((c) => c.statuses.includes(o.application!.status)),
  );
  const archived = tracked.filter((o) =>
    KANBAN_ARCHIVED_STATUSES.includes(o.application!.status),
  );
  const staleCount = active.filter((o) => stageAge(o) > 7).length;

  // [ ] : déplacer la carte active (focus ou modal ouvert) d'une colonne.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const el = e.target as HTMLElement;
      if (el.matches("input, textarea")) return;
      if (e.key !== "[" && e.key !== "]") return;
      const focused = (document.activeElement as HTMLElement)?.closest?.(".card") as HTMLElement | null;
      const id = state.drawerId ?? focused?.dataset.id ?? null;
      if (!id) return;
      const app = state.applications[id];
      if (!app) return;
      const i = KANBAN_COLUMNS.findIndex((c) => c.statuses.includes(app.status));
      const target = KANBAN_COLUMNS[i + (e.key === "]" ? 1 : -1)];
      if (!target) return;
      e.preventDefault();
      store.setStatus(id, target.status);
      toast(`${state.opportunities[id].company} · passé en ${target.label}`);
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [state.drawerId, state.applications, state.opportunities, store]);

  function onDragOver(e: DragOverEvent) {
    setOverCol(e.over ? String(e.over.id) : null);
  }
  function onDragEnd(e: DragEndEvent) {
    setOverCol(null);
    if (!e.over) return;
    const status = String(e.over.id).replace("col-", "") as ApplicationStatus;
    const id = String(e.active.id);
    const app = state.applications[id];
    if (!app || app.status === status) return;
    const col = KANBAN_COLUMNS.find((c) => c.status === status);
    store.setStatus(id, status);
    if (col) toast(`${state.opportunities[id].company} · déplacé vers ${col.label}`);
  }

  return (
    <div className="board-page">
      <div className="board-head">
        <h1>Pipeline</h1>
        <p className="board-note">
          <b>{active.length} candidature{active.length > 1 ? "s" : ""}</b> actives — {SPACE_LABEL[space]}
          {staleCount > 0 ? <> · <b>{staleCount}</b> sans action depuis 7 j+</> : null}
        </p>
        <span className="board-hint">
          glisse les cartes — ou <span className="kbd">[</span> <span className="kbd">]</span> sur la carte active
        </span>
      </div>

      <DndContext id="pipeline-board" sensors={sensors} onDragOver={onDragOver} onDragEnd={onDragEnd}>
        <div className="boardwrap">
          <div className="board">
            {KANBAN_COLUMNS.map((col) => {
              const cards = active.filter((o) => col.statuses.includes(o.application!.status));
              return (
                <Column
                  key={col.status}
                  droppableId={`col-${col.status}`}
                  colorVar={col.colorVar}
                  label={col.label}
                  count={cards.length}
                  over={overCol === `col-${col.status}`}
                >
                  {cards.map((o, i) => (
                    <Card key={o.id} index={i} opp={o} colorVar={col.colorVar} onOpen={() => store.openDrawer(o.id)} />
                  ))}
                </Column>
              );
            })}
          </div>
        </div>
      </DndContext>

      <section className={`arch panel${archOpen ? " open" : ""}`}>
        <button className="arch-head" onClick={() => setArchOpen((v) => !v)} aria-expanded={archOpen}>
          <svg className="chev" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4"><path d="m9 6 6 6-6 6" /></svg>
          Refusés &amp; ghostés <span className="mono">{archived.length}</span>
          <span className="note">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" aria-hidden="true"><line x1="4" y1="9.5" x2="20" y2="9.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /><circle cx="12" cy="15.5" r="2.6" fill="currentColor" opacity="0.55" /></svg>
            passés sous l&apos;horizon — repliés pour garder la vue nette
          </span>
        </button>
        <div className="arch-body">
          {archived.map((o) => (
            <button className="arch-row" key={o.id} onClick={() => store.openDrawer(o.id)}>
              <Tile company={o.company} size={24} />
              <span className="t">{o.title} — {o.company}</span>
              <span className="st-label" style={{ color: "var(--ink-4)" }}>
                <span className="st-dot" style={{ "--st": "var(--st-archived)" } as CSSProperties} />
                {APPLICATION_STATUS_LABELS[o.application!.status]}
              </span>
              <span className="mono">{o.application!.lastContactAt ? formatDateShort(o.application!.lastContactAt) : "—"}</span>
              <span className="score" style={{ "--sc": "var(--st-archived)" } as CSSProperties}>{o.score ?? "—"}</span>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}

function Column({
  droppableId,
  colorVar,
  label,
  count,
  over,
  children,
}: {
  droppableId: string;
  colorVar: string;
  label: string;
  count: number;
  over: boolean;
  children: React.ReactNode;
}) {
  const { setNodeRef } = useDroppable({ id: droppableId });
  return (
    <section
      ref={setNodeRef}
      className={`col-k${over ? " dragover" : ""}`}
      style={{ "--col": colorVar } as CSSProperties}
      aria-label={label}
    >
      <div className="col-head">
        <span className="col-dot" />
        <span className="col-title">{label}</span>
        <span className="col-count">{count}</span>
        <button className="col-menu" aria-label={`Options ${label}`} onClick={() => toast("Options de colonne — bientôt")}>
          <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="1.6" /><circle cx="12" cy="12" r="1.6" /><circle cx="19" cy="12" r="1.6" /></svg>
        </button>
      </div>
      <button className="col-add" aria-label={`Ajouter dans ${label}`} onClick={() => toast("Ajout manuel — bientôt branché")}>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>
        Ajouter
      </button>
      <div className="col-cards">
        {children}
        {count === 0 ? <div className="col-rest-empty">Aucune carte</div> : null}
        <div className="col-empty">Déposer ici</div>
      </div>
    </section>
  );
}

function Card({
  opp,
  index,
  colorVar,
  onOpen,
}: {
  opp: OpportunityWithApplication;
  index: number;
  colorVar: string;
  onOpen: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id: opp.id });
  const app = opp.application!;
  const age = stageAge(opp);
  const note = app.nextAction;
  const noteDu = app.nextActionDate ? daysUntil(app.nextActionDate) : null;
  const noteTone = noteDu === null ? "" : noteDu <= 3 ? "danger" : noteDu <= 7 ? "warn" : "";

  const style: CSSProperties = {
    "--col": colorVar,
    transform: transform ? `translate(${transform.x}px, ${transform.y}px)` : undefined,
    zIndex: isDragging ? 40 : undefined,
    animationDelay: `calc(${Math.min(index, 8)} * var(--t-stagger))`,
  } as CSSProperties;

  return (
    <article
      ref={setNodeRef}
      className={`card list-in${isDragging ? " dragging" : ""}`}
      style={style}
      data-id={opp.id}
      {...attributes}
      {...listeners}
      onClick={onOpen}
      onKeyDown={(e) => { if (e.key === "Enter") onOpen(); }}
      aria-label={`${opp.company}, ${opp.title}, ${opp.score === null ? "pas encore scoré" : `score ${opp.score}`}`}
    >
      <div className="card-title">{opp.title}</div>
      <div className="card-org">
        <Tile company={opp.company} size={24} />
        <span className="co">{opp.company}</span>
        <span className="sep">·</span>
        <span className="loc">{shortLoc(opp)}</span>
      </div>
      {note ? (
        <div className={`card-note ${noteTone}`}>
          {NOTE_GLYPH}
          <span>{note}</span>
        </div>
      ) : null}
      <div className="card-foot">
        <span className="card-age" title="temps dans cette étape">{CLOCK}{age <= 0 ? "auj." : `${age} j`}</span>
        {age > 7 ? <span className="stale">{age} j sans action</span> : null}
        <ScoreBadge score={opp.score} />
      </div>
    </article>
  );
}
