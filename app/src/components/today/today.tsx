"use client";

/**
 * Aujourd'hui = le tableau de bord (refonte « Kravio », 17/10/2026, docs/refonte/RAPPORT.md) :
 * « Bonjour » + trois cartes de chiffres (à regarder, envoyées cette semaine, taux de réponse,
 * chacune avec sa courbe), le graphique des 7 ou 14 derniers jours, la colonne « Activité »
 * (Aujourd'hui / Hier / 7 jours, recherche) et le tableau des candidatures en cours, avec un
 * second onglet pour les échéances des signaux. Toutes les données sont réelles : la tranche de
 * l'espace (lue au serveur, comme avant), la série des signaux par jour (lib/data.ts), le store.
 */
import { venueOf } from "@/lib/user";
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import Link from "next/link";
import { openOnKey, ScoreBadge, Tile, TitleLink, useEntrance } from "@/components/ui/atoms";
import { Icon, type IconName } from "@/components/ui/icons";
import { TodayNetwork } from "@/components/reseau/today-network";
import { DropMenu } from "@/components/reseau/ui";
import { APPLICATION_STATUS_LABELS, compareByScore, isProvisionalScore, isRelevant, KANBAN_COLUMNS, KIND_TAG_LABELS, SPACES } from "@/lib/constants";
import {
  activityFeed,
  answeredPerDay,
  DASH_SIGNAL_MIN,
  dayKeys,
  dueActions,
  FEED_PERIODS,
  filterFeed,
  isLive,
  matchesFeed,
  remainingLabel,
  responseStats,
  sentPerDay,
  SERIES_DAYS,
  sparkArea,
  sparkPath,
  timeLabel,
  weekDelta,
  weekdayLabel,
  type ActivityKind,
  type DueAction,
  type FeedPeriod,
} from "@/lib/dashboard";
import { daysUntil, formatCount, formatDateShort, referenceNowMs } from "@/lib/format";
import type { DashboardSeries, TodaySlice } from "@/lib/data";
import { fetchDashboardSeries, fetchTodaySlice } from "@/lib/data-actions";
import { relevantCount } from "@/lib/inbox-view";
import { useSpace } from "@/lib/space";
import { firstRead } from "@/lib/first-read";
import { selectInboxCounts, selectLastRun, useAppState, useAppStore } from "@/lib/store";
import type { ApplicationStatus, Opportunity, Space } from "@/lib/types";

const DATE_HEADER = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/Paris" });
const TIME_FMT = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" });

function cap(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
function plural(n: number, one: string, many: string): string {
  return `${formatCount(n)} ${n > 1 ? many : one}`;
}
function delay(i: number, entering: boolean): CSSProperties | undefined {
  return entering ? { animationDelay: `calc(${Math.min(i, 8)} * var(--t-stagger))` } : undefined;
}
/** Prénom de la salutation : le nom que la session porte (Google), sinon rien — jamais deviné depuis l'e-mail. */
function firstName(user: { name: string | null }): string | null {
  const name = user.name?.trim();
  return name ? cap(name.split(/\s+/)[0]) : null;
}

const FEED_ICON: Record<ActivityKind, IconName> = { signal: "zap", reply: "reply", status: "flag", email: "mail", note: "note", scan: "radar", offer: "check" };
const SERIES_OPTIONS = [
  { id: "signals", label: `Signaux ${DASH_SIGNAL_MIN}+` },
  { id: "sent", label: "Candidatures" },
] as const;
type SeriesId = (typeof SERIES_OPTIONS)[number]["id"];
const PERIOD_OPTIONS = [
  { id: "7", label: "7 jours" },
  { id: "14", label: "14 jours" },
] as const;
type PeriodId = (typeof PERIOD_OPTIONS)[number]["id"];
type TableTab = "candidatures" | "echeances";
type SortKey = "company" | "score" | "status" | "appliedAt" | "due";

const STATUS_COLOR: Record<ApplicationStatus, string> = Object.fromEntries(
  KANBAN_COLUMNS.flatMap((c) => c.statuses.map((s) => [s, c.colorVar])),
) as Record<ApplicationStatus, string>;

export function Today({ seed = null, seriesSeed = null }: { seed?: TodaySlice | null; seriesSeed?: DashboardSeries | null }) {
  const state = useAppState();
  const store = useAppStore();
  const { space } = useSpace();
  const entering = useEntrance();
  const rowClass = entering ? " list-in" : "";
  const spaceLabel = SPACES.find((s) => s.id === space)?.label ?? space;
  const todayIso = new Date(referenceNowMs()).toISOString().slice(0, 10);

  // --- Tranche de l'espace (échéances, meilleurs signaux) : servie avec la page, redemandée au changement d'espace.
  const [slices, setSlices] = useState<Partial<Record<Space, TodaySlice>>>(() => (seed ? { [seed.space]: seed } : {}));
  const [failedSpace, setFailedSpace] = useState<Space | null>(null);
  const readAt = useRef<Partial<Record<Space, number>>>(seed ? { [seed.space]: Object.keys(state.applications).length } : {});
  const applicationCount = Object.keys(state.applications).length;
  const slice = slices[space] ?? null;
  useEffect(() => {
    if (seed) store.absorb([...seed.deadlines, ...seed.signals]);
  }, [seed, store]);
  const counts = selectInboxCounts(state, space);
  const signalsTotal = relevantCount(counts);
  const unread = firstRead({ relevant: signalsTotal, dropped: counts.dropped, unscored: counts.unscored }, state.llmJobs);
  const sliceSignalsLeft = slice ? slice.signals.filter((o) => !state.applications[o.id]).length : 0;
  const stale = slice !== null && sliceSignalsLeft < Math.min(4, signalsTotal) && readAt.current[space] !== applicationCount;
  useEffect(() => {
    if ((slice && !stale) || failedSpace === space) return;
    let cancelled = false;
    (async () => {
      try {
        await store.whenPersisted();
        const readWith = Object.keys(store.getState().applications).length;
        const next = await fetchTodaySlice(space);
        if (cancelled) return;
        readAt.current[space] = readWith;
        store.absorb([...next.deadlines, ...next.signals]);
        setSlices((prev) => ({ ...prev, [space]: next }));
      } catch (err) {
        console.error("[today] lecture de la tranche échouée", err);
        if (!cancelled) setFailedSpace(space);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [space, slice, stale, failedSpace, store]);

  // --- Série des signaux par jour (14 jours) : servie avec la page, redemandée au changement d'espace.
  const [seriesBySpace, setSeriesBySpace] = useState<Partial<Record<Space, DashboardSeries>>>(() => (seriesSeed ? { [seriesSeed.space]: seriesSeed } : {}));
  const [seriesFailed, setSeriesFailed] = useState<Space | null>(null);
  const series = seriesBySpace[space] ?? null;
  useEffect(() => {
    if (series || seriesFailed === space) return;
    let cancelled = false;
    fetchDashboardSeries(space)
      .then((s) => {
        if (!cancelled) setSeriesBySpace((prev) => ({ ...prev, [space]: s }));
      })
      .catch((err) => {
        console.error("[today] lecture de la série échouée", err);
        if (!cancelled) setSeriesFailed(space);
      });
    return () => {
      cancelled = true;
    };
  }, [space, series, seriesFailed]);

  // --- Offres connues de l'espace : la tranche + ce que le store porte (cartes, lignes triées).
  const opportunities = useMemo(() => {
    const pool = new Map<string, Opportunity>();
    for (const o of Object.values(state.opportunities)) if (o.space === space) pool.set(o.id, o);
    for (const o of slice ? [...slice.deadlines, ...slice.signals] : []) if (!pool.has(o.id)) pool.set(o.id, o);
    return Array.from(pool.values());
  }, [state.opportunities, slice, space]);

  // --- Chiffres. Tout vient d'une date réelle ; rien n'est extrapolé.
  const days = useMemo(() => dayKeys(todayIso, SERIES_DAYS), [todayIso]);
  const applications = useMemo(() => Object.values(state.applications), [state.applications]);
  const sentSeries = useMemo(() => sentPerDay(applications, days), [applications, days]);
  const answered = useMemo(() => answeredPerDay(applications, days), [applications, days]);
  const sentWeek = weekDelta(sentSeries);
  const response = responseStats(applications);
  const toLook = counts.top + counts.great + counts.good; // signaux 70+ à trier dans l'espace
  const { owner } = state;
  const actions = useMemo(
    () => dueActions(state.applications, state.events, state.opportunities, todayIso, venueOf({ owner })),
    [state.applications, state.events, state.opportunities, todayIso, owner],
  );
  const lastRun = selectLastRun(state);

  // --- Graphique : 7 ou 14 jours, signaux ou candidatures.
  const [seriesId, setSeriesId] = useState<SeriesId>("signals");
  const [period, setPeriod] = useState<PeriodId>("7");
  const n = period === "7" ? 7 : 14;
  const fullSeries = seriesId === "signals" ? series?.signals ?? null : sentSeries;
  const shown = fullSeries ? fullSeries.slice(-n) : null;
  const shownDays = days.slice(-n);
  const total = shown ? shown.reduce((s, v) => s + v, 0) : null;
  const previous = fullSeries && n === 7 ? fullSeries.slice(-14, -7).reduce((s, v) => s + v, 0) : null;
  const [hover, setHover] = useState<number | null>(null);
  const activeBar = hover ?? n - 1;

  // --- Activité.
  const [feedPeriod, setFeedPeriod] = useState<FeedPeriod>("today");
  const [feedQuery, setFeedQuery] = useState("");
  const feed = useMemo(
    () =>
      activityFeed({
        activities: state.activities,
        applications: state.applications,
        opportunities: state.opportunities,
        signals: slice?.signals ?? [],
        runs: state.runs,
        lastVisitAt: state.lastVisitAt,
      }),
    [state.activities, state.applications, state.opportunities, state.runs, state.lastVisitAt, slice],
  );
  const feedToday = useMemo(() => filterFeed(feed, "today", todayIso).length, [feed, todayIso]);
  const feedShown = useMemo(() => filterFeed(feed, feedPeriod, todayIso).filter((it) => matchesFeed(it, feedQuery)), [feed, feedPeriod, todayIso, feedQuery]);

  // --- Tableau : candidatures en cours (toutes, triées par urgence puis note) ou échéances des signaux.
  const [tab, setTab] = useState<TableTab>("candidatures");
  const [tableQuery, setTableQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | ApplicationStatus>("all");
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "due", dir: 1 });
  const live = useMemo(() => {
    const byApp = new Map(actions.map((x) => [x.a.id, x]));
    return Object.values(state.applications)
      .filter(isLive)
      .map((a) => ({ a, o: state.opportunities[a.opportunityId], next: byApp.get(a.id)?.next ?? null }))
      .filter((r): r is { a: typeof r.a; o: Opportunity; next: DueAction["next"] | null } => r.o !== undefined);
  }, [state.applications, state.opportunities, actions]);
  const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const rows = useMemo(() => {
    const q = fold(tableQuery.trim());
    const list = live.filter((r) => (statusFilter === "all" || r.a.status === statusFilter) && (q === "" || fold(`${r.o.company} ${r.o.title}`).includes(q)));
    const cmp = (x: (typeof list)[number], y: (typeof list)[number]): number => {
      switch (sort.key) {
        case "company":
          return x.o.company.localeCompare(y.o.company, "fr");
        case "score":
          return compareByScore(x.o, y.o);
        case "status":
          return KANBAN_COLUMNS.findIndex((c) => c.statuses.includes(x.a.status)) - KANBAN_COLUMNS.findIndex((c) => c.statuses.includes(y.a.status));
        case "appliedAt":
          return (y.a.appliedAt ?? "").localeCompare(x.a.appliedAt ?? "");
        default:
          return (x.next?.dueAt ?? "9").localeCompare(y.next?.dueAt ?? "9") || compareByScore(x.o, y.o);
      }
    };
    return list.sort((x, y) => cmp(x, y) * sort.dir);
  }, [live, tableQuery, statusFilter, sort]);
  const deadlines = useMemo(
    () =>
      (slice ? opportunities : [])
        .filter((o) => !state.applications[o.id] && isRelevant(o.score) && o.deadline && daysUntil(o.deadline) >= 0 && daysUntil(o.deadline) <= 12)
        .sort((a, b) => daysUntil(a.deadline!) - daysUntil(b.deadline!) || compareByScore(a, b)),
    [slice, opportunities, state.applications],
  );
  const setSortKey = (key: SortKey) => setSort((s) => (s.key === key ? { key, dir: s.dir === 1 ? -1 : 1 } : { key, dir: 1 }));
  const ariaSort = (key: SortKey) => (sort.key === key ? (sort.dir === 1 ? "ascending" : "descending") : "none");

  const name = firstName(state.user);
  const todayLabel = cap(DATE_HEADER.format(new Date(referenceNowMs())));
  const scanTime = lastRun ? TIME_FMT.format(new Date(lastRun.startedAt)) : null;
  const dueNow = actions.filter((x) => x.next.urgency === "overdue" || x.next.urgency === "today").length;

  return (
    <div className="scroll">
      <main className="dash">
        <header className="dash-head">
          <div>
            <h1>
              Bonjour{name ? ` ${name}` : ""} <span className="wave" aria-hidden="true">👋</span>
            </h1>
            <p className="dash-sub">
              {dueNow ? <><b>{plural(dueNow, "action", "actions")}</b> à mener aujourd&apos;hui, </> : null}
              <b>{plural(toLook, "signal", "signaux")}</b> à regarder dans {spaceLabel}
              {counts.fresh && scanTime ? ` — ${plural(counts.fresh, "nouveau", "nouveaux")} depuis le scan de ${scanTime}` : ""}.
            </p>
          </div>
          <p className="dash-date">
            <Icon name="clock" size={14} />
            {todayLabel}
          </p>
        </header>

        {/* ---- Trois cartes de chiffres ---- */}
        <section className="kpi-row" aria-label="Chiffres du jour">
          <Kpi
            title="À regarder"
            icon="eye"
            value={formatCount(toLook)}
            delta={counts.fresh > 0 ? { text: `+${formatCount(counts.fresh)} depuis ton dernier passage`, tone: "up" } : { text: unread ? unread.title : "rien de neuf depuis ton dernier passage", tone: "" }}
            spark={series?.signals ?? null}
            sparkLabel={`Signaux ${DASH_SIGNAL_MIN}+ arrivés par jour, 14 jours`}
            href="/inbox"
          />
          <Kpi
            title="Envoyées cette semaine"
            icon="send"
            value={formatCount(sentWeek.thisWeek)}
            delta={sentWeek.delta === 0 ? { text: `comme la semaine dernière (${formatCount(sentWeek.lastWeek)})`, tone: "" } : { text: `${sentWeek.delta > 0 ? "+" : "−"}${formatCount(Math.abs(sentWeek.delta))} vs semaine dernière`, tone: sentWeek.delta > 0 ? "up" : "down" }}
            spark={sentSeries}
            sparkLabel="Candidatures envoyées par jour, 14 jours"
            href="/pipeline"
          />
          <Kpi
            title="Taux de réponse"
            icon="reply"
            value={response.rate === null ? "—" : `${response.rate} %`}
            delta={{ text: response.sent ? `${plural(response.answered, "réponse", "réponses")} sur ${plural(response.sent, "envoyée", "envoyées")}` : "aucune candidature envoyée", tone: "" }}
            spark={answered}
            sparkLabel="Réponses reçues par jour, 14 jours"
            href="/pipeline"
          />
        </section>

        <div className="dash-grid">
          {/* ---- Graphique ---- */}
          <section className="dcard chart-card" aria-labelledby="chart-title">
            <div className="dcard-head">
              <Icon name="chart" size={15} className="dcard-ico" />
              <h2 id="chart-title">{seriesId === "signals" ? `Signaux ${DASH_SIGNAL_MIN}+ par jour` : "Candidatures envoyées par jour"}</h2>
              <div className="dcard-tools">
                <div className="seg" role="group" aria-label="Série">
                  {SERIES_OPTIONS.map((o) => (
                    <button key={o.id} type="button" className={seriesId === o.id ? "on" : undefined} aria-pressed={seriesId === o.id} onClick={() => setSeriesId(o.id)}>
                      {o.label}
                    </button>
                  ))}
                </div>
                <DropMenu label="Période" value={period} options={[...PERIOD_OPTIONS]} onChange={setPeriod} isDefault={period === "7"} align="right" />
              </div>
            </div>
            <div className="chart-sum">
              <b className="chart-big">{total === null ? "…" : formatCount(total)}</b>
              <span className="chart-unit">{seriesId === "signals" ? (total === 1 ? "signal" : "signaux") : total === 1 ? "candidature" : "candidatures"} sur {n} jours</span>
              {total !== null && previous !== null ? (
                <span className={`chart-delta ${total - previous > 0 ? "up" : total - previous < 0 ? "down" : ""}`}>
                  {total - previous === 0 ? "· comme les 7 jours précédents" : `· ${total - previous > 0 ? "+" : "−"}${formatCount(Math.abs(total - previous))} vs 7 jours précédents`}
                </span>
              ) : total !== null ? null : seriesFailed === space ? (
                <span className="chart-delta">série non chargée — recharge la page</span>
              ) : null}
            </div>
            {shown ? <Bars values={shown} days={shownDays} active={activeBar} onHover={setHover} label={seriesId === "signals" ? "signaux" : "candidatures"} /> : <div className="chart-empty" aria-busy="true" />}
          </section>

          {/* ---- Activité ---- */}
          <section className="dcard updates" aria-labelledby="upd-title">
            <div className="dcard-head">
              <Icon name="activity" size={15} className="dcard-ico" />
              <h2 id="upd-title">Activité</h2>
            </div>
            <div className="seg seg-full" role="group" aria-label="Période de l'activité">
              {FEED_PERIODS.map((p) => (
                <button key={p.id} type="button" className={feedPeriod === p.id ? "on" : undefined} aria-pressed={feedPeriod === p.id} onClick={() => setFeedPeriod(p.id)}>
                  {p.label}
                </button>
              ))}
            </div>
            <label className="dsearch">
              <Icon name="search" size={14} />
              <input className="field-in" type="search" placeholder="Chercher dans l'activité" aria-label="Chercher dans l'activité" value={feedQuery} onChange={(e) => setFeedQuery(e.target.value)} />
            </label>
            <p className="upd-count">
              <b>{formatCount(feedToday)}</b> {feedToday > 1 ? "nouveautés" : "nouveauté"} aujourd&apos;hui
            </p>
            <ul className="upd-list">
              {feedShown.length === 0 ? (
                <li className="upd-empty">
                  {feedQuery ? "Rien ne correspond." : feedPeriod === "today" ? "Rien de nouveau aujourd'hui." : feedPeriod === "yesterday" ? "Rien hier." : "Rien ces 7 derniers jours."}
                  {feedPeriod !== "week" && !feedQuery ? (
                    <button type="button" className="tlink-btn" onClick={() => setFeedPeriod("week")}>
                      Voir les 7 jours
                    </button>
                  ) : null}
                </li>
              ) : null}
              {feedShown.slice(0, 12).map((it, i) => {
                const open = it.open?.type === "drawer" ? () => store.openDrawer((it.open as { id: string }).id) : null;
                const inner = (
                  <>
                    <span className={`upd-ico k-${it.kind}`} aria-hidden="true">
                      <Icon name={FEED_ICON[it.kind]} size={14} />
                    </span>
                    <span className="upd-body">
                      <b>{it.title}</b>
                      <span>{it.detail}</span>
                    </span>
                    <time className="upd-time" dateTime={it.at}>{timeLabel(it.at)}</time>
                  </>
                );
                return (
                  <li key={it.id} className={`upd-row${rowClass}`} style={delay(i, entering)}>
                    {open ? (
                      <button type="button" className="upd-btn" onClick={open}>
                        {inner}
                      </button>
                    ) : it.open?.type === "inbox" ? (
                      <Link className="upd-btn" href="/inbox">
                        {inner}
                      </Link>
                    ) : (
                      <div className="upd-btn">{inner}</div>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        </div>

        {/* ---- Tableau ---- */}
        <section className="dcard tbl-card" id="candidatures" aria-labelledby="tbl-title">
          <div className="dcard-head">
            <Icon name="table" size={15} className="dcard-ico" />
            <h2 id="tbl-title" className="sr-only">{tab === "candidatures" ? "Candidatures en cours" : "Échéances à venir"}</h2>
            <div className="seg seg-tabs" role="tablist" aria-label="Contenu du tableau">
              <button type="button" role="tab" aria-selected={tab === "candidatures"} className={tab === "candidatures" ? "on" : undefined} onClick={() => setTab("candidatures")}>
                Candidatures en cours <i>{formatCount(live.length)}</i>
              </button>
              <button type="button" role="tab" aria-selected={tab === "echeances"} className={tab === "echeances" ? "on" : undefined} onClick={() => setTab("echeances")}>
                Échéances <i>{slice ? formatCount(deadlines.length) : "…"}</i>
              </button>
            </div>
            <span className="dcard-hint">{tab === "candidatures" ? "tous les espaces" : spaceLabel}</span>
            <div className="dcard-tools">
              {tab === "candidatures" ? (
                <>
                  <label className="dsearch dsearch-sm">
                    <Icon name="search" size={14} />
                    <input className="field-in" type="search" placeholder="Entreprise, poste" aria-label="Chercher une candidature" value={tableQuery} onChange={(e) => setTableQuery(e.target.value)} />
                  </label>
                  <DropMenu
                    label="Filtrer"
                    value={statusFilter}
                    options={[{ id: "all", label: "Toutes les étapes" }, ...KANBAN_COLUMNS.map((c) => ({ id: c.status, label: c.label }))]}
                    onChange={setStatusFilter}
                    isDefault={statusFilter === "all"}
                    align="right"
                  />
                </>
              ) : (
                <Link className="block-link" href="/inbox">
                  Ouvrir l&apos;Inbox
                  <Icon name="arrow" size={13} strokeWidth={2} />
                </Link>
              )}
            </div>
          </div>

          {tab === "candidatures" ? (
            <div className="tbl-wrap">
              <table className="tbl">
                <thead>
                  <tr>
                    <Th label="Entreprise" sort={ariaSort("company")} onClick={() => setSortKey("company")} />
                    <Th label="Poste" className="c-title" />
                    <Th label="Score" sort={ariaSort("score")} onClick={() => setSortKey("score")} className="c-score" />
                    <Th label="Étape" sort={ariaSort("status")} onClick={() => setSortKey("status")} className="c-status" />
                    <Th label="Candidaté le" sort={ariaSort("appliedAt")} onClick={() => setSortKey("appliedAt")} className="c-date" />
                    <Th label="Prochaine action" className="c-next" />
                    <Th label="Échéance" sort={ariaSort("due")} onClick={() => setSortKey("due")} className="c-due" />
                  </tr>
                </thead>
                <tbody>
                  {rows.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="tbl-empty">
                        {live.length === 0 ? (
                          <>
                            Aucune candidature en cours dans {spaceLabel}.{" "}
                            <Link className="block-link" href="/inbox">
                              Trier l&apos;Inbox
                              <Icon name="arrow" size={13} strokeWidth={2} />
                            </Link>
                          </>
                        ) : (
                          "Rien ne correspond à ce filtre."
                        )}
                      </td>
                    </tr>
                  ) : null}
                  {rows.map(({ a, o, next }, i) => {
                    const rem = next ? remainingLabel(next.dueAt, todayIso) : null;
                    const open = () => store.resume(o.id, next && (next.resume === "dossier" || next.resume === "runner") ? next.resume : null);
                    return (
                      <tr key={a.id} className={`tbl-row${rowClass}`} style={delay(i, entering)} tabIndex={0} onClick={open} onKeyDown={openOnKey(open)}>
                        <td>
                          <span className="tbl-co">
                            <Tile company={o.company} size={24} />
                            <span>{o.company}</span>
                          </span>
                        </td>
                        <td className="c-title">
                          <span className="tbl-title"><TitleLink url={o.url}>{o.title}</TitleLink></span>
                        </td>
                        <td className="c-score">
                          <ScoreBadge score={o.score} provisional={isProvisionalScore(o)} />
                        </td>
                        <td className="c-status">
                          <span className="st-label" style={{ "--st": STATUS_COLOR[a.status] ?? "var(--st-archived)" } as CSSProperties}>
                            <span className="st-dot" aria-hidden="true" />
                            {APPLICATION_STATUS_LABELS[a.status]}
                          </span>
                        </td>
                        <td className="c-date mono">{a.appliedAt ? formatDateShort(a.appliedAt) : "—"}</td>
                        <td className="c-next">{next ? next.label : <span className="dim">rien à faire</span>}</td>
                        <td className={`c-due ${rem?.tone ?? ""}`}>{rem ? <b>{rem.text}</b> : <span className="dim">—</span>}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="tbl-wrap">
              <table className="tbl">
                <thead>
                  <tr>
                    <Th label="Entreprise" />
                    <Th label="Poste" className="c-title" />
                    <Th label="Score" className="c-score" />
                    <Th label="Type" className="c-date" />
                    <Th label="Date limite" className="c-next" />
                    <Th label="Reste" className="c-due" />
                  </tr>
                </thead>
                <tbody>
                  {slice === null ? (
                    <tr>
                      <td colSpan={6} className="tbl-empty" role="status">
                        {failedSpace === space ? "Échéances non chargées — recharge la page." : "Chargement des échéances…"}
                      </td>
                    </tr>
                  ) : deadlines.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="tbl-empty">Aucune date limite dans les 12 prochains jours — rien ne presse.</td>
                    </tr>
                  ) : null}
                  {deadlines.slice(0, 10).map((o, i) => {
                    const du = daysUntil(o.deadline!);
                    const tone = du <= 3 ? "danger" : du <= 7 ? "warn" : "";
                    const open = () => store.openDrawer(o.id);
                    return (
                      <tr key={o.id} className={`tbl-row${rowClass}`} style={delay(i, entering)} tabIndex={0} onClick={open} onKeyDown={openOnKey(open)}>
                        <td>
                          <span className="tbl-co">
                            <Tile company={o.company} size={24} />
                            <span>{o.company}</span>
                          </span>
                        </td>
                        <td className="c-title">
                          <span className="tbl-title"><TitleLink url={o.url}>{o.title}</TitleLink></span>
                        </td>
                        <td className="c-score">
                          <ScoreBadge score={o.score} provisional={isProvisionalScore(o)} />
                        </td>
                        <td className="c-date">{KIND_TAG_LABELS[o.kind]}</td>
                        <td className="c-next mono">{formatDateShort(o.deadline!)}</td>
                        <td className={`c-due ${tone}`}>
                          <b>{du === 0 ? "aujourd'hui" : du === 1 ? "demain" : `${du} j restants`}</b>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Réseau : rappels des contacts + signaux bien notés où tu as un contact (bloc gardé tel quel). */}
        <div className="dcard dcard-plain">
          <TodayNetwork rowClass={rowClass} delay={(i) => delay(i, entering)} />
        </div>
      </main>
    </div>
  );
}

/* ---------------------------------------------------------------- */

function Kpi({ title, icon, value, delta, spark, sparkLabel, href }: { title: string; icon: IconName; value: string; delta: { text: string; tone: "up" | "down" | "" }; spark: number[] | null; sparkLabel: string; href: string }) {
  const W = 120;
  const H = 40;
  return (
    <Link className="kpi" href={href}>
      <span className="kpi-top">
        <span className="kpi-title">{title}</span>
        <span className="kpi-ico" aria-hidden="true">
          <Icon name={icon} size={14} />
        </span>
      </span>
      <span className="kpi-body">
        <span className="kpi-main">
          <b className="kpi-val">{value}</b>
          <span className={`kpi-delta ${delta.tone}`}>{delta.text}</span>
        </span>
        {spark && spark.some((v) => v > 0) ? (
          <svg className={`spark ${delta.tone}`} viewBox={`0 0 ${W} ${H}`} width={W} height={H} role="img" aria-label={`${sparkLabel} : ${spark.join(", ")}`}>
            <path className="spark-area" d={sparkArea(spark, W, H, 3)} />
            <path className="spark-line" d={sparkPath(spark, W, H, 3)} />
          </svg>
        ) : (
          <span className="spark spark-none" aria-hidden="true" />
        )}
      </span>
    </Link>
  );
}

/** Barres des 7 ou 14 derniers jours : fines, bouts arrondis, repère pointillé à la moyenne, infobulle sur la barre active. */
function Bars({ values, days, active, onHover, label }: { values: number[]; days: string[]; active: number; onHover: (i: number | null) => void; label: string }) {
  const W = 640;
  const H = 220;
  const PAD = { top: 34, right: 44, bottom: 26, left: 8 };
  const max = Math.max(1, ...values);
  // Graduations « rondes » : 4 pas au plus.
  const step = Math.max(1, Math.ceil(max / 4));
  const top = Math.max(step * 4, max);
  const innerW = W - PAD.left - PAD.right;
  const innerH = H - PAD.top - PAD.bottom;
  const slot = innerW / values.length;
  const barW = Math.min(44, slot * 0.56);
  const y = (v: number) => PAD.top + innerH - (v / top) * innerH;
  const avg = values.reduce((s, v) => s + v, 0) / values.length;
  const ticks = [0, 1, 2, 3, 4].map((k) => k * step);
  const ax = PAD.left + active * slot + slot / 2;
  return (
    <div className="bars" onMouseLeave={() => onHover(null)}>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" height={H} role="img" aria-label={`${label} par jour : ${values.map((v, i) => `${weekdayLabel(days[i])} ${v}`).join(", ")}`}>
        {ticks.map((t) => (
          <g key={t}>
            <line className="grid" x1={PAD.left} x2={W - PAD.right} y1={y(t)} y2={y(t)} />
            <text className="tick" x={W - PAD.right + 8} y={y(t) + 3.5}>{t}</text>
          </g>
        ))}
        <line className="avg" x1={PAD.left} x2={W - PAD.right} y1={y(avg)} y2={y(avg)} />
        {values.map((v, i) => {
          const x = PAD.left + i * slot + (slot - barW) / 2;
          const h = Math.max(v > 0 ? 3 : 0, (v / top) * innerH);
          return (
            <g key={days[i]} className={i === active ? "bar on" : "bar"} onMouseEnter={() => onHover(i)}>
              {/* zone de survol plus large que la barre */}
              <rect className="hit" x={PAD.left + i * slot} y={PAD.top} width={slot} height={innerH} />
              <rect className="fill" x={x} y={y(0) - h} width={barW} height={h} rx={4} />
              <text className="day" x={PAD.left + i * slot + slot / 2} y={H - 8}>{weekdayLabel(days[i])}</text>
            </g>
          );
        })}
        <g className="tip" transform={`translate(${ax} ${y(values[active]) - 14})`}>
          <rect x={-36} y={-20} width={72} height={22} rx={6} />
          <text y={-5}>{`${weekdayLabel(days[active])} · ${values[active]}`}</text>
        </g>
      </svg>
      <table className="sr-only">
        <caption>{label} par jour</caption>
        <tbody>
          {values.map((v, i) => (
            <tr key={days[i]}>
              <th scope="row">{days[i]}</th>
              <td>{v}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Th({ label, sort, onClick, className }: { label: string; sort?: "ascending" | "descending" | "none"; onClick?: () => void; className?: string }) {
  if (!onClick) return <th scope="col" className={className}>{label}</th>;
  return (
    <th scope="col" className={className} aria-sort={sort}>
      <button type="button" className={`th-btn${sort && sort !== "none" ? " on" : ""}`} onClick={onClick}>
        {label}
        <Icon name="sort" size={11} strokeWidth={2} />
      </button>
    </th>
  );
}

export type { ReactNode };
