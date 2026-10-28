"use client";

/**
 * Le Pipeline en entonnoir (choix de Ben du 28/10/2026, labo « suivi », option C ; il remplace le
 * kanban, qui disait « mille cartes dans une colonne ») : six tuiles d'étape — compte, limite
 * d'en-cours, ce que l'étape demande — puis la liste de l'étape choisie, qui est le tableau
 * d'Entreprises (`BookTable`) réduit à l'espace courant et à cette étape. On change l'étape d'une
 * candidature par sa pastille, au clavier par [ et ], ou en glissant sa ligne sur une tuile.
 * Chaque entreprise mène à son historique (page Entreprises, qui reste la vue de toute une vie de
 * candidatures). Règles : `lib/pipeline-funnel.ts` ; limites d'en-cours : `lib/pipeline-board.ts`.
 */
import { useCallback, useDeferredValue, useEffect, useId, useMemo, useRef, useState, type CSSProperties, type DragEvent, type KeyboardEvent as ReactKeyboardEvent } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { BookTable } from "@/components/companies/book-table";
import { useClickOutside } from "@/components/reseau/ui";
import { PageTools } from "@/components/shell/topbar";
import { Icon } from "@/components/ui/icons";
import { Switch } from "@/components/ui/switch";
import { bookCsv, buildBook, DEFAULT_SORT, sortBook, type BookGroup, type BookRow, type BookSort } from "@/lib/company-book";
import type { InterviewTrace } from "@/lib/company-history";
import { localToday } from "@/lib/company-process";
import { APPLICATION_STATUS_LABELS, SPACE_LABELS } from "@/lib/constants";
import { daysSince, daysUntil, formatCount, referenceNowMs } from "@/lib/format";
import { EXPIRED_BADGE, expiryHeadline } from "@/lib/offer-health";
import { limitOf, WIP_LIMIT_MAX, wipState, withLimit, type WipState } from "@/lib/pipeline-board";
import { CLOSED_LABEL, DEFAULT_STEP, FUNNEL_STEPS, funnelCounts, isOpenStep, neighbourStep, parseStep, stepBook, stepOf, tileNote, type FunnelStep, type FunnelStepId, type TileItem } from "@/lib/pipeline-funnel";
import { otherSpacesWithApplications } from "@/lib/pipeline-spaces";
import { useSpace } from "@/lib/space";
import { historyIndexWith, selectTracked, useAppState, useAppStore } from "@/lib/store";
import { currentStepOf, fmtDay, KANBAN_OF_STEP, nextActionFor, STEP_LABELS, type NextAction } from "@/lib/timeline";
import type { Application, ApplicationEvent, ApplicationStatus, OpportunityWithApplication } from "@/lib/types";
import { venueOf, type Venue } from "@/lib/user";
import { ProcessMenu } from "./process-menu";
import { SendQueue } from "./send-queue";
import { AddCardForm } from "./add-form";

/** Le type des données d'une ligne glissée : l'offre de la candidature. */
const DRAG_TYPE = "application/x-kairo-offer";

/** L'état d'une limite, en un mot : le même pour le lecteur d'écran et le message de dépose. */
const WIP_WORD: Record<WipState, string> = { none: "", under: "non atteinte", reached: "atteinte", over: "dépassée" };

/** Les issues proposées par la pastille, après les étapes en cours. */
const CLOSING: ApplicationStatus[] = ["rejected", "ghosted"];

const plural = (n: number, one: string, many = `${one}s`) => `${formatCount(n)} ${n > 1 ? many : one}`;

function stageAge(o: OpportunityWithApplication): number {
  const a = o.application!;
  return daysSince(a.lastContactAt ?? a.appliedAt ?? o.scrapedAt);
}

/** Ce que dit la ligne d'une candidature sous sa pastille : sa prochaine action, comme la carte du kanban la disait. */
interface Line {
  text: string;
  tone: "danger" | "warn" | "";
  next: NextAction | null;
}

function lineOf(app: Application, events: ApplicationEvent[], today: string, venue: Venue): Line | null {
  if (!isOpenStep(stepOf(app.status)?.id ?? "closed")) return null;
  const step = currentStepOf(app, events);
  const next = nextActionFor(app, events, today, venue);
  // La prochaine action, sinon l'étape quand elle dit plus que la pastille (« Test en ligne »).
  const stepSaysMore = KANBAN_OF_STEP[step] !== app.status || step.startsWith("prep_");
  const text = next?.label ?? app.nextAction ?? (stepSaysMore ? STEP_LABELS[step] : null);
  if (!text) return null;
  // Même règle d'urgence que « Ce qui t'attend » (Aujourd'hui) : en retard = rouge, aujourd'hui = ambre.
  const legacy = !next && app.nextActionDate ? daysUntil(app.nextActionDate) : null;
  const tone = next
    ? next.urgency === "overdue" ? "danger" : next.urgency === "today" ? "warn" : ""
    : legacy === null ? "" : legacy < 0 ? "danger" : legacy === 0 ? "warn" : "";
  return { text, tone, next };
}

export function Funnel({ interviews, names }: { interviews: InterviewTrace[]; names: string[][] }) {
  const state = useAppState();
  const store = useAppStore();
  const { space, setSpace } = useSpace();
  const prefs = state.pipelinePrefs;
  const today = localToday();
  const isoToday = new Date(referenceNowMs()).toISOString().slice(0, 10);
  const venue = venueOf(state);

  // `?col=<étape>` (un lien, la sidebar) choisit l'étape ; une tuile cliquée la réécrit dans l'adresse.
  const asked = parseStep(useSearchParams().get("col"));
  const [step, setStep] = useState<FunnelStepId>(asked ?? DEFAULT_STEP);
  useEffect(() => {
    if (asked) setStep(asked);
  }, [asked]);
  const [query, setQuery] = useState("");
  const deferred = useDeferredValue(query);
  const [grouped, setGrouped] = useState(true);
  const [sort, setSort] = useState<BookSort>(DEFAULT_SORT);
  const [adding, setAdding] = useState(false);
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<FunnelStepId | null>(null);
  const filterRef = useRef<HTMLInputElement>(null);
  const tabsRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLElement>(null);
  /** Élément à focaliser au prochain rendu (la ligne suivante quand une ligne quitte la liste). */
  const focusNext = useRef<string | null>(null);
  const ids = useId();
  const tabId = (id: FunnelStepId) => `${ids}-tab-${id}`;
  const panelId = `${ids}-panel`;

  const tracked = useMemo(() => selectTracked(state, space), [state, space]);
  const statuses = tracked.map((o) => o.application!.status);
  const counts = funnelCounts(statuses);
  const open = tracked.filter((o) => isOpenStep(stepOf(o.application!.status)?.id ?? "closed"));
  const staleCount = open.filter((o) => stageAge(o) > 7).length;
  const elsewhere = tracked.length === 0
    ? otherSpacesWithApplications(state, space).map((s) => ({ ...s, label: SPACE_LABELS[s.id] }))
    : [];

  // Ce que chaque candidature a à faire : la ligne de sa pastille et l'urgence de sa tuile.
  const lines = useMemo(() => {
    const out = new Map<string, Line | null>();
    for (const o of tracked) out.set(o.id, lineOf(o.application!, state.events[o.application!.id] ?? [], isoToday, venue));
    return out;
  }, [tracked, state.events, isoToday, venue]);
  const itemsOf = (s: FunnelStep): TileItem[] =>
    tracked.filter((o) => s.statuses.includes(o.application!.status)).map((o) => ({ urgency: lines.get(o.id)?.next?.urgency ?? null }));

  // La liste : le tableau d'Entreprises (mêmes règles) réduit à l'espace et à l'étape.
  const { applications, opportunities, events, companyAliasGroups, companyReapplies, postingRules, companyProcesses, offerExpiries } = state;
  const index = useMemo(
    () => historyIndexWith({ applications, opportunities, events, companyAliasGroups, companyReapplies, postingRules }, interviews),
    [applications, opportunities, events, companyAliasGroups, companyReapplies, postingRules, interviews],
  );
  const book = useMemo(
    () => buildBook({ index, offers: opportunities, interviews, processes: companyProcesses, names, expiries: offerExpiries }, { wishlist: true }),
    [index, opportunities, interviews, companyProcesses, names, offerExpiries],
  );
  const statusOf = useCallback((id: string) => applications[id]?.status, [applications]);
  const shown = useMemo(
    () => sortBook(stepBook(book, { space, step, query: deferred, statusOf }), sort),
    [book, space, step, deferred, statusOf, sort],
  );
  const visible = shown.reduce((n, g) => n + g.rows.length, 0);
  const searching = deferred.trim() !== "";
  const current = FUNNEL_STEPS.find((s) => s.id === step)!;

  function choose(id: FunnelStepId) {
    setStep(id);
    setAdding(false);
    // L'adresse suit (historique natif : le pushState de Next relancerait le rendu serveur).
    const url = new URL(window.location.href);
    url.searchParams.set("col", id);
    window.history.replaceState(window.history.state, "", url);
  }

  /** Change l'étape d'une candidature et dit où en est la limite de l'étape d'arrivée. */
  function move(oppId: string, to: ApplicationStatus) {
    const app = applications[oppId];
    const opp = opportunities[oppId];
    if (!app || !opp || app.status === to) return;
    const prev = app.status;
    const target = stepOf(to);
    if (!target) return;
    const limit = isOpenStep(target.id) ? limitOf(prefs, target.id) : null;
    const count = counts[target.id] + 1;
    store.setStatus(oppId, to);
    // Le compteur passe en ambre : le message le dit aussi (il est lu par les lecteurs d'écran).
    const wip = wipState(count, limit);
    const limitNote = wip === "reached" || wip === "over" ? ` · limite d'en-cours ${WIP_WORD[wip]} (${count}/${limit})` : "";
    const label = isOpenStep(target.id) ? target.label : APPLICATION_STATUS_LABELS[to];
    // Une candidature close s'annule d'un geste, comme « Archiver » dans sa fiche.
    toast(`${opp.company} · passé en ${label}${limitNote}`, isOpenStep(target.id) ? undefined : { action: { label: "Annuler", onClick: () => store.setStatus(oppId, prev) } });
  }

  /** La ligne quitte la liste : le focus va à la suivante (ou à la précédente, ou à la tuile). */
  function keepFocus(oppId: string) {
    const row = listRef.current?.querySelector<HTMLElement>(`tr[data-app="${CSS.escape(oppId)}"]`);
    const rows = [...(listRef.current?.querySelectorAll<HTMLElement>("tr[data-app]") ?? [])];
    const i = row ? rows.indexOf(row) : -1;
    const next = rows[i + 1] ?? rows[i - 1];
    focusNext.current = next ? `tr[data-app="${CSS.escape(next.dataset.app!)}"] .st-pill` : `#${CSS.escape(tabId(step))}`;
  }

  useEffect(() => {
    const selector = focusNext.current;
    if (!selector) return;
    focusNext.current = null;
    document.querySelector<HTMLElement>(selector)?.focus();
  });

  // [ ] : la candidature active (ligne qui a le focus, ou fiche ouverte) passe à l'étape voisine.
  // Rien d'animé : la ligne quitte la liste, le compte de la tuile change. Un seul abonnement.
  const onKeyRef = useRef<(e: KeyboardEvent) => void>(() => {});
  useEffect(() => {
    onKeyRef.current = (e: KeyboardEvent) => {
      if (e.key !== "[" && e.key !== "]") return;
      if ((e.target as HTMLElement).matches("input, textarea, select, [contenteditable]")) return;
      const row = (document.activeElement as HTMLElement | null)?.closest?.<HTMLElement>("tr[data-app]");
      const id = state.drawerId ?? row?.dataset.app ?? null;
      const app = id ? applications[id] : undefined;
      if (!id || !app) return;
      const from = stepOf(app.status)?.id ?? "closed";
      const to = neighbourStep(from, e.key === "]" ? 1 : -1);
      if (!to) return;
      e.preventDefault();
      if (row && !state.drawerId) keepFocus(id);
      move(id, to);
    };
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => onKeyRef.current(e);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  // « / » : le filtre, hors saisie et hors fenêtre ouverte (comme Entreprises).
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey) return;
      const el = e.target as HTMLElement;
      if (el.matches("input, textarea, select, [contenteditable]") || document.querySelector(".modal-wrap.open, .cmdk")) return;
      e.preventDefault();
      filterRef.current?.focus();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  /** Flèches dans la rangée de tuiles : une tuile, puis l'autre (motif des onglets). */
  function onTabsKey(e: ReactKeyboardEvent<HTMLDivElement>) {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
    const i = FUNNEL_STEPS.findIndex((s) => s.id === step);
    const n = FUNNEL_STEPS.length;
    const j = e.key === "Home" ? 0 : e.key === "End" ? n - 1 : (i + (e.key === "ArrowRight" ? 1 : -1) + n) % n;
    e.preventDefault();
    choose(FUNNEL_STEPS[j].id);
    tabsRef.current?.querySelector<HTMLElement>(`#${CSS.escape(tabId(FUNNEL_STEPS[j].id))}`)?.focus();
  }

  // Glisser une ligne sur une tuile (souris) ; au doigt et au clavier, la pastille.
  function dropOn(e: DragEvent<HTMLElement>, s: FunnelStep) {
    e.preventDefault();
    const id = e.dataTransfer.getData(DRAG_TYPE) || dragging;
    setOver(null);
    setDragging(null);
    if (!id || !applications[id]) return;
    if (stepOf(applications[id].status)?.id === s.id) return;
    keepFocus(id);
    move(id, isOpenStep(s.id) ? s.id : "rejected");
  }

  function exportCsv() {
    const blob = new Blob([bookCsv(shown)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `kairo-pipeline-${searching ? "recherche" : step}-${today}.csv`;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const stepCell = (_g: BookGroup, r: BookRow) => {
    const oppId = r.opportunityId!;
    const app = applications[oppId];
    if (!app) return null;
    const line = lines.get(oppId) ?? null;
    const expiry = offerExpiries[oppId] ?? null;
    const found = state.foundMail[app.id] ?? null;
    const resume = line?.next?.resume === "dossier" || line?.next?.resume === "runner" ? line.next.resume : null;
    return (
      <>
        <StepPill status={app.status} company={opportunities[oppId]?.company ?? r.company} onPick={(to) => { keepFocus(oppId); move(oppId, to); }} />
        {line ? (
          resume ? (
            <button type="button" className={`ent-next ${line.tone}`} onClick={() => store.resume(oppId, resume)}>{line.text}</button>
          ) : (
            <span className={`ent-next ${line.tone}`}>{line.text}</span>
          )
        ) : null}
        {expiry ? <span className="state-badge retired" title={expiryHeadline(expiry)}>{EXPIRED_BADGE}</span> : null}
        {found ? (
          <span className="card-found" role="img" aria-label="Trouvée dans tes e-mails" title={`Trouvée dans tes e-mails le ${fmtDay(found.receivedAt)} (${found.senderDomain})`}>
            <Icon name="mail" size={12} />
          </span>
        ) : null}
      </>
    );
  };

  const rowProps = (r: BookRow) => {
    const id = r.opportunityId;
    if (!id) return {};
    return {
      "data-app": id,
      draggable: true,
      className: dragging === id ? "dragging" : undefined,
      onDragStart: (e: DragEvent<HTMLTableRowElement>) => {
        e.dataTransfer.setData(DRAG_TYPE, id);
        e.dataTransfer.effectAllowed = "move";
        setDragging(id);
      },
      onDragEnd: () => {
        setDragging(null);
        setOver(null);
      },
    };
  };

  return (
    <main className="board-page">
      <div className="board-scroll">
        <div className="board-head">
          <h1>Pipeline</h1>
          <p className="board-note">
            <b>{plural(open.length, "candidature")}</b> active{open.length > 1 ? "s" : ""} — {SPACE_LABELS[space]}
            {staleCount > 0 ? <> · <b>{staleCount}</b> sans action depuis 7 j+</> : null}
          </p>
          <div className="board-tools">
            <ProcessMenu />
            <PageTools scan={false} />
          </div>
        </div>

        {elsewhere.length > 0 ? (
          <div className="board-empty panel">
            <span>Aucune candidature dans {SPACE_LABELS[space]}.</span>
            {elsewhere.map((s) => (
              <button key={s.id} className="btn btn-ghost btn-sm" onClick={() => setSpace(s.id)}>
                {plural(s.count, "candidature")} dans {s.label} — y aller
              </button>
            ))}
          </div>
        ) : null}

        {/* La Wishlist que le copilote sait ouvrir : à enchaîner une par une. */}
        <SendQueue tracked={open} />

        <div className="fl-tiles" ref={tabsRef} onKeyDown={onTabsKey}>
          {/* Un « tablist » ne contient que des onglets ; les boutons de limite d'en-cours vivent dans les
              tuiles, à côté de leur onglet. La liste se déclare donc à part et s'approprie ses onglets
              (`aria-owns`) — QA du 27/10, axe « aria-required-children » (critique). */}
          <div className="sr-only" role="tablist" aria-label="Étapes du Pipeline" aria-owns={FUNNEL_STEPS.map((s) => tabId(s.id)).join(" ")} />
          {FUNNEL_STEPS.map((s) => {
            const n = counts[s.id];
            const limit = isOpenStep(s.id) ? limitOf(prefs, s.id) : null;
            const wip = wipState(n, limit);
            const note = tileNote(s.id, itemsOf(s));
            const spoken = `${s.label} : ${plural(n, "candidature")}${limit !== null ? `, limite d'en-cours de ${limit} ${WIP_WORD[wip]}` : ""}. ${note.text}.`;
            return (
              <div
                key={s.id}
                className={`fl-tile${s.id === "closed" ? " closed" : ""}`}
                style={{ "--st": s.colorVar } as CSSProperties}
                data-over={over === s.id ? "" : undefined}
                onDragOver={(e) => {
                  if (!dragging) return;
                  e.preventDefault();
                  e.dataTransfer.dropEffect = "move";
                  if (over !== s.id) setOver(s.id);
                }}
                onDragLeave={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver((o) => (o === s.id ? null : o));
                }}
                onDrop={(e) => dropOn(e, s)}
              >
                <button
                  type="button"
                  role="tab"
                  id={tabId(s.id)}
                  className="fl-tab"
                  aria-selected={s.id === step && !searching}
                  aria-controls={panelId}
                  tabIndex={s.id === step ? 0 : -1}
                  aria-label={spoken}
                  title={s.label}
                  onClick={() => choose(s.id)}
                >
                  <span className="fl-top" aria-hidden="true">
                    <span className="st-dot" />
                    {s.label}
                  </span>
                  <span className="fl-count" data-wip={wip === "reached" || wip === "over" ? wip : undefined} aria-hidden="true">
                    {formatCount(n)}
                    {limit !== null ? <small>/{limit}</small> : null}
                  </span>
                  <span className={`fl-note${note.tone ? ` ${note.tone}` : ""}`} aria-hidden="true">{note.text}</span>
                </button>
                {isOpenStep(s.id) ? (
                  <LimitMenu label={s.label} limit={limit} onLimit={(next) => store.setPipelinePrefs(withLimit(prefs, s.id as ApplicationStatus, next))} />
                ) : null}
              </div>
            );
          })}
        </div>

        <section className="fl-list" id={panelId} role="tabpanel" aria-labelledby={searching ? undefined : tabId(step)} aria-label={searching ? `Recherche dans toutes les étapes` : undefined} ref={listRef}>
          <div className="fl-list-head">
            <h2>
              {searching ? "Toutes les étapes" : current.label}
              <span> · {plural(visible, "candidature")}{grouped && visible ? `, ${plural(shown.length, "entreprise")}` : ""}</span>
            </h2>
            <p className="fl-hint">
              Glisse une ligne sur une étape, ou change sa pastille ; <kbd>[</kbd> <kbd>]</kbd> sur une ligne : l&apos;étape d&apos;à côté.
            </p>
          </div>

          <div className="toolbar ent-toolbar">
            <label className="r-search ent-search">
              <Icon name="search" />
              <span className="sr-only">Filtrer toutes les étapes</span>
              <input
                ref={filterRef}
                className="field-in"
                type="search"
                placeholder="Filtrer toutes les étapes : entreprise, poste…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    setQuery("");
                    e.currentTarget.blur();
                  }
                }}
              />
              <kbd className="ent-kbd" aria-hidden="true">/</kbd>
            </label>
            <Switch label="Grouper par entreprise" checked={grouped} onChange={(e) => setGrouped(e.target.checked)} className="ent-switch" />
            <div className="right">
              {isOpenStep(step) && !searching ? (
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAdding(true)} disabled={adding}>
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
                  Ajouter<span className="sr-only"> une candidature dans {current.label}</span>
                </button>
              ) : null}
              <button type="button" className="btn btn-ghost btn-sm" onClick={exportCsv} disabled={visible === 0}>
                <Icon name="copy" size={13} />
                Exporter en CSV
              </button>
            </div>
          </div>

          {adding && isOpenStep(step) ? (
            <div className="fl-add">
              <AddCardForm label={current.label} status={step} space={space} onClose={() => setAdding(false)} />
            </div>
          ) : null}

          {visible === 0 ? (
            <div className="panel ent-empty">
              {searching ? (
                <>
                  <p><b>Rien ne correspond à « {deferred.trim()} » dans {SPACE_LABELS[space]}.</b></p>
                  <p>Le filtre lit l&apos;entreprise et ses autres noms, le poste, le lieu et l&apos;étape, dans toutes les étapes.</p>
                  <button type="button" className="tlink-btn" onClick={() => { setQuery(""); filterRef.current?.focus(); }}>Effacer le filtre</button>
                </>
              ) : (
                <EmptyStep step={current} />
              )}
            </div>
          ) : (
            <BookTable
              groups={shown}
              grouped={grouped}
              sort={sort}
              onSort={setSort}
              today={today}
              subject={searching ? "Candidatures de toutes les étapes" : current.label}
              step={stepCell}
              historyLink
              rowProps={rowProps}
              className="dense"
            />
          )}
        </section>
      </div>
    </main>
  );
}

/** Une étape vide dit comment on y arrive. */
function EmptyStep({ step }: { step: FunnelStep }) {
  const how: Record<FunnelStepId, string> = {
    saved: "Une offre de l'Inbox mise en Wishlist arrive ici ; une annonce vue ailleurs s'ajoute avec « Ajouter ».",
    applied: "Une candidature envoyée arrive ici : change sa pastille en « Candidaté », ou le copilote le fait à l'envoi.",
    followed_up: "",
    replied: "Une réponse arrive : glisse sa ligne depuis Candidaté sur cette étape, ou change sa pastille.",
    interview: "Un entretien est calé : glisse sa ligne sur cette étape, ou change sa pastille.",
    offer: "Une offre reçue : glisse sa ligne sur cette étape, ou change sa pastille.",
    rejected: "", ghosted: "", ignored: "",
    closed: "Rien de refusé ni resté sans réponse dans cet espace.",
  };
  return (
    <>
      <p><b>{step.id === "closed" ? `Aucune candidature dans « ${CLOSED_LABEL} ».` : `Aucune candidature en ${step.label} pour l'instant.`}</b></p>
      <p>{how[step.id]}</p>
      {step.id === "closed" ? <Link className="tlink-btn" href="/entreprises">Tout l&apos;historique, toutes saisons : Entreprises</Link> : null}
    </>
  );
}

/**
 * La pastille d'étape d'une ligne : un menu des étapes en cours, puis les deux issues (Refusé,
 * Sans nouvelles). Clavier : flèches, Échap ; le choix passe la candidature et le focus va à la
 * ligne suivante (celle-ci quitte la liste).
 */
function StepPill({ status, company, onPick }: { status: ApplicationStatus; company: string; onPick: (to: ApplicationStatus) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  useClickOutside(ref, () => setOpen(false), open);
  const step = stepOf(status);
  const label = APPLICATION_STATUS_LABELS[status];

  useEffect(() => {
    if (open) (menuRef.current?.querySelector<HTMLButtonElement>("button.on") ?? menuRef.current?.querySelector<HTMLButtonElement>("button"))?.focus();
  }, [open]);

  function onMenuKey(e: ReactKeyboardEvent<HTMLDivElement>) {
    const items = Array.from(menuRef.current?.querySelectorAll<HTMLButtonElement>("button") ?? []);
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const i = items.indexOf(document.activeElement as HTMLButtonElement);
      items[(i + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus();
    } else if (e.key === "Escape") {
      e.stopPropagation();
      setOpen(false);
      triggerRef.current?.focus();
    }
  }

  const options: { status: ApplicationStatus; label: string; colorVar: string }[] = [
    ...FUNNEL_STEPS.filter((s) => isOpenStep(s.id)).map((s) => ({ status: s.id as ApplicationStatus, label: s.label, colorVar: s.colorVar })),
    ...CLOSING.map((c) => ({ status: c, label: APPLICATION_STATUS_LABELS[c], colorVar: "var(--st-archived)" })),
  ];
  const checked = (o: ApplicationStatus) => (isOpenStep(stepOf(o)?.id ?? "closed") ? stepOf(o)?.id === step?.id : o === status);

  return (
    <div className="dd st-dd" ref={ref}>
      <button
        ref={triggerRef}
        type="button"
        className="st-pill"
        style={{ "--st": step?.colorVar ?? "var(--st-archived)" } as CSSProperties}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Étape de ${company} : ${label}. Changer`}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="st-dot" aria-hidden="true" />
        {label}
        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
      </button>
      {open ? (
        <div className="menu r-menu st-menu" role="menu" aria-label={`Étape de ${company}`} ref={menuRef} onKeyDown={onMenuKey}>
          {options.map((o, i) => (
            <button
              key={o.status}
              type="button"
              role="menuitemradio"
              aria-checked={checked(o.status)}
              className={`${checked(o.status) ? "on" : ""}${i === options.length - CLOSING.length ? " sep" : ""}`}
              style={{ "--st": o.colorVar } as CSSProperties}
              onClick={() => {
                setOpen(false);
                if (!checked(o.status)) onPick(o.status);
                else triggerRef.current?.focus();
              }}
            >
              <span className="st-dot" aria-hidden="true" />
              <span className="r-menu-label">{o.label}</span>
              <svg className="check" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true"><path d="m5 13 4 4L19 7" /></svg>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/**
 * La limite d'en-cours d'une étape (elle prévient, elle ne bloque rien) : petit panneau sous la
 * tuile, fermé par Échap, un clic ailleurs ou la sortie du focus.
 */
function LimitMenu({ label, limit, onLimit }: { label: string; limit: number | null; onLimit: (limit: number | null) => void }) {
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
      className="fl-limit"
      ref={ref}
      onKeyDown={(e) => {
        if (e.key !== "Escape" || !open) return;
        e.stopPropagation();
        close();
      }}
      onBlur={(e) => {
        if (open && !e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        className="col-tool"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`Limite d'en-cours de l'étape ${label}`}
        onClick={toggle}
      >
        <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.7" /><circle cx="12" cy="12" r="1.7" /><circle cx="19" cy="12" r="1.7" /></svg>
      </button>
      {open ? (
        <div className="col-menu" role="dialog" aria-label={`Limite d'en-cours de l'étape ${label}`}>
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
          <p id={`${id}-hint`}>Atteinte, le compte passe en ambre. Rien n&apos;est bloqué.</p>
        </div>
      ) : null}
    </div>
  );
}
