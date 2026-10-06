"use client";

import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { ScoreBadge, Tile, TitleLink, useEntrance } from "@/components/ui/atoms";
import {
  HIDDEN_TIERS,
  isProvisionalScore,
  isRelevant,
  KIND_TAG_LABELS,
  SCORE_TIERS,
  scoreColorVar,
  scoreReasonText,
  sourceLabel,
  type TierId,
} from "@/lib/constants";
import type { InboxSeed } from "@/lib/data-server";
import { daysUntil, formatCount, formatDateShort, referenceNowMs } from "@/lib/format";
import {
  DEFAULT_COLLAPSED,
  DUE_OPTIONS,
  effectiveGroup,
  GROUP_OPTIONS,
  isInboxGroup,
  isInboxSort,
  isPersistedGroupKey,
  SORT_OPTIONS,
  type DueFilter,
  type InboxGroup,
  type InboxSort,
} from "@/lib/inbox";
import { INBOX_PAGE, layoutInboxView, RELEVANT_TIER_IDS, type InboxQuery } from "@/lib/inbox-view";
import { firstRead } from "@/lib/first-read";
import { selectIsNew, useAppState, useAppStore } from "@/lib/store";
import { useNetworkState } from "@/lib/reseau/store";
import { useSpace } from "@/lib/space";
import type { Kind, Opportunity } from "@/lib/types";
import { useInboxView } from "./use-inbox-view";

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

// Rendu fenêtré : `INBOX_PAGE` lignes montées (tous groupes dépliés confondus),
// puis « Afficher plus » — sans bouger le défilement — ou j/k en butée. Les
// lignes viennent du serveur par fenêtres (`useInboxView`, lib/inbox-view.ts).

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

const RELEVANT_TIERS = new Set<TierId>(RELEVANT_TIER_IDS);
const HIDDEN_TIER_IDS = HIDDEN_TIERS.map((t) => t.id);
const ALL_KINDS = Object.keys(KIND_TAG_LABELS) as Kind[];
const ZERO_TIERS = Object.fromEntries([...SCORE_TIERS, ...HIDDEN_TIERS].map((t) => [t.id, 0])) as Record<TierId, number>;

export function InboxFeed({ seed = null }: { seed?: InboxSeed | null }) {
  const state = useAppState();
  const store = useAppStore();
  const { space } = useSpace();
  const nowMs = referenceNowMs();
  // Stagger d'entrée au premier montage de la page seulement.
  const entering = useEntrance();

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
  // Réseau : signaux chez une organisation où Ben a un contact (lien depuis Aujourd'hui : ?reseau=1).
  const network = useNetworkState();
  const params = useSearchParams();
  const [onlyNetwork, setOnlyNetwork] = useState(false);
  useEffect(() => {
    if (params.get("reseau") === "1") setOnlyNetwork(true);
  }, [params]);
  const networkIds = useMemo(() => Array.from(new Set(network.links.map((l) => l.opportunityId))).sort(), [network.links]);
  const [limit, setLimit] = useState(INBOX_PAGE);
  const [selId, setSelId] = useState<string | null>(null);
  const [leaving, setLeaving] = useState<Leaving | null>(null);
  const feedRef = useRef<HTMLDivElement>(null);
  // Vrai seulement quand la sélection vient du clavier : c'est le seul cas où
  // l'on fait défiler jusqu'à elle. (Le faire à chaque extension de la fenêtre
  // renvoyait « Afficher plus » en haut de page.)
  const scrollToSel = useRef(false);

  const activeTiers = useMemo(() => (tiers.size ? tiers : RELEVANT_TIERS), [tiers]);
  const wantsHidden = HIDDEN_TIER_IDS.some((id) => tiers.has(id));

  function toggleTier(id: TierId) {
    setTiers((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  /* ---------------- La vue : demandée au serveur, jamais le catalogue ---------------- */
  // Familles de sources déjà vues (toutes vues confondues) : le filtre « Source »
  // est un libellé, la requête porte les familles qui ont ce libellé.
  const [seenSources, setSeenSources] = useState<string[]>(() => seed?.view.sources ?? []);
  const sourceKeys = useMemo(
    () => (sourceFilter === "Toutes" ? null : seenSources.filter((k) => sourceLabel(k) === sourceFilter).sort()),
    [sourceFilter, seenSources],
  );
  const query: InboxQuery = useMemo(
    () => ({
      space,
      sort,
      group: effectiveGroup(group, sort),
      tiers: [...SCORE_TIERS, ...HIDDEN_TIERS].map((t) => t.id).filter((id) => activeTiers.has(id)),
      kinds: kindFilter === "Tous" ? null : ALL_KINDS.filter((k) => KIND_TAG_LABELS[k] === kindFilter),
      sources: sourceKeys,
      due: dueFilter,
      onlyNew,
      onlyIds: onlyNetwork ? networkIds : null,
      collapsed: Array.from(collapsed).sort(),
      today: new Date(nowMs).toISOString().slice(0, 10),
      lastVisitAt: state.lastVisitAt,
    }),
    [space, sort, group, activeTiers, kindFilter, sourceKeys, dueFilter, onlyNew, onlyNetwork, networkIds, collapsed, nowMs, state.lastVisitAt],
  );
  const { view, query: shownQuery, loading, failed, retry } = useInboxView(query, limit, seed);
  useEffect(() => {
    if (!view) return;
    setSeenSources((seen) => {
      const fresh = view.sources.filter((k) => !seen.includes(k));
      return fresh.length ? [...seen, ...fresh] : seen;
    });
  }, [view]);

  // Un groupe se montre déplié quand ses lignes sont là : replier est immédiat,
  // déplier attend la lecture (la vue affichée le sait encore replié).
  const shownCollapsed = useMemo(
    () => new Set([...collapsed, ...shownQuery.collapsed]),
    [collapsed, shownQuery.collapsed],
  );
  const layout = useMemo(
    () => (view ? layoutInboxView(view, shownQuery, shownCollapsed, limit) : null),
    [view, shownQuery, shownCollapsed, limit],
  );
  const ordered = useMemo(() => layout?.ordered ?? [], [layout]);

  const kindOptions = useMemo(
    () => unique(["Tous", ...(view?.kinds ?? []).map((k) => KIND_TAG_LABELS[k]), ...(kindFilter === "Tous" ? [] : [kindFilter])]),
    [view?.kinds, kindFilter],
  );
  const sourceOptions = useMemo(
    () => unique(["Toutes", ...(view?.sources ?? []).map(sourceLabel), ...(sourceFilter === "Toutes" ? [] : [sourceFilter])]),
    [view?.sources, sourceFilter],
  );

  /* ---------------- Compteurs ---------------- */
  const tierCounts = view?.tierCounts ?? ZERO_TIERS;
  const relevantTotal = view?.relevantTotal ?? 0;
  // Rien de noté pour ce compte dans cet espace (nouveau compte) : « pas encore lu », pas « Inbox zéro ».
  const unread = view
    ? firstRead({ relevant: relevantTotal, dropped: tierCounts.dropped, unscored: tierCounts.unscored }, state.llmJobs)
    : null;
  const newTotal = view?.newTotal ?? 0;
  const visibleCount = view?.visibleCount ?? 0;
  const newCount = view?.newCount ?? 0;
  // Signaux pertinents de l'espace chez une organisation où Ben a un contact : leurs
  // lignes sont dans le store (le Réseau y verse les offres de ses liens).
  const networkCount = useMemo(
    () =>
      networkIds.filter((id) => {
        const o = state.opportunities[id];
        return o && o.space === space && !state.applications[id] && isRelevant(o.score);
      }).length,
    [networkIds, state.opportunities, state.applications, space],
  );
  const hiddenLoading = wantsHidden && loading;

  // Ce que les filtres mettent de côté — dit en clair sous la liste.
  const aside = useMemo(() => {
    const belowTiers = view?.belowTiers ?? 0;
    const others = view?.others ?? 0;
    const dropped = activeTiers.has("dropped") ? 0 : tierCounts.dropped;
    const unscored = activeTiers.has("unscored") ? 0 : tierCounts.unscored;
    return { belowTiers, dropped, unscored, others, total: belowTiers + dropped + unscored + others };
  }, [view?.belowTiers, view?.others, activeTiers, tierCounts]);

  const filtersActive =
    tiers.size > 0 || kindFilter !== "Tous" || sourceFilter !== "Toutes" || dueFilter !== "all" || onlyNew || onlyNetwork;

  function resetFilters() {
    setTiers(new Set());
    setKindFilter("Tous");
    setSourceFilter("Toutes");
    setDueFilter("all");
    setOnlyNew(false);
    setOnlyNetwork(false);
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
    setLimit(INBOX_PAGE);
  }, [tiers, kindFilter, sourceFilter, dueFilter, onlyNew, onlyNetwork, sort, group, space]);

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

  function openAnnonce(o: Opportunity) {
    window.open(o.url, "_blank", "noreferrer");
  }

  // Raccourcis clavier j/k/s/e/o/Enter (l'aide « ? » est globale : topbar).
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
        // En butée de la fenêtre de rendu : on l'étend d'une page (les lignes
        // d'avance sont déjà là, la suite se lit derrière).
        if (ni >= limit) setLimit((l) => Math.max(l, ni + INBOX_PAGE));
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

  /* ---------------- Fenêtre de rendu par groupe ---------------- */
  // Chaque groupe déplié consomme la fenêtre dans l'ordre. Au-delà, on
  // n'affiche plus que quelques en-têtes (avec leur compteur) sous « Afficher
  // plus » : par entreprise ou par lieu il y a des milliers de groupes, et des
  // milliers d'en-têtes collants figent le navigateur (`layoutInboxView`).
  const rendered = layout?.groups ?? [];
  const lastShownKey = layout?.lastShownKey ?? null;
  const beyondHidden = layout?.beyondHidden ?? 0;
  const moreCount = layout?.moreCount ?? 0;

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
          {network.linksAvailable && network.links.length > 0 ? (
            <button
              className={`filter toggle${onlyNetwork ? " on" : ""}`}
              aria-pressed={onlyNetwork}
              onClick={() => setOnlyNetwork((v) => !v)}
              title="Seulement les signaux chez une organisation où tu as un contact"
            >
              Avec un contact <i>{formatCount(networkCount)}</i>
            </button>
          ) : null}
          <div className="right">
            {/* Le total est dans le chapeau : le compteur ne parle que quand un filtre le change. */}
            {view && visibleCount !== relevantTotal ? (
              <span>
                <b>{formatCount(visibleCount)}</b> affiché{visibleCount > 1 ? "s" : ""}
              </span>
            ) : null}
            {aside.total > 0 && view && visibleCount !== relevantTotal ? <span className="sep">·</span> : null}
            {aside.total > 0 ? (
              <>
                <span title="Détail sous la liste">{formatCount(aside.total)} mis de côté</span>
              </>
            ) : null}
          </div>
        </div>

        <section className="panel feed" ref={feedRef} aria-label="Signaux à trier" aria-busy={loading}>
          {ordered.length === 0 && rendered.length === 0 ? (
            <div className="empty" role="status">
              <svg className="glyph" viewBox="0 0 44 24" fill="none" aria-hidden="true">
                <line x1="2" y1="17" x2="42" y2="17" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                <circle className="dot" cx="22" cy="8" r="3.4" />
              </svg>
              <b>{loading ? "Chargement…" : failed ? "Signaux non chargés." : filtersActive ? "Rien avec ces filtres." : unread ? unread.title : "Inbox zéro — l'horizon est dégagé."}</b>
              <p>
                {loading
                  ? hiddenLoading ? "Les signaux écartés et non notés arrivent." : "Les signaux arrivent."
                  : failed
                    ? "La base ne répond pas pour l'instant."
                    : filtersActive
                      ? "Élargis les filtres pour revoir les signaux mis de côté."
                      : unread
                        ? unread.body
                        : "Prochain scan automatique demain matin."}
              </p>
              {failed && !loading ? (
                <button className="btn btn-ghost btn-sm" onClick={retry}>Réessayer</button>
              ) : null}
            </div>
          ) : (
            rendered.map((g) => {
              const startIndex = rowIndex;
              rowIndex += g.shown.length;
              return (
                <div key={g.key} className="feed-group">
                  <button
                    className={`group-head${g.collapsed ? " collapsed" : ""}${g.beyond ? " beyond" : ""}`}
                    style={g.colorVar ? ({ "--tc": g.colorVar } as CSSProperties) : undefined}
                    onClick={() => toggleGroup(g.key)}
                    aria-expanded={!g.collapsed}
                  >
                    {CHEVRON}
                    {g.colorVar ? <span className="swatch" aria-hidden="true" /> : null}
                    {g.label}
                    {g.note ? <span className="note">{g.note}</span> : null}
                    <span className="n">{formatCount(g.count)}</span>
                    {g.beyond ? <span className="later">plus bas — « Afficher plus »</span> : null}
                  </button>
                  {g.shown.map((o, i) => (
                    <FeedRow
                      key={o.id}
                      index={startIndex + i}
                      entering={entering}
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
                      onClick={() => setLimit((l) => l + INBOX_PAGE)}
                    >
                      Afficher {formatCount(Math.min(INBOX_PAGE, moreCount))} de plus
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
          {hiddenLoading && rendered.length > 0 ? (
            <div className="feed-loading" role="status">
              Chargement des signaux écartés et non notés…
            </div>
          ) : failed && rendered.length > 0 ? (
            <div className="feed-loading">
              Signaux non chargés.
              <button className="btn btn-ghost btn-sm" onClick={retry}>Réessayer</button>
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

function unique(values: string[]): string[] {
  return Array.from(new Set(values));
}

function asideParts(a: { belowTiers: number; dropped: number; unscored: number; others: number }): string[] {
  const parts: string[] = [];
  if (a.belowTiers) parts.push(`${formatCount(a.belowTiers)} hors des paliers cochés`);
  if (a.dropped) parts.push(`${formatCount(a.dropped)} écartées par les règles`);
  if (a.unscored) parts.push(`${formatCount(a.unscored)} pas encore notées`);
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
  entering,
  fresh,
  sel,
  leaving,
  onOpen,
  onSelect,
  onLike,
  onSkip,
  onAnnonce,
}: {
  opp: Opportunity;
  index: number;
  entering: boolean;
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
      className={`feed-row${entering ? " list-in" : ""}${sel ? " sel" : ""}${leaveClass}`}
      style={entering ? { animationDelay: `calc(${Math.min(index, 8)} * var(--t-stagger))` } : undefined}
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
      ) : null /* sans date connue : rien — « Rolling » n'est pas une information, il reste dans la fiche */}
      <div className="acts">
        <button className="btn btn-ghost btn-sm like" onClick={(e) => { e.stopPropagation(); onLike(); }}>
          Wishlist <span className="kbd" aria-hidden="true">s</span>
        </button>
        <button className="btn btn-ghost btn-sm skip" onClick={(e) => { e.stopPropagation(); onSkip(); }}>
          Ignorer <span className="kbd" aria-hidden="true">e</span>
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
