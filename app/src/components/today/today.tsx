"use client";

/**
 * Aujourd'hui (refonte « Kravio », choix de Ben du 17/10/2026) : utile et sobre — « pas de
 * bling-bling, pas de théâtre de productivité ». Aucun chiffre décoratif, aucun graphique.
 * Ce qu'on voit d'un coup d'œil, et chaque ligne mène à sa fiche :
 *   Meilleures offres · À faire · Où j'en suis · Échéances · Agenda · Réseau.
 * Données : la tranche de l'espace lue au serveur (échéances, meilleurs signaux), le store
 * (candidatures, étapes), le Réseau, et la liste « À faire » (use-todos.ts).
 */
import { useEffect, useId, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { openOnKey, ScoreBadge, Tile, useEntrance } from "@/components/ui/atoms";
import { OfferLink, offerRowHandlers } from "@/components/ui/offer-link";
import { Icon, type IconName } from "@/components/ui/icons";
import { TodayNetwork } from "@/components/reseau/today-network";
import { PageTools } from "@/components/shell/topbar";
import { HistoryMark, useMarkOf } from "@/components/history/company-history";
import { useAgendaEntries, useTrackedDeadlines } from "@/components/agenda/use-agenda";
import { dueSoon, shortWhen, todayAgenda, type AgendaEntry } from "@/lib/agenda/agenda";
import { isProvisionalScore, KIND_TAG_LABELS, SPACES } from "@/lib/constants";
import {
  bestOffers,
  dayLabel,
  daysBetween,
  DEADLINE_HORIZON,
  dueActions,
  groupByDay,
  nextDays,
  outcomeCounts,
  progressFeed,
  shortDeadlines,
  weekdayLabel,
  type AgendaItem,
  type AgendaKind,
  type Outcome,
  type ProgressItem,
} from "@/lib/dashboard";
import { formatDateShort, formatRelative, referenceNowMs } from "@/lib/format";
import type { TodaySlice } from "@/lib/data";
import { fetchRepostulerOffers, fetchTodaySlice } from "@/lib/data-actions";
import { keysOf, repostulerCompanies, shortDay, type RepostulerCompany } from "@/lib/company-history";
import { localToday } from "@/lib/company-process";
import { relevantCount } from "@/lib/inbox-view";
import { useSpace } from "@/lib/space";
import { firstRead } from "@/lib/first-read";
import { useNetworkStore } from "@/lib/reseau/store";
import { selectHistoryIndex, selectInboxCounts, useAppState, useAppStore } from "@/lib/store";
import { autoTasks, type AutoTask, type PrepReminder } from "@/lib/todo";
import { fetchPrepReminders } from "@/lib/prep/actions";
import { levierHref } from "@/lib/leviers/levier";
import type { TodoRead } from "@/lib/todo-db";
import type { Opportunity, Space } from "@/lib/types";
import { venueOf } from "@/lib/user";
import { TodoList } from "./todo-list";
import { useTodos } from "./use-todos";

const DATE_HEADER = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/Paris" });

function cap(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
function delay(i: number, entering: boolean): CSSProperties | undefined {
  return entering ? { animationDelay: `calc(${Math.min(i, 8)} * var(--t-stagger))` } : undefined;
}

/** Type évident dans son espace (« Stage » dans Stages) : pas répété sur chaque ligne. */
const MAIN_KIND: Record<Space, string | null> = { stages: "Stage", jobs: "Emploi", programmes: null };
const OUTCOME_LABEL: Record<Outcome | "all", string> = { all: "Tout", yes: "Oui", no: "Non", pending: "En cours" };
const OUTCOME_ICON: Record<Outcome, IconName> = { yes: "check", no: "x", pending: "clock" };
const AGENDA_ICON: Record<AgendaKind, IconName> = { interview: "users", test: "note", deadline: "flag", event: "today", reminder: "bell" };
const PROGRESS_SHOWN = 7;
const DEADLINES_SHOWN = 7;

export function Today({ seed = null, todoSeed = null }: { seed?: TodaySlice | null; todoSeed?: TodoRead | null }) {
  const state = useAppState();
  const store = useAppStore();
  const netStore = useNetworkStore();
  const router = useRouter();
  const { space } = useSpace();
  const entering = useEntrance();
  const rowClass = entering ? " list-in" : "";
  const spaceLabel = SPACES.find((s) => s.id === space)?.label ?? space;
  const nowMs = referenceNowMs();
  const today = new Date(nowMs).toISOString().slice(0, 10);
  const nowIso = new Date(nowMs).toISOString();

  // --- Tranche de l'espace (échéances, meilleurs signaux) : servie avec la page, redemandée
  // au changement d'espace et quand ce qu'on montrait a été trié.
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
  const sliceLeft = slice ? slice.signals.filter((o) => !state.applications[o.id]).length : 0;
  const stale = slice !== null && sliceLeft < 3 && sliceLeft < signalsTotal && readAt.current[space] !== applicationCount;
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
  const loading = slice === null && failedSpace !== space;
  const failed = failedSpace === space;

  // --- Offres connues de l'espace : la tranche et ce que le store porte, une seule fois chacune.
  const pool = useMemo(() => {
    const m = new Map<string, Opportunity>();
    for (const o of Object.values(state.opportunities)) if (o.space === space) m.set(o.id, o);
    for (const o of slice ? [...slice.deadlines, ...slice.signals] : []) if (!m.has(o.id)) m.set(o.id, o);
    return [...m.values()];
  }, [state.opportunities, slice, space]);

  const best = useMemo(() => (slice ? bestOffers(pool, state.applications) : []), [slice, pool, state.applications]);
  const deadlines = useMemo(() => (slice ? shortDeadlines(pool, state.applications, today) : []), [slice, pool, state.applications, today]);
  const progress = useMemo(() => progressFeed(state.applications, state.events, state.opportunities), [state.applications, state.events, state.opportunities]);
  const { owner } = state;
  const actions = useMemo(
    () => dueActions(state.applications, state.events, state.opportunities, today, venueOf({ owner })),
    [state.applications, state.events, state.opportunities, today, owner],
  );
  // Rappels de préparation (Entretiens, migration 143) : lus une fois, à l'arrivée sur la page.
  const [prep, setPrep] = useState<PrepReminder[]>([]);
  useEffect(() => {
    let cancelled = false;
    fetchPrepReminders()
      .then((rows) => !cancelled && setPrep(rows))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);
  const autos = useMemo(() => autoTasks({ actions, deadlines, today, prep }), [actions, deadlines, today, prep]);
  // Échéances et Agenda : exactement la source de la page Échéances (docs/adr/0001) — les
  // échéances du compte, les dates limites des candidatures suivies, les rappels du Réseau —,
  // au jour du fuseau du compte. Les dates limites des signaux restent dans Meilleures offres.
  const agendaSource = useAgendaEntries(useTrackedDeadlines());
  const soon = useMemo(() => dueSoon(agendaSource.entries, agendaSource.today, DEADLINE_HORIZON), [agendaSource]);
  const agenda = useMemo(() => todayAgenda(agendaSource.entries, agendaSource.today, DEADLINE_HORIZON), [agendaSource]);
  const openEntry = (open: AgendaEntry["open"] | AgendaItem["open"]) => {
    if (!open) return router.push("/echeances");
    if (open.type === "contact") return netStore.openContact(open.id);
    if (open.type === "offer") return store.openDrawer(open.id);
    if (open.type === "levier") return router.push(levierHref(open.id));
    return open.offer ? store.openDrawer(open.offer) : router.push("/echeances");
  };

  const todos = useTodos(todoSeed, state.user.email ?? "local");
  const openAuto = (t: AutoTask) => {
    const target = t.open;
    if ("href" in target) router.push(target.href);
    else if (target.focus) store.resume(target.opportunityId, target.focus);
    else store.openDrawer(target.opportunityId);
  };

  return (
    <div className="scroll">
      <main className="dash">
        <header className="dash-head has-tools">
          <h1>Aujourd&apos;hui</h1>
          <p className="dash-sub">
            {cap(DATE_HEADER.format(new Date(nowMs)))}
            <span className="sep" aria-hidden="true">·</span>
            {spaceLabel}
          </p>
          <PageTools />
        </header>

        <div className="today-board">
          <BestOffers
            best={best}
            today={today}
            loading={loading}
            failed={failed}
            empty={unread ? `${unread.title} ${unread.body}` : `Rien de neuf à trier dans ${spaceLabel}.`}
            rowClass={rowClass}
            entering={entering}
            onOpen={(id) => store.openDrawer(id)}
          />
          <TodoList todos={todos} autos={autos} today={today} nowIso={nowIso} onOpen={openAuto} />
          <Progress items={progress} rowClass={rowClass} entering={entering} onOpen={(id) => store.openDrawer(id)} />
          <Deadlines items={soon} today={agendaSource.today} loading={loading} failed={failed} rowClass={rowClass} entering={entering} onOpen={(x) => openEntry(x.origin === "echeance" && x.echeance ? { type: "echeance", id: x.echeance.id, offer: x.open?.type === "offer" ? x.open.id : null } : x.open)} />
          <TodayNetwork className="tb-network" />
          <Repostuler space={space} rowClass={rowClass} entering={entering} onOpen={(id) => store.openDrawer(id)} />
          <Agenda
            items={agenda}
            today={agendaSource.today}
            loading={loading}
            onOpen={(it) => openEntry(it.open)}
          />
        </div>
      </main>
    </div>
  );
}

/* ---------------------------------------------------------------- */

function CardHead({ id, icon, title, count, children }: { id: string; icon: IconName; title: string; count?: number | null; children?: ReactNode }) {
  return (
    <div className="dcard-head">
      <Icon name={icon} size={15} className="dcard-ico" />
      <h2 id={id}>{title}</h2>
      {count != null ? <span className="dcount">{count}</span> : null}
      {children}
    </div>
  );
}

function BestOffers({ best, today, loading, failed, empty, rowClass, entering, onOpen }: { best: Opportunity[]; today: string; loading: boolean; failed: boolean; empty: string; rowClass: string; entering: boolean; onOpen: (id: string) => void }) {
  const id = useId();
  // « Déjà postulé chez cette boîte ? » : dit sur la ligne, la note n'y est pour rien.
  const markOf = useMarkOf();
  return (
    <section className="dcard tb-best" aria-labelledby={id} aria-busy={loading}>
      <CardHead id={id} icon="zap" title="Meilleures offres">
        <Link className="block-link" href="/inbox">
          Ouvrir l&apos;Inbox
          <Icon name="arrow" size={13} strokeWidth={2} />
        </Link>
      </CardHead>
      <div className="agenda dlist">
        {best.length === 0 ? (
          <p className="dempty" role={loading ? "status" : undefined}>
            {loading ? "Chargement des signaux…" : failed ? "Signaux non chargés : recharge la page." : empty}
          </p>
        ) : null}
        {best.map((o, i) => {
          const kind = KIND_TAG_LABELS[o.kind];
          const left = o.deadline ? daysBetween(today, o.deadline) : null;
          const tone = left === null ? "" : left <= 1 ? "danger" : left <= 3 ? "warn" : "";
          const open = () => onOpen(o.id);
          const mark = markOf(o);
          return (
            <div key={o.id} className={`ag-row ag-row-scored has-olink${rowClass}`} style={delay(i, entering)} tabIndex={0} {...offerRowHandlers(o.id, open)}>
              <Tile company={o.company} />
              <div className="ag-body">
                <div className="ag-title"><OfferLink id={o.id} url={o.url} onOpen={open} stretch focusable={false}>{o.title}</OfferLink></div>
                <div className="ag-meta">
                  {o.company}
                  {mark ? <HistoryMark mark={mark} opportunityId={o.id} /> : null}
                  {o.location ? <><span className="sep">·</span>{o.location}</> : null}
                  {kind !== MAIN_KIND[o.space] ? <><span className="sep">·</span>{kind}</> : null}
                </div>
              </div>
              <ScoreBadge score={o.score} provisional={isProvisionalScore(o)} />
              <div className={`ag-when ${tone}`} title={o.deadline ? `Date limite : ${formatDateShort(o.deadline)}` : undefined}>
                {left !== null ? (
                  <>
                    <b>{left === 0 ? "aujourd'hui" : left === 1 ? "demain" : `${left} j`}</b>
                    <span className="sub">{formatDateShort(o.deadline!)}</span>
                  </>
                ) : null}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

/**
 * « Repostuler » (souhait de Ben du 17/10) : les offres ouvertes, notées 70 ou plus pour le compte,
 * des entreprises où il a été refusé et dont le délai CONNU est écoulé (`lib/company-history.ts`).
 * Une proposition : rien n'est ajouté ni envoyé. Rien à proposer, ou liste indisponible : absente.
 */
function Repostuler({ space, rowClass, entering, onOpen }: { space: Space; rowClass: string; entering: boolean; onOpen: (id: string) => void }) {
  const state = useAppState();
  // Le même jour que les marques et la fiche : celui de la personne (pas l'UTC du serveur).
  const today = localToday();
  const store = useAppStore();
  const id = useId();
  const index = selectHistoryIndex(state);
  const companies = useMemo(() => repostulerCompanies(index, today), [index, today]);
  const wanted = companies.flatMap((c) => c.history.keys).join("|");
  const [read, setRead] = useState<{ for: string; offers: Opportunity[] } | null>(null);
  const readFor = `${space}:${today}:${wanted}`;
  useEffect(() => {
    if (!wanted) return;
    let live = true;
    void fetchRepostulerOffers(wanted.split("|"), space, today).then(
      (offers) => {
        if (!live) return;
        if (offers) store.absorb(offers);
        setRead({ for: readFor, offers: offers ?? [] });
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [wanted, space, today, readFor, store]);
  const offers = read?.for === readFor ? read.offers.filter((o) => !state.applications[o.id]) : [];
  if (!wanted || offers.length === 0) return null;
  const companyOf = (company: string): RepostulerCompany | undefined => {
    const keys = keysOf(company, index.groups);
    return companies.find((c) => c.history.keys.some((k) => keys.includes(k)));
  };
  return (
    <section className="dcard tb-reapply" aria-labelledby={id}>
      <CardHead id={id} icon="reply" title="Repostuler" count={offers.length} />
      <div className="agenda dlist">
        {offers.map((o, i) => {
          const c = companyOf(o.company);
          const open = () => onOpen(o.id);
          return (
            <div key={o.id} className={`ag-row ag-row-scored has-olink${rowClass}`} style={delay(i, entering)} tabIndex={0} {...offerRowHandlers(o.id, open)}>
              <Tile company={o.company} />
              <div className="ag-body">
                <div className="ag-title"><OfferLink id={o.id} url={o.url} onOpen={open} stretch focusable={false}>{o.title}</OfferLink></div>
                <div className="ag-meta">
                  {o.company}
                  {c ? <><span className="sep">·</span>{`refus ${c.refusal.endedOn ? `le ${shortDay(c.refusal.endedOn)}` : "noté"}, délai écoulé depuis le ${shortDay(c.reapplyOn)}`}</> : null}
                </div>
              </div>
              <ScoreBadge score={o.score} provisional={isProvisionalScore(o)} />
            </div>
          );
        })}
      </div>
    </section>
  );
}

function Progress({ items, rowClass, entering, onOpen }: { items: ProgressItem[]; rowClass: string; entering: boolean; onOpen: (id: string) => void }) {
  const id = useId();
  const [filter, setFilter] = useState<Outcome | "all">("all");
  const counts = outcomeCounts(items);
  const shown = items.filter((p) => filter === "all" || p.outcome === filter).slice(0, PROGRESS_SHOWN);
  return (
    <section className="dcard tb-progress" aria-labelledby={id}>
      <CardHead id={id} icon="pipeline" title="Où j'en suis">
        <div className="seg" role="group" aria-label="Filtrer par réponse">
          {(["all", "yes", "no", "pending"] as const).map((k) => (
            <button key={k} type="button" className={filter === k ? "on" : undefined} aria-pressed={filter === k} onClick={() => setFilter(k)}>
              {OUTCOME_LABEL[k]}
              <i>{k === "all" ? items.length : counts[k]}</i>
            </button>
          ))}
        </div>
      </CardHead>
      <div className="agenda dlist">
        {shown.length === 0 ? (
          <p className="dempty">
            {items.length === 0 ? (
              <>
                Aucune candidature envoyée pour l&apos;instant.{" "}
                <Link className="block-link" href="/pipeline">
                  Voir le Pipeline
                  <Icon name="arrow" size={13} strokeWidth={2} />
                </Link>
              </>
            ) : (
              `Aucune candidature « ${OUTCOME_LABEL[filter]} ».`
            )}
          </p>
        ) : null}
        {shown.map((p, i) => {
          const open = () => onOpen(p.o.id);
          return (
            <div key={p.a.id} className={`ag-row ag-row-scored has-olink${rowClass}`} style={delay(i, entering)} tabIndex={0} {...offerRowHandlers(p.o.id, open)}>
              <Tile company={p.o.company} />
              <div className="ag-body">
                <div className="ag-title"><OfferLink id={p.o.id} url={p.o.url} onOpen={open} stretch focusable={false} label={`${p.o.company}, ${p.o.title}`}>{p.o.company}</OfferLink></div>
                <div className="ag-meta">{p.o.title}</div>
              </div>
              <span className={`outcome o-${p.outcome}`}>
                <Icon name={OUTCOME_ICON[p.outcome]} size={12} strokeWidth={2.2} />
                {p.label}
                <span className="sr-only"> ({OUTCOME_LABEL[p.outcome]})</span>
              </span>
              <div className="ag-when">
                <time dateTime={p.at}>{formatRelative(p.at)}</time>
              </div>
            </div>
          );
        })}
      </div>
      {items.length > PROGRESS_SHOWN ? (
        <div className="dcard-foot">
          <Link className="block-link" href="/pipeline">
            Toutes les candidatures
            <Icon name="arrow" size={13} strokeWidth={2} />
          </Link>
        </div>
      ) : null}
    </section>
  );
}

function Deadlines({ items, today, loading, failed, rowClass, entering, onOpen }: { items: AgendaEntry[]; today: string; loading: boolean; failed: boolean; rowClass: string; entering: boolean; onOpen: (x: AgendaEntry) => void }) {
  const id = useId();
  const shown = items.slice(0, DEADLINES_SHOWN);
  // « Déjà postulé chez cette boîte ? » : sur les échéances aussi.
  const markOf = useMarkOf();
  return (
    <section className="dcard tb-deadlines" aria-labelledby={id} aria-busy={loading}>
      <CardHead id={id} icon="flag" title="Échéances" count={loading ? null : items.length}>
        <span className="dcard-hint">{DEADLINE_HORIZON} prochains jours</span>
      </CardHead>
      <div className="agenda dlist">
        {shown.length === 0 ? (
          <p className="dempty" role={loading ? "status" : undefined}>
            {loading ? "Chargement des échéances…" : failed ? "Échéances non chargées : recharge la page." : `Rien à faire ni à rendre dans les ${DEADLINE_HORIZON} prochains jours.`}
          </p>
        ) : null}
        {shown.map((x, i) => {
          const days = daysBetween(today, x.day!);
          const tone = days <= 1 ? "danger" : days <= 3 ? "warn" : "";
          const left = days < 0 ? `en retard de ${-days} j` : days === 0 ? "aujourd'hui" : days === 1 ? "demain" : `${days} j`;
          const time = shortWhen(x);
          const open = () => onOpen(x);
          const offerId = x.open?.type === "offer" ? x.open.id : null;
          const mark = offerId && x.company ? markOf({ id: offerId, company: x.company }) : null;
          return (
            <div key={x.id} className={`ag-row ag-row-sm${offerId ? " has-olink" : ""}${rowClass}`} style={delay(i, entering)} tabIndex={0} {...(offerId ? offerRowHandlers(offerId, open) : { onClick: open, onKeyDown: openOnKey(open) })}>
              <Tile company={x.company ?? x.title} size={24} />
              <div className="ag-body">
                <div className="ag-title">{offerId ? <OfferLink id={offerId} onOpen={open} stretch focusable={false}>{x.title}</OfferLink> : x.title}</div>
                <div className="ag-meta">
                  {x.label}
                  {x.company ? <><span className="sep">·</span>{x.company}</> : null}
                  {mark && offerId ? <HistoryMark mark={mark} opportunityId={offerId} /> : null}
                  {time ? <><span className="sep">·</span>{time}</> : null}
                </div>
              </div>
              <div className={`ag-when ${tone}`}>
                <b>{left}</b>
                <span className="sub">{formatDateShort(`${x.day}T12:00:00Z`)}</span>
              </div>
            </div>
          );
        })}
      </div>
      <div className="dcard-foot">
        <Link className="block-link" href="/echeances">
          {items.length > DEADLINES_SHOWN ? `Toutes les échéances (${items.length - DEADLINES_SHOWN} de plus)` : "Toutes les échéances"}
          <Icon name="arrow" size={13} strokeWidth={2} />
        </Link>
      </div>
    </section>
  );
}

/** Une entrée de l'agenda : un lien vers la fiche quand elle ouvre une offre, un bouton sinon (rappel, échéance seule). */
function AgendaTarget({ it, className, title, onOpen, children }: { it: AgendaItem; className: string; title?: string; onOpen: (it: AgendaItem) => void; children: ReactNode }) {
  const offerId = it.open.type === "offer" ? it.open.id : it.open.type === "echeance" ? it.open.offer : null;
  if (it.open.type === "levier") {
    return (
      <Link className={className} title={title} href={levierHref(it.open.id)}>
        {children}
      </Link>
    );
  }
  if (offerId) {
    return (
      <OfferLink bare id={offerId} className={className} title={title} onOpen={() => onOpen(it)}>
        {children}
      </OfferLink>
    );
  }
  return (
    <button type="button" className={className} title={title} onClick={() => onOpen(it)}>
      {children}
    </button>
  );
}

function Agenda({ items, today, loading, onOpen }: { items: AgendaItem[]; today: string; loading: boolean; onOpen: (it: AgendaItem) => void }) {
  const id = useId();
  const [view, setView] = useState<"week" | "list">("week");
  const week = nextDays(today, 7);
  const inWeek = items.filter((it) => week.includes(it.day));
  const byDay = groupByDay(items);
  return (
    <section className="dcard tb-agenda" aria-labelledby={id} aria-busy={loading}>
      <CardHead id={id} icon="clock" title="Agenda">
        <div className="seg" role="group" aria-label="Vue de l'agenda">
          <button type="button" className={view === "week" ? "on" : undefined} aria-pressed={view === "week"} onClick={() => setView("week")}>
            Semaine
          </button>
          <button type="button" className={view === "list" ? "on" : undefined} aria-pressed={view === "list"} onClick={() => setView("list")}>
            {DEADLINE_HORIZON} jours
          </button>
        </div>
      </CardHead>
      {view === "week" ? (
        <>
          <ol className="wk" aria-label="Les 7 prochains jours">
            {week.map((day) => {
              const list = inWeek.filter((it) => it.day === day);
              return (
                <li key={day} className={`wk-day${day === today ? " today" : ""}${list.length === 0 ? " empty" : ""}`}>
                  <p className="wk-head">
                    <span aria-hidden="true">{weekdayLabel(day)}</span>
                    <b aria-hidden="true">{new Date(`${day}T12:00:00Z`).getUTCDate()}</b>
                    <span className="sr-only">{dayLabel(day, today)}</span>
                  </p>
                  {list.length ? (
                    <ul>
                      {list.map((it) => (
                        <li key={it.id}>
                          <AgendaTarget it={it} className={`wk-item k-${it.kind}`} onOpen={onOpen} title={[it.title, it.detail, it.time].filter(Boolean).join(" · ")}>
                            <Icon name={AGENDA_ICON[it.kind]} size={12} strokeWidth={2} />
                            <span className="wk-text">
                              <b>{it.title}</b>
                              {it.detail || it.time ? <span>{[it.time, it.detail].filter(Boolean).join(" · ")}</span> : null}
                            </span>
                          </AgendaTarget>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </li>
              );
            })}
          </ol>
          {inWeek.length === 0 && !loading ? <p className="dempty">Rien de daté cette semaine.</p> : null}
        </>
      ) : (
        <div className="agenda dlist">
          {byDay.length === 0 ? <p className="dempty">Rien de daté dans les {DEADLINE_HORIZON} prochains jours.</p> : null}
          {byDay.map((g) => (
            <div key={g.day} className="ag-daygroup" role="group" aria-label={dayLabel(g.day, today)}>
              <p className="ag-day" aria-hidden="true">{dayLabel(g.day, today)}</p>
              {g.items.map((it) => (
                <AgendaTarget key={it.id} it={it} className={`ag-row ag-line k-${it.kind}`} onOpen={onOpen}>
                  <span className="ag-kind" aria-hidden="true">
                    <Icon name={AGENDA_ICON[it.kind]} size={13} strokeWidth={2} />
                  </span>
                  <span className="ag-body">
                    <span className="ag-title">{it.title}</span>
                    {it.detail ? <span className="ag-meta">{it.detail}</span> : null}
                  </span>
                  <span className="ag-when">{it.time ? <b>{it.time}</b> : null}</span>
                </AgendaTarget>
              ))}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
