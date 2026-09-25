"use client";

import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { toast } from "sonner";
import { ScoreBadge, Tile, TitleLink } from "@/components/ui/atoms";
import {
  HIDDEN_TIERS,
  isProvisionalScore,
  isRelevant,
  KIND_TAG_LABELS,
  SCORE_TIERS,
  scoreColorVar,
  scoreReasonText,
  sourceLabel,
  tierOf,
  type TierId,
} from "@/lib/constants";
import { daysUntil, formatCount, formatDateShort, referenceNowMs } from "@/lib/format";
import {
  compareBy,
  DEFAULT_COLLAPSED,
  DUE_OPTIONS,
  GROUP_OPTIONS,
  groupRows,
  isInboxGroup,
  isInboxSort,
  isPersistedGroupKey,
  matchesDue,
  SORT_OPTIONS,
  type DueFilter,
  type InboxGroup,
  type InboxSort,
} from "@/lib/inbox";
import { selectInbox, selectIsNew, useAppState, useAppStore } from "@/lib/store";
import { useSpace } from "@/lib/space";
import type { OpportunityWithApplication } from "@/lib/types";

const HORIZON_GLYPH = (
  <svg className="glyph" width="13" height="13" viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <line x1="4" y1="16.5" x2="20" y2="16.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    <circle cx="12" cy="9" r="3.2" fill="currentColor" />
  </svg>
);
const CHEVRON = (
  <svg className="chev" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" aria-hidden="true">
    <path d="m6 9 6 6 6-6" />
  </svg>
);

// Rendu fenêtré : ~7 000 signaux montés d'un coup, c'est 45 000 nœuds DOM et
// un onglet qui fige. On monte PAGE lignes (tous groupes dépliés confondus),
// puis « Afficher plus » — sans bouger le défilement — ou j/k en butée.
const PAGE = 120;
// En-têtes de groupes entièrement au-delà de la fenêtre encore affichés.
const BEYOND_HEADERS = 6;

// Préférences de lecture (tri, regroupement, groupes repliés) : propres à ce
// navigateur, relues après montage (aucun mismatch SSR).
const PREFS_KEY = "kairo-inbox";
interface Prefs {
  sort: InboxSort;
  group: InboxGroup;
  collapsed: string[];
}
function readPrefs(): Partial<Prefs> {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return {};
    const p = JSON.parse(raw) as Partial<Prefs>;
    return {
      sort: typeof p.sort === "string" && isInboxSort(p.sort) ? p.sort : undefined,
      group: typeof p.group === "string" && isInboxGroup(p.group) ? p.group : undefined,
      collapsed: Array.isArray(p.collapsed) ? p.collapsed.filter((k) => typeof k === "string") : undefined,
    };
  } catch {
    return {};
  }
}
function writePrefs(p: Prefs): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(p));
  } catch {
    /* mode privé : les préférences ne survivent pas à la session, sans gravité */
  }
}

interface Leaving {
  id: string;
  mode: "like" | "skip";
}

const RELEVANT_TIER_IDS = SCORE_TIERS.map((t) => t.id);
const HIDDEN_TIER_IDS = HIDDEN_TIERS.map((t) => t.id);

export function InboxFeed() {
  const state = useAppState();
  const store = useAppStore();
  const { space } = useSpace();
  const nowMs = referenceNowMs();

  // Mémoïsé : selectInbox trie ~7 500 lignes, inutile de le refaire à chaque
  // frappe ou survol tant que le store et l'espace n'ont pas bougé.
  const all = useMemo(() => selectInbox(state, space), [state, space]);

  /* ---------------- Préférences persistées ---------------- */
  const [sort, setSort] = useState<InboxSort>("score");
  const [group, setGroup] = useState<InboxGroup>("auto");
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set(DEFAULT_COLLAPSED));
  const [prefsReady, setPrefsReady] = useState(false);
  useEffect(() => {
    const p = readPrefs();
    if (p.sort) setSort(p.sort);
    if (p.group) setGroup(p.group);
    if (p.collapsed) setCollapsed(new Set(p.collapsed));
    setPrefsReady(true);
  }, []);
  useEffect(() => {
    if (!prefsReady) return;
    writePrefs({ sort, group, collapsed: Array.from(collapsed).filter(isPersistedGroupKey) });
  }, [sort, group, collapsed, prefsReady]);

  /* ---------------- Filtres (état de session) ---------------- */
  // Paliers cochés ; vide = tous les pertinents (1-100). Les paliers cachés
  // (écartées, non scorées) ne s'affichent que cochés explicitement.
  const [tiers, setTiers] = useState<Set<TierId>>(() => new Set());
  const [kindFilter, setKindFilter] = useState("Tous");
  const [sourceFilter, setSourceFilter] = useState("Toutes");
  const [dueFilter, setDueFilter] = useState<DueFilter>("all");
  const [onlyNew, setOnlyNew] = useState(false);
  const [limit, setLimit] = useState(PAGE);
  const [selId, setSelId] = useState<string | null>(null);
  const [leaving, setLeaving] = useState<Leaving | null>(null);
  const feedRef = useRef<HTMLDivElement>(null);
  // Vrai seulement quand la sélection vient du clavier : c'est le seul cas où
  // l'on fait défiler jusqu'à elle. (Le faire à chaque extension de la fenêtre
  // renvoyait « Afficher plus » en haut de page.)
  const scrollToSel = useRef(false);

  const kindOptions = useMemo(
    () => ["Tous", ...Array.from(new Set(all.map((o) => KIND_TAG_LABELS[o.kind])))],
    [all],
  );
  const sourceOptions = useMemo(
    () => ["Toutes", ...Array.from(new Set(all.map((o) => sourceLabel(o.source))))],
    [all],
  );

  /* ---------------- Paliers : effectifs et chargement ---------------- */
  const hiddenStatus = state.hidden[space];
  const hiddenLoaded = hiddenStatus === "done";
  const tierCounts = useMemo(() => {
    const counts = Object.fromEntries(
      [...SCORE_TIERS, ...HIDDEN_TIERS].map((t) => [t.id, 0]),
    ) as Record<TierId, number>;
    for (const o of all) counts[tierOf(o.score)]++;
    // Tant qu'elles ne sont pas chargées, les écartées / non scorées sont
    // comptées en base au démarrage (les rares lignes absorbées par ⌘K mises à part).
    if (!hiddenLoaded) {
      counts.dropped = state.hiddenCounts[space].dropped;
      counts.unscored = state.hiddenCounts[space].unscored;
    }
    return counts;
  }, [all, hiddenLoaded, state.hiddenCounts, space]);

  const activeTiers = useMemo(
    () => (tiers.size ? tiers : new Set<TierId>(RELEVANT_TIER_IDS)),
    [tiers],
  );
  const wantsHidden = HIDDEN_TIER_IDS.some((id) => tiers.has(id));
  useEffect(() => {
    if (wantsHidden && hiddenStatus === "idle") void store.loadHidden(space);
  }, [wantsHidden, hiddenStatus, space, store]);
  const hiddenLoading = wantsHidden && hiddenStatus === "loading";

  function toggleTier(id: TierId) {
    setTiers((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  /* ---------------- Liste visible, triée, groupée ---------------- */
  const passesOthers = useMemo(() => {
    return (o: OpportunityWithApplication) =>
      (kindFilter === "Tous" || KIND_TAG_LABELS[o.kind] === kindFilter) &&
      (sourceFilter === "Toutes" || sourceLabel(o.source) === sourceFilter) &&
      matchesDue(o, dueFilter, nowMs);
  }, [kindFilter, sourceFilter, dueFilter, nowMs]);

  const { visible, newCount } = useMemo(() => {
    const base = all.filter((o) => activeTiers.has(tierOf(o.score)) && passesOthers(o));
    const fresh = base.filter((o) => selectIsNew(state, o));
    return { visible: onlyNew ? fresh : base, newCount: fresh.length };
  }, [all, activeTiers, passesOthers, onlyNew, state]);

  const sorted = useMemo(() => [...visible].sort(compareBy(sort, nowMs)), [visible, sort, nowMs]);
  const groups = useMemo(() => groupRows(sorted, group, sort, nowMs), [sorted, group, sort, nowMs]);

  // Ordre de navigation clavier et de la fenêtre de rendu : les groupes
  // dépliés, dans l'ordre d'affichage.
  const ordered = useMemo(
    () => groups.flatMap((g) => (collapsed.has(g.key) ? [] : g.rows)),
    [groups, collapsed],
  );

  // Ce que les filtres mettent de côté — dit en clair sous la liste.
  const aside = useMemo(() => {
    let belowTiers = 0;
    let others = 0;
    for (const o of all) {
      const t = tierOf(o.score);
      if (t === "dropped" || t === "unscored") continue; // comptées via tierCounts
      if (!activeTiers.has(t)) belowTiers++;
      else if (!passesOthers(o) || (onlyNew && !selectIsNew(state, o))) others++;
    }
    const dropped = activeTiers.has("dropped") ? 0 : tierCounts.dropped;
    const unscored = activeTiers.has("unscored") ? 0 : tierCounts.unscored;
    return { belowTiers, dropped, unscored, others, total: belowTiers + dropped + unscored + others };
  }, [all, activeTiers, passesOthers, onlyNew, state, tierCounts]);

  const relevantTotal = useMemo(() => all.filter((o) => isRelevant(o.score)).length, [all]);
  const newTotal = useMemo(
    () => all.filter((o) => isRelevant(o.score) && selectIsNew(state, o)).length,
    [all, state],
  );
  const filtersActive =
    tiers.size > 0 || kindFilter !== "Tous" || sourceFilter !== "Toutes" || dueFilter !== "all" || onlyNew;

  function resetFilters() {
    setTiers(new Set());
    setKindFilter("Tous");
    setSourceFilter("Toutes");
    setDueFilter("all");
    setOnlyNew(false);
  }

  function toggleGroup(key: string) {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  // Nouveau filtre, tri ou espace : on repart d'une fenêtre courte.
  useEffect(() => {
    setLimit(PAGE);
  }, [tiers, kindFilter, sourceFilter, dueFilter, onlyNew, sort, group, space]);

  // Sélection : garder valide quand la liste change.
  useEffect(() => {
    if (ordered.length === 0) {
      if (selId !== null) setSelId(null);
    } else if (!selId || !ordered.some((o) => o.id === selId)) {
      setSelId(ordered[0].id);
    }
  }, [ordered, selId]);

  // La ligne sélectionnée AU CLAVIER reste en vue — y compris quand elle vient
  // d'être montée par l'extension de la fenêtre (j en butée).
  useEffect(() => {
    if (!selId || !scrollToSel.current) return;
    scrollToSel.current = false;
    feedRef.current
      ?.querySelector(`[data-id="${selId}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [selId]);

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
      scrollToSel.current = true;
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

  /* ---------------- Aide clavier ---------------- */
  const [helpOpen, setHelpOpen] = useState(false);

  // Raccourcis clavier j/k/s/e/o/Enter/?.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const el = e.target as HTMLElement;
      if (el.matches("input, textarea")) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      // Entrée sur le lien du titre (Tab depuis la ligne) : c'est le lien qui
      // joue — on n'ouvre pas la fiche à sa place.
      if (e.key === "Enter" && el.closest("a[href]")) return;
      const modalOpen = state.drawerId !== null;
      const list = ordered;
      const move = (dir: number) => {
        if (list.length === 0) return;
        const i = list.findIndex((o) => o.id === selId);
        const ni = i === -1 ? 0 : Math.min(Math.max(i + dir, 0), list.length - 1);
        scrollToSel.current = true;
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
        case "?": if (!modalOpen) { e.preventDefault(); setHelpOpen((v) => !v); } break;
        case "Escape": if (helpOpen) setHelpOpen(false); break;
        // preventDefault : sinon le keypress Entrée qui suit atterrit sur le
        // bouton Fermer que la fiche vient de focaliser, et la referme aussitôt.
        case "Enter": if (!modalOpen && selId) { e.preventDefault(); store.openDrawer(selId); } break;
      }
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [ordered, selId, limit, state.drawerId, store, helpOpen]); // eslint-disable-line react-hooks/exhaustive-deps

  /* ---------------- Fenêtre de rendu par groupe ---------------- */
  // Chaque groupe déplié consomme la fenêtre dans l'ordre. Au-delà, on
  // n'affiche plus que quelques en-têtes (avec leur compteur) sous « Afficher
  // plus » : par entreprise ou par lieu il y a des milliers de groupes, et des
  // milliers d'en-têtes collants figent le navigateur.
  let remaining = limit;
  let lastShownKey: string | null = null;
  let beyondShown = 0;
  let beyondHidden = 0;
  const rendered: { g: (typeof groups)[number]; shown: OpportunityWithApplication[]; isCollapsed: boolean }[] = [];
  for (const g of groups) {
    const isCollapsed = collapsed.has(g.key);
    const shown = isCollapsed ? [] : g.rows.slice(0, Math.max(0, remaining));
    if (!isCollapsed) {
      if (shown.length > 0) lastShownKey = g.key;
      remaining -= g.rows.length;
    }
    const beyond = !isCollapsed && shown.length === 0;
    if (beyond && beyondShown >= BEYOND_HEADERS) {
      beyondHidden++;
      continue;
    }
    if (beyond) beyondShown++;
    rendered.push({ g, shown, isCollapsed });
  }
  const shownCount = ordered.length > limit ? limit : ordered.length;
  const moreCount = ordered.length - shownCount;
  const sortLabel = SORT_OPTIONS.find((o) => o.id === sort)!.label.toLowerCase();

  let rowIndex = 0;

  return (
    <div className="scroll">
      <main className="inbox">
        <div className="inbox-head">
          <h1>Inbox</h1>
          <p className="page-sum">
            <b>{formatCount(relevantTotal)}</b> signaux pertinents
            <span className="sep">·</span>
            <b>{formatCount(newTotal)}</b> nouveaux depuis ton dernier passage
            <span className="sep">·</span>triés par {sortLabel}
          </p>
        </div>

        <div className="tiers" role="group" aria-label="Paliers de score">
          {SCORE_TIERS.map((t) => (
            <TierChip
              key={t.id}
              label={t.label}
              range={t.range}
              count={tierCounts[t.id]}
              colorVar={scoreColorVar(t.min)}
              on={tiers.has(t.id)}
              dim={tiers.size > 0 && !tiers.has(t.id)}
              onClick={() => toggleTier(t.id)}
            />
          ))}
          <span className="tiers-sep" aria-hidden="true" />
          {HIDDEN_TIERS.map((t) => (
            <TierChip
              key={t.id}
              label={t.label}
              range={t.range}
              count={tierCounts[t.id]}
              colorVar="var(--ink-4)"
              on={tiers.has(t.id)}
              dim={tiers.size > 0 && !tiers.has(t.id)}
              busy={tiers.has(t.id) && hiddenLoading}
              onClick={() => toggleTier(t.id)}
            />
          ))}
          {tiers.size > 0 ? (
            <button className="tiers-reset" onClick={() => setTiers(new Set())}>
              Tous les pertinents
            </button>
          ) : null}
        </div>

        <div className="toolbar">
          <FilterDropdown label="Tri" value={SORT_OPTIONS.find((o) => o.id === sort)!.label} options={SORT_OPTIONS.map((o) => o.label)} onChange={(l) => setSort(SORT_OPTIONS.find((o) => o.label === l)!.id)} />
          <FilterDropdown label="Grouper" value={GROUP_OPTIONS.find((o) => o.id === group)!.label} options={GROUP_OPTIONS.map((o) => o.label)} onChange={(l) => setGroup(GROUP_OPTIONS.find((o) => o.label === l)!.id)} />
          <FilterDropdown label="Type" value={kindFilter} options={kindOptions} onChange={setKindFilter} />
          <FilterDropdown label="Source" value={sourceFilter} options={sourceOptions} onChange={setSourceFilter} />
          <FilterDropdown label="Échéance" value={DUE_OPTIONS.find((o) => o.id === dueFilter)!.label} options={DUE_OPTIONS.map((o) => o.label)} onChange={(l) => setDueFilter(DUE_OPTIONS.find((o) => o.label === l)!.id)} />
          <button
            className={`filter toggle${onlyNew ? " on" : ""}`}
            aria-pressed={onlyNew}
            onClick={() => setOnlyNew((v) => !v)}
            title="Seulement les signaux arrivés depuis ton dernier passage"
          >
            Nouveaux <i>{formatCount(newCount)}</i>
          </button>
          <div className="right">
            <span>
              <b>{formatCount(visible.length)}</b> affiché{visible.length > 1 ? "s" : ""}
            </span>
            {aside.total > 0 ? (
              <>
                <span className="sep">·</span>
                <span title="Détail sous la liste">{formatCount(aside.total)} mis de côté</span>
              </>
            ) : null}
            <HelpMenu open={helpOpen} onToggle={() => setHelpOpen((v) => !v)} onClose={() => setHelpOpen(false)} />
          </div>
        </div>

        <section className="panel feed" ref={feedRef} aria-label="Signaux à trier">
          {ordered.length === 0 && groups.length === 0 ? (
            <div className="empty">
              <svg className="glyph" viewBox="0 0 44 24" fill="none" aria-hidden="true">
                <line x1="2" y1="17" x2="42" y2="17" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                <circle className="dot" cx="22" cy="8" r="3.4" />
              </svg>
              <b>{hiddenLoading ? "Chargement…" : filtersActive ? "Rien avec ces filtres." : "Inbox zéro — l'horizon est dégagé."}</b>
              <p>
                {hiddenLoading
                  ? "Les signaux écartés et non scorés arrivent."
                  : filtersActive
                    ? "Élargis les filtres pour revoir les signaux mis de côté."
                    : "Prochain scan automatique demain à 06:00."}
              </p>
            </div>
          ) : (
            rendered.map(({ g, shown, isCollapsed }) => {
              const beyond = !isCollapsed && shown.length === 0;
              const startIndex = rowIndex;
              rowIndex += shown.length;
              return (
                <div key={g.key} className="feed-group">
                  <button
                    className={`group-head${isCollapsed ? " collapsed" : ""}${beyond ? " beyond" : ""}`}
                    style={g.colorVar ? ({ "--tc": g.colorVar } as CSSProperties) : undefined}
                    onClick={() => toggleGroup(g.key)}
                    aria-expanded={!isCollapsed}
                  >
                    {CHEVRON}
                    {g.colorVar ? <span className="swatch" aria-hidden="true" /> : null}
                    {g.label}
                    {g.note ? <span className="note">{g.note}</span> : null}
                    <span className="n">{formatCount(g.rows.length)}</span>
                    {beyond ? <span className="later">plus bas — « Afficher plus »</span> : null}
                  </button>
                  {shown.map((o, i) => (
                    <FeedRow
                      key={o.id}
                      index={startIndex + i}
                      opp={o}
                      fresh={selectIsNew(state, o)}
                      sel={o.id === selId}
                      leaving={leaving}
                      onOpen={() => store.openDrawer(o.id)}
                      onSelect={() => setSelId(o.id)}
                      onLike={() => triage(o.id, "like")}
                      onSkip={() => triage(o.id, "skip")}
                      onAnnonce={() => openAnnonce(o)}
                    />
                  ))}
                  {g.key === lastShownKey && moreCount > 0 ? (
                    <button
                      className="btn btn-ghost btn-sm feed-more"
                      onClick={() => setLimit((l) => l + PAGE)}
                    >
                      Afficher {formatCount(Math.min(PAGE, moreCount))} de plus
                      <span className="mono">· {formatCount(moreCount)} restants</span>
                    </button>
                  ) : null}
                </div>
              );
            })
          )}
          {beyondHidden > 0 ? (
            <div className="feed-loading">
              … et {formatCount(beyondHidden)} autre{beyondHidden > 1 ? "s" : ""} groupe{beyondHidden > 1 ? "s" : ""} plus bas — « Afficher plus » pour continuer
            </div>
          ) : null}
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
          {aside.total > 0 ? (
            <div className="feed-aside">
              <span>
                Mis de côté : {asideParts(aside).join(" · ")}
              </span>
              <button className="btn btn-subtle btn-sm" onClick={resetFilters}>
                Tout remettre
              </button>
            </div>
          ) : null}
        </section>
      </main>
    </div>
  );
}

function asideParts(a: { belowTiers: number; dropped: number; unscored: number; others: number }): string[] {
  const parts: string[] = [];
  if (a.belowTiers) parts.push(`${formatCount(a.belowTiers)} hors des paliers cochés`);
  if (a.dropped) parts.push(`${formatCount(a.dropped)} écartées par les règles`);
  if (a.unscored) parts.push(`${formatCount(a.unscored)} pas encore scorées`);
  if (a.others) parts.push(`${formatCount(a.others)} par type, source, échéance ou nouveauté`);
  return parts;
}

function TierChip({
  label,
  range,
  count,
  colorVar,
  on,
  dim,
  busy,
  onClick,
}: {
  label: string;
  range: string;
  count: number;
  colorVar: string;
  on: boolean;
  dim: boolean;
  busy?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      className={`tier${on ? " on" : ""}${dim ? " dim" : ""}${count === 0 ? " zero" : ""}${busy ? " busy" : ""}`}
      style={{ "--tc": colorVar } as CSSProperties}
      aria-pressed={on}
      onClick={onClick}
      title={on ? `Retirer le palier ${label}` : `Ne voir que ${label} (cumulable)`}
    >
      {label}
      <span className="range">{range}</span>
      <span className="n">{formatCount(count)}</span>
    </button>
  );
}

function FeedRow({
  opp,
  index,
  fresh,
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
  fresh: boolean;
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
  const provisional = isProvisionalScore(opp);
  const reason = scoreReasonText(opp.scoreReason);

  return (
    <article
      className={`feed-row list-in${sel ? " sel" : ""}${leaveClass}`}
      style={{ animationDelay: `calc(${Math.min(index, 8)} * var(--t-stagger))` }}
      data-id={opp.id}
      tabIndex={0}
      onClick={onOpen}
      onFocus={onSelect}
      aria-label={`${opp.company}, ${opp.title}, ${opp.score === null ? "pas encore scoré" : `score ${opp.score}${provisional ? " provisoire" : ""}`}${fresh ? ", nouveau" : ""}`}
    >
      <ScoreBadge score={opp.score} provisional={provisional} />
      <Tile company={opp.company} />
      <div className="f-body">
        {/* Titre = vrai lien vers l'annonce ; le reste de la ligne ouvre la fiche. */}
        <div className="f-title">
          {fresh ? <span className="f-new" title="Nouveau depuis ton dernier passage" /> : null}
          <TitleLink url={opp.url}>{opp.title}</TitleLink>
        </div>
        <div className="f-reason" title={provisional ? `Score provisoire (repli heuristique) — ${reason}` : reason}>
          {HORIZON_GLYPH}
          {provisional ? <span className="prov-tag">provisoire</span> : null}
          <span>{reason}</span>
        </div>
        <div className="f-meta">
          {opp.company}<span className="sep">·</span>{opp.location}<span className="sep">·</span>{KIND_TAG_LABELS[opp.kind]}
        </div>
      </div>
      {opp.deadline ? (
        <span className={`due f-due ${tone}`}>
          <b>{du! < 0 ? "Dépassée" : du === 0 ? "Aujourd'hui" : `dans ${du} j`}</b>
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

/** Ferme un menu au clic en dehors de `ref`. */
function useClickOutside(ref: React.RefObject<HTMLElement | null>, onOutside: () => void) {
  useEffect(() => {
    function onDoc(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) onOutside();
    }
    document.addEventListener("click", onDoc);
    return () => document.removeEventListener("click", onDoc);
  }, [ref, onOutside]);
}

const SHORTCUTS: { keys: string[]; label: string }[] = [
  { keys: ["j", "k"], label: "Signal suivant / précédent" },
  { keys: ["↵"], label: "Ouvrir la fiche" },
  { keys: ["s"], label: "Ajouter à la Wishlist" },
  { keys: ["e"], label: "Ignorer" },
  { keys: ["o"], label: "Ouvrir l'annonce" },
  { keys: ["⌘K"], label: "Rechercher, naviguer" },
  { keys: ["Échap"], label: "Fermer" },
  { keys: ["?"], label: "Cette aide" },
];

function HelpMenu({ open, onToggle, onClose }: { open: boolean; onToggle: () => void; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useClickOutside(ref, onClose);
  return (
    <div className="dd help" ref={ref}>
      <button
        className="iconbtn"
        aria-label="Raccourcis clavier"
        title="Raccourcis clavier (?)"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={(e) => { e.stopPropagation(); onToggle(); }}
      >
        ?
      </button>
      {open ? (
        <div className="menu" role="dialog" aria-label="Raccourcis clavier">
          <div className="help-title">Raccourcis clavier</div>
          {SHORTCUTS.map((s) => (
            <div className="help-row" key={s.label}>
              <span>{s.label}</span>
              <span className="keys">{s.keys.map((k) => <span className="kbd" key={k}>{k}</span>)}</span>
            </div>
          ))}
        </div>
      ) : null}
    </div>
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
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const isDefault = value === options[0];
  useClickOutside(ref, () => setOpen(false));

  // Menu au clavier : l'option courante prend le focus à l'ouverture, ↑/↓
  // circulent, Échap referme et rend le focus au bouton.
  useEffect(() => {
    if (!open) return;
    menuRef.current?.querySelector<HTMLButtonElement>("button.on, button")?.focus();
  }, [open]);
  function onMenuKey(e: ReactKeyboardEvent<HTMLDivElement>) {
    const items = Array.from(menuRef.current?.querySelectorAll<HTMLButtonElement>("button") ?? []);
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const i = items.indexOf(document.activeElement as HTMLButtonElement);
      const d = e.key === "ArrowDown" ? 1 : -1;
      items[(i + d + items.length) % items.length]?.focus();
    } else if (e.key === "Escape") {
      e.stopPropagation();
      setOpen(false);
      triggerRef.current?.focus();
    }
  }

  return (
    <div className="dd" ref={ref}>
      <button
        ref={triggerRef}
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
        <div className="menu" role="menu" aria-label={`Filtre ${label}`} ref={menuRef} onKeyDown={onMenuKey}>
          {options.map((opt) => (
            <button
              key={opt}
              role="menuitemradio"
              aria-checked={value === opt}
              className={value === opt ? "on" : ""}
              onClick={() => { onChange(opt); setOpen(false); triggerRef.current?.focus(); }}
            >
              {opt}
              <svg className="check" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="m5 13 4 4L19 7" /></svg>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
