/**
 * Panneau latéral du copilote (un par onglet) : une VUE du remplissage de l'onglet — il lit
 * le dossier par le service worker, émet des corrections et des « ok », demande à la page de
 * montrer un champ. Il ne contient jamais de bouton qui envoie (spec § 9.1), ni valeur
 * sensible ouverte, ni message technique.
 *
 * Décisions du 07/10 appliquées (spec § 9) : champs par état avec bascule « ordre de la
 * page » ; aucun signal sur un champ sûr ; source au dépliage ; « ok » = relu ; compteur
 * « pas encore relus » informatif, au-dessus de la consigne d'envoi.
 */
import type { FieldChoice, FieldValue, PanelField, RunSummary, RunView } from "@kairo/lib/copilot";
import { TERMINAL_STATES } from "@kairo/lib/copilot";
import type { Platform } from "@kairo/lib/ats";
import { useCallback, useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { API_BASE, EMAIL_CODE_LOGIN } from "../shared/config";
import { PROFILE_KINDS, base64, type DocumentsState, type ProfileKind } from "../shared/documents";
import type { PanelNotice, PanelRequest, PanelSignedOut, Reply, StoredFile } from "../shared/messages";
import "./panel.css";
import type { QueueView } from "../background/queue";
import { AGGREGATOR_NOTE, QUEUE_LAST, SITE_CHECK, SITE_SCOPE, choiceWrites, confirmSiteLine, counterLine, documentLine, fieldNote, formatPairingCode, grouped, inPageOrder, noticeOf, optionalLine, pairingCodeReady, taskTime, unhandledLine, queueAction, queueLine, queueNextLine, retainKept, retainOffer, sentReport, statusLine, summaryLine, toggled, typo, unreviewed, youOffers } from "./view";

const TAB_ID = Number(new URLSearchParams(location.search).get("tab"));
const POLL_MS = 2000;

function ask<T>(request: PanelRequest): Promise<Reply<T>> {
  return chrome.runtime.sendMessage(request).catch(() => ({ ok: false, code: "offline", message: "L'extension ne répond pas. Recharge le panneau." }) as Reply<T>);
}

const api = <T,>(method: "GET" | "POST" | "PUT" | "PATCH", path: string, body?: unknown): Promise<Reply<T>> =>
  ask<T>({ type: "panel.api", method, path, ...(body === undefined ? {} : { body }) });

const syncPage = (): Promise<unknown> => ask({ type: "panel.command", tabId: TAB_ID, command: { type: "sync" } });

/* ------------------------------------------------------------------ */
/* Connexion : appairage depuis l'app (décision du 09/10). La personne */
/* est déjà connectée à Kairo ; Kairo affiche un code à usage unique,  */
/* elle le tape ici. Ni adresse ni mot de passe dans l'extension.      */
/* ------------------------------------------------------------------ */
function Pairing({ notice, onDone }: { notice: string | null; onDone: () => void }) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const codeId = useId(), hintId = useId();

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!pairingCodeReady(code) || busy) return;
    setBusy(true);
    setError(null);
    const reply = await ask({ type: "panel.login.pair", code });
    setBusy(false);
    if (reply.ok) return onDone();
    setError(reply.code === "unauthenticated" ? "Ce code n'est pas le bon, ou il a expiré. Demande-en un nouveau dans Kairo." : reply.message);
  }

  return (
    <form className="card" onSubmit={submit}>
      <h1>Connecte l'extension à ton compte</h1>
      {notice ? <p className="notice" role="status">{notice}</p> : null}
      <ol className="steps">
        <li>Ouvre <a href={`${API_BASE}/reglages#copilote`} target="_blank" rel="noreferrer">Kairo › Réglages › Copilote</a>.</li>
        <li>Clique « Connecter l'extension » : un code s'affiche.</li>
        <li>Tape-le ici.</li>
      </ol>
      <label htmlFor={codeId}>Code affiché dans Kairo</label>
      <input
        id={codeId} className="code" type="text" autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={12} autoFocus
        aria-describedby={hintId} value={code} onChange={(e) => { setCode(formatPairingCode(e.target.value)); setError(null); }}
      />
      <p id={hintId} className="hint">8 caractères. Il vaut 5 minutes et ne sert qu'une fois.</p>
      {error ? <p className="error" role="alert">{error}</p> : null}
      <div className="row">
        <button className="btn primary" type="submit" disabled={busy || !pairingCodeReady(code)}>Connecter</button>
      </div>
    </form>
  );
}

/* ------------------------------------------------------------------ */
/* Connexion par code à 6 chiffres reçu par e-mail (spec § 12.1) :     */
/* gardée pour plus tard, éteinte (`EMAIL_CODE_LOGIN`).                */
/* ------------------------------------------------------------------ */
function EmailCodeLogin({ onDone }: { onDone: () => void }) {
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const emailId = useId(), codeId = useId();

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const reply = sent
      ? await ask({ type: "panel.login.verify", email: email.trim(), code: code.trim() })
      : await ask({ type: "panel.login.start", email: email.trim() });
    setBusy(false);
    if (!reply.ok) {
      setError(sent && reply.code !== "offline" ? "Ce code n'est pas le bon, ou il a expiré. Demande-en un nouveau." : reply.message);
      return;
    }
    if (sent) onDone();
    else setSent(true);
  }

  return (
    <form className="card" onSubmit={submit}>
      <h1>Connecte-toi à Kairo</h1>
      {sent ? (
        <>
          <p>Code envoyé à {email.trim()}. Il arrive en moins d'une minute.</p>
          <label htmlFor={codeId}>Code reçu par e-mail</label>
          <input id={codeId} type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6,10}" maxLength={10} required autoFocus value={code} onChange={(e) => setCode(e.target.value)} />
        </>
      ) : (
        <>
          <p>Entre l'adresse de ton compte Kairo : tu reçois un code par e-mail.</p>
          <label htmlFor={emailId}>Adresse e-mail</label>
          <input id={emailId} type="email" autoComplete="email" required autoFocus value={email} onChange={(e) => setEmail(e.target.value)} />
        </>
      )}
      {error ? <p className="error" role="alert">{error}</p> : null}
      <div className="row">
        <button className="btn primary" type="submit" disabled={busy}>{sent ? "Me connecter" : "Recevoir le code"}</button>
        {sent ? <button className="link" type="button" onClick={() => { setSent(false); setCode(""); setError(null); }}>Changer d'adresse</button> : null}
      </div>
    </form>
  );
}

/* ------------------------------------------------------------------ */
/* Aucun remplissage sur cet onglet                                    */
/* ------------------------------------------------------------------ */
function NoRun() {
  const [runs, setRuns] = useState<RunSummary[] | null>(null);
  // Un formulaire Workday que rien ne rattache (ouvert à part par un agrégateur) : on dit pourquoi
  // rien ne se remplit, plutôt que « aucune candidature » (point 31).
  const [unhandled, setUnhandled] = useState<Platform | null>(null);
  useEffect(() => {
    void api<{ runs: RunSummary[] }>("GET", "/runs?live=1").then((r) => setRuns(r.ok ? r.data.runs : []));
    void ask<Platform | null>({ type: "panel.unhandled", tabId: TAB_ID }).then((r) => setUnhandled(r.ok ? r.data : null));
  }, []);
  if (unhandled) {
    return (
      <div className="card">
        <p>{typo(unhandledLine(unhandled))}</p>
      </div>
    );
  }
  return (
    <div className="card">
      <h1>Aucune candidature Kairo sur cette page</h1>
      <p>Ouvre une offre dans Kairo, puis « Ouvrir dans le copilote » : le formulaire s'ouvre ici, déjà rempli.</p>
      {runs && runs.length > 0 ? (
        <>
          <p>À reprendre :</p>
          <ul className="resume">
            {runs.map((r) => (
              <li key={r.id}>
                <span>{[r.job.company, r.job.title].filter(Boolean).join(" · ") || "Candidature"}</span>
                <button className="btn" type="button" onClick={() => void ask({ type: "panel.open", runId: r.id })}>Reprendre</button>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Un champ                                                            */
/* ------------------------------------------------------------------ */
const asText = (v: FieldValue): string => (Array.isArray(v) ? v.join(", ") : typeof v === "boolean" ? "" : v);

function Editor({ field, onSave }: { field: PanelField; onSave: (value: FieldValue) => void }) {
  const id = useId();
  const [draft, setDraft] = useState(asText(field.value));
  useEffect(() => setDraft(asText(field.value)), [field.value]);
  const label = `Réponse à « ${field.label} »`;
  const commit = (): void => {
    if (draft !== asText(field.value)) onSave(draft);
  };
  if (field.type === "multi_value_multi_select" && field.options.length > 0) {
    const chosen = new Set(Array.isArray(field.value) ? field.value : field.value ? [String(field.value)] : []);
    return (
      <fieldset aria-label={label}>
        {field.options.map((o) => (
          <label key={o}>
            <input type="checkbox" checked={chosen.has(o)} onChange={(e) => onSave(toggled(field.options, [...chosen], o, e.target.checked))} />
            {o}
          </label>
        ))}
      </fieldset>
    );
  }
  if (field.options.length > 0) {
    return (
      <select id={id} aria-label={label} value={asText(field.value)} onChange={(e) => onSave(e.target.value)}>
        <option value="">choisir…</option>
        {field.options.map((o) => <option key={o} value={o}>{o}</option>)}
      </select>
    );
  }
  if (field.type === "textarea") {
    return <textarea id={id} aria-label={label} value={draft} onChange={(e) => setDraft(e.target.value)} onBlur={commit} />;
  }
  return (
    <input id={id} type="text" aria-label={label} value={draft} onChange={(e) => setDraft(e.target.value)} onBlur={commit}
      onKeyDown={(e) => { if (e.key === "Enter") commit(); else if (e.key === "Escape") setDraft(asText(field.value)); }} />
  );
}

interface FieldRowProps {
  field: PanelField;
  /** Vue « ordre de la page » : l'état se lit sur chaque champ (hors sûrs). */
  showState: boolean;
  lit: boolean;
  frozen: boolean;
  onSave: (key: string, value: FieldValue) => void;
  onReview: (key: string) => void;
  /** Une autre réponse proposée par Kairo, choisie d'un clic (avec les champs qui vont avec). */
  onChoose: (field: PanelField, choice: FieldChoice) => void;
  /** Garder sa réponse pour ses prochaines candidatures, ou l'oublier. */
  onRetain: (key: string, retain: boolean) => void;
}

const short = (text: string, max = 80): string => (text.length > max ? `${text.slice(0, max)}…` : text);

function FieldRow({ field, showState, lit, frozen, onSave, onReview, onChoose, onRetain }: FieldRowProps) {
  // Un facultatif laissé vide n'appelle rien : il reste replié.
  const [open, setOpen] = useState(field.state === "you" && !field.optional);
  const row = useRef<HTMLLIElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const bodyId = useId();
  useEffect(() => {
    if (lit) row.current?.scrollIntoView({ block: "center", behavior: "auto" });
  }, [lit]);
  const note = fieldNote(field);
  const shown = asText(field.value);
  const relu = field.state === "check" && field.reviewedAt !== null;
  const canEdit = field.editable && !frozen;
  // À vérifier, pas encore relu : la raison se lit sans rien déplier, et les solutions avec.
  const pending = field.state === "check" && !relu;
  const solutions = pending && !frozen && canEdit ? (field.choices ?? []) : [];
  // « À toi » faute de réponse : dire « rien » d'un clic, ou compléter son profil (brief du 26/10).
  const offers = youOffers(field, frozen);
  const chooseMyself = (): void => {
    setOpen(true);
    requestAnimationFrame(() => body.current?.querySelector<HTMLElement>("select, input, textarea")?.focus());
  };
  // Case de consentement décidée par SA règle (ou décochée par elle) : on dit laquelle, pas « vrai ».
  const consent = field.kind === "attestation" && field.state === "sure";
  return (
    <li ref={row} className={`field${lit ? " lit" : ""}`} data-key={field.key}>
      <div className="top">
        <button className="toggle" type="button" aria-expanded={open} aria-controls={bodyId} onClick={() => setOpen(!open)}>
          <span className="caret" aria-hidden="true">{open ? "▾" : "▸"}</span>
          <span>
            {field.label}
            {field.required ? <span className="req" aria-label="requis"> *</span> : null}
            {showState && field.task ? (
              <>
                {" "}<span className="badge you">EXERCICE</span>
                {taskTime(field.task) ? <span className="task-time"> {taskTime(field.task)}</span> : null}
              </>
            ) : showState && field.state === "you" && !field.optional ? <> <span className="badge you">À TOI</span></> : null}
            {showState && field.optional ? <> <span className="badge opt">FACULTATIF</span></> : null}
            {showState && field.state === "check" && !relu ? <> <span className="badge check">À VÉRIFIER</span></> : null}
          </span>
        </button>
        {relu ? <span className="badge done">RELU</span> : null}
        {pending && !frozen && solutions.length === 0 ? (
          <button className="btn" type="button" aria-label={`Marquer « ${field.label} » comme relu`} onClick={() => onReview(field.key)}>ok</button>
        ) : null}
        {field.uncheck && !frozen ? (
          <button className="btn" type="button" aria-label={`Décocher « ${field.label.length > 80 ? `${field.label.slice(0, 80)}…` : field.label} »`} onClick={() => onSave(field.key, Array.isArray(field.value) ? [] : typeof field.value === "string" ? "" : false)}>décocher</button>
        ) : null}
      </div>
      {consent ? <p className="value">{field.sourceLabel}</p> : !open && shown ? <p className="value">{shown.length > 120 ? `${shown.slice(0, 120)}…` : shown}</p> : null}
      {field.shown ? <p className="note">Dans la page : « {field.shown} »</p> : null}
      {note ? <p className="note">{typo(note)}</p> : null}
      {field.retain && !frozen ? (
        <p className="retain">
          {field.retain === "offer" ? (
            <button className="link" type="button" aria-label={`${retainOffer(field.retainFor)} : ma réponse à « ${short(field.label)} »`} onClick={() => onRetain(field.key, true)}>{retainOffer(field.retainFor)}</button>
          ) : (
            <>
              <span>{retainKept(field.retainFor)}</span>{" "}
              <button className="link" type="button" aria-label={`Oublier ma réponse retenue à « ${short(field.label)} »`} onClick={() => onRetain(field.key, false)}>Oublier</button>
            </>
          )}
        </p>
      ) : null}
      {pending && field.why ? <p className="why">{typo(field.why)}</p> : null}
      {solutions.length > 0 ? (
        <div className="choices" role="group" aria-label={`Réponses possibles pour « ${short(field.label)} »`}>
          <button className="btn primary" type="button" aria-label={`Garder « ${short(shown, 60)} » pour « ${short(field.label)} »`} onClick={() => onReview(field.key)}>Garder</button>
          {solutions.map((choice) => (
            <button key={choice.value} className="btn" type="button" onClick={() => onChoose(field, choice)}>{typo(choice.label)}</button>
          ))}
          <button className="link" type="button" aria-label={`Choisir moi-même la réponse à « ${short(field.label)} »`} onClick={chooseMyself}>Choisir moi-même</button>
        </div>
      ) : null}
      {offers.choices.length > 0 || offers.add ? (
        <div className="choices" role="group" aria-label={`Pour répondre à « ${short(field.label)} »`}>
          {offers.choices.map((choice) => (
            <button key={choice.value} className="btn" type="button" onClick={() => onChoose(field, choice)}>{typo(choice.label)}</button>
          ))}
          {offers.add ? (
            <a className="link" href={`${API_BASE}${offers.add.path}`} target="_blank" rel="noreferrer">{offers.add.label}</a>
          ) : null}
        </div>
      ) : null}
      <div id={bodyId} ref={body} hidden={!open}>
        {canEdit ? <div className="edit"><Editor field={field} onSave={(v) => onSave(field.key, v)} /></div> : shown && !consent ? <p className="value">{shown}</p> : null}
        <p className="source">
          <span>{consent ? "Réglages › Copilote › Cases de consentement" : field.sourceLabel}</span>
          {field.surveyKey ? (
            <button className="link" type="button" onClick={() => void ask({ type: "panel.command", tabId: TAB_ID, command: { type: "show", key: field.key } })}>montrer dans la page</button>
          ) : null}
        </p>
      </div>
    </li>
  );
}

/* ------------------------------------------------------------------ */
/* Les documents à joindre : ceux du profil Kairo, ou un fichier de l'appareil */
/* ------------------------------------------------------------------ */
async function stored(file: File): Promise<StoredFile> {
  return { name: file.name, type: file.type || "application/pdf", data: base64(new Uint8Array(await file.arrayBuffer())) };
}

function DocumentRow({ kind, entry, reachable, onChange }: { kind: ProfileKind; entry: DocumentsState["documents"][ProfileKind]; reachable: boolean; onChange: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const line = documentLine(kind, entry, reachable);
  async function pick(file: File | undefined) {
    if (!file) return;
    const reply = await ask({ type: "panel.file.set", kind, file: await stored(file) });
    if (reply.ok) onChange();
  }
  async function clear() {
    const reply = await ask({ type: "panel.file.clear", kind });
    if (reply.ok) onChange();
  }
  return (
    <li>
      <span>{line.text}</span>
      {line.source === "none" ? <a className="link" href={`${API_BASE}/reglages#documents`} target="_blank" rel="noreferrer">Ouvrir Réglages</a> : null}
      {/* Un fichier de l'appareil ne remplace que ce que le formulaire attend déjà : rien à choisir tant que le profil n'a pas ce document. */}
      {line.source === "profile" ? <button className="link" type="button" onClick={() => input.current?.click()}>Choisir un autre fichier</button> : null}
      {line.source === "device" ? (
        <>
          <button className="link" type="button" onClick={() => input.current?.click()}>Remplacer</button>
          <button className="link" type="button" onClick={() => void clear()}>Retirer</button>
        </>
      ) : null}
      <input ref={input} className="sr" type="file" tabIndex={-1} aria-hidden="true" accept=".pdf,.doc,.docx,.txt,.rtf" onChange={(e) => void pick(e.target.files?.[0])} />
    </li>
  );
}

function Documents({ onChange }: { onChange: () => void }) {
  const [state, setState] = useState<DocumentsState | null>(null);
  const load = useCallback(async () => {
    const reply = await ask<DocumentsState>({ type: "panel.documents" });
    if (reply.ok) setState(reply.data);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  if (!state) return null;
  const changed = (): void => {
    void load();
    onChange();
  };
  return (
    <ul className="docs" aria-label="Documents à joindre">
      {PROFILE_KINDS.map((kind) => <DocumentRow key={kind} kind={kind} entry={state.documents[kind]} reachable={state.reachable} onChange={changed} />)}
    </ul>
  );
}

/* ------------------------------------------------------------------ */
/* Un remplissage                                                      */
/* ------------------------------------------------------------------ */
const ORDER_KEY = "kairo.panel.order";

function Run({ runId, onLogout }: { runId: string; onLogout: () => void }) {
  const [view, setView] = useState<RunView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [byState, setByState] = useState(() => localStorage.getItem(ORDER_KEY) !== "page");
  const [showSure, setShowSure] = useState(false);
  const [showOptional, setShowOptional] = useState(false);
  const [lit, setLit] = useState<string | null>(null);
  const [closing, setClosing] = useState(false);

  const refresh = useCallback(async () => {
    const reply = await api<RunView>("GET", `/runs/${runId}`);
    if (reply.ok) {
      setView(reply.data);
      setError(null);
    } else setError(reply.message);
  }, [runId]);

  const terminal = view ? TERMINAL_STATES.includes(view.run.state) : false;
  useEffect(() => {
    void refresh();
    if (terminal) return;
    // L'interrogation vit ici, pas dans le service worker (il s'endort) ; rien quand le panneau est masqué.
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [refresh, terminal]);

  useEffect(() => {
    const listener = (message: PanelNotice): void => {
      if (message?.type !== "sw.notice" || message.tabId !== TAB_ID) return;
      if (message.notice.type === "chosen") setLit(message.notice.key);
      else void refresh();
    };
    chrome.runtime.onMessage.addListener(listener);
    return () => chrome.runtime.onMessage.removeListener(listener);
  }, [refresh]);

  // Depuis quand CE panneau voit le remplissage « en ouverture » : au-delà d'une minute, la ligne
  // dit quoi faire au lieu d'attendre (point 31). Relu à chaque interrogation (toutes les 2 s).
  const openingSince = useRef<number | null>(null);
  const opening = view?.run.state === "queued" || view?.run.state === "opening";
  useEffect(() => {
    if (!opening) openingSince.current = null;
    else openingSince.current ??= Date.now();
  }, [opening, view]);

  if (!view) return <p className="status" role="status">{error ?? "Chargement…"}</p>;

  const waitedMs = opening && openingSince.current !== null ? Date.now() - openingSince.current : 0;
  const { run, fields } = view;
  const frozen = run.state === "unconfirmed" || terminal;
  const groups = grouped(fields);
  const left = unreviewed(fields);
  const status = statusLine(view, waitedMs);
  const notice = noticeOf(view);
  const save = async (key: string, value: FieldValue): Promise<void> => {
    const reply = await api("PUT", `/runs/${runId}/fields/${encodeURIComponent(key)}`, { value, where: "panel" });
    if (!reply.ok) setError(reply.message);
    await refresh();
    await syncPage();
  };
  const review = async (key: string): Promise<void> => {
    const reply = await api("POST", `/runs/${runId}/fields/${encodeURIComponent(key)}/review`);
    if (!reply.ok) setError(reply.message);
    await refresh();
    await syncPage();
  };
  // Une solution d'un clic : la réponse et ce qui va avec, puis UNE mise à jour de la page.
  const choose = async (field: PanelField, choice: FieldChoice): Promise<void> => {
    for (const [key, value] of choiceWrites(fields, field, choice)) {
      const reply = await api("PUT", `/runs/${runId}/fields/${encodeURIComponent(key)}`, { value, where: "panel" });
      if (!reply.ok) {
        setError(reply.message);
        break;
      }
    }
    await refresh();
    await syncPage();
  };
  // Garder (ou oublier) sa réponse : la page ne change pas, seul le dossier le note.
  const retain = async (key: string, keep: boolean): Promise<void> => {
    const reply = await api("POST", `/runs/${runId}/fields/${encodeURIComponent(key)}/retain`, { retain: keep });
    if (!reply.ok) setError(reply.message);
    await refresh();
  };
  const rows = (list: PanelField[], showState: boolean): ReactNode =>
    list.map((f) => (
      <FieldRow key={f.key} field={f} showState={showState} lit={lit === f.key} frozen={frozen}
        onSave={(k, v) => void save(k, v)} onReview={(k) => void review(k)} onChoose={(x, c) => void choose(x, c)} onRetain={(k, keep) => void retain(k, keep)} />
    ));
  const toFirstUnreviewed = (): void => {
    if (!left.length) return;
    setLit(left[0].key);
    void ask({ type: "panel.command", tabId: TAB_ID, command: { type: "show", key: left[0].key } });
  };

  return (
    <main className="panel">
      <header className="head">
        <h1>{[run.job.company, run.job.title].filter(Boolean).join(" · ") || "Candidature"}</h1>
        <p>{[run.job.location, run.provider === "greenhouse" ? "Greenhouse" : null].filter(Boolean).join(" · ")}</p>
      </header>

      <QueueBar sent={run.state === "submitted"} />

      <div aria-live="polite">
        {error ? <p className="status error" role="alert">{error}</p> : null}
        {status ? <p className="status">{status}</p> : null}
        {notice ? (
          <p className="status notice">
            {typo(notice.text)}
            {notice.link ? <>{" "}<a href={`${API_BASE}${notice.link.path}`} target="_blank" rel="noreferrer">{notice.link.label}</a></> : null}
          </p>
        ) : null}
        {run.state === "submitted" ? <p className="status">{sentReport(fields)}</p> : null}
        {run.state === "unconfirmed" ? (
          <div className="status">
            <p style={{ margin: "0 0 8px" }}>As-tu bien envoyé ? La page n'a pas encore confirmé. Si un captcha ou une erreur s'affiche, règle-le dans la page.</p>
            <div className="row" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button className="btn" type="button" onClick={() => void api("POST", `/runs/${runId}/submitted`, { outcomes: [], confirmation: null }).then(refresh)}>Oui, c'est envoyé</button>
              <button className="btn" type="button" onClick={() => void api("PATCH", `/runs/${runId}`, { state: "review" }).then(refresh).then(syncPage)}>Non, pas encore</button>
            </div>
          </div>
        ) : null}
      </div>

      {fields.length > 0 ? (
        <>
          <div className="bar">
            <span className="summary">{summaryLine(groups)}</span>
            <button className="link" type="button" aria-pressed={!byState}
              onClick={() => { localStorage.setItem(ORDER_KEY, byState ? "page" : "state"); setByState(!byState); }}>
              {byState ? "ordre de la page" : "par état"}
            </button>
          </div>
          {byState ? (
            <>
              {groups.you.length > 0 ? (
                <section className="group" aria-labelledby="g-you">
                  <h2 id="g-you"><span className="badge you">À TOI</span><span className="sr">{groups.you.length} champs</span></h2>
                  <ul className="fields">{rows(groups.you, false)}</ul>
                </section>
              ) : null}
              {groups.check.length > 0 ? (
                <section className="group" aria-labelledby="g-check">
                  <h2 id="g-check"><span className="badge check">À VÉRIFIER</span><span className="sr">{groups.check.length} champs</span></h2>
                  <ul className="fields">{rows(groups.check, false)}</ul>
                </section>
              ) : null}
              {groups.answered.length > 0 ? (
                <section className="group" aria-labelledby="g-answered">
                  <h2 id="g-answered"><span className="badge done">TES RÉPONSES</span><span className="sr">{groups.answered.length} champs</span></h2>
                  <ul className="fields">{rows(groups.answered, false)}</ul>
                </section>
              ) : null}
              {groups.optional.length > 0 ? (
                <section aria-label="Facultatifs laissés vides">
                  <button className="sure-toggle" type="button" aria-expanded={showOptional} onClick={() => setShowOptional(!showOptional)}>
                    {showOptional ? "▾" : "▸"} {optionalLine(groups.optional.length)}
                  </button>
                  {showOptional ? <ul className="fields">{rows(groups.optional, false)}</ul> : null}
                </section>
              ) : null}
              {groups.sure.length > 0 ? (
                <section aria-label="Champs sûrs">
                  <button className="sure-toggle" type="button" aria-expanded={showSure} onClick={() => setShowSure(!showSure)}>
                    {showSure ? "▾" : "▸"} {groups.sure.length} {groups.sure.length > 1 ? (groups.answered.length ? "autres champs sûrs" : "champs sûrs") : groups.answered.length ? "autre champ sûr" : "champ sûr"}
                  </button>
                  {showSure ? <ul className="fields">{rows(groups.sure, false)}</ul> : null}
                </section>
              ) : null}
            </>
          ) : (
            <ul className="fields" aria-label="Champs, dans l'ordre de la page">{rows(inPageOrder(fields), true)}</ul>
          )}
          {groups.absent.length > 0 ? <p className="note" style={{ margin: "8px 14px" }}>{groups.absent.length} {groups.absent.length > 1 ? "questions du dossier ne sont pas" : "question du dossier n'est pas"} sur cette page.</p> : null}
        </>
      ) : null}

      {!terminal ? <Documents onChange={() => void syncPage()} /> : null}

      <div className="menu">
        {!terminal && !closing ? <button className="link" type="button" onClick={() => setClosing(true)}>Fermer ce remplissage</button> : null}
        {closing ? (
          <span role="group" aria-label="Fermer ce remplissage ?">
            Fermer ce remplissage ? Tes réponses restent dans le dossier.{" "}
            <button className="link" type="button" onClick={() => void api("POST", `/runs/${runId}/abandon`).then(refresh).then(() => setClosing(false))}>Fermer</button>{" "}
            <button className="link" type="button" onClick={() => setClosing(false)}>Garder</button>
          </span>
        ) : null}
        <button className="link" type="button" onClick={onLogout}>Se déconnecter</button>
      </div>

      {run.state === "review" ? (
        <footer className="foot" aria-live="polite">
          {left.length > 0 ? (
            <button className="counter" type="button" onClick={toFirstUnreviewed}>{counterLine(left.length)}</button>
          ) : (
            <span className="counter">{counterLine(0)}</span>
          )}
          <p>Relis, puis clique sur « Submit » dans la page. Le captcha est pour toi.</p>
        </footer>
      ) : null}
    </main>
  );
}

/* ------------------------------------------------------------------ */
/**
 * Mode générique : la page de cet onglet n'est pas une annonce que Kairo reconnaît. Le panneau
 * nomme le site et la candidature ; rien n'est lu ni écrit avant le oui de la personne.
 */
/**
 * File « À envoyer » : où en est la file, et le geste vers la suivante. Rien ne s'ouvre seul :
 * après l'envoi, la personne demande la suite ; avant, elle peut passer celle-ci.
 */
function QueueBar({ sent }: { sent: boolean }) {
  const [queue, setQueue] = useState<QueueView | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    const reply = await ask<QueueView | null>({ type: "panel.queue", tabId: TAB_ID });
    if (reply.ok) setQueue(reply.data);
  }, []);
  useEffect(() => {
    void load();
  }, [load, sent]);
  if (!queue) return null;
  const action = queueAction(sent);
  const next = async (): Promise<void> => {
    setBusy(true);
    await ask({ type: "panel.queue.next", tabId: TAB_ID });
    await load();
    setBusy(false);
  };
  return (
    <section className="queue" aria-label="File « À envoyer »">
      <p className="queue-where">{queueLine(queue)}</p>
      {queue.next ? (
        <>
          <p className="queue-next">{queueNextLine(queue.next)}</p>
          <div className="queue-act">
            <button className={action.primary ? "btn primary" : "btn"} type="button" disabled={busy} onClick={() => void next()}>{action.label}</button>
            {action.hint ? <span className="queue-hint">{action.hint}</span> : null}
          </div>
        </>
      ) : (
        <p className="queue-next">{QUEUE_LAST}</p>
      )}
    </section>
  );
}

function ConfirmSite({ runId, site, onDone, onLogout }: { runId: string; site: string; onDone: () => void; onLogout: () => void }) {
  const [job, setJob] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    void api<RunView>("GET", `/runs/${runId}`).then((r) => {
      if (r.ok) setJob([r.data.run.job.company, r.data.run.job.title].filter(Boolean).join(" · ") || null);
    });
  }, [runId]);
  const confirm = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    const reply = await ask({ type: "panel.site.confirm", tabId: TAB_ID, site });
    setBusy(false);
    if (!reply.ok) return setError(reply.message);
    onDone();
  };
  return (
    <>
      <div className="card" role="group" aria-labelledby="confirm-site">
        <h1 id="confirm-site">Remplir cette page ?</h1>
        <p>{typo(confirmSiteLine(site, job))}</p>
        <p>{SITE_SCOPE}</p>
        <p>{SITE_CHECK}</p>
        <button className="btn primary" type="button" disabled={busy} onClick={() => void confirm()}>Remplir cette page</button>
        {error ? <p className="status error" role="alert">{error}</p> : null}
      </div>
      <div className="menu"><button className="link" type="button" onClick={onLogout}>Se déconnecter</button></div>
    </>
  );
}

/* ------------------------------------------------------------------ */
function App() {
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [runId, setRunId] = useState<string | null | undefined>(undefined);
  /** Pourquoi le panneau redemande un code (extension déconnectée depuis Kairo). */
  const [notice, setNotice] = useState<string | null>(null);

  /** Mode générique : le site de cet onglet attend le oui de la personne (son origine). */
  const [site, setSite] = useState<{ site: string; aggregator?: boolean } | null>(null);

  const findRun = useCallback(async () => {
    const reply = await ask<string | null>({ type: "panel.run", tabId: TAB_ID });
    setRunId(reply.ok ? reply.data : null);
    const pending = reply.ok && reply.data ? await ask<{ site: string; aggregator?: boolean } | null>({ type: "panel.site", tabId: TAB_ID }) : null;
    setSite(pending?.ok && pending.data ? pending.data : null);
  }, []);
  useEffect(() => {
    void ask<{ email: string } | null>({ type: "panel.session" }).then((r) => setSignedIn(r.ok && r.data !== null));
    // Kairo ne reconnaît plus cette session : le service worker l'a oubliée, on redemande un code.
    const onMessage = (message: PanelSignedOut): void => {
      if (message?.type !== "sw.signed_out") return;
      setNotice(message.message);
      setRunId(undefined);
      setSignedIn(false);
    };
    chrome.runtime.onMessage.addListener(onMessage);
    return () => chrome.runtime.onMessage.removeListener(onMessage);
  }, []);
  useEffect(() => {
    if (!signedIn) return;
    void findRun();
    // La page de l'onglet peut reconnaître son formulaire après l'ouverture du panneau.
    const timer = setInterval(() => void findRun(), POLL_MS);
    return () => clearInterval(timer);
  }, [signedIn, findRun]);

  if (signedIn === null) return <p className="status" role="status">Chargement…</p>;
  const connected = (): void => { setNotice(null); setSignedIn(true); };
  if (!signedIn) return EMAIL_CODE_LOGIN ? <EmailCodeLogin onDone={connected} /> : <Pairing notice={notice} onDone={connected} />;
  if (runId === undefined) return <p className="status" role="status">Chargement…</p>;
  const logout = (): void => void ask({ type: "panel.logout" }).then(() => { setRunId(undefined); setSignedIn(false); });
  if (runId === null) {
    return (
      <>
        <NoRun />
        <div className="menu"><button className="link" type="button" onClick={logout}>Se déconnecter</button></div>
      </>
    );
  }
  // Formulaire que Kairo ne connaît pas : rien ne s'écrit avant le oui de la personne pour CE site.
  if (site?.aggregator) {
    return (
      <>
        <div className="card">
          <h1>Va d'abord sur le site de l'employeur</h1>
          <p>{AGGREGATOR_NOTE}</p>
        </div>
        <div className="menu"><button className="link" type="button" onClick={logout}>Se déconnecter</button></div>
      </>
    );
  }
  if (site) return <ConfirmSite runId={runId} site={site.site} onDone={() => void findRun()} onLogout={logout} />;
  return <Run key={runId} runId={runId} onLogout={logout} />;
}

createRoot(document.getElementById("root")!).render(<App />);
