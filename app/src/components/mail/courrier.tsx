"use client";

/**
 * Courrier (migrations 155-156, 176) : le journal des messages de recruteurs lus par Kairo, et
 * d'où ils viennent — la boîte Gmail du propriétaire, lue depuis son Mac, ou l'adresse de suivi.
 * Un effet appliqué seul s'annule ici ; un message à vérifier s'applique (candidature, type
 * d'entretien) ou s'écarte. Une candidature TROUVÉE dans un e-mail (176) s'ajoute d'un clic, ou
 * toutes d'un coup ; créée seule, elle s'annule. Le corps d'un message n'est jamais là : objet,
 * domaine, citation.
 */
import { memo, useCallback, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Icon } from "@/components/ui/icons";
import { Tile } from "@/components/ui/atoms";
import { OfferLink } from "@/components/ui/offer-link";
import { formatDateTime, referenceNowMs } from "@/lib/format";
import { supabaseConfigured } from "@/lib/supabase-env";
import {
  READING_LABEL,
  STEP_CHOICE_LABEL,
  addableInBulk,
  canAdd,
  canConfirmTitle,
  canApply,
  canDismiss,
  canUndo,
  confirmCodeShown,
  effectText,
  fateBadge,
  filterJournal,
  forwardAddress,
  foundLine,
  foundSummary,
  gmailFilter,
  isFound,
  isFoundToAdd,
  journalCounts,
  needsTitle,
  retryText,
  sourceLine,
  statusLabel,
  stepChoices,
  whyText,
  type JournalTab,
  type MailReading,
  type MailRow,
} from "@/lib/mail";
import {
  addAllFoundMailAction,
  addFoundMailAction,
  applyMailAction,
  confirmFoundTitleAction,
  dismissMailAction,
  forgetMailAction,
  inboundAddressAction,
  inboundCheckAction,
  undoMailAction,
  type MailScreen,
} from "@/lib/mail-actions";
import { useAppState, useAppStore } from "@/lib/store";
import { CONNECT_RESULT, type ConnectResult } from "@/lib/mail-gmail";
import { GmailConnect } from "./gmail-connect";
import type { Application, Opportunity } from "@/lib/types";

/** Le ton du badge : celui des badges d'état existants (« en process », « retirée »). */
const FATE_TONE: Record<MailRow["fate"], string> = { applied: "mail-ok", pending: "process", noted: "", dismissed: "retired", undone: "retired" };

const TABS: { id: JournalTab; label: string }[] = [
  { id: "pending", label: "À vérifier" },
  { id: "retrying", label: "Kairo réessaie" },
  { id: "found", label: "Trouvées" },
  { id: "applied", label: "Appliqués" },
  { id: "all", label: "Tout" },
];

export function Courrier({ initial, result = null, openMail = null }: { initial: MailScreen; result?: ConnectResult | null; openMail?: string | null }) {
  const state = useAppState();
  const store = useAppStore();
  const [rows, setRows] = useState<MailRow[]>(initial.messages);
  const [adding, setAdding] = useState(false);
  const counts = journalCounts(rows);
  const found = foundLine(rows);
  const bulk = rows.filter(addableInBulk).length;
  // Celles qu'un clic ne peut pas ajouter (intitulé absent, candidature déjà suivie chez l'employeur…).
  const toChoose = foundSummary(rows).toAdd - bulk;
  const [tab, setTab] = useState<JournalTab>(counts.pending > 0 ? "pending" : "all");
  const shown = filterJournal(rows, tab);
  // L'heure réelle ; en démonstration, celle des fixtures (sinon « il y a 99 j »).
  const nowIso = useMemo(() => new Date(supabaseConfigured ? Date.now() : referenceNowMs()).toISOString(), []);
  const gmail = initial.sources.find((s) => s.channel === "gmail") ?? null;
  const forward = initial.sources.find((s) => s.channel === "forward") ?? null;
  const journalId = useId();

  const replace = (row: MailRow) => setRows((list) => list.map((r) => (r.id === row.id ? row : r)));
  const remove = (id: string) => setRows((list) => list.filter((r) => r.id !== id));

  /** « Tout ajouter » : les candidatures trouvées qui ont leur intitulé, de la plus ancienne à la plus récente. */
  async function addAll() {
    setAdding(true);
    try {
      const r = await addAllFoundMailAction();
      if (!r.ok) {
        toast.error(`Impossible d'ajouter : ${r.error}`);
        return;
      }
      const changed = new Map(r.effects.map((e) => [e.row.id, e.row]));
      setRows((list) => list.map((x) => changed.get(x.id) ?? x));
      await store.adoptMailEffects(r.effects);
      const n = r.effects.filter((e) => e.row.createdApplication).length;
      toast.success(n > 0 ? `${n} candidature${n > 1 ? "s" : ""} ajoutée${n > 1 ? "s" : ""} au Pipeline` : "Rattachées à tes candidatures déjà dans Kairo");
    } catch {
      toast.error("Impossible d'ajouter : recharge la page puis réessaie.");
    } finally {
      setAdding(false);
    }
  }

  // DA « AIApply » (capture design-refs/aiapply/03-inbox-mails.png, adoptée par Ben le 26/10) : la liste à
  // gauche, le message choisi dans le volet de lecture à droite ; rien de choisi au départ (sauf `?mail=`).
  // Un e-mail demandé par l'adresse (`?mail=<id>`) s'ouvre dans le volet, s'il est bien dans le journal.
  const [picked, setPicked] = useState<string | null>(() => (openMail && initial.messages.some((m) => m.id === openMail) ? openMail : null));
  const [kind, setKind] = useState<MailReading | "all">("all");
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const listed = shown.filter(
    (r) =>
      (kind === "all" || r.reading === kind) &&
      (!q || [r.foundCompany, r.senderDomain, r.subject, r.foundTitle].some((v) => v?.toLowerCase().includes(q))),
  );
  const current = rows.find((r) => r.id === picked) ?? null;
  // Écran étroit : le volet est sous la liste — il vient à l'écran quand on choisit un e-mail.
  const paneRef = useRef<HTMLElement>(null);
  // Une poignée stable pour toutes les rangées (mémoïsées) : elle lit l'e-mail choisi au moment du clic.
  const pickedRef = useRef(picked);
  useLayoutEffect(() => {
    pickedRef.current = picked;
  });
  const pick = useCallback((id: string) => {
    const next = id === pickedRef.current ? null : id;
    setPicked(next);
    if (next && window.matchMedia("(max-width: 1100px)").matches) {
      requestAnimationFrame(() => paneRef.current?.scrollIntoView({ block: "start", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }));
    }
  }, []);
  // L'entreprise de chaque rangée, lue ici une fois : une rangée ne s'abonne plus au store (chacune le faisait et
  // parcourait toutes les candidatures — tout le journal se redessinait au moindre changement, audit du 27/11).
  const appById = useMemo(() => new Map(Object.values(state.applications).map((a) => [a.id, a])), [state.applications]);
  const companyOf = (row: MailRow) => {
    const appId = row.applicationId ?? row.candidates[0] ?? null;
    const app = appId ? appById.get(appId) ?? null : null;
    const opp = app && !isFoundToAdd(row) ? state.opportunities[app.opportunityId] ?? null : null;
    return opp?.company ?? row.foundCompany ?? row.senderDomain;
  };
  const kinds = Array.from(new Set(rows.map((r) => r.reading)));

  return (
    <div className="scroll">
      <main className="dash courrier">
        <header className="dash-head">
          <h1>Courrier</h1>
          <p className="dash-sub">Les e-mails de recruteurs lus par Kairo. Il garde l&apos;objet, le domaine de l&apos;expéditeur et la phrase citée, jamais le reste.</p>
          {result ? (
            <p className={`mail-notice${result === "connected" ? " ok" : ""}`} role="status">
              {CONNECT_RESULT[result]}
            </p>
          ) : null}
          {found ? (
            <div className="mail-found">
              <span className="mail-found-line">
                <Icon name="mail" size={14} className="dcard-ico" />
                <span>{found}</span>
              </span>
              {bulk > 0 ? (
                <button
                  type="button"
                  className="btn btn-primary btn-sm btn-pill"
                  disabled={adding}
                  title="Celles dont l'e-mail donne l'entreprise et l'intitulé du poste : chacune devient une candidature du Pipeline, datée de son e-mail."
                  onClick={() => void addAll()}
                >
                  {adding ? "Ajout…" : `Ajouter ${bulk === 1 ? "1 candidature" : `ces ${bulk} candidatures`} au Pipeline`}
                </button>
              ) : null}
              {toChoose > 0 ? (
                <span className="mail-found-rest">
                  {toChoose === 1 ? "1 autre demande" : `${toChoose} autres demandent`} un choix de ta part : ouvre-{toChoose === 1 ? "la" : "les"} dans la liste (« Trouvées »).
                </span>
              ) : null}
            </div>
          ) : null}
        </header>

        {!initial.available ? (
          <section className="dcard">
            <p className="dempty">Le suivi des e-mails n&apos;est pas encore disponible.</p>
          </section>
        ) : (
          <>
            {/* Barre de la référence : la boîte (« Inbox ▾ »), un filtre de type (« Interview Invite ▾ »), la recherche. */}
            <div className="mail-bar" role="group" aria-label="Filtrer le courrier">
              <label className="mail-filter">
                <Icon name="inbox" size={15} />
                <span className="sr-only">Journal</span>
                <select value={tab} onChange={(e) => setTab(e.target.value as JournalTab)}>
                  {TABS.map((t) => (
                    <option key={t.id} value={t.id}>{t.label} · {counts[t.id]}</option>
                  ))}
                </select>
                <Icon name="chevron" size={13} strokeWidth={2} />
              </label>
              <label className={`mail-filter${kind !== "all" ? " on" : ""}`}>
                <Icon name="flag" size={15} />
                <span className="sr-only">Type de message</span>
                <select value={kind} onChange={(e) => setKind(e.target.value as MailReading | "all")}>
                  <option value="all">Tous les types</option>
                  {kinds.map((k) => (
                    <option key={k} value={k}>{READING_LABEL[k]}</option>
                  ))}
                </select>
                <Icon name="chevron" size={13} strokeWidth={2} />
              </label>
              <label className="mail-search">
                <span className="sr-only">Rechercher un e-mail</span>
                <input type="search" placeholder="Rechercher un e-mail…" value={query} onChange={(e) => setQuery(e.target.value)} />
                <Icon name="search" size={15} />
              </label>
            </div>

            <div className="mail-split">
              <section className="mail-list" aria-labelledby={journalId}>
                <h2 id={journalId} className="sr-only">Journal du courrier</h2>
                {listed.length === 0 ? <p className="dempty">{q || kind !== "all" ? "Aucun e-mail ne correspond à ces filtres." : emptyText(tab, state.owner, initial)}</p> : null}
                <ul>
                  {listed.map((row) => (
                    <li key={row.id}>
                      <MailItem row={row} company={companyOf(row)} current={row.id === picked} onPick={pick} />
                    </li>
                  ))}
                </ul>
              </section>

              <section ref={paneRef} className={`mail-pane${current ? " has-mail" : ""}`} aria-label="Volet de lecture" aria-live="polite">
                {current ? (
                  <MailLine key={current.id} row={current} nowIso={nowIso} onRow={replace} onGone={(id) => { remove(id); setPicked(null); }} />
                ) : (
                  <>
                    <div className="mail-none">
                      <Icon name="mail" size={34} strokeWidth={1.4} />
                      <b>Aucun e-mail sélectionné</b>
                      <span>Choisis un e-mail dans la liste pour le lire et agir.</span>
                    </div>
                    {/* D'où vient le courrier : la boîte Gmail et l'adresse de suivi, sous l'état vide. */}
                    <div className="mail-sources">
                      <GmailCard gmail={initial.gmail} line={sourceLine(gmail, nowIso)} owner={state.owner} />
                      {initial.forward.open && initial.inboundAvailable ? (
                        <ForwardCard initial={initial} domain={initial.forward.domain} line={sourceLine(forward, nowIso)} nowIso={nowIso} />
                      ) : !state.owner ? (
                        <section className="dcard">
                          <p className="dempty">L&apos;adresse de suivi n&apos;est pas disponible. Connecte Gmail pour suivre les réponses de recruteurs.</p>
                        </section>
                      ) : null}
                    </div>
                  </>
                )}
              </section>
            </div>
          </>
        )}
      </main>
    </div>
  );
}

/** Étiquettes pastel de la référence (« Interview Invite » vert, « Important » rouge, « Medium » jaune). */
const READING_TONE: Record<MailReading, string> = { interview: "ok", offer: "ok", assessment: "accent", rejection: "danger", ack: "", other: "" };
const FATE_LABEL_TONE: Record<MailRow["fate"], string> = { pending: "warn", applied: "ok", noted: "", dismissed: "", undone: "" };

/** Une rangée de la liste : l'expéditeur, l'objet, la date, les étiquettes ; le clic l'ouvre dans le volet. */
const MailItem = memo(function MailItem({ row, company, current, onPick }: { row: MailRow; company: string; current: boolean; onPick: (id: string) => void }) {
  return (
    <button type="button" className={`mail-item${current ? " on" : ""}`} aria-pressed={current} onClick={() => onPick(row.id)}>
      <span className="mi-top">
        <b>{company}</b>
        <time dateTime={row.receivedAt}>{formatDateTime(row.receivedAt)}</time>
      </span>
      <span className="mi-subject">{row.subject ?? effectText(row)}</span>
      <span className="mi-tags">
        <span className={`mtag${READING_TONE[row.reading] ? ` is-${READING_TONE[row.reading]}` : ""}`}>
          <Icon name={row.reading === "interview" || row.reading === "assessment" ? "today" : row.reading === "rejection" ? "x-circle" : "mail"} size={12} />
          {READING_LABEL[row.reading]}
        </span>
        <span className={`mtag${FATE_LABEL_TONE[row.fate] ? ` is-${FATE_LABEL_TONE[row.fate]}` : ""}`}>{fateBadge(row)}</span>
      </span>
    </button>
  );
});

function emptyText(tab: JournalTab, owner: boolean, screen: MailScreen): string {
  if (tab === "found") {
    return "Aucune candidature trouvée pour l'instant. Dès qu'un accusé, un refus, un test ou un entretien parle d'une candidature absente de ton Pipeline, elle apparaît ici.";
  }
  if (tab === "pending") return "Rien à vérifier. Les e-mails sûrs s'appliquent seuls : ils sont dans « Appliqués ».";
  if (tab === "retrying") return "Aucun e-mail en cours de réessai. Celui que Kairo ne peut pas trancher tout de suite est repris plusieurs fois, puis il t'attend dans « À vérifier ».";
  if (tab === "applied") return "Aucun e-mail n'a encore changé une candidature.";
  if (owner && !screen.sources.some((s) => s.channel === "gmail")) return "Aucun e-mail lu : ta boîte Gmail n'est pas encore connectée.";
  if (owner) return "Aucun e-mail de recruteur lu pour l'instant. Kairo lit ta boîte toutes les 15 minutes.";
  return "Aucun e-mail reçu. Fais suivre les e-mails de recruteurs à ton adresse de suivi.";
}

/* ---------------------------------------------------------------- */

function useCandidature(appId: string | null): { app: Application | null; opp: Opportunity | null } {
  const state = useAppState();
  if (!appId) return { app: null, opp: null };
  const app = Object.values(state.applications).find((a) => a.id === appId) ?? null;
  return { app, opp: app ? state.opportunities[app.opportunityId] ?? null : null };
}

function MailLine({ row, nowIso, onRow, onGone }: { row: MailRow; nowIso: string; onRow: (r: MailRow) => void; onGone: (id: string) => void }) {
  const store = useAppStore();
  const state = useAppState();
  const { app, opp } = useCandidature(row.applicationId ?? row.candidates[0] ?? null);
  const [busy, setBusy] = useState(false);
  const [pick, setPick] = useState<string>(row.applicationId ?? row.candidates[0] ?? "");
  const [step, setStep] = useState<string>(row.step ?? stepChoices(row.reading)[0] ?? "");
  const [title, setTitle] = useState("");
  const titleId = useId();
  const [fixed, setFixed] = useState(row.foundTitle ?? "");
  const fixedId = useId();
  const retry = retryText(row, nowIso);
  const changedTitle = fixed.trim() !== "" && fixed.trim() !== row.foundTitle;
  // Une candidature trouvée pas encore dans le Pipeline parle d'ELLE, pas d'une carte possible.
  const shown = isFoundToAdd(row) ? null : opp;
  const company = shown?.company ?? row.foundCompany ?? row.senderDomain;
  // Une candidature trouvée : son intitulé cité (celui de la carte une fois ajoutée).
  const post = isFound(row) ? (shown?.title ?? row.foundTitle) : null;
  const why = row.fate === "pending" || row.fate === "dismissed" ? whyText(row, { company: opp?.company ?? null, statusLabel: statusLabel(app?.status) }) : null;
  const choices = row.candidates.map((id) => {
    const a = Object.values(state.applications).find((x) => x.id === id) ?? null;
    const o = a ? state.opportunities[a.opportunityId] : null;
    const sent = a?.appliedAt ? new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short" }).format(new Date(a.appliedAt)) : null;
    return {
      id,
      title: o?.title ?? null,
      label: o
        ? [o.company, o.title, o.location, sent ? `candidaté le ${sent}` : null, a ? statusLabel(a.status) : null].filter(Boolean).join(" · ")
        : "Candidature",
    };
  });
  const steps = stepChoices(row.reading);

  async function run<T extends { ok: boolean }>(op: () => Promise<T>, done: (r: T) => void, fail: string) {
    setBusy(true);
    try {
      const r = await op();
      if (r.ok) done(r);
      else toast.error(`${fail} : ${(r as unknown as { error: string }).error}`);
    } catch {
      toast.error(`${fail} : recharge la page puis réessaie.`);
    } finally {
      setBusy(false);
    }
  }

  const apply = () =>
    run(
      () => applyMailAction(row.id, row.applicationId ? null : pick || null, steps.length > 1 ? step : null),
      (r) => {
        if (!r.ok) return;
        onRow(r.row);
        void store.adoptMailEffect(r);
        toast.success(`Appliqué · ${company}`);
      },
      "Impossible d'appliquer",
    );
  const undo = () =>
    run(
      () => undoMailAction(row.id, row.createdApplication),
      (r) => {
        if (!r.ok) return;
        onRow(r.row);
        void store.adoptMailEffect(r);
        if (r.removed) toast.success(`Candidature retirée du Pipeline · ${company}`);
        else if (row.createdApplication) toast.success(`Étape annulée · ${company} : la carte reste, tu l'avais modifiée`);
        else toast.success(`${READING_LABEL[row.reading]} annulé · ${company}`);
      },
      "Impossible d'annuler",
    );
  const add = () =>
    run(
      () => addFoundMailAction(row.id, needsTitle(row) ? title : null, steps.length > 1 ? step : null),
      (r) => {
        if (!r.ok) return;
        onRow(r.row);
        void store.adoptMailEffect(r);
        if (r.row.createdApplication) toast.success(`Ajoutée au Pipeline · ${company}`);
        else if (r.row.fate === "pending") toast(`Plusieurs candidatures possibles chez ${company} : choisis laquelle.`);
        else toast.success(`Rattachée à ta candidature déjà dans Kairo · ${company}`);
      },
      "Impossible d'ajouter",
    );
  const confirmTitle = () =>
    run(
      () => confirmFoundTitleAction(row.id, changedTitle ? fixed : null),
      (r) => {
        if (!r.ok) return;
        onRow(r.row);
        void store.adoptMailEffect(r);
        toast.success(`Intitulé confirmé · ${company}`);
      },
      "Impossible de confirmer",
    );
  const dismiss = () =>
    run(() => dismissMailAction(row.id), (r) => r.ok && onRow(r.row), "Impossible d'écarter");
  const forget = () =>
    run(() => forgetMailAction(row.id), () => onGone(row.id), "Impossible d'effacer");


  return (
    <article className={`mail-row fate-${row.fate}`} aria-busy={busy}>
      <Tile company={company} size={24} />
      <div className="ag-body">
        <div className="ag-title">
          {shown ? (
            <OfferLink bare id={shown.id} url={null} className="mail-open" title="Ouvrir la fiche">
              {company}
            </OfferLink>
          ) : (
            company
          )}
          {post ? (
            <>
              <span className="sep" aria-hidden="true">·</span>
              {post}
            </>
          ) : null}
          <span className="sep" aria-hidden="true">·</span>
          {READING_LABEL[row.reading]}
        </div>
        <div className="ag-meta">
          {effectText(row)}
          <span className="sep">·</span>
          <time dateTime={row.receivedAt}>{formatDateTime(row.receivedAt)}</time>
          <span className="sep">·</span>
          {row.senderDomain}
        </div>
        {row.subject ? <div className="ag-meta mail-subject">Objet : {row.subject}</div> : null}
        {row.quote ? <blockquote className="r-quote">« {row.quote} »</blockquote> : null}
        {why ? <p className="mail-why">{why}</p> : null}
        {retry ? <p className="mail-retry">{retry}</p> : null}
        {canConfirmTitle(row) ? (
          <div className="mail-acts">
            <label className="sr-only" htmlFor={fixedId}>Intitulé du poste (pris du test ou de l&apos;objet de l&apos;e-mail)</label>
            <input
              id={fixedId}
              className="field-in mail-title"
              placeholder="Intitulé du poste"
              maxLength={300}
              value={fixed}
              onChange={(e) => setFixed(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !busy) confirmTitle();
              }}
            />
            <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={confirmTitle}>
              {changedTitle ? "Corriger l'intitulé" : "Confirmer l'intitulé"}
            </button>
          </div>
        ) : null}
        {row.link && row.fate === "applied" ? (
          <a className="block-link mail-link" href={row.link} target="_blank" rel="noopener noreferrer">
            {row.reading === "assessment" ? "Ouvrir le test" : "Ouvrir le lien"}
            <Icon name="arrow" size={13} strokeWidth={2} />
          </a>
        ) : null}
        {canApply(row) || canAdd(row) || canDismiss(row) || canUndo(row) ? (
          <div className="mail-acts">
            {needsTitle(row) ? (
              <>
                <label className="sr-only" htmlFor={titleId}>Intitulé du poste (l&apos;e-mail ne l&apos;écrit pas)</label>
                <input
                  id={titleId}
                  className="field-in mail-title"
                  placeholder="Intitulé du poste"
                  maxLength={300}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && title.trim() && !busy) add();
                  }}
                />
              </>
            ) : null}
            {canApply(row) && !row.applicationId && choices.length > 1 ? (
              <select className="field-in mail-select" aria-label="Candidature de cet e-mail" value={pick} onChange={(e) => setPick(e.target.value)}>
                {choices.map((c) => (
                  <option key={c.id} value={c.id}>{c.label}</option>
                ))}
              </select>
            ) : null}
            {(canApply(row) || canAdd(row)) && steps.length > 1 ? (
              <select className="field-in mail-select" aria-label="Type d'entretien" value={step} onChange={(e) => setStep(e.target.value)}>
                {steps.map((s) => (
                  <option key={s} value={s}>{STEP_CHOICE_LABEL[s] ?? s}</option>
                ))}
              </select>
            ) : null}
            {canApply(row) ? (
              <button type="button" className={`btn btn-sm ${canAdd(row) ? "btn-ghost" : "btn-primary"}`} disabled={busy} onClick={apply}>
                {canAdd(row) ? (choices.length > 1 ? "Rattacher à celle-ci" : choices[0]?.title ? `Rattacher à «\u00a0${choices[0].title}\u00a0»` : "Rattacher à ta candidature") : "Appliquer"}
              </button>
            ) : null}
            {canAdd(row) ? (
              <button type="button" className="btn btn-primary btn-sm" disabled={busy || (needsTitle(row) && !title.trim())} onClick={add}>
                {row.candidates.length > 0 ? "Ajouter comme nouvelle candidature" : "Ajouter au Pipeline"}
              </button>
            ) : null}
            {canDismiss(row) ? (
              <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={dismiss}>Écarter</button>
            ) : null}
            {canUndo(row) ? (
              <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={undo}>Annuler</button>
            ) : null}
            <button
              type="button"
              className="btn btn-subtle btn-sm mail-forget"
              disabled={busy}
              onClick={forget}
              title={row.createdApplication ? "La candidature ajoutée reste dans le Pipeline" : "L'étape posée reste dans la candidature"}
            >
              Effacer du journal
            </button>
          </div>
        ) : null}
      </div>
      <span className={`state-badge mail-fate ${FATE_TONE[row.fate]}`}>{fateBadge(row)}</span>
    </article>
  );
}

/* ---------------------------------------------------------------- */

function GmailCard({ gmail, line, owner }: { gmail: MailScreen["gmail"]; line: string | null; owner: boolean }) {
  const id = useId();
  const connected = !!gmail.box;
  return (
    <section className="dcard" aria-labelledby={id}>
      <div className="dcard-head">
        <Icon name="inbox" size={15} className="dcard-ico" />
        <h2 id={id}>Boîte Gmail</h2>
        <span className="dcard-hint">{connected ? "Connectée" : "Pas encore connectée"}</span>
      </div>
      <div className="mail-card-body">
        <GmailConnect state={gmail} line={connected ? line : null} />
        {owner && !connected ? (
          // Le propriétaire passe par le même chemin ; la lecture depuis son Mac reste en secours.
          <details className="mail-fallback">
            <summary>Secours : la lecture depuis ton Mac</summary>
            <p className="dim">{line ?? "Le Mac ne l'a encore jamais lue."}</p>
            <p className="dim">
              Dans <code>scraper/</code> : <code>uv run python mail_sync.py auth</code>, le LaunchAgent, puis <code>uv run python mail_sync.py backfill</code>{" "}
              pour les mois passés (docs/MAILSYNC.md).
            </p>
          </details>
        ) : null}
      </div>
    </section>
  );
}

function ForwardCard({ initial, domain, line, nowIso }: { initial: MailScreen; domain: string | null; line: string | null; nowIso: string }) {
  const id = useId();
  const [token, setToken] = useState<string | null>(initial.inbound?.token ?? null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const address = forwardAddress(token, domain);
  const code = initial.inbound && confirmCodeShown(initial.inbound.confirmAt, nowIso) ? initial.inbound.confirmCode : null;
  const [received, setReceived] = useState<number | null>(null);

  /** « Vérifier la réception » : combien d'e-mails l'adresse a reçus aujourd'hui (un compteur, jamais un contenu). */
  async function check() {
    setBusy(true);
    try {
      const r = await inboundCheckAction();
      if (r.ok) setReceived(r.count);
      else toast.error(r.error);
    } finally {
      setBusy(false);
    }
  }

  async function ask(rotate: boolean) {
    setBusy(true);
    try {
      const r = await inboundAddressAction(rotate);
      if (r.ok) {
        setToken(r.token);
        if (rotate) toast.success("Nouvelle adresse : mets à jour ton filtre de transfert.");
      } else toast.error(r.error);
    } finally {
      setBusy(false);
      setConfirming(false);
    }
  }
  const copy = (text: string, what: string) =>
    navigator.clipboard.writeText(text).then(
      () => toast.success(`${what} copié`),
      () => toast.error("Copie impossible : sélectionne le texte à la main."),
    );

  return (
    <section className="dcard" aria-labelledby={id}>
      <div className="dcard-head">
        <Icon name="send" size={15} className="dcard-ico" />
        <h2 id={id}>Adresse de suivi</h2>
      </div>
      <div className="mail-card-body">
        {!address ? (
          <>
            <p>Fais suivre tes e-mails de recruteurs à une adresse rien qu&apos;à toi : Kairo les lit et met tes candidatures à jour.</p>
            <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => ask(false)}>Créer mon adresse de suivi</button>
            <NoBackfill />
          </>
        ) : (
          <>
            <p className="mail-address">
              <code>
                {address.split("@")[0]}
                <wbr />@{address.split("@")[1]}
              </code>
            </p>
            <div className="mail-acts">
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => copy(address, "Adresse")}>Copier l&apos;adresse</button>
              {confirming ? (
                <>
                  <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => ask(true)}>Changer l&apos;adresse</button>
                  <button type="button" className="btn btn-subtle btn-sm" onClick={() => setConfirming(false)}>Garder celle-ci</button>
                </>
              ) : (
                <button type="button" className="btn btn-subtle btn-sm" onClick={() => setConfirming(true)}>Changer d&apos;adresse</button>
              )}
            </div>
            {confirming ? <p className="mail-why">L&apos;ancienne adresse ne recevra plus rien : pense à mettre à jour ton filtre.</p> : null}
            <p className="dim">Ne la partage pas : un e-mail reçu à cette adresse peut changer tes candidatures.</p>
            {code ? (
              <p>Code de confirmation Gmail : <code>{code}</code> — colle-le dans Gmail pour valider le transfert.</p>
            ) : null}
            {line ? <p className="dim">{line}</p> : null}
            <NoBackfill />
            <details className="mail-howto" open>
              <summary>Avec Gmail</summary>
              <ol className="mail-steps">
                <li>Gmail › Paramètres › Transfert et POP/IMAP › « Ajouter une adresse de transfert » : colle ton adresse.</li>
                <li>Gmail envoie un code à cette adresse : il s&apos;affiche ici, colle-le dans Gmail.</li>
                <li>
                  Crée un filtre : dans « De », colle ceci, puis choisis « Transférer à » ton adresse. Ajoute les domaines de tes employeurs.
                  <code className="mail-filter">{gmailFilter()}</code>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => copy(gmailFilter(), "Filtre")}>Copier le filtre</button>
                </li>
              </ol>
            </details>
            <details className="mail-howto">
              <summary>Avec Outlook</summary>
              <ol className="mail-steps">
                <li>Outlook › Paramètres › Courrier › Règles › « Ajouter une nouvelle règle ».</li>
                <li>Condition « De » : les domaines du filtre ci-dessus (greenhouse.io, lever.co…) et ceux de tes employeurs.</li>
                <li>Action « Transférer à » : colle ton adresse de suivi, puis enregistre.</li>
              </ol>
              <p className="dim">Une adresse d&apos;école ou d&apos;entreprise peut interdire le transfert automatique : c&apos;est un réglage de son administrateur.</p>
            </details>
            <details className="mail-howto">
              <summary>Avec une autre messagerie</summary>
              <p className="dim">
                Il suffit d&apos;une règle qui transfère automatiquement selon l&apos;expéditeur (Apple Mail : Réglages › Règles ; Proton Mail : Filtres).
                Un e-mail transféré à la main vient de toi : Kairo ne peut pas prouver l&apos;employeur.
              </p>
            </details>
            <div className="mail-acts">
              <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => void check()}>Vérifier la réception</button>
              {received !== null ? (
                <span className={received > 0 ? "mail-ok-text" : "dim"} role="status">
                  {received > 0
                    ? `Reçu aujourd'hui : ${received} e-mail${received > 1 ? "s" : ""}`
                    : "Rien reçu aujourd'hui : transfère-toi un e-mail à cette adresse depuis ta boîte, puis vérifie."}
                </span>
              ) : null}
            </div>
          </>
        )}
      </div>
    </section>
  );
}

/** L'adresse de suivi n'a pas de rattrapage des mois passés : dit en clair, adresse créée ou non. */
function NoBackfill() {
  return (
    <p className="dim">
      Pas de rattrapage des mois passés : Kairo ne lit que les e-mails que ton filtre transfère à partir de sa mise en place. Un ancien e-mail
      transféré à la main vient de toi, pas de l&apos;employeur : Kairo ne peut pas le prouver.
    </p>
  );
}
