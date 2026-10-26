"use client";

import { venueOf } from "@/lib/user";
import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type FormEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { useSearchParams } from "next/navigation";
import {
  DndContext,
  DragOverlay,
  MouseSensor,
  TouchSensor,
  defaultDropAnimationSideEffects,
  pointerWithin,
  rectIntersection,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
  type DropAnimation,
  type DropAnimationSideEffects,
  type UniqueIdentifier,
} from "@dnd-kit/core";
import { toast } from "sonner";
import { ScoreBadge, Tile, useEntrance } from "@/components/ui/atoms";
import { OfferLink, offerRowHandlers } from "@/components/ui/offer-link";
import { DropMenu, useClickOutside } from "@/components/reseau/ui";
import {
  APPLICATION_STATUS_LABELS,
  isProvisionalScore,
  KANBAN_ARCHIVED_STATUSES,
  KANBAN_COLUMNS,
  SPACE_IDS,
  SPACE_LABELS,
  type KanbanColumn,
} from "@/lib/constants";
import { daysSince, formatDateShort, daysUntil, referenceNowMs } from "@/lib/format";
import { KANBAN_OF_STEP, STEP_LABELS, currentStepOf, fmtDay, nextActionFor } from "@/lib/timeline";
import { selectTracked, useAppState, useAppStore, withStatus } from "@/lib/store";
import { useSpace } from "@/lib/space";
import { otherSpacesWithApplications } from "@/lib/pipeline-spaces";
import {
  buildLanes,
  isColumn,
  landingIndex,
  LANE_MODES,
  laneIdOf,
  limitOf,
  WIP_LIMIT_MAX,
  wipState,
  withCollapsed,
  withLaneOpen,
  withLimit,
  type Lane,
  type WipState,
} from "@/lib/pipeline-board";
import type { ApplicationStatus, OpportunityWithApplication, Space } from "@/lib/types";
import { SendQueue } from "./send-queue";
import { ProcessMenu } from "./process-menu";
import { IN_PROCESS_BADGE, processLine, processOf } from "@/lib/company-process";
import { EXPIRED_BADGE, expiryHeadline } from "@/lib/offer-health";
import { Icon } from "@/components/ui/icons";
import { PageTools } from "@/components/shell/topbar";


// Glyphe « horloge » de l'âge dans l'étape.
const CLOCK = (
  <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7.5v5l3 1.6" />
  </svg>
);
const CHEVRON = (
  <svg className="chev" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true">
    <path d="m9 6 6 6-6 6" />
  </svg>
);

/**
 * Courbe et durées des deux trajets lancés par script (la dépose, le glissement des
 * voisines) : lues dans tokens.css, qui fait foi — jamais recopiées ici.
 */
function motionTokens(): { ease: string; drop: number; settle: number } {
  const css = getComputedStyle(document.documentElement);
  // Une durée CSS, en millisecondes : le build réécrit « 220ms » en « .22s ».
  const ms = (name: string) => {
    const value = css.getPropertyValue(name).trim();
    const n = parseFloat(value) || 0;
    return value.endsWith("ms") ? n : n * 1000;
  };
  return { ease: css.getPropertyValue("--ease").trim() || "ease-out", drop: ms("--t-drop"), settle: ms("--t-med") };
}

/**
 * La carte tenue en main rejoint sa place à plat : la couche qui la porte file vers la
 * vraie carte (cachée le temps du trajet) pendant que l'inclinaison et l'ombre retombent
 * (`[data-dropping]`, globals.css).
 */
const landFlat: DropAnimationSideEffects = (args) => {
  args.dragOverlay.node.setAttribute("data-dropping", "");
  const restore = defaultDropAnimationSideEffects({ styles: { active: { opacity: "0" } } })(args);
  return () => {
    restore?.();
    args.dragOverlay.node.removeAttribute("data-dropping");
  };
};

/** La colonne sous le pointeur ; entre deux colonnes, celle que la carte recouvre le plus. */
const underPointer: CollisionDetection = (args) => {
  const hit = pointerWithin(args);
  return hit.length > 0 ? hit : rectIntersection(args);
};

function columnOf(status: ApplicationStatus): KanbanColumn | undefined {
  return KANBAN_COLUMNS.find((c) => c.statuses.includes(status));
}
function inColumn(col: KanbanColumn, o: OpportunityWithApplication): boolean {
  return col.statuses.includes(o.application!.status);
}
function columnOfDroppable(id: UniqueIdentifier | undefined): KanbanColumn | undefined {
  return KANBAN_COLUMNS.find((c) => `col-${c.status}` === String(id));
}

function subscribeReducedMotion(notify: () => void): () => void {
  const media = window.matchMedia("(prefers-reduced-motion: reduce)");
  media.addEventListener("change", notify);
  return () => media.removeEventListener("change", notify);
}
/** Mouvement réduit demandé : ce que le CSS ne coupe pas (animations lancées par script) s'y plie. */
function useReducedMotion(): boolean {
  return useSyncExternalStore(
    subscribeReducedMotion,
    () => window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    () => false,
  );
}

const noSubscription = () => () => {};
/** Vrai une fois dans le navigateur : la couche de la carte tenue en main vit dans `body`. */
function useMounted(): boolean {
  return useSyncExternalStore(noSubscription, () => true, () => false);
}

function stageAge(o: OpportunityWithApplication): number {
  const a = o.application!;
  return daysSince(a.lastContactAt ?? a.appliedAt ?? o.scrapedAt);
}

// Lieu compact sur les cartes : ville seule (ou « Remote ») pour ne pas
// rogner le nom de l'entreprise dans la colonne étroite.
function shortLoc(o: OpportunityWithApplication): string {
  return o.remote ? "Remote" : o.location.split(/[,;|]/)[0].trim();
}

function plural(n: number): string {
  return `${n} candidature${n > 1 ? "s" : ""}`;
}

/** L'état d'une limite, en un mot : le même pour le lecteur d'écran et le message de dépose. */
const WIP_WORD: Record<WipState, string> = { none: "", under: "non atteinte", reached: "atteinte", over: "dépassée" };

/** Ce que dit le compteur d'une colonne à qui ne le voit pas. */
function countLabel(count: number, limit: number | null, wip: WipState): string {
  return limit === null ? plural(count) : `${plural(count)}, limite d'en-cours de ${limit} ${WIP_WORD[wip]}`;
}

/** Une carte saisie : sa colonne et son couloir de départ, la colonne survolée. */
interface Drag {
  id: string;
  from: ApplicationStatus;
  lane: string;
  over: ApplicationStatus | null;
  /** Là où elle est tenue (en % de la carte) : elle s'incline autour de ce point, pas de son centre. */
  origin: string;
}

/** Le point de saisie, en pourcentage du rectangle de la carte (son centre si on ne sait pas). */
function gripOf(event: Event, rect: { left: number; top: number; width: number; height: number } | null): string {
  const point = "touches" in event ? (event as TouchEvent).touches[0] : (event as MouseEvent);
  if (!rect || !point || typeof point.clientX !== "number") return "50% 50%";
  const pct = (v: number) => `${Math.round(Math.min(1, Math.max(0, v)) * 100)}%`;
  return `${pct((point.clientX - rect.left) / rect.width)} ${pct((point.clientY - rect.top) / rect.height)}`;
}

/** Où étaient les cartes quand celle qu'on tenait a été lâchée, pour faire glisser celles que cela déplace. */
interface Release {
  /** La carte lâchée : elle, c'est la couche tenue en main qui la ramène. */
  held: string;
  /** La colonne où elle doit arriver ; `null` : elle reprend sa place (annulation, dépose sans effet). */
  into: ApplicationStatus | null;
  at: number;
  rects: Map<string, DOMRect>;
}

export function Board() {
  const state = useAppState();
  const store = useAppStore();
  const { space, setSpace } = useSpace();
  const prefs = state.pipelinePrefs;
  const [drag, setDrag] = useState<Drag | null>(null);
  const [archOpen, setArchOpen] = useState(false);
  /** Colonne repliée qui vient de recevoir une carte : son compteur le marque un instant. */
  const [received, setReceived] = useState<ApplicationStatus | null>(null);
  // Entrée des cartes au premier montage seulement (un déplacement de colonne ne ré-anime pas).
  const entering = useEntrance();
  const reduced = useReducedMotion();
  const mounted = useMounted();
  const boardRef = useRef<HTMLDivElement>(null);
  // Sidebar → `/pipeline?col=<étape>` : la colonne demandée se montre (bandes empilées : on y défile)
  // et se signale un instant. Rien d'écrit dans les réglages du compte.
  const focusCol = useSearchParams().get("col");
  useEffect(() => {
    if (!isColumn(focusCol)) return;
    const el = boardRef.current?.querySelector<HTMLElement>(`[data-col="${focusCol}"]`);
    if (!el) return;
    el.scrollIntoView({ block: "nearest", inline: "nearest" });
    el.classList.add("col-focus");
    const t = setTimeout(() => el.classList.remove("col-focus"), 1600);
    return () => {
      clearTimeout(t);
      el.classList.remove("col-focus");
    };
  }, [focusCol]);
  const release = useRef<Release | null>(null);
  /** Élément à focaliser au prochain rendu (la carte déplacée au clavier, une colonne repliée ou dépliée). */
  const focusNext = useRef<string | null>(null);

  // Souris : dès 5 px. Doigt : appui long, pour que faire défiler la page ne saisisse rien.
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 6 } }),
  );

  const mode = prefs.lanes;
  // Couloirs par espace : tous les espaces sur un seul tableau, plutôt qu'un tableau par espace.
  const shown = mode === "space" ? SPACE_IDS.flatMap((s) => selectTracked(state, s)) : selectTracked(state, space);
  const active = shown.filter((o) => columnOf(o.application!.status));
  const archived = shown.filter((o) => KANBAN_ARCHIVED_STATUSES.includes(o.application!.status));
  const staleCount = active.filter((o) => stageAge(o) > 7).length;
  // Aucune carte : pas de couloirs à montrer, le tableau simple et ses colonnes vides.
  const view = active.length === 0 ? "none" : mode;
  // « Replié par défaut » se décide à l'arrivée sur la vue : un couloir ouvert ne se replie
  // pas tout seul parce qu'une de ses cartes est partie.
  const firstLook = useMemo(
    () => Object.fromEntries(buildLanes(view, active, space).map((l) => [l.id, l.open])),
    [view, space], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const lanes = buildLanes(view, active, space, { ...firstLook, ...prefs.laneOpen });
  const order = active.map((o) => o.id);
  const collapsed = new Set(prefs.collapsed);
  const firstOpen = KANBAN_COLUMNS.findIndex((c) => !collapsed.has(c.status));
  const today = new Date(referenceNowMs()).toISOString().slice(0, 10);
  // Espace vide mais candidatures ailleurs : on le dit et on bascule en un clic.
  const elsewhere = mode !== "space" && shown.length === 0
    ? otherSpacesWithApplications(state, space).map((s) => ({ ...s, label: SPACE_LABELS[s.id] }))
    : [];
  const dragged = drag ? active.find((o) => o.id === drag.id) ?? null : null;

  // Une colonne compte ce qu'elle montre : l'espace courant, ou tous les espaces avec les couloirs par espace.
  const countOf = (col: KanbanColumn) => active.filter((o) => inColumn(col, o)).length;
  const dropAnimation = useMemo<DropAnimation | null>(() => {
    if (reduced || !mounted) return null;
    const { ease, drop } = motionTokens();
    return { duration: drop, easing: ease, sideEffects: landFlat };
  }, [reduced, mounted]);

  // Ce que dnd-kit annonce : en français, avec le nom de la candidature et de la colonne.
  const accessibility = useMemo(() => {
    const card = (id: UniqueIdentifier) => {
      const o = state.opportunities[String(id)];
      return o ? `${o.company}, ${o.title}` : "Candidature";
    };
    const col = (over: { id: UniqueIdentifier } | null) => columnOfDroppable(over?.id)?.label;
    return {
      // Seul le pointeur glisse ; au clavier, ce sont [ et ] (dnd-kit promet par défaut une barre d'espace).
      screenReaderInstructions: {
        draggable: "Au clavier, les touches crochet ouvrant et crochet fermant déplacent la candidature active d'une colonne.",
      },
      announcements: {
        onDragStart: ({ active: a }: { active: { id: UniqueIdentifier } }) => `${card(a.id)} : saisie.`,
        onDragOver: ({ active: a, over }: { active: { id: UniqueIdentifier }; over: { id: UniqueIdentifier } | null }) =>
          col(over) ? `${card(a.id)} : au-dessus de la colonne ${col(over)}.` : `${card(a.id)} : hors de toute colonne.`,
        onDragEnd: ({ active: a, over }: { active: { id: UniqueIdentifier }; over: { id: UniqueIdentifier } | null }) =>
          col(over) ? `${card(a.id)} : déposée dans la colonne ${col(over)}.` : `${card(a.id)} : relâchée, elle reprend sa place.`,
        onDragCancel: ({ active: a }: { active: { id: UniqueIdentifier } }) => `${card(a.id)} : déplacement annulé, elle reprend sa place.`,
      },
    };
  }, [state.opportunities]);

  /** Change le statut et dit où en est la limite de la colonne d'arrivée. */
  function move(id: string, col: KanbanColumn, verb: string) {
    const limit = limitOf(prefs, col.status);
    const count = countOf(col) + 1;
    store.setStatus(id, col.status);
    // Le compteur passe en ambre : le message le dit aussi (il est lu par les lecteurs d'écran).
    const wip = wipState(count, limit);
    const limitNote = wip === "reached" || wip === "over" ? ` · limite d'en-cours ${WIP_WORD[wip]} (${count}/${limit})` : "";
    toast(`${state.opportunities[id].company} · ${verb} ${col.label}${limitNote}`);
  }

  // [ ] : déplacer la carte active (focus ou modal ouvert) d'une colonne. Un seul abonnement
  // pour la vie de la page ; il appelle la règle du dernier rendu.
  const onKeyRef = useRef<(e: KeyboardEvent) => void>(() => {});
  useEffect(() => {
    onKeyRef.current = function onKey(e: KeyboardEvent) {
      const el = e.target as HTMLElement;
      if (el.matches("input, textarea")) return;
      if (e.key !== "[" && e.key !== "]") return;
      const focused = (document.activeElement as HTMLElement)?.closest?.(".card") as HTMLElement | null;
      const id = state.drawerId ?? focused?.dataset.id ?? null;
      if (!id) return;
      const app = state.applications[id];
      if (!app) return;
      const i = KANBAN_COLUMNS.findIndex((c) => c === columnOf(app.status));
      const target = KANBAN_COLUMNS[i + (e.key === "]" ? 1 : -1)];
      if (!target) return;
      e.preventDefault();
      // La carte change de colonne : elle garde le focus, pour enchaîner (repliée, c'est sa colonne qui le prend).
      if (focused) focusNext.current = collapsed.has(target.status) ? `[data-col="${target.status}"] .rail-btn` : `.card[data-id="${id}"]`;
      move(id, target, "passé en");
    };
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => onKeyRef.current(e);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    const selector = focusNext.current;
    if (!selector) return;
    focusNext.current = null;
    boardRef.current?.querySelector<HTMLElement>(selector)?.focus();
  });

  // Après un lâcher (dépose, annulation, dépose sans effet) : l'emplacement ouvert se referme
  // et la carte partie libère sa place — les cartes que cela déplace glissent jusqu'à leur
  // nouvelle place au lieu d'y sauter (transform seul, hors mise en page).
  useLayoutEffect(() => {
    const before = release.current;
    if (!before || drag) return;
    if (before.into) {
      // Pas encore rangée dans sa nouvelle colonne : au rendu suivant (jamais avec un relevé périmé).
      const status = state.applications[before.held]?.status;
      const landed = status !== undefined && columnOf(status)?.status === before.into;
      if (!landed && performance.now() - before.at < 500) return;
    }
    release.current = null;
    const { ease, settle } = motionTokens();
    for (const [id, was] of before.rects) {
      if (id === before.held) continue;
      const el = boardRef.current?.querySelector<HTMLElement>(`.card[data-id="${id}"]`);
      if (!el) continue;
      const now = el.getBoundingClientRect();
      const dx = was.left - now.left;
      const dy = was.top - now.top;
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1) continue;
      el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], { duration: settle, easing: ease });
    }
  });

  // L'emplacement s'ouvre au rang où la carte sera rangée — parfois hors de vue, dans une
  // colonne qui défile : une fois ouvert, la colonne l'amène en vue.
  const overColumn = drag && drag.over !== drag.from ? drag.over : null;
  useEffect(() => {
    if (!overColumn) return;
    const slot = boardRef.current?.querySelector<HTMLElement>(".card-slot[data-open]");
    const cell = slot?.parentElement;
    if (!slot || !cell) return;
    const reveal = () => {
      const s = slot.getBoundingClientRect();
      const c = cell.getBoundingClientRect();
      const dy = s.bottom > c.bottom ? s.bottom - c.bottom : s.top < c.top ? s.top - c.top : 0;
      if (dy !== 0) cell.scrollBy({ top: dy, behavior: reduced ? "auto" : "smooth" });
    };
    reveal();
    slot.addEventListener("transitionend", reveal);
    return () => slot.removeEventListener("transitionend", reveal);
  }, [overColumn, reduced]);

  useEffect(() => {
    if (!received) return;
    const t = setTimeout(() => setReceived(null), 160);
    return () => clearTimeout(t);
  }, [received]);

  function onDragStart(e: DragStartEvent) {
    const id = String(e.active.id);
    const opp = active.find((o) => o.id === id);
    const from = opp ? columnOf(opp.application!.status) : undefined;
    if (!opp || !from) return;
    // Un glissement d'après dépose encore en route fausserait les mesures de cette saisie
    // (celles de dnd-kit viennent juste après cet appel).
    for (const el of boardRef.current?.querySelectorAll<HTMLElement>(".card[data-id]") ?? []) {
      for (const running of el.getAnimations()) if (!(running instanceof CSSAnimation)) running.finish();
    }
    const held = boardRef.current?.querySelector<HTMLElement>(`.card[data-id="${id}"]`)?.getBoundingClientRect() ?? null;
    setDrag({ id, from: from.status, lane: laneIdOf(view, opp), over: from.status, origin: gripOf(e.activatorEvent, held) });
  }
  function onDragOver(e: DragOverEvent) {
    const over = columnOfDroppable(e.over?.id)?.status ?? null;
    setDrag((d) => (d && d.over !== over ? { ...d, over } : d));
  }
  /** La carte est lâchée : relève où sont les cartes, pour le glissement qui suit (rien en mouvement réduit). */
  function letGo(held: string, into: ApplicationStatus | null) {
    setDrag(null);
    if (reduced || !boardRef.current) return;
    const rects = new Map<string, DOMRect>();
    for (const el of boardRef.current.querySelectorAll<HTMLElement>(".card[data-id]")) {
      rects.set(el.dataset.id!, el.getBoundingClientRect());
    }
    release.current = { held, into, at: performance.now(), rects };
  }
  function onDragEnd(e: DragEndEvent) {
    const d = drag;
    if (!d) return;
    const col = columnOfDroppable(e.over?.id);
    // Hors de toute colonne, ou dans la sienne : la carte reprend sa place, rien ne change.
    if (!col || col.status === d.from || !state.applications[d.id]) return letGo(d.id, null);
    letGo(d.id, col.status);
    if (collapsed.has(col.status)) setReceived(col.status);
    move(d.id, col, "déplacé vers");
  }
  function onDragCancel() {
    if (drag) letGo(drag.id, null);
  }

  function toggleColumn(status: ApplicationStatus, fold: boolean) {
    focusNext.current = fold ? `[data-col="${status}"] .rail-btn` : `[data-col="${status}"] .col-more`;
    store.setPipelinePrefs(withCollapsed(prefs, status, fold));
  }

  // Rangées des couloirs : 1 = en-têtes des colonnes, puis 2 par couloir (son en-tête, ses cellules).
  const boardStyle = {
    gridTemplateColumns: KANBAN_COLUMNS.map((c) => (collapsed.has(c.status) ? "var(--rail-w)" : "minmax(var(--col-min), 1fr)")).join(" "),
    "--lane-rows": 2 * lanes.length,
  } as CSSProperties;

  return (
    <main className="board-page">
      <div className="board-scroll">
        <div className="board-head">
          <h1>Pipeline</h1>
          <p className="board-note">
            <b>{plural(active.length)}</b> active{active.length > 1 ? "s" : ""} — {mode === "space" ? "tous les espaces" : SPACE_LABELS[space]}
            {staleCount > 0 ? <> · <b>{staleCount}</b> sans action depuis 7 j+</> : null}
          </p>
          <div className="board-tools">
            <ProcessMenu />
            <DropMenu
              label="Couloirs"
              value={mode}
              options={LANE_MODES}
              onChange={(lanes) => store.setPipelinePrefs({ ...prefs, lanes })}
              isDefault={mode === "none"}
              align="right"
            />
            <PageTools scan={false} />
          </div>
        </div>

        {elsewhere.length > 0 ? (
          <div className="board-empty panel">
            <span>Aucune candidature dans {SPACE_LABELS[space]}.</span>
            {elsewhere.map((s) => (
              <button key={s.id} className="btn btn-ghost btn-sm" onClick={() => setSpace(s.id)}>
                {plural(s.count)} dans {s.label} — y aller
              </button>
            ))}
          </div>
        ) : null}

        {/* La Wishlist que le copilote sait ouvrir : à enchaîner une par une. */}
        <SendQueue tracked={active} />

        <DndContext
          id="pipeline-board"
          sensors={sensors}
          collisionDetection={underPointer}
          onDragStart={onDragStart}
          onDragOver={onDragOver}
          onDragEnd={onDragEnd}
          onDragCancel={onDragCancel}
          accessibility={accessibility}
        >
          <div className="boardwrap">
            <div
              className="board"
              ref={boardRef}
              style={boardStyle}
              data-lanes={view === "none" ? undefined : view}
              data-dragging={drag ? "" : undefined}
            >
              {view === "none"
                ? null
                : lanes.map((lane, k) => (
                    <LaneToggle
                      key={lane.id}
                      className="lane-head"
                      lane={lane}
                      style={{ gridRow: 2 + 2 * k, gridColumn: `${Math.max(firstOpen, 0) + 1} / -1` }}
                      onToggle={() => store.setPipelinePrefs(withLaneOpen(prefs, lane.id, !lane.open))}
                    />
                  ))}
              {KANBAN_COLUMNS.map((col, i) => {
                const count = countOf(col);
                const limit = limitOf(prefs, col.status);
                const folded = collapsed.has(col.status);
                return (
                  <Column
                    key={col.status}
                    col={col}
                    index={i}
                    space={space}
                    count={count}
                    limit={limit}
                    folded={folded}
                    // Toujours une colonne ouverte : cinq étiquettes ne font pas un tableau.
                    canFold={collapsed.size < KANBAN_COLUMNS.length - 1}
                    over={drag?.over === col.status}
                    received={received === col.status}
                    onFold={(fold) => toggleColumn(col.status, fold)}
                    onLimit={(next) => store.setPipelinePrefs(withLimit(prefs, col.status, next))}
                  >
                    {folded
                      ? null
                      : lanes.map((lane, k) => {
                          const cards = lane.cards.filter((o) => inColumn(col, o));
                          // L'emplacement de dépose : dans le couloir de la carte, au rang où le tableau la rangera.
                          const slotAt =
                            dragged && drag && drag.from !== col.status && drag.lane === lane.id
                              ? landingIndex(order, cards.map((o) => o.id), drag.id)
                              : -1;
                          const slot =
                            slotAt >= 0 && dragged ? (
                              <div className="card-slot" key="slot" data-open={drag?.over === col.status ? "" : undefined} aria-hidden="true" inert>
                                <div>
                                  <CardFace
                                    opp={{ ...dragged, application: withStatus(dragged.application!, col.status, today) }}
                                    colorVar={col.colorVar}
                                  />
                                </div>
                              </div>
                            ) : null;
                          const items: ReactNode[] = cards.map((o, i) => (
                            <Card
                              key={o.id}
                              index={i}
                              entering={entering}
                              opp={o}
                              colorVar={col.colorVar}
                              held={drag?.id === o.id ? (drag.over === col.status ? "here" : "away") : null}
                              onOpen={() => store.openDrawer(o.id)}
                            />
                          ));
                          if (slot) items.splice(slotAt, 0, slot);
                          return (
                            <LaneCell
                              key={lane.id}
                              lane={lane}
                              column={col.label}
                              row={view === "none" ? undefined : 3 + 2 * k}
                              count={cards.length}
                              target={slotAt >= 0 && drag?.over === col.status}
                              onToggle={() => store.setPipelinePrefs(withLaneOpen(prefs, lane.id, !lane.open))}
                            >
                              {items}
                            </LaneCell>
                          );
                        })}
                  </Column>
                );
              })}
            </div>
          </div>
          {mounted
            ? createPortal(
                <DragOverlay className="drag-layer" style={{ zIndex: "var(--z-drag)" }} dropAnimation={dropAnimation}>
                  {dragged ? (
                    <div className="lift-box" aria-hidden="true" inert>
                      <CardFace opp={dragged} colorVar={columnOf(dragged.application!.status)!.colorVar} className="lifted" origin={drag?.origin} />
                    </div>
                  ) : null}
                </DragOverlay>,
                document.body,
              )
            : null}
        </DndContext>

        <section className={`arch panel${archOpen ? " open" : ""}`}>
          <button className="arch-head" onClick={() => setArchOpen((v) => !v)} aria-expanded={archOpen}>
            {CHEVRON}
            Refusés et sans nouvelles <span className="mono">{archived.length}</span>
          </button>
          <div className="arch-body">
            {archived.map((o) => (
              <div
                className="arch-row has-olink"
                key={o.id}
                tabIndex={0}
                {...offerRowHandlers(o.id, () => store.openDrawer(o.id))}
              >
                <Tile company={o.company} size={24} />
                <span className="t"><OfferLink id={o.id} url={o.url} stretch focusable={false}>{o.title}</OfferLink> — {o.company}</span>
                <span className="st-label">
                  <span className="st-dot" style={{ "--st": "var(--st-archived)" } as CSSProperties} />
                  {APPLICATION_STATUS_LABELS[o.application!.status]}
                </span>
                <span className="mono">{o.application!.lastContactAt ? formatDateShort(o.application!.lastContactAt) : "—"}</span>
                <span className="score" style={{ "--sc": "var(--st-archived)" } as CSSProperties}>{o.score ?? "—"}</span>
              </div>
            ))}
          </div>
        </section>
      </div>
    </main>
  );
}

/**
 * L'en-tête d'un couloir : il se replie et se déplie. Deux habillages du même bouton — la
 * ligne qui traverse le tableau (colonnes côte à côte) et l'étiquette dans chaque bande
 * (colonnes empilées) ; le CSS n'en montre qu'un.
 */
function LaneToggle({
  lane,
  className,
  style,
  count = lane.cards.length,
  onToggle,
}: {
  lane: Lane<OpportunityWithApplication>;
  className: string;
  style?: CSSProperties;
  count?: number;
  onToggle: () => void;
}) {
  // Replié, le couloir dit encore où sont ses cartes.
  const summary = KANBAN_COLUMNS.map((c) => ({
    label: c.label,
    n: lane.cards.filter((o) => inColumn(c, o)).length,
  })).filter((c) => c.n > 0);
  return (
    <div className={`${className}${lane.open ? " open" : ""}`} style={style} data-empty={count === 0 ? "" : undefined}>
      <button type="button" aria-expanded={lane.open} onClick={onToggle}>
        {CHEVRON}
        <span className="lane-name">{lane.label}</span>
        {lane.hint ? <span className="lane-hint mono">{lane.hint}</span> : null}
        <span className="lane-count mono">
          {count}
          <span className="sr-only"> candidature{count > 1 ? "s" : ""}</span>
        </span>
      </button>
      {lane.open ? null : (
        <span className="lane-sum">{summary.map((c) => `${c.label} ${c.n}`).join(" · ")}</span>
      )}
      <span className="lane-rule" aria-hidden="true" />
    </div>
  );
}

/** Une cellule du tableau : les cartes d'une colonne dans un couloir (un seul couloir sans couloirs). */
function LaneCell({
  lane,
  column,
  row,
  count,
  target,
  onToggle,
  children,
}: {
  lane: Lane<OpportunityWithApplication>;
  column: string;
  row: number | undefined;
  count: number;
  target: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  const laned = row !== undefined;
  return (
    <>
      {laned ? <LaneToggle className="lane-tag" lane={lane} count={count} onToggle={onToggle} /> : null}
      {lane.open ? (
        <div
          className="col-cards"
          style={laned ? { gridRow: row } : undefined}
          data-target={target ? "" : undefined}
          role={laned ? "group" : undefined}
          aria-label={laned ? `${column}, ${lane.label}` : undefined}
        >
          {children}
          {count === 0 && !laned ? <div className="col-rest-empty">Aucune candidature</div> : null}
        </div>
      ) : null}
    </>
  );
}

function Column({
  col,
  index,
  space,
  count,
  limit,
  folded,
  canFold,
  over,
  received,
  onFold,
  onLimit,
  children,
}: {
  col: KanbanColumn;
  /** Rang de la colonne : sa piste dans la grille (les en-têtes de couloir la traversent). */
  index: number;
  space: Space;
  count: number;
  limit: number | null;
  folded: boolean;
  canFold: boolean;
  over: boolean;
  received: boolean;
  onFold: (fold: boolean) => void;
  onLimit: (limit: number | null) => void;
  children: ReactNode;
}) {
  const { setNodeRef } = useDroppable({ id: `col-${col.status}` });
  const [adding, setAdding] = useState(false);
  const wip = wipState(count, limit);
  const spoken = countLabel(count, limit, wip);
  const counter = (
    <span className="col-count" data-wip={wip === "none" ? undefined : wip} title={spoken} aria-hidden="true">
      {count}
      {limit !== null ? `/${limit}` : null}
    </span>
  );
  const shared = {
    ref: setNodeRef,
    style: { "--col": col.colorVar, gridColumn: index + 1 } as CSSProperties,
    "data-col": col.status,
    "data-received": received ? "" : undefined,
    "aria-label": col.label,
  };

  // Repliée : une étiquette et son compteur. Elle reçoit toujours les cartes qu'on y dépose.
  if (folded) {
    return (
      <section {...shared} className={`col-k rail${over ? " dragover" : ""}`}>
        <button type="button" className="rail-btn" aria-expanded={false} aria-label={`Déplier la colonne ${col.label} : ${spoken}`} onClick={() => onFold(false)}>
          <span className="rail-in">
            <span className="col-dot" />
            {counter}
            <span className="rail-label">{col.label}</span>
            {CHEVRON}
          </span>
        </button>
      </section>
    );
  }

  return (
    <section {...shared} className={`col-k${over ? " dragover" : ""}`}>
      <div className="col-top">
        <div className="col-head">
          <span className="col-dot" />
          <h2 className="col-title">{col.label}</h2>
          {counter}
          <span className="sr-only">{spoken}</span>
          <span className="col-tools">
            {canFold ? (
              <button type="button" className="col-tool col-fold" aria-label={`Replier la colonne ${col.label}`} onClick={() => onFold(true)}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 15 6-6 6 6" /></svg>
              </button>
            ) : null}
            <ColumnMenu label={col.label} limit={limit} canFold={canFold} onLimit={onLimit} onFold={() => onFold(true)} />
          </span>
        </div>
        {adding ? (
          <AddCardForm label={col.label} status={col.status} space={space} onClose={() => setAdding(false)} />
        ) : (
          <button className="col-add" aria-label={`Ajouter une candidature dans ${col.label}`} onClick={() => setAdding(true)}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
            <span>Ajouter</span>
          </button>
        )}
      </div>
      {children}
    </section>
  );
}

/**
 * Réglages d'une colonne : sa limite d'en-cours (elle prévient, elle ne bloque rien) et
 * le repli. Petit panneau sous l'en-tête, fermé par Échap ou un clic ailleurs.
 */
function ColumnMenu({
  label,
  limit,
  canFold,
  onLimit,
  onFold,
}: {
  label: string;
  limit: number | null;
  canFold: boolean;
  onLimit: (limit: number | null) => void;
  onFold: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const ref = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const id = useId();
  useClickOutside(ref, () => setOpen(false), open);

  useEffect(() => {
    if (!open) return;
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [open]);

  function toggle() {
    if (!open) setDraft(limit === null ? "" : String(limit));
    setOpen((v) => !v);
  }
  function close() {
    setOpen(false);
    triggerRef.current?.focus();
  }
  function setLimitText(value: string) {
    const digits = value.replace(/\D/g, "").slice(0, 2);
    setDraft(digits);
    const n = Number(digits);
    // Champ vide : aucune limite. Zéro n'est pas une limite : on attend le chiffre suivant.
    if (digits === "") onLimit(null);
    else if (n >= 1 && n <= WIP_LIMIT_MAX) onLimit(n);
  }

  return (
    <div
      className="col-dd"
      ref={ref}
      onKeyDown={(e) => {
        if (e.key !== "Escape" || !open) return;
        e.stopPropagation();
        close();
      }}
      // Le focus quitte le panneau (Tab) : il se referme, comme au clic ailleurs.
      onBlur={(e) => {
        if (open && !e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        className="col-tool col-more"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`Réglages de la colonne ${label}`}
        onClick={toggle}
      >
        <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.7" /><circle cx="12" cy="12" r="1.7" /><circle cx="19" cy="12" r="1.7" /></svg>
      </button>
      {open ? (
        <div className="col-menu" role="dialog" aria-label={`Réglages de la colonne ${label}`}>
          <label htmlFor={id}>Limite d&apos;en-cours</label>
          <div className="col-menu-row">
            <input
              id={id}
              ref={inputRef}
              className="field-in mono"
              inputMode="numeric"
              autoComplete="off"
              placeholder="Aucune"
              value={draft}
              aria-describedby={`${id}-hint`}
              onChange={(e) => setLimitText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== "Enter") return;
                // preventDefault : le keypress qui suit irait au bouton qui reprend le focus, et rouvrirait le panneau.
                e.preventDefault();
                close();
              }}
            />
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              disabled={limit === null}
              onClick={() => {
                setLimitText("");
                // Le bouton se désactive : le focus repart dans le champ, sinon il se perd (et Échap avec).
                inputRef.current?.focus();
              }}
            >
              Retirer
            </button>
          </div>
          <p id={`${id}-hint`}>Atteinte, le compteur passe en ambre. Rien n&apos;est bloqué.</p>
          {canFold ? (
            <button
              type="button"
              className="col-menu-item"
              onClick={() => {
                setOpen(false);
                onFold();
              }}
            >
              Replier la colonne
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/**
 * Ajout manuel : une annonce vue ailleurs (cooptation, mail, site carrière)
 * entre directement dans la colonne. L'offre naît côté serveur (source
 * « Ajout manuel », pas encore scorée — le prochain rattrapage la notera) ;
 * si le scraper la connaît déjà, c'est cette annonce-là qui est suivie.
 */
function AddCardForm({
  label,
  status,
  space,
  onClose,
}: {
  label: string;
  status: ApplicationStatus;
  space: Space;
  onClose: () => void;
}) {
  const store = useAppStore();
  const [title, setTitle] = useState("");
  const [company, setCompany] = useState("");
  const [url, setUrl] = useState("");
  const [location, setLocation] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const firstRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    firstRef.current?.focus();
  }, []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (pending) return;
    if (!title.trim() || !company.trim()) {
      setError("Titre et entreprise obligatoires.");
      return;
    }
    setPending(true);
    setError(null);
    try {
      const opp = await store.addManual({ title, company, url, location, space, status });
      toast(`${opp.company} · ajouté dans ${label}`, {
        action: { label: "Ouvrir", onClick: () => store.openDrawer(opp.id) },
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setPending(false);
    }
  }

  return (
    <form
      className="col-addform"
      onSubmit={submit}
      onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } }}
      aria-label={`Ajouter une candidature dans ${label}`}
    >
      {/* Le placeholder n'est pas un libellé : chaque champ porte son aria-label. */}
      <input ref={firstRef} className="field-in" aria-label="Intitulé du poste (obligatoire)" placeholder="Intitulé du poste *" value={title} onChange={(e) => setTitle(e.target.value)} required aria-invalid={error ? true : undefined} aria-describedby={error ? "col-add-err" : undefined} />
      <input className="field-in" aria-label="Entreprise (obligatoire)" placeholder="Entreprise *" value={company} onChange={(e) => setCompany(e.target.value)} required aria-invalid={error ? true : undefined} aria-describedby={error ? "col-add-err" : undefined} />
      <input className="field-in" aria-label="Lien de l'annonce" placeholder="Lien de l'annonce" inputMode="url" value={url} onChange={(e) => setUrl(e.target.value)} />
      <input className="field-in" aria-label="Lieu (ou Remote)" placeholder="Lieu (ou Remote)" value={location} onChange={(e) => setLocation(e.target.value)} />
      {error ? <p className="err" role="alert" id="col-add-err">{error}</p> : null}
      <p className="hint">Dans {SPACE_LABELS[space]}. Offre pas encore notée : elle le sera au prochain rattrapage.</p>
      <div className="row">
        <button type="button" className="btn btn-ghost btn-sm" onClick={onClose} disabled={pending}>Annuler</button>
        <button type="submit" className="btn btn-primary btn-sm" disabled={pending}>{pending ? "Ajout…" : "Ajouter la candidature"}</button>
      </div>
    </form>
  );
}

/** Ce qu'une carte dit de sa candidature : sa ligne d'état, son âge dans l'étape, où elle reprend. */
function useCardFacts(opp: OpportunityWithApplication) {
  const state = useAppState();
  const app = opp.application!;
  const age = stageAge(opp);
  const events = state.events[app.id] ?? [];
  const step = currentStepOf(app, events);
  const next = nextActionFor(app, events, new Date(referenceNowMs()).toISOString().slice(0, 10), venueOf(state));
  // UNE ligne d'état : la prochaine action, sinon l'étape quand elle dit plus que la colonne.
  const stepSaysMore = KANBAN_OF_STEP[step] !== app.status || step.startsWith("prep_");
  const line = next?.label ?? app.nextAction ?? (stepSaysMore ? STEP_LABELS[step] : null);
  // Même règle d'urgence que « Ce qui t'attend » (Aujourd'hui) : en retard = rouge, aujourd'hui = ambre.
  const legacyDu = !next && app.nextActionDate ? daysUntil(app.nextActionDate) : null;
  const tone = next
    ? next.urgency === "overdue" ? "danger" : next.urgency === "today" ? "warn" : ""
    : legacyDu === null ? "" : legacyDu < 0 ? "danger" : legacyDu === 0 ? "warn" : "";
  // Hors d'elle : l'annonce retirée (125) et le process en cours dans l'entreprise (126).
  const expiry = state.offerExpiries[opp.id] ?? null;
  const process = processOf(opp.company, state.companyProcesses);
  // Trouvée dans les e-mails (176) : le message qui l'a créée.
  const found = state.foundMail[app.id] ?? null;
  return { age, line, tone, next, place: shortLoc(opp), expiry, process, found };
}

type CardFacts = ReturnType<typeof useCardFacts>;

/** Le contenu d'une carte — le même sur le tableau, en main et à l'emplacement de dépose. */
function CardBody({ opp, facts, onOpen }: { opp: OpportunityWithApplication; facts: CardFacts; onOpen?: () => void }) {
  const { age, line, tone, place, expiry, process, found } = facts;
  return (
    <>
      {/* Titre = vrai lien vers la fiche (Cmd + clic : nouvel onglet) ; le reste de la carte ouvre la
          fiche aussi, ou se glisse. Pas un arrêt de tabulation : la carte l'est déjà. */}
      <div className="card-title"><OfferLink id={opp.id} url={opp.url} onOpen={onOpen} focusable={false}>{opp.title}</OfferLink></div>
      {/* Société d'abord : le lieu se rogne avant elle (infobulle = lieu complet). */}
      <div className="card-org" title={opp.location}>
        <Tile company={opp.company} size={24} />
        <span className="co">{opp.company}</span>
        {process ? <span className="state-badge process" title={processLine(process)}>{IN_PROCESS_BADGE}</span> : null}
        {expiry ? <span className="state-badge retired" title={expiryHeadline(expiry)}>{EXPIRED_BADGE}</span> : null}
        {found ? (
          <span className="card-found" role="img" aria-label="Trouvée dans tes e-mails" title={`Trouvée dans tes e-mails le ${fmtDay(found.receivedAt)} (${found.senderDomain})`}>
            <Icon name="mail" size={12} />
          </span>
        ) : null}
        {place ? (
          <>
            <span className="sep" aria-hidden="true">·</span>
            <span className="where">{place}</span>
          </>
        ) : null}
      </div>
      {line ? (
        <div className={`card-line ${tone}`} title={line}>
          <span className="card-dot" aria-hidden="true" />
          <span className="what">{line}</span>
        </div>
      ) : null}
      <div className="card-foot">
        <span
          className={`card-age${age > 7 ? " late" : ""}`}
          title={age > 7 ? `Aucune action depuis ${age} jours dans cette étape` : "Temps passé dans cette étape"}
        >
          {CLOCK}
          {age <= 0 ? "aujourd'hui" : age > 7 ? `${age} j sans action` : `depuis ${age} j`}
        </span>
        <span title={opp.score === null ? "Pas encore noté" : `Score de pertinence : ${opp.score} sur 100`}>
          <ScoreBadge score={opp.score} provisional={isProvisionalScore(opp)} />
        </span>
      </div>
    </>
  );
}

/**
 * Une carte qu'on ne saisit pas : la copie tenue en main, et l'emplacement de dépose —
 * la carte telle qu'elle arrivera dans la colonne, donc exactement à sa taille.
 */
function CardFace({
  opp,
  colorVar,
  className = "",
  origin,
}: {
  opp: OpportunityWithApplication;
  colorVar: string;
  className?: string;
  origin?: string;
}) {
  const facts = useCardFacts(opp);
  return (
    <article className={`card ${className}`.trim()} style={{ "--col": colorVar, transformOrigin: origin } as CSSProperties}>
      <CardBody opp={opp} facts={facts} />
    </article>
  );
}

function Card({
  opp,
  index,
  entering,
  colorVar,
  held,
  onOpen,
}: {
  opp: OpportunityWithApplication;
  index: number;
  entering: boolean;
  colorVar: string;
  /** Saisie : la carte reste à sa place, vidée — c'est son emplacement. `here` : elle y reviendrait. */
  held: "here" | "away" | null;
  onOpen: () => void;
}) {
  const { attributes, listeners, setNodeRef } = useDraggable({ id: opp.id, attributes: { roleDescription: "carte déplaçable" } });
  const store = useAppStore();
  const facts = useCardFacts(opp);
  const { next } = facts;
  // La carte entière reprend là où il faut (dossier à compléter, essai à lancer…).
  const open = () =>
    next && (next.resume === "dossier" || next.resume === "runner") ? store.resume(opp.id, next.resume) : onOpen();

  const style: CSSProperties = {
    "--col": colorVar,
    animationDelay: entering ? `calc(${Math.min(index, 8)} * var(--t-stagger))` : undefined,
  } as CSSProperties;

  return (
    <article
      ref={setNodeRef}
      className={`card${entering ? " list-in" : ""}${held ? " ghost" : ""}${held === "here" ? " target" : ""}`}
      style={style}
      data-id={opp.id}
      {...attributes}
      {...listeners}
      // Clic : la fiche ; Cmd / Ctrl / molette : la page de l'offre dans un nouvel onglet.
      // Entrée SUR LA CARTE ouvre la fiche (preventDefault : le keypress qui suit irait au
      // bouton Fermer que la fiche vient de focaliser, et la refermerait aussitôt) ;
      // Cmd / Ctrl + Entrée, la page dans un nouvel onglet.
      {...offerRowHandlers(opp.id, open)}
      aria-label={`${opp.company}, ${opp.title}, ${opp.score === null ? "pas encore scoré" : `score ${opp.score}${isProvisionalScore(opp) ? " provisoire" : ""}`}`}
    >
      <CardBody opp={opp} facts={facts} onOpen={open} />
    </article>
  );
}
