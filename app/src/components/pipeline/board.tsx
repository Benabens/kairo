"use client";

import { venueOf } from "@/lib/user";
import { useEffect, useRef, useState, type CSSProperties, type FormEvent } from "react";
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
import { openOnKey, ScoreBadge, Tile, TitleLink, useEntrance } from "@/components/ui/atoms";
import {
  APPLICATION_STATUS_LABELS,
  isProvisionalScore,
  KANBAN_ARCHIVED_STATUSES,
  KANBAN_COLUMNS,
  SPACES,
} from "@/lib/constants";
import { daysSince, formatDateShort, daysUntil, referenceNowMs } from "@/lib/format";
import { KANBAN_OF_STEP, STEP_LABELS, currentStepOf, nextActionFor } from "@/lib/timeline";
import { selectTracked, useAppState, useAppStore } from "@/lib/store";
import { useSpace } from "@/lib/space";
import { otherSpacesWithApplications } from "@/lib/pipeline-spaces";
import type { ApplicationStatus, OpportunityWithApplication, Space } from "@/lib/types";
import { SendQueue } from "./send-queue";

const SPACE_LABEL = Object.fromEntries(SPACES.map((s) => [s.id, s.label])) as Record<Space, string>;

// Glyphe « horloge » de l'âge dans l'étape.
const CLOCK = (
  <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7.5v5l3 1.6" />
  </svg>
);

/** dnd-kit parle anglais par défaut et promet une barre d'espace qui n'existe pas
 *  (seul le pointeur glisse ici ; au clavier : [ et ]). Tout en français, et vrai. */
const DND_A11Y = {
  screenReaderInstructions: {
    draggable: "Au clavier, les touches crochet ouvrant et crochet fermant déplacent la candidature active d'une colonne.",
  },
  announcements: {
    onDragStart: ({ active }: { active: { id: string | number } }) => `Candidature ${active.id} saisie.`,
    onDragOver: ({ active, over }: { active: { id: string | number }; over: { id: string | number } | null }) =>
      over ? `Candidature ${active.id} au-dessus de la colonne ${over.id}.` : `Candidature ${active.id} hors de toute colonne.`,
    onDragEnd: ({ active, over }: { active: { id: string | number }; over: { id: string | number } | null }) =>
      over ? `Candidature ${active.id} déposée dans la colonne ${over.id}.` : `Candidature ${active.id} relâchée sans déplacement.`,
    onDragCancel: ({ active }: { active: { id: string | number } }) => `Déplacement de ${active.id} annulé.`,
  },
};

function stageAge(o: OpportunityWithApplication): number {
  const a = o.application!;
  return daysSince(a.lastContactAt ?? a.appliedAt ?? o.scrapedAt);
}

// Lieu compact sur les cartes : ville seule (ou « Remote ») pour ne pas
// rogner le nom de l'entreprise dans la colonne étroite.
function shortLoc(o: OpportunityWithApplication): string {
  return o.remote ? "Remote" : o.location.split(/[,;|]/)[0].trim();
}

export function Board() {
  const state = useAppState();
  const store = useAppStore();
  const { space, setSpace } = useSpace();
  const [overCol, setOverCol] = useState<string | null>(null);
  const [archOpen, setArchOpen] = useState(false);
  // Entrée des cartes au premier montage seulement (un déplacement de colonne ne ré-anime pas).
  const entering = useEntrance();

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
  // Espace vide mais candidatures ailleurs : on le dit et on bascule en un clic.
  const elsewhere = tracked.length === 0
    ? otherSpacesWithApplications(state, space).map((s) => ({ ...s, label: SPACE_LABEL[s.id] }))
    : [];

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
    <main className="board-page">
      <div className="board-head">
        <h1>Pipeline</h1>
        <p className="board-note">
          <b>{active.length} candidature{active.length > 1 ? "s" : ""}</b> actives — {SPACE_LABEL[space]}
          {staleCount > 0 ? <> · <b>{staleCount}</b> sans action depuis 7 j+</> : null}
        </p>
      </div>

      {elsewhere.length > 0 ? (
        <div className="board-empty panel">
          <span>Aucune candidature dans {SPACE_LABEL[space]}.</span>
          {elsewhere.map((s) => (
            <button key={s.id} className="btn btn-ghost btn-sm" onClick={() => setSpace(s.id)}>
              {s.count} candidature{s.count > 1 ? "s" : ""} dans {s.label} — y aller
            </button>
          ))}
        </div>
      ) : null}

      {/* La Wishlist que le copilote sait ouvrir : à enchaîner une par une. */}
      <SendQueue tracked={active} />

      <DndContext id="pipeline-board" sensors={sensors} onDragOver={onDragOver} onDragEnd={onDragEnd} accessibility={DND_A11Y}>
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
                  status={col.status}
                  space={space}
                  count={cards.length}
                  over={overCol === `col-${col.status}`}
                >
                  {cards.map((o, i) => (
                    <Card key={o.id} index={i} entering={entering} opp={o} colorVar={col.colorVar} onOpen={() => store.openDrawer(o.id)} />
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
          Refusés et sans nouvelles <span className="mono">{archived.length}</span>
        </button>
        <div className="arch-body">
          {archived.map((o) => (
            <div
              className="arch-row"
              key={o.id}
              tabIndex={0}
              onClick={() => store.openDrawer(o.id)}
              onKeyDown={openOnKey(() => store.openDrawer(o.id))}
            >
              <Tile company={o.company} size={24} />
              <span className="t"><TitleLink url={o.url}>{o.title}</TitleLink> — {o.company}</span>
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
    </main>
  );
}

function Column({
  droppableId,
  colorVar,
  label,
  status,
  space,
  count,
  over,
  children,
}: {
  droppableId: string;
  colorVar: string;
  label: string;
  status: ApplicationStatus;
  space: Space;
  count: number;
  over: boolean;
  children: React.ReactNode;
}) {
  const { setNodeRef } = useDroppable({ id: droppableId });
  const [adding, setAdding] = useState(false);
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
      </div>
      {adding ? (
        <AddCardForm label={label} status={status} space={space} onClose={() => setAdding(false)} />
      ) : (
        <button className="col-add" aria-label={`Ajouter une candidature dans ${label}`} onClick={() => setAdding(true)}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>
          Ajouter
        </button>
      )}
      <div className="col-cards">
        {children}
        {count === 0 ? <div className="col-rest-empty">Aucune candidature</div> : null}
        <div className="col-empty">Déposer ici</div>
      </div>
    </section>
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
      <p className="hint">Offre pas encore notée : elle le sera au prochain rattrapage.</p>
      <div className="row">
        <button type="button" className="btn btn-ghost btn-sm" onClick={onClose} disabled={pending}>Annuler</button>
        <button type="submit" className="btn btn-primary btn-sm" disabled={pending}>{pending ? "Ajout…" : "Ajouter la candidature"}</button>
      </div>
    </form>
  );
}

function Card({
  opp,
  index,
  entering,
  colorVar,
  onOpen,
}: {
  opp: OpportunityWithApplication;
  index: number;
  entering: boolean;
  colorVar: string;
  onOpen: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id: opp.id });
  const app = opp.application!;
  const state = useAppState();
  const store = useAppStore();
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
  const place = shortLoc(opp);
  // La carte entière reprend là où il faut (dossier à compléter, essai à lancer…).
  const open = () =>
    next && (next.resume === "dossier" || next.resume === "runner") ? store.resume(opp.id, next.resume) : onOpen();

  const style: CSSProperties = {
    "--col": colorVar,
    transform: transform ? `translate(${transform.x}px, ${transform.y}px)` : undefined,
    animationDelay: entering ? `calc(${Math.min(index, 8)} * var(--t-stagger))` : undefined,
  } as CSSProperties;

  return (
    <article
      ref={setNodeRef}
      className={`card${entering ? " list-in" : ""}${isDragging ? " dragging" : ""}`}
      style={style}
      data-id={opp.id}
      {...attributes}
      {...listeners}
      onClick={open}
      // Entrée SUR LA CARTE ouvre la fiche (preventDefault : le keypress qui
      // suit irait au bouton Fermer que la fiche vient de focaliser, et la
      // refermerait aussitôt). Sur le lien du titre, c'est le lien qui joue.
      onKeyDown={openOnKey(open)}
      aria-label={`${opp.company}, ${opp.title}, ${opp.score === null ? "pas encore scoré" : `score ${opp.score}${isProvisionalScore(opp) ? " provisoire" : ""}`}`}
    >
      {/* Titre = vrai lien vers l'annonce ; le reste de la carte ouvre la fiche (ou se glisse). */}
      <div className="card-title"><TitleLink url={opp.url}>{opp.title}</TitleLink></div>
      {/* Société d'abord : le lieu se rogne avant elle (infobulle = lieu complet). */}
      <div className="card-org" title={opp.location}>
        <Tile company={opp.company} size={24} />
        <span className="co">{opp.company}</span>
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
    </article>
  );
}
