"use client";

import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { ScoreBadge, Tile, useEntrance } from "@/components/ui/atoms";
import { OfferLink, offerRowHandlers, openOfferInNewTab } from "@/components/ui/offer-link";
import {
  HIDDEN_TIERS,
  isProvisionalScore,
  isRelevant,
  KIND_TAG_LABELS,
  SCORE_TIERS,
  scoreReasonText,
  sourceLabel,
  type TierId,
} from "@/lib/constants";
import type { InboxSeed } from "@/lib/data-server";
import { daysUntil, formatCount, formatDateShort, referenceNowMs } from "@/lib/format";
import { UNSURE_BADGE, agedCopy, agedCopyNotice } from "@/lib/offer-health";
import {
  countOfScoreFilter,
  DEFAULT_COLLAPSED,
  DEFAULT_SCORE_FILTER,
  DUE_OPTIONS,
  GROUP_OPTIONS,
  INBOX_PREFS_COOKIE,
  isPersistedGroupKey,
  parseInboxPrefs,
  SCORE_FILTER_OPTIONS,
  SORT_OPTIONS,
  tiersOfScoreFilter,
  unfoldForScoreFilter,
  type DueFilter,
  type InboxGroup,
  type InboxPrefs,
  type InboxSort,
  type ScoreFilter,
} from "@/lib/inbox";
import { INBOX_PAGE, inboxQueryOf, layoutInboxView, type InboxQuery } from "@/lib/inbox-view";
import { firstRead, inboxEmptyState } from "@/lib/first-read";
import { selectIsNew, useAppState, useAppStore } from "@/lib/store";
import { IN_PROCESS_BADGE, processLine, processOf, type CompanyProcess } from "@/lib/company-process";
import type { OfferMark } from "@/lib/company-history";
import { HistoryMark, useMarkOf } from "@/components/history/company-history";
import { useNetworkState } from "@/lib/reseau/store";
import { useSpace } from "@/lib/space";
import type { Kind, Opportunity } from "@/lib/types";
import { useInboxView } from "./use-inbox-view";
import { requestFicheAction } from "@/lib/fiche-intent";
import { ScanStatus, PageTools } from "@/components/shell/topbar";
import { Icon } from "@/components/ui/icons";
import { InboxStatusStrip, JOB_TABS, TrackedRows, useJobTabs, type JobTab } from "./job-tabs";

const HORIZON_GLYPH = (
  <svg className="glyph" width="13" height="13" viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <line x1="4" y1="16.5" x2="20" y2="16.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    <circle cx="12" cy="9" r="3.2" fill="currentColor" />
  </svg>
);
const FUNNEL = (
  <svg className="fx" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
    <path d="M4 6h16M7 12h10M10 18h4" />
  </svg>
);
const CLOSE = (
  <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
    <path d="M6 6l12 12M18 6 6 18" />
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

// Préférences de lecture (tri, regroupement, groupes repliés) : propres à ce navigateur,
// gardées dans localStorage ET dans un cookie — le serveur sert avec la page la vue de ces
// réglages (`getServerInboxSeed`), l'écran part d'eux sans relire (audit du 18/10).
const PREFS_KEY = "kairo-inbox";
function readPrefs(): Partial<InboxPrefs> {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    return raw ? parseInboxPrefs(JSON.parse(raw)) : {};
  } catch {
    return {};
  }
}
function writePrefs(p: InboxPrefs): void {
  const value = JSON.stringify(p);
  try {
    localStorage.setItem(PREFS_KEY, value);
  } catch {
    /* mode privé : les préférences ne survivent pas à la session, sans gravité */
  }
  document.cookie = `${INBOX_PREFS_COOKIE}=${encodeURIComponent(value)}; path=/; max-age=31536000; samesite=lax`;
}

interface Leaving {
  id: string;
  mode: "like" | "skip";
}

const ALL_KINDS = Object.keys(KIND_TAG_LABELS) as Kind[];
const ZERO_TIERS = Object.fromEntries([...SCORE_TIERS, ...HIDDEN_TIERS].map((t) => [t.id, 0])) as Record<TierId, number>;

export function InboxFeed({ seed = null }: { seed?: InboxSeed | null }) {
  const state = useAppState();
  const store = useAppStore();
  // « Déjà postulé chez cette boîte ? » : la marque de chaque ligne (aucun effet sur la note).
  const markOf = useMarkOf();
  const { space } = useSpace();
  const nowMs = referenceNowMs();
  // Stagger d'entrée au premier montage de la page seulement.
  const entering = useEntrance();

  /* ---------------- Préférences persistées ---------------- */
  // La vue servie avec la page porte les réglages du cookie : l'écran part d'eux. Le navigateur
  // (localStorage) est relu après le montage — il ne diffère que si le cookie manque encore.
  const [sort, setSort] = useState<InboxSort>(() => seed?.prefs.sort ?? "score");
  const [group, setGroup] = useState<InboxGroup>(() => seed?.prefs.group ?? "auto");
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set(seed?.prefs.collapsed ?? DEFAULT_COLLAPSED));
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
  // Score : un seuil (défaut 70+) ou une corbeille (écartées, non notées) — un
  // filtre comme les autres, montré en chip (décision de Ben du 13/10 : « une ligne »).
  // Les corbeilles ne se chargent qu'à la demande.
  const [scoreFilter, setScoreFilter] = useState<ScoreFilter>(DEFAULT_SCORE_FILTER);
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
  // Onglets de la liste (proposition « AIApply », 25/10) : « À trier » = les signaux (la vue
  // servie par la base, inchangée) ; Wishlist, Envoyées, Ignorées = les candidatures de l'espace,
  // déjà dans le store (rien de plus n'est lu).
  const [tab, setTab] = useState<JobTab>("sort");
  const jobTabs = useJobTabs(space);
  const [selId, setSelId] = useState<string | null>(null);
  const [leaving, setLeaving] = useState<Leaving | null>(null);
  const feedRef = useRef<HTMLDivElement>(null);
  // Vrai seulement quand la sélection vient du clavier : c'est le seul cas où
  // l'on fait défiler jusqu'à elle. (Le faire à chaque extension de la fenêtre
  // renvoyait « Afficher plus » en haut de page.)
  const scrollToSel = useRef(false);

  const activeTiers = useMemo(() => new Set<TierId>(tiersOfScoreFilter(scoreFilter)), [scoreFilter]);
  const wantsHidden = scoreFilter === "dropped" || scoreFilter === "unscored";

  /* ---------------- La vue : demandée au serveur, jamais le catalogue ---------------- */
  // Familles de sources déjà vues (toutes vues confondues) : le filtre « Source »
  // est un libellé, la requête porte les familles qui ont ce libellé.
  const [seenSources, setSeenSources] = useState<string[]>(() => seed?.view.sources ?? []);
  const sourceKeys = useMemo(
    () => (sourceFilter === "Toutes" ? null : seenSources.filter((k) => sourceLabel(k) === sourceFilter).sort()),
    [sourceFilter, seenSources],
  );
  const query: InboxQuery = useMemo(
    () =>
      inboxQueryOf({
        space,
        sort,
        group,
        scoreFilter,
        kinds: kindFilter === "Tous" ? null : ALL_KINDS.filter((k) => KIND_TAG_LABELS[k] === kindFilter),
        sources: sourceKeys,
        due: dueFilter,
        onlyNew,
        onlyIds: onlyNetwork ? networkIds : null,
        collapsed,
        today: new Date(nowMs).toISOString().slice(0, 10),
        lastVisitAt: state.lastVisitAt,
      }),
    [space, sort, group, scoreFilter, kindFilter, sourceKeys, dueFilter, onlyNew, onlyNetwork, networkIds, collapsed, nowMs, state.lastVisitAt],
  );
  // Rien n'est demandé au serveur avant d'avoir lu les réglages du navigateur : sinon une vue par défaut, aussitôt jetée.
  const { view, query: shownQuery, loading, failed, retry } = useInboxView(query, limit, seed, prefsReady);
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

  // Les filtres actifs, en chips retirables sous la barre — le score en fait partie.
  const chips: { key: string; label: string; value: string; remove: () => void }[] = [];
  if (scoreFilter !== "all") chips.push({ key: "score", label: "Score", value: SCORE_FILTER_OPTIONS.find((o) => o.id === scoreFilter)!.chip, remove: () => pickScoreFilter("all") });
  if (kindFilter !== "Tous") chips.push({ key: "kind", label: "Type", value: kindFilter, remove: () => setKindFilter("Tous") });
  if (sourceFilter !== "Toutes") chips.push({ key: "source", label: "Source", value: sourceFilter, remove: () => setSourceFilter("Toutes") });
  if (dueFilter !== "all") chips.push({ key: "due", label: "Échéance", value: DUE_OPTIONS.find((o) => o.id === dueFilter)!.label, remove: () => setDueFilter("all") });
  if (onlyNew) chips.push({ key: "new", label: "Nouveaux", value: formatCount(newCount), remove: () => setOnlyNew(false) });
  if (onlyNetwork) chips.push({ key: "network", label: "Avec un contact", value: formatCount(networkCount), remove: () => setOnlyNetwork(false) });
  const filtersActive = chips.length > 0;

  function resetFilters() {
    pickScoreFilter("all");
    setKindFilter("Tous");
    setSourceFilter("Toutes");
    setDueFilter("all");
    setOnlyNew(false);
    setOnlyNetwork(false);
  }

  // Choisir un filtre de score = vouloir voir ces offres : ses paliers repliés s'ouvrent.
  function pickScoreFilter(f: ScoreFilter) {
    setScoreFilter(f);
    setCollapsed((prev) => {
      const next = unfoldForScoreFilter([...prev], f);
      return next.length === prev.size ? prev : new Set(next);
    });
  }

  // Tous les groupes affichés repliés : la liste est vide alors que le compteur ne l'est pas.
  function unfoldAll(keys: string[]) {
    setCollapsed((prev) => new Set([...prev].filter((k) => !keys.includes(k))));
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
  }, [scoreFilter, kindFilter, sourceFilter, dueFilter, onlyNew, onlyNetwork, sort, group, space]);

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

  // Raccourcis clavier j/k/s/e/o/Enter (affichés nulle part : ni badge ni aide).
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (tab !== "sort") return;
      const el = e.target as HTMLElement;
      if (el.matches("input, textarea")) return;
      // Entrée sur un lien ou un bouton (titre, barre de filtres, chips, menus) :
      // c'est lui qui joue — on n'ouvre pas la fiche à sa place.
      if (e.key === "Enter" && el.closest("a[href], button, [role='menu']")) return;
      const modalOpen = state.drawerId !== null;
      // Cmd / Ctrl + Entrée sur la ligne choisie : la page de l'offre dans un nouvel onglet.
      if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && !e.altKey && !modalOpen && selId) {
        e.preventDefault();
        openOfferInNewTab(selId);
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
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
  }, [ordered, selId, limit, state.drawerId, store, tab]); // eslint-disable-line react-hooks/exhaustive-deps

  /* ---------------- Fenêtre de rendu par groupe ---------------- */
  // Chaque groupe déplié consomme la fenêtre dans l'ordre. Au-delà, on
  // n'affiche plus que quelques en-têtes (avec leur compteur) sous « Afficher
  // plus » : par entreprise ou par lieu il y a des milliers de groupes, et des
  // milliers d'en-têtes collants figent le navigateur (`layoutInboxView`).
  const rendered = layout?.groups ?? [];
  // Pas pendant une lecture : un dépliage demandé attend ses lignes, le bandeau n'aurait plus rien à faire.
  const folded = !loading && rendered.length > 0 && rendered.every((g) => g.collapsed) ? rendered.map((g) => g.key) : null;
  const empty = inboxEmptyState({ loading, failed, filtersActive, wantsHidden, unread });
  const lastShownKey = layout?.lastShownKey ?? null;
  const beyondHidden = layout?.beyondHidden ?? 0;
  const moreCount = layout?.moreCount ?? 0;

  // Onglets : ← / → circulent (motif « tablist »), Début / Fin vont aux bouts.
  function tabKeys(e: ReactKeyboardEvent<HTMLDivElement>) {
    const i = JOB_TABS.findIndex((t) => t.id === tab);
    const to = e.key === "ArrowRight" ? i + 1 : e.key === "ArrowLeft" ? i - 1 : e.key === "Home" ? 0 : e.key === "End" ? JOB_TABS.length - 1 : null;
    if (to === null) return;
    e.preventDefault();
    const next = JOB_TABS[(to + JOB_TABS.length) % JOB_TABS.length];
    setTab(next.id);
    document.getElementById(`jobs-tab-${next.id}`)?.focus();
  }

  let rowIndex = 0;

  return (
    <div className="scroll">
      <main className="inbox">
        <div className="inbox-head has-tools">
          <div className="ph-title">
            <h1>Inbox</h1>
            <ScanStatus />
          </div>
          {/* Pas de total du catalogue ici : c'est un chiffre de volume, et il est faux à
              l'œil (l'essentiel est « faible »). Le chapeau ne dit que ce qui a bougé. */}
          <p className="page-sum">
            {!view ? (
              "\u00a0"
            ) : newTotal > 0 ? (
              <>
                <b>{formatCount(newTotal)}</b> {newTotal > 1 ? "nouveaux" : "nouveau"} depuis ton dernier passage
              </>
            ) : (
              "Rien de nouveau depuis ton dernier passage"
            )}
          </p>
          <PageTools scan={false} />
        </div>

        {/* Bande d'état (le « Status · Applications Submitted · Job Matches Found » de la référence) :
            le scan, les candidatures envoyées, les nouveaux signaux — jamais le total du catalogue. */}
        <InboxStatusStrip sent={jobTabs.counts.sent} fresh={view ? newTotal : null} />

        {/* Onglets-filtres à compteur (« All · Review Matches · Applied · Declined ») ; à droite la
            recherche (⌘K : offres et entreprises), puis Filtrer et Affichage pour les signaux. */}
        <div className="jobs-bar">
          <div className="jobs-tabs" role="tablist" aria-label="Offres de l'espace" onKeyDown={tabKeys}>
            {JOB_TABS.map((t) => {
              const n = t.id === "sort" ? (view ? relevantTotal : null) : jobTabs.counts[t.id];
              return (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  id={`jobs-tab-${t.id}`}
                  aria-selected={tab === t.id}
                  aria-controls="jobs-panel"
                  tabIndex={tab === t.id ? 0 : -1}
                  className={tab === t.id ? "on" : undefined}
                  onClick={() => setTab(t.id)}
                >
                  {t.label}
                  {n !== null ? <i>{formatCount(n)}</i> : null}
                </button>
              );
            })}
          </div>
          <div className="jobs-tools">
            <button type="button" className="search-launch" onClick={() => window.dispatchEvent(new Event("kairo:open-cmdk"))} aria-label="Rechercher une offre ou une entreprise (Cmd K)">
              <span>Rechercher une offre ou une entreprise…</span>
              <Icon name="search" size={15} />
            </button>
            {/* Filtrer · Affichage (décision de Ben du 13/10, « une ligne ») : le score est un filtre
                comme les autres ; les en-têtes de groupe restent les seuls repères de palier. */}
            {tab === "sort" ? (
              <>
              <FilterMenu
                label="Filtrer"
                icon={FUNNEL}
                badge={chips.length}
                sections={[
                  {
                    title: "Score",
                    options: SCORE_FILTER_OPTIONS.map((o) => ({
                      id: o.id, label: o.label, hint: formatCount(countOfScoreFilter(o.id, tierCounts)), on: scoreFilter === o.id, pick: () => pickScoreFilter(o.id),
                    })),
                  },
                  { title: "Type", options: kindOptions.map((k) => ({ id: k, label: k, on: kindFilter === k, pick: () => setKindFilter(k) })) },
                  { title: "Source", options: sourceOptions.map((k) => ({ id: k, label: k, on: sourceFilter === k, pick: () => setSourceFilter(k) })) },
                  { title: "Échéance", options: DUE_OPTIONS.map((o) => ({ id: o.id, label: o.label, on: dueFilter === o.id, pick: () => setDueFilter(o.id) })) },
                  {
                    title: "Et aussi",
                    multi: true,
                    options: [
                      { id: "new", label: "Nouveaux depuis ton dernier passage", hint: formatCount(newCount), on: onlyNew, pick: () => setOnlyNew((v) => !v) },
                      ...(network.linksAvailable && network.links.length > 0
                        ? [{ id: "network", label: "Avec un contact", hint: formatCount(networkCount), on: onlyNetwork, pick: () => setOnlyNetwork((v) => !v) }]
                        : []),
                    ],
                  },
                ]}
              />
              <FilterMenu
                label="Affichage"
                value={
                  sort !== "score" || group !== "auto"
                    ? `${SORT_OPTIONS.find((o) => o.id === sort)!.label}${group !== "auto" ? ` · ${GROUP_OPTIONS.find((o) => o.id === group)!.label}` : ""}`
                    : undefined
                }
                sections={[
                  { title: "Tri", options: SORT_OPTIONS.map((o) => ({ id: o.id, label: o.label, on: sort === o.id, pick: () => setSort(o.id) })) },
                  { title: "Grouper", options: GROUP_OPTIONS.map((o) => ({ id: o.id, label: o.label, on: group === o.id, pick: () => setGroup(o.id) })) },
                ]}
              />
              </>
            ) : null}
          </div>
        </div>
        {/* Les filtres actifs en chips, et ce qu'ils mettent de côté, sur une ligne sous les onglets. */}
        {tab === "sort" && (chips.length > 0 || aside.total > 0) ? (
          <div className="jobs-meta">
            {chips.length > 0 ? (
              <div className="fchips" role="group" aria-label="Filtres actifs">
                {chips.map((c) => (
                  <span key={c.key} className="fchip">
                    {c.label} <b>{c.value}</b>
                    <button type="button" className="x" aria-label={`Retirer le filtre ${c.label}`} onClick={c.remove}>
                      {CLOSE}
                    </button>
                  </span>
                ))}
                <button type="button" className="tiers-reset" onClick={resetFilters}>
                  Effacer les filtres
                </button>
              </div>
            ) : null}
            <div className="right">
              {/* Le compteur ne parle que quand un filtre change ce qui est affiché. */}
              {view && visibleCount !== relevantTotal ? (
                <span>
                  <b>{formatCount(visibleCount)}</b> affiché{visibleCount > 1 ? "s" : ""}
                </span>
              ) : null}
              {aside.total > 0 && view && visibleCount !== relevantTotal ? <span className="sep">·</span> : null}
              {aside.total > 0 ? (
                <a className="aside-link" href="#mis-de-cote">{formatCount(aside.total)} mis de côté</a>
              ) : null}
            </div>
          </div>
        ) : null}

        <div className="jobs-thead" aria-hidden="true">
          <span>Entreprise</span>
          <span>Offre</span>
          <span>{tab === "sort" ? "Échéance" : "Mis à jour"}</span>
          <span>Action</span>
        </div>
        {tab !== "sort" ? (
          <TrackedRows tab={tab} items={jobTabs.rows[tab]} />
        ) : (
        <section className="panel feed" id="jobs-panel" role="tabpanel" aria-labelledby="jobs-tab-sort" ref={feedRef} aria-busy={loading}>
          {ordered.length === 0 && rendered.length === 0 ? (
            <div className="empty" role="status">
              <svg className="glyph" viewBox="0 0 44 24" fill="none" aria-hidden="true">
                <line x1="2" y1="17" x2="42" y2="17" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                <circle className="dot" cx="22" cy="8" r="3.4" />
              </svg>
              <b>{empty.title}</b>
              <p>{empty.body}</p>
              {empty.retry && !loading ? (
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
                      process={processOf(o.company, state.companyProcesses)}
                      mark={markOf(o)}
                      sel={o.id === selId}
                      leaving={leaving}
                      onOpen={() => store.openDrawer(o.id)}
                      onSelect={() => setSelId(o.id)}
                      onLike={() => triage(o.id, "like")}
                      onSkip={() => triage(o.id, "skip")}
                      onApply={() => {
                        requestFicheAction(o.id, "open_copilot");
                        store.openDrawer(o.id);
                      }}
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
          {folded ? (
            <div className="feed-loading">
              Tous les groupes sont repliés.
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => unfoldAll(folded)}>Tout déplier</button>
            </div>
          ) : null}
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
            <div className="feed-aside" id="mis-de-cote">
              <span>
                Mis de côté : {asideParts(aside).join(" · ")}
              </span>
              {filtersActive ? (
                <button type="button" className="btn btn-subtle btn-sm" onClick={resetFilters}>
                  Effacer les filtres
                </button>
              ) : null}
            </div>
          ) : null}
        </section>
        )}
      </main>
    </div>
  );
}

function unique(values: string[]): string[] {
  return Array.from(new Set(values));
}

function asideParts(a: { belowTiers: number; dropped: number; unscored: number; others: number }): string[] {
  const parts: string[] = [];
  if (a.belowTiers) parts.push(`${formatCount(a.belowTiers)} hors du filtre Score`);
  if (a.dropped) parts.push(`${formatCount(a.dropped)} écartées par les règles`);
  if (a.unscored) parts.push(`${formatCount(a.unscored)} pas encore notées`);
  if (a.others) parts.push(`${formatCount(a.others)} par type, source, échéance ou nouveauté`);
  return parts;
}

function FeedRow({
  opp,
  index,
  entering,
  fresh,
  process,
  mark,
  sel,
  leaving,
  onOpen,
  onSelect,
  onLike,
  onSkip,
  onApply,
}: {
  opp: Opportunity;
  index: number;
  entering: boolean;
  fresh: boolean;
  /** Le compte est déjà en process dans l'entreprise (126) : dit sur la ligne. */
  process: CompanyProcess | null;
  /** Ses autres candidatures dans l'entreprise (historique) : dit sur la ligne, sans toucher à la note. */
  mark: OfferMark | null;
  sel: boolean;
  leaving: Leaving | null;
  onOpen: () => void;
  onSelect: () => void;
  onLike: () => void;
  onSkip: () => void;
  /** « Postuler » : la fiche s'ouvre et lance le copilote (ses questions d'abord). */
  onApply: () => void;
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
  const rowClick = offerRowHandlers(opp.id, onOpen);
  // Reprise LinkedIn / Indeed de plus de 60 jours restée ouverte : à vérifier sur l'annonce.
  const aged = agedCopy(opp, referenceNowMs());
  // Statut en couleur à côté de l'entreprise (« Preparing application » / « • Review » de la référence) :
  // ce qui compte d'abord — en process chez elle, annonce à vérifier, nouveau, sinon à trier.
  const state = process
    ? { tone: "warn", text: IN_PROCESS_BADGE, title: processLine(process) }
    : aged
      ? { tone: "warn", text: UNSURE_BADGE, title: agedCopyNotice(opp.company, aged) }
      : fresh
        ? { tone: "accent", text: "Nouveau", title: "Nouveau depuis ton dernier passage" }
        : { tone: "", text: "À trier", title: undefined };

  return (
    <article
      className={`feed-row jobs-row has-olink${entering ? " list-in" : ""}${sel ? " sel" : ""}${leaveClass}`}
      style={entering ? { animationDelay: `calc(${Math.min(index, 8)} * var(--t-stagger))` } : undefined}
      data-id={opp.id}
      tabIndex={0}
      // Clic : la fiche ; Cmd / Ctrl / molette : la page de l'offre dans un nouvel onglet. Le clavier
      // (Entrée, Cmd + Entrée) passe par les raccourcis de la liste.
      onClick={rowClick.onClick}
      onAuxClick={rowClick.onAuxClick}
      onFocus={onSelect}
      aria-label={`${opp.company}, ${opp.title}, ${opp.score === null ? "pas encore scoré" : `score ${opp.score}${provisional ? " provisoire" : ""}`}${fresh ? ", nouveau" : ""}${process ? ", déjà en process dans l'entreprise" : ""}${aged ? ", annonce à vérifier" : ""}${mark ? `, ${mark.text.toLowerCase()}` : ""}`}
    >
      <div className="j-co">
        <Tile company={opp.company} size={24} />
        <span className="j-co-name">{opp.company}</span>
        <span className={`j-state${state.tone ? ` is-${state.tone}` : ""}`} title={state.title}>{state.text}</span>
      </div>
      <div className="f-body">
        {/* La ligne entière est le lien vers la fiche (étiré) ; l'annonce d'origine : « o » ou la fiche. */}
        <div className="f-title">
          <OfferLink id={opp.id} onOpen={onOpen} stretch focusable={false}>{opp.title}</OfferLink>
          <ScoreBadge score={opp.score} provisional={provisional} />
          {/* ⓘ de la référence : la raison de la note, lue au survol et par les lecteurs d'écran ; le clic ouvre la fiche. */}
          <button type="button" className="why-i" title={reason} aria-label={`Pourquoi ce score : ${reason}`} onClick={(e) => { e.stopPropagation(); onOpen(); }}>
            <Icon name="info" size={14} />
          </button>
        </div>
        <div className="f-reason" title={provisional ? `Score provisoire (repli heuristique) — ${reason}` : reason}>
          {HORIZON_GLYPH}
          {provisional ? <span className="prov-tag">provisoire</span> : null}
          <span>{reason}</span>
        </div>
        <div className="f-meta">
          {opp.location}<span className="sep">·</span>{KIND_TAG_LABELS[opp.kind]}
          {mark ? <HistoryMark mark={mark} opportunityId={opp.id} /> : null}
        </div>
        {/* Téléphone : la même marque, sur sa ligne (une seule des deux est affichée). */}
        {mark ? <div className="f-hist"><HistoryMark mark={mark} opportunityId={opp.id} /></div> : null}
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
        // Sans date connue : une case vide (la colonne reste alignée) — « Rolling » ne se lit que dans la fiche.
        <span className="f-due f-due-none" aria-hidden="true" />
      )}
      <div className="acts">
        <button type="button" className="btn-text danger skip" title="Ignorer (e)" onClick={(e) => { e.stopPropagation(); onSkip(); }}>
          Ignorer
        </button>
        <button type="button" className="btn btn-ghost btn-sm btn-pill like" title="Ajouter à la Wishlist (s)" onClick={(e) => { e.stopPropagation(); onLike(); }}>
          Wishlist
        </button>
        <button type="button" className="btn btn-go btn-sm btn-pill" title="Postuler avec le copilote : la fiche s'ouvre et prépare le formulaire" onClick={(e) => { e.stopPropagation(); onApply(); }}>
          Postuler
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

interface MenuOption {
  id: string;
  label: string;
  /** Compteur à droite (mono). */
  hint?: string;
  on: boolean;
  pick: () => void;
}
interface MenuSection {
  title: string;
  options: MenuOption[];
  /** Cases à cocher : le menu reste ouvert après un clic. */
  multi?: boolean;
}

/**
 * Menu à sections de la barre (« Filtrer », « Affichage ») : `role="menu"`,
 * sections `role="group"`, items radio ou case ; ↑/↓ circulent sur tous les
 * items, Échap rend le focus au bouton. Rien n'est animé : ouvert des dizaines
 * de fois par jour.
 */
function FilterMenu({
  label,
  icon,
  badge,
  value,
  sections,
}: {
  label: string;
  icon?: ReactNode;
  /** Nombre de filtres actifs, affiché après le libellé. */
  badge?: number;
  /** Réglage courant s'il n'est pas le défaut (« Échéance · Lieu »). */
  value?: string;
  sections: MenuSection[];
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  useClickOutside(ref, () => setOpen(false));

  useEffect(() => {
    if (!open) return;
    // L'option courante d'abord (un sélecteur « a, b » rend le premier dans l'ordre du DOM, pas « a »).
    (menuRef.current?.querySelector<HTMLButtonElement>("button.on") ?? menuRef.current?.querySelector<HTMLButtonElement>("button"))?.focus();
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
  const active = (badge ?? 0) > 0 || value !== undefined;
  const name = badge ? `${label} (${badge} actif${badge > 1 ? "s" : ""})` : value ? `${label} : ${value}` : label;

  return (
    <div className="dd" ref={ref}>
      <button
        ref={triggerRef}
        type="button"
        className={`filter${active ? " on" : ""}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={name}
        onClick={(e) => { e.stopPropagation(); setOpen((v) => !v); }}
      >
        {icon}
        {label}
        {badge ? <i>{badge}</i> : value ? <i>{value}</i> : null}
        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
      </button>
      {open && (
        <div className="menu menu-panel" role="menu" aria-label={label} ref={menuRef} onKeyDown={onMenuKey}>
          {sections.map((sec) => (
            <div key={sec.title} role="group" aria-label={sec.title}>
              <div className="menu-sec" aria-hidden="true">{sec.title}</div>
              {sec.options.map((o) => (
                <button
                  key={o.id}
                  type="button"
                  role={sec.multi ? "menuitemcheckbox" : "menuitemradio"}
                  aria-checked={o.on}
                  className={o.on ? "on" : ""}
                  onClick={() => {
                    o.pick();
                    if (!sec.multi) {
                      setOpen(false);
                      triggerRef.current?.focus();
                    }
                  }}
                >
                  <span className="m-label">{o.label}</span>
                  {o.hint ? <span className="m-hint">{o.hint}</span> : null}
                  <svg className="check" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true"><path d="m5 13 4 4L19 7" /></svg>
                </button>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
