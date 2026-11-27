"use client";

/**
 * Le Pipeline en entonnoir (choix de Ben du 28/10/2026, labo « suivi », option C ; il remplace le
 * kanban, qui disait « mille cartes dans une colonne ») : six tuiles d'étape (nom et compte), puis
 * la liste de l'étape choisie, qui est le tableau d'Entreprises (`BookTable`) réduit à l'espace
 * courant et à cette étape, une ligne par candidature. On change l'étape d'une candidature par sa
 * pastille, au clavier par [ et ], ou en glissant sa ligne sur une tuile.
 * Épuré le 02/11 (retours de Ben) : plus de limites d'en-cours, de « Relancer » ni d'action en
 * retard, de note sous les tuiles, de consigne, de « En process » ni de groupement par entreprise
 * (la vue groupée est celle d'Entreprises). La file « À envoyer » ne vit plus qu'à l'étape Wishlist.
 * Règles : `lib/pipeline-funnel.ts`.
 */
import { useCallback, useDeferredValue, useEffect, useId, useMemo, useRef, useState, type CSSProperties, type DragEvent, type KeyboardEvent as ReactKeyboardEvent } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { BookTable } from "@/components/companies/book-table";
import { useClickOutside } from "@/components/reseau/ui";
import { PageTools } from "@/components/shell/topbar";
import { Icon } from "@/components/ui/icons";
import { bookCsv, buildBook, DEFAULT_SORT, sortBook, type BookGroup, type BookRow, type BookSort } from "@/lib/company-book";
import type { InterviewTrace } from "@/lib/company-history";
import { localToday } from "@/lib/company-process";
import { APPLICATION_STATUS_LABELS, SPACE_LABELS } from "@/lib/constants";
import { formatCount } from "@/lib/format";
import { EXPIRED_BADGE, expiryHeadline } from "@/lib/offer-health";
import { CLOSED_LABEL, DEFAULT_STEP, FUNNEL_STEPS, funnelCounts, isOpenStep, neighbourStep, parseStep, stepBook, stepOf, type FunnelStep, type FunnelStepId } from "@/lib/pipeline-funnel";
import { otherSpacesWithApplications } from "@/lib/pipeline-spaces";
import { useSpace } from "@/lib/space";
import { historyIndexWith, selectTracked, useAppState, useAppStore } from "@/lib/store";
import { currentStepOf, fmtDay, KANBAN_OF_STEP, STEP_LABELS } from "@/lib/timeline";
import type { Application, ApplicationEvent, ApplicationStatus } from "@/lib/types";
import { SendQueue } from "./send-queue";
import { AddCardForm } from "./add-form";

/** Le type des données d'une ligne glissée : l'offre de la candidature. */
const DRAG_TYPE = "application/x-kairo-offer";

/** Les issues proposées par la pastille, après les étapes en cours. */
const CLOSING: ApplicationStatus[] = ["rejected", "ghosted"];

const plural = (n: number, one: string, many = `${one}s`) => `${formatCount(n)} ${n > 1 ? many : one}`;

/**
 * L'étape fine d'une candidature quand elle dit plus que sa pastille (« Test en ligne passé » sous
 * « Entretien »), en gris : un fait, jamais une action à faire ni un retard (retours de Ben du 02/11 :
 * « Relancer », « 2 champs à régler », « Valider le dossier », le rouge des retards sont retirés).
 */
function subStepOf(app: Application, events: ApplicationEvent[]): string | null {
  if (!isOpenStep(stepOf(app.status)?.id ?? "closed")) return null;
  const step = currentStepOf(app, events);
  if (step.startsWith("prep_") || KANBAN_OF_STEP[step] === app.status) return null;
  return STEP_LABELS[step];
}

export function Funnel({ interviews, names }: { interviews: InterviewTrace[]; names: string[][] }) {
  const state = useAppState();
  const store = useAppStore();
  const { space, setSpace } = useSpace();
  const today = localToday();

  // `?col=<étape>` (un lien, la sidebar) choisit l'étape ; une tuile cliquée la réécrit dans l'adresse.
  const asked = parseStep(useSearchParams().get("col"));
  const [step, setStep] = useState<FunnelStepId>(asked ?? DEFAULT_STEP);
  useEffect(() => {
    if (asked) setStep(asked);
  }, [asked]);
  const [query, setQuery] = useState("");
  const deferred = useDeferredValue(query);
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
  const elsewhere = tracked.length === 0
    ? otherSpacesWithApplications(state, space).map((s) => ({ ...s, label: SPACE_LABELS[s.id] }))
    : [];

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

  /** Change l'étape d'une candidature ; le message est lu par les lecteurs d'écran. */
  function move(oppId: string, to: ApplicationStatus) {
    const app = applications[oppId];
    const opp = opportunities[oppId];
    if (!app || !opp || app.status === to) return;
    const prev = app.status;
    const target = stepOf(to);
    if (!target) return;
    store.setStatus(oppId, to);
    const label = isOpenStep(target.id) ? target.label : APPLICATION_STATUS_LABELS[to];
    // Une candidature close s'annule d'un geste, comme « Archiver » dans sa fiche.
    toast(`${opp.company} · passé en ${label}`, isOpenStep(target.id) ? undefined : { action: { label: "Annuler", onClick: () => store.setStatus(oppId, prev) } });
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

  // Les deux fonctions passées au tableau ne changent qu'avec ce qu'elles montrent : ses lignes (mémoïsées, BookTable)
  // ne se redessinent plus à l'ouverture d'une fiche, au tri ou au survol d'une tuile pendant un glisser. Les gestes
  // (changer l'étape, garder le focus) sont lus au moment du clic.
  const gestures = useRef({ move, keepFocus });
  useEffect(() => {
    gestures.current = { move, keepFocus };
  });
  const foundMail = state.foundMail;
  const stepCell = useCallback((_g: BookGroup, r: BookRow) => {
    const oppId = r.opportunityId!;
    const app = applications[oppId];
    if (!app) return null;
    const sub = subStepOf(app, events[app.id] ?? []);
    const expiry = offerExpiries[oppId] ?? null;
    const found = foundMail[app.id] ?? null;
    return (
      <>
        <StepPill status={app.status} company={opportunities[oppId]?.company ?? r.company} onPick={(to) => { gestures.current.keepFocus(oppId); gestures.current.move(oppId, to); }} />
        {sub ? <span className="ent-next">{sub}</span> : null}
        {expiry ? <span className="state-badge retired" title={expiryHeadline(expiry)}>{EXPIRED_BADGE}</span> : null}
        {found ? (
          <span className="card-found" role="img" aria-label="Trouvée dans tes e-mails" title={`Trouvée dans tes e-mails le ${fmtDay(found.receivedAt)} (${found.senderDomain})`}>
            <Icon name="mail" size={12} />
          </span>
        ) : null}
      </>
    );
  }, [applications, events, offerExpiries, foundMail, opportunities]);

  const rowProps = useCallback((r: BookRow) => {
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
  }, [dragging]);

  return (
    <main className="board-page">
      <div className="board-scroll">
        <div className="board-head">
          <h1>Pipeline</h1>
          <div className="board-tools">
            <PageTools />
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

        <div className="fl-tiles" ref={tabsRef} onKeyDown={onTabsKey}>
          {/* Un « tablist » ne contient que des onglets : chaque tuile porte aussi la zone de dépose du
              glisser. La liste se déclare donc à part et s'approprie ses onglets (`aria-owns`) — QA du
              27/10, axe « aria-required-children » (critique). */}
          <div className="sr-only" role="tablist" aria-label="Étapes du Pipeline" aria-owns={FUNNEL_STEPS.map((s) => tabId(s.id)).join(" ")} />
          {FUNNEL_STEPS.map((s) => {
            const n = counts[s.id];
            const spoken = `${s.label} : ${plural(n, "candidature")}`;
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
                  <span className="fl-count" aria-hidden="true">{formatCount(n)}</span>
                </button>
              </div>
            );
          })}
        </div>

        <section className="fl-list" id={panelId} role="tabpanel" aria-labelledby={searching ? undefined : tabId(step)} aria-label={searching ? `Recherche dans toutes les étapes` : undefined} ref={listRef}>
          <div className="fl-list-head">
            <h2>
              {searching ? "Toutes les étapes" : current.label}
              <span> · {plural(visible, "candidature")}</span>
            </h2>
          </div>

          {/* La Wishlist que le copilote sait ouvrir, à enchaîner une par une : seulement à l'étape Wishlist. */}
          {step === "saved" && !searching ? <SendQueue tracked={open} /> : null}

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
              grouped={false}
              sort={sort}
              onSort={setSort}
              today={today}
              subject={searching ? "Candidatures de toutes les étapes" : current.label}
              step={stepCell}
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
