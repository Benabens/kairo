"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Tile, ScoreBadge } from "@/components/ui/atoms";
import { isRelevant, KIND_TAG_LABELS, sourceLabel } from "@/lib/constants";
import { daysUntil, formatDateShort } from "@/lib/format";
import {
  selectInbox,
  selectIsNew,
  useAppState,
  useAppStore,
} from "@/lib/store";
import { useSpace } from "@/lib/space";
import type { OpportunityWithApplication } from "@/lib/types";

const HORIZON_GLYPH = (
  <svg className="glyph" width="13" height="13" viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <line x1="4" y1="16.5" x2="20" y2="16.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    <circle cx="12" cy="9" r="3.2" fill="currentColor" />
  </svg>
);

// Par défaut (« Pertinents »), les offres écartées par les règles (score 0) et
// pas encore scorées (null) sont masquées ; « Tous » les révèle, reléguées en
// bas de liste par le tri (score décroissant, non scorées en dernier). Ces
// lignes ne font pas partie du snapshot initial (~73 % du poids) : le premier
// passage sur « Tous » les charge pour l'espace courant (`store.loadHidden`).
const ALL_FILTER = "Tous";
const SCORE_FILTERS: { label: string; show: (score: number | null) => boolean }[] = [
  { label: "Pertinents", show: isRelevant },
  { label: "≥ 90", show: (s) => s !== null && s >= 90 },
  { label: "≥ 80", show: (s) => s !== null && s >= 80 },
  { label: "≥ 70", show: (s) => s !== null && s >= 70 },
  { label: ALL_FILTER, show: () => true },
];

// Rendu fenêtré : ~1 900 signaux pertinents (7 500 avec « Tous ») montés
// d'un coup, c'est 45 000 nœuds DOM et un onglet qui fige. On monte PAGE
// lignes, puis « Afficher plus » (ou j/k qui étend la fenêtre en butée).
const PAGE = 120;

interface Leaving {
  id: string;
  mode: "like" | "skip";
}

export function InboxFeed() {
  const state = useAppState();
  const store = useAppStore();
  const { space } = useSpace();

  // Mémoïsé : selectInbox trie ~7 500 lignes, inutile de le refaire à chaque
  // frappe ou survol tant que le store et l'espace n'ont pas bougé.
  const all = useMemo(() => selectInbox(state, space), [state, space]);

  const [kindFilter, setKindFilter] = useState("Tous");
  const [scoreFilter, setScoreFilter] = useState(SCORE_FILTERS[0].label);
  const [sourceFilter, setSourceFilter] = useState("Toutes");
  const [limit, setLimit] = useState(PAGE);
  const [selId, setSelId] = useState<string | null>(null);
  const [leaving, setLeaving] = useState<Leaving | null>(null);
  const feedRef = useRef<HTMLDivElement>(null);

  const kindOptions = useMemo(
    () => ["Tous", ...Array.from(new Set(all.map((o) => KIND_TAG_LABELS[o.kind])))],
    [all],
  );
  const sourceOptions = useMemo(
    () => ["Toutes", ...Array.from(new Set(all.map((o) => sourceLabel(o.source))))],
    [all],
  );

  const showScore = SCORE_FILTERS.find((f) => f.label === scoreFilter)?.show ?? SCORE_FILTERS[0].show;
  const visible = useMemo(
    () =>
      all.filter(
        (o) =>
          (kindFilter === "Tous" || KIND_TAG_LABELS[o.kind] === kindFilter) &&
          showScore(o.score) &&
          (sourceFilter === "Toutes" || sourceLabel(o.source) === sourceFilter),
      ),
    [all, kindFilter, showScore, sourceFilter],
  );

  // Ordre d'affichage : les nouveaux d'abord, puis le reste — c'est aussi
  // l'ordre de navigation clavier (j/k) et celui de la fenêtre de rendu.
  const { fresh, seen, ordered } = useMemo(() => {
    const fresh = visible.filter((o) => selectIsNew(state, o));
    const seen = visible.filter((o) => !selectIsNew(state, o));
    return { fresh, seen, ordered: fresh.concat(seen) };
  }, [visible, state]);
  const shown = ordered.slice(0, limit);
  const freshShown = shown.filter((o) => selectIsNew(state, o));
  const seenShown = shown.filter((o) => !selectIsNew(state, o));

  // Nouveau filtre ou nouvel espace : on repart d'une fenêtre courte.
  useEffect(() => {
    setLimit(PAGE);
  }, [kindFilter, scoreFilter, sourceFilter, space]);

  // « Tous » : les écartées et non scorées de l'espace se chargent à la demande.
  const wantsHidden = scoreFilter === ALL_FILTER;
  const hiddenStatus = state.hidden[space];
  useEffect(() => {
    if (wantsHidden && hiddenStatus === "idle") void store.loadHidden(space);
  }, [wantsHidden, hiddenStatus, space, store]);
  const hiddenLoading = wantsHidden && hiddenStatus === "loading";

  // Sélection : garder valide quand la liste change.
  useEffect(() => {
    if (ordered.length === 0) {
      if (selId !== null) setSelId(null);
    } else if (!selId || !ordered.some((o) => o.id === selId)) {
      setSelId(ordered[0].id);
    }
  }, [ordered, selId]);

  // La ligne sélectionnée reste en vue — y compris quand elle vient d'être
  // montée par l'extension de la fenêtre.
  useEffect(() => {
    if (!selId) return;
    feedRef.current
      ?.querySelector(`[data-id="${selId}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [selId, shown.length]);

  function triage(id: string, mode: "like" | "skip") {
    const opp = state.opportunities[id];
    if (!opp) return;
    const idx = ordered.findIndex((o) => o.id === id);
    const next = ordered[idx + 1] ?? ordered[idx - 1] ?? null;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const commit = () => {
      if (mode === "like") store.follow(id);
      else store.ignore(id);
      setLeaving(null);
      setSelId(next?.id ?? null);
      toast(
        mode === "like" ? `${opp.company} ajouté à la Wishlist` : "Signal ignoré",
        {
          action: {
            label: "Annuler",
            onClick: () =>
              store.restoreToInbox(id, mode === "like" ? "saved" : "ignored"),
          },
        },
      );
    };
    if (reduce) {
      commit();
    } else {
      setLeaving({ id, mode });
      setTimeout(commit, 170);
    }
  }

  function openAnnonce(o: OpportunityWithApplication) {
    window.open(o.url, "_blank", "noreferrer");
  }

  // Raccourcis clavier j/k/s/e/o/Enter.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const el = e.target as HTMLElement;
      if (el.matches("input, textarea")) return;
      const modalOpen = state.drawerId !== null;
      const list = ordered;
      const move = (dir: number) => {
        if (list.length === 0) return;
        const i = list.findIndex((o) => o.id === selId);
        const ni = i === -1 ? 0 : Math.min(Math.max(i + dir, 0), list.length - 1);
        setSelId(list[ni].id);
        // En butée de la fenêtre de rendu : on l'étend d'une page.
        if (ni >= limit) setLimit((l) => Math.max(l, ni + PAGE));
        if (modalOpen) store.openDrawer(list[ni].id);
      };
      switch (e.key) {
        case "j": e.preventDefault(); move(1); break;
        case "k": e.preventDefault(); move(-1); break;
        case "s": if (!modalOpen && selId) triage(selId, "like"); break;
        case "e": if (!modalOpen && selId) triage(selId, "skip"); break;
        case "o": if (!modalOpen && selId) { const o = list.find((x) => x.id === selId); if (o) openAnnonce(o); } break;
        // preventDefault : sinon le keypress Entrée qui suit atterrit sur le
        // bouton Fermer que la fiche vient de focaliser, et la referme aussitôt.
        case "Enter": if (!modalOpen && selId) { e.preventDefault(); store.openDrawer(selId); } break;
      }
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [ordered, selId, limit, state.drawerId, store]); // eslint-disable-line react-hooks/exhaustive-deps

  // Cohérent avec la section « Nouveau » : compte les nouveaux VISIBLES
  // (les non-scorés/écartés masqués par le filtre n'en font pas partie).
  const totalNew = fresh.length;

  return (
    <div className="scroll">
      <main className="inbox">
        <div className="inbox-head">
          <h1>Inbox</h1>
          <p className="page-sum">
            <b>{totalNew}</b> nouveaux signaux depuis ton dernier passage
            <span className="sep">·</span>triés par score
          </p>
        </div>

        <div className="toolbar">
          <FilterDropdown label="Type" value={kindFilter} options={kindOptions} onChange={setKindFilter} />
          <FilterDropdown label="Score" value={scoreFilter} options={SCORE_FILTERS.map((f) => f.label)} onChange={setScoreFilter} />
          <FilterDropdown label="Source" value={sourceFilter} options={sourceOptions} onChange={setSourceFilter} />
          <div className="right">
            {hiddenLoading
              ? "chargement des écartés et non scorés…"
              : `${visible.length} signal${visible.length > 1 ? "s" : ""}`}
          </div>
        </div>

        <section className="panel feed" ref={feedRef} aria-label="Signaux à trier">
          {ordered.length === 0 ? (
            <div className="empty">
              <svg className="glyph" viewBox="0 0 44 24" fill="none" aria-hidden="true">
                <line x1="2" y1="17" x2="42" y2="17" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                <circle className="dot" cx="22" cy="8" r="3.4" />
              </svg>
              <b>{all.length ? "Rien avec ces filtres." : "Inbox zéro — l'horizon est dégagé."}</b>
              <p>{all.length ? "Élargis les filtres pour revoir les signaux masqués." : "Prochain scan automatique demain à 06:00."}</p>
            </div>
          ) : (
            <>
              {freshShown.length > 0 && (
                <>
                  <div className="group-head">Nouveau depuis ton dernier passage <span className="mono">{fresh.length}</span></div>
                  {freshShown.map((o, i) => (
                    <FeedRow key={o.id} index={i} opp={o} sel={o.id === selId} leaving={leaving} onOpen={() => store.openDrawer(o.id)} onSelect={() => setSelId(o.id)} onLike={() => triage(o.id, "like")} onSkip={() => triage(o.id, "skip")} onAnnonce={() => openAnnonce(o)} />
                  ))}
                </>
              )}
              {seenShown.length > 0 && (
                <>
                  <div className="group-head">Déjà vu <span className="mono">{seen.length}</span></div>
                  {seenShown.map((o, i) => (
                    <FeedRow key={o.id} index={freshShown.length + i} opp={o} sel={o.id === selId} leaving={leaving} onOpen={() => store.openDrawer(o.id)} onSelect={() => setSelId(o.id)} onLike={() => triage(o.id, "like")} onSkip={() => triage(o.id, "skip")} onAnnonce={() => openAnnonce(o)} />
                  ))}
                </>
              )}
              {ordered.length > shown.length && (
                <button
                  className="btn btn-ghost btn-sm feed-more"
                  onClick={() => setLimit((l) => l + PAGE)}
                >
                  Afficher {Math.min(PAGE, ordered.length - shown.length)} de plus
                  <span className="mono">· {ordered.length - shown.length} restants</span>
                </button>
              )}
            </>
          )}
          {hiddenLoading ? (
            <div className="feed-loading" role="status">
              Chargement des signaux écartés et non scorés…
            </div>
          ) : wantsHidden && hiddenStatus === "error" ? (
            <div className="feed-loading">
              Signaux écartés et non scorés non chargés.
              <button className="btn btn-ghost btn-sm" onClick={() => void store.loadHidden(space)}>Réessayer</button>
            </div>
          ) : null}
        </section>
      </main>

      <div className="hints" aria-hidden="true">
        <span><span className="kbd">j</span><span className="kbd">k</span> naviguer</span>
        <span><span className="kbd">s</span> wishlist</span>
        <span><span className="kbd">e</span> ignorer</span>
        <span><span className="kbd">↵</span> détail</span>
      </div>
    </div>
  );
}

function FeedRow({
  opp,
  index,
  sel,
  leaving,
  onOpen,
  onSelect,
  onLike,
  onSkip,
  onAnnonce,
}: {
  opp: OpportunityWithApplication;
  index: number;
  sel: boolean;
  leaving: Leaving | null;
  onOpen: () => void;
  onSelect: () => void;
  onLike: () => void;
  onSkip: () => void;
  onAnnonce: () => void;
}) {
  const du = opp.deadline ? daysUntil(opp.deadline) : null;
  const tone = du === null ? "" : du <= 3 ? "danger" : du <= 7 ? "warn" : "";
  // Événement sans date limite de candidature : on montre son début (ou « en cours »).
  const ds = !opp.deadline && opp.startsAt ? daysUntil(opp.startsAt) : null;
  const dsTone = ds === null ? "" : ds >= 0 && ds <= 7 ? "warn" : "";
  const leaveClass =
    leaving?.id === opp.id ? ` leaving ${leaving.mode === "like" ? "like" : "skip"}` : "";

  return (
    <article
      className={`feed-row list-in${sel ? " sel" : ""}${leaveClass}`}
      style={{ animationDelay: `calc(${Math.min(index, 8)} * var(--t-stagger))` }}
      data-id={opp.id}
      tabIndex={0}
      onClick={onOpen}
      onFocus={onSelect}
      aria-label={`${opp.company}, ${opp.title}, ${opp.score === null ? "pas encore scoré" : `score ${opp.score}`}`}
    >
      <ScoreBadge score={opp.score} />
      <Tile company={opp.company} />
      <div style={{ minWidth: 0 }}>
        <div className="f-title">{opp.title}</div>
        <div className="f-reason" title={opp.scoreReason}>
          {HORIZON_GLYPH}
          <span>{opp.scoreReason}</span>
        </div>
        <div className="f-meta">
          {opp.company}<span className="sep">·</span>{opp.location}<span className="sep">·</span>{KIND_TAG_LABELS[opp.kind]}
        </div>
      </div>
      {opp.deadline ? (
        <span className={`due f-due ${tone}`}>
          <b>{du! < 0 ? "Dépassée" : `dans ${du} j`}</b>
          <span className="mono">{formatDateShort(opp.deadline)}</span>
        </span>
      ) : ds !== null ? (
        <span className={`due f-due ${dsTone}`}>
          <b>{ds < 0 ? "En cours" : ds === 0 ? "Débute auj." : `Début dans ${ds} j`}</b>
          <span className="mono">{formatDateShort(opp.startsAt!)}</span>
        </span>
      ) : (
        <span className="due f-due">
          <b>Rolling</b>
          <span className="mono">continu</span>
        </span>
      )}
      <div className="acts">
        <button className="btn btn-ghost btn-sm like" onClick={(e) => { e.stopPropagation(); onLike(); }}>
          Wishlist <span className="kbd">s</span>
        </button>
        <button className="btn btn-ghost btn-sm skip" onClick={(e) => { e.stopPropagation(); onSkip(); }}>
          Ignorer <span className="kbd">e</span>
        </button>
        <button className="btn btn-ghost btn-sm" onClick={(e) => { e.stopPropagation(); onAnnonce(); }} aria-label="Ouvrir l'annonce">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M7 17 17 7M9 7h8v8" /></svg>
        </button>
      </div>
    </article>
  );
}

function FilterDropdown({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: string[];
  onChange: (v: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const isDefault = value === options[0];

  useEffect(() => {
    function onDoc(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("click", onDoc);
    return () => document.removeEventListener("click", onDoc);
  }, []);

  return (
    <div className="dd" ref={ref}>
      <button
        className={`filter${isDefault ? "" : " on"}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Filtre ${label} : ${value}`}
        onClick={(e) => { e.stopPropagation(); setOpen((v) => !v); }}
      >
        {label} <i>{value}</i>
        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4"><path d="m6 9 6 6 6-6" /></svg>
      </button>
      {open && (
        <div className="menu">
          {options.map((opt) => (
            <button key={opt} className={value === opt ? "on" : ""} onClick={() => { onChange(opt); setOpen(false); }}>
              {opt}
              <svg className="check" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="m5 13 4 4L19 7" /></svg>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
