"use client";

/**
 * « Mon CV » — le panneau d'une Ligne (refonte du 02/11/2026) : la Fiche rangée en rubriques en haut,
 * la Discussion dessous. Il remplace les formulaires Raconter / Questions / Pièges : la personne
 * parle de sa ligne (clavier ou voix), Kairo pose les questions d'un recruteur et range ce qu'elle
 * dit dans la Fiche. Ce qui arrive depuis Claude (connecteur MCP) entre dans la Discussion comme une
 * Source. Rien à « garder » : la personne modifie un élément (il devient le sien) ou le retire.
 *
 * Vercel n'appelle aucun modèle : un message part en file (`cv_chat`) ; l'écran relit la Discussion
 * tant qu'un tour est en file. Seul le texte part — jamais l'audio de la dictée.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { toast } from "sonner";
import { Icon } from "@/components/ui/icons";
import { deleteMessageAction, retryTurnAction, sendMessageAction } from "@/lib/cv/chat-actions";
import { MAX_MESSAGE, type ChatState } from "@/lib/cv/chat-db";
import type { CvRow } from "@/lib/cv/db";
import { editShown, FICHE_PARTS, ficheView, MATERIAL_LABEL, openerFor, PART_LABEL, removeShown, sourcesOfThread, type ChatMessage, type FichePart, type ShownItem } from "@/lib/cv/fiche";
import { firstLine, type Sheet } from "@/lib/cv/sheet";
import { MermaidView } from "./mermaid";
import { KIND_LABEL } from "./split-editor";
import { useDictation } from "./use-dictation";
import { read } from "@/lib/read";

const POLL_MS = 2500;
const POLL_FOR_MS = 5 * 60_000;

const dateFr = (iso: string | null): string => (iso ? new Date(iso).toLocaleDateString("fr-FR", { day: "numeric", month: "long" }) : "le mois prochain");

/** Ce que dit la Discussion quand le tour n'a pas abouti (jamais un refus sec : la Fiche reste à la main). */
function stateLine(chat: ChatState | null): { text: string; retry: boolean } | null {
  switch (chat?.status) {
    case "quota":
      return { text: `Quota de discussion du mois atteint : reprise le ${dateFr(chat.retryAt)}. Ta fiche reste modifiable à la main.`, retry: false };
    case "cap":
      return { text: "La discussion est en pause pour tout Kairo. Ta fiche reste modifiable à la main.", retry: true };
    case "closed":
      return { text: "La discussion n'est pas ouverte sur ton compte pour l'instant. Ta fiche reste modifiable à la main.", retry: false };
    case "error":
      return { text: "Kairo n'a pas pu répondre à ce message.", retry: true };
    default:
      return null;
  }
}

function authorOf(m: ChatMessage): string {
  if (m.author === "kairo") return "Kairo";
  if (m.author === "claude") return `Ajouté depuis Claude · ${m.kind ? MATERIAL_LABEL[m.kind] : "Texte"}`;
  return m.via === "voice" ? "Toi, à la voix" : "Toi";
}

export function LinePanel({
  line,
  lines,
  chat,
  demo,
  onChat,
  onSaveSheet,
  onUpdateText,
  onDelete,
  onClose,
}: {
  line: CvRow;
  lines: CvRow[];
  chat: ChatState | null;
  demo: boolean;
  /** La Discussion d'une ligne a changé (tour en file, réponse) : la page met à jour son repère. */
  onChat: (lineId: string, chat: ChatState | null) => void;
  onSaveSheet: (sheet: Sheet) => void;
  onUpdateText: (text: string) => void;
  onDelete: () => void;
  onClose: () => void;
}) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [draft, setDraft] = useState("");
  const [voiced, setVoiced] = useState(false);
  const [sending, setSending] = useState(false);
  const [askConsent, setAskConsent] = useState(false);
  const [editingLine, setEditingLine] = useState(false);
  const pollUntil = useRef(0);
  const input = useRef<HTMLTextAreaElement>(null);
  const logEnd = useRef<HTMLDivElement>(null);
  const live = useRef(line.id);
  live.current = line.id;

  const refresh = useCallback(async () => {
    const id = line.id;
    const got = await read("cv-thread", id).catch(() => ({ ok: false as const, error: "Discussion illisible pour l'instant." }));
    if (live.current !== id) return;
    if (!got.ok) {
      toast.error(got.error);
      return;
    }
    setMessages(got.messages);
    onChat(id, got.chat);
    setLoaded(true);
  }, [line.id, onChat]);

  useEffect(() => {
    setLoaded(false);
    setMessages([]);
    setDraft("");
    setVoiced(false);
    setEditingLine(false);
    pollUntil.current = 0;
    void refresh();
    // Seule la ligne relance la lecture (refresh suit `onChat`, stable côté page).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [line.id]);

  const waiting = chat?.status === "queued";
  useEffect(() => {
    if (!waiting || demo) return;
    if (pollUntil.current === 0) pollUntil.current = Date.now() + POLL_FOR_MS;
    if (Date.now() > pollUntil.current) return;
    const t = window.setTimeout(() => {
      if (document.visibilityState === "visible") void refresh();
      else pollUntil.current += POLL_MS;
    }, POLL_MS);
    return () => window.clearTimeout(t);
  }, [waiting, demo, messages, chat, refresh]);

  // À l'ouverture, la Fiche d'abord (le panneau reste en haut). Ensuite, quand un message arrive ou
  // part, seul le panneau descend jusqu'au dernier — jamais la page.
  const seenCount = useRef<number | null>(null);
  useEffect(() => {
    if (!loaded) {
      seenCount.current = null;
      return;
    }
    const count = messages.length + (waiting ? 1 : 0);
    if (seenCount.current !== null && count > seenCount.current) {
      const pane = logEnd.current?.closest<HTMLElement>(".cv-side");
      if (pane) pane.scrollTo({ top: pane.scrollHeight, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    }
    seenCount.current = count;
  }, [loaded, messages.length, waiting]);

  const view = useMemo(() => ficheView({ line, lines, fiche: chat?.fiche ?? null, messages }), [line, lines, chat, messages]);
  const legacy = useMemo(() => sourcesOfThread(line), [line]);

  const dictation = useDictation(
    useCallback((text: string) => {
      if (!text) return;
      setDraft((d) => (d.trim() ? `${d.trimEnd()} ${text}` : text));
      setVoiced(true);
    }, []),
  );

  const send = async (e?: FormEvent) => {
    e?.preventDefault();
    const text = draft.trim();
    if (!text || sending) return;
    if (dictation.listening) dictation.stop();
    const via = voiced ? "voice" : "keyboard";
    const temp: ChatMessage = { id: `local-${Date.now()}`, author: "person", via, kind: null, title: null, body: text, createdAt: new Date().toISOString() };
    setMessages((m) => [...m, temp]);
    setDraft("");
    setVoiced(false);
    setSending(true);
    const sentFrom = line.id;
    const res = await sendMessageAction(sentFrom, text, via);
    setSending(false);
    // Une autre ligne s'est ouverte pendant l'envoi : son fil et son brouillon ne sont pas ceux-ci.
    const here = live.current === sentFrom;
    if (!res.ok) {
      if (here) {
        setMessages((m) => m.filter((x) => x.id !== temp.id));
        setDraft(text);
      }
      toast.error(res.error);
      return;
    }
    if (here) {
      setMessages((m) => m.map((x) => (x.id === temp.id ? { ...x, id: res.id } : x)));
      pollUntil.current = 0;
    }
    onChat(sentFrom, { ...(chat ?? { lineId: sentFrom, answeredAt: null, retryAt: null, fiche: [] }), status: "queued", requestedAt: new Date().toISOString() });
  };

  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    // Entrée envoie, Maj + Entrée va à la ligne ; jamais pendant une composition (accents, IME).
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void send();
    }
  };

  const retry = async () => {
    const res = await retryTurnAction(line.id);
    if (!res.ok) return void toast.error(res.error);
    pollUntil.current = 0;
    onChat(line.id, chat ? { ...chat, status: "queued" } : null);
  };

  const removeMessage = async (m: ChatMessage) => {
    const before = messages;
    setMessages((list) => list.filter((x) => x.id !== m.id));
    const res = await deleteMessageAction(m.id);
    if (!res.ok) {
      setMessages(before);
      toast.error(res.error);
      return;
    }
    toast.success(m.author === "claude" ? "Retiré : ce qui ne venait que de cet ajout passe « à confirmer »." : "Message retiré : ce qui n'en venait que passe « à confirmer ».");
  };

  const mic = () => {
    if (dictation.listening) return dictation.stop();
    if (dictation.where !== "local" && !dictation.consented) return setAskConsent(true);
    dictation.start();
  };

  const status = stateLine(chat);
  const parts = FICHE_PARTS.filter((p) => view.parts[p].length > 0);
  const kindLabel = KIND_LABEL[line.kind];

  return (
    <div className="dcard cvl" aria-busy={!loaded}>
      <header className="cvl-head">
        <p className="cvl-kind">
          {kindLabel}
          {line.section ? <span> · {line.section}</span> : null}
          {line.retiredAt ? <span> · hors du CV actuel</span> : null}
        </p>
        <div className="cvl-head-acts">
          <button type="button" className="iconbtn" onClick={() => setEditingLine(true)} aria-label="Modifier le texte de la ligne" title="Modifier la ligne" disabled={editingLine}>
            <Icon name="pen" size={14} />
          </button>
          <button type="button" className="iconbtn" onClick={onClose} aria-label="Fermer la fiche (Échap)" title="Fermer (Échap)">
            <Icon name="x" size={15} />
          </button>
        </div>
        {editingLine ? (
          <LineEditor text={line.text} onSave={(t) => (onUpdateText(t), setEditingLine(false))} onCancel={() => setEditingLine(false)} />
        ) : (
          <h2 className="cvl-title">{firstLine(line.text)}</h2>
        )}
      </header>

      {/* Les citations se vérifient contre le fil : tant qu'il n'est pas lu, la fiche attend (sinon tout paraîtrait « à confirmer »). */}
      {!loaded && (chat?.fiche.length ?? 0) > 0 ? <div className="sk cvl-sk-fiche" aria-hidden="true" /> : null}
      {loaded && parts.length ? (
        <section className="cvl-fiche" aria-labelledby="cvl-fiche-title">
          <div className="cvl-sec-head">
            <h3 id="cvl-fiche-title">Fiche</h3>
            <p>{view.toConfirm ? `${view.toConfirm} à confirmer` : "Rangée à partir de ce que tu as dit"}</p>
          </div>
          {parts.map((part) => (
            <FicheGroup key={part} part={part} items={view.parts[part]} onEdit={(it, fields) => onSaveSheet(editShown(line.sheet, it, fields))} onRemove={(it) => onSaveSheet(removeShown(line.sheet, it))} />
          ))}
        </section>
      ) : null}

      {/* Le diagramme de l'ancienne fiche (165) : rien ne se perd, il reste à sa place. */}
      {loaded && line.sheet.diagram?.mermaid.trim() ? (
        <section className="cvl-fiche" aria-labelledby="cvl-diagram-title">
          <div className="cvl-sec-head">
            <h3 id="cvl-diagram-title">Diagramme</h3>
            <p>Celui que tu as dessiné dans l&apos;ancienne fiche.</p>
          </div>
          <MermaidView source={line.sheet.diagram.mermaid} title={line.sheet.diagram.title} />
        </section>
      ) : null}

      <section className="cvl-talk" aria-labelledby="cvl-talk-title">
        <div className="cvl-sec-head">
          <h3 id="cvl-talk-title">Discussion</h3>
          <p>{demo ? "Démonstration : rien ne part à Kairo." : "Kairo te pose les questions d'un recruteur et range tes réponses dans la fiche."}</p>
        </div>
        <div role="log" aria-live="polite" aria-relevant="additions" aria-label="Discussion sur cette ligne">
        <ol className="cvl-log">
          {legacy.map((s) => (
            <li key={s.label} className="cvl-msg is-source">
              <p className="cvl-who">{s.label}</p>
              <p className="cvl-body">{s.text}</p>
            </li>
          ))}
          {loaded && messages.length === 0 ? (
            <li className="cvl-msg is-kairo">
              <p className="cvl-who">Kairo</p>
              <p className="cvl-body">{openerFor(line.kind)}</p>
            </li>
          ) : null}
          {messages.map((m) => (
            <Message key={m.id} m={m} onRemove={m.author !== "kairo" && !m.id.startsWith("local-") ? () => void removeMessage(m) : null} />
          ))}
          {!loaded ? <li className="sk cvl-sk" aria-hidden="true" /> : null}
          {waiting ? (
            <li className="cvl-msg is-kairo is-wait">
              <p className="cvl-who">Kairo</p>
              <p className="cvl-body">Range ta fiche et prépare la question suivante…</p>
            </li>
          ) : null}
        </ol>
        </div>
        <div ref={logEnd} />
        {status ? (
          <div className="cvl-state" role="status">
            <Icon name="flag" size={14} />
            <p>{status.text}</p>
            {status.retry && !demo ? (
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => void retry()}>
                Relancer
              </button>
            ) : null}
          </div>
        ) : null}
      </section>

      {line.retiredAt ? (
        <div className="cvl-retired">
          <p className="cv-hint">Cette ligne n&apos;est plus dans ton CV : sa fiche et sa discussion sont gardées tant que tu ne la supprimes pas.</p>
          <button type="button" className="btn btn-ghost btn-sm cv-danger" onClick={onDelete}>
            Supprimer avec sa fiche
          </button>
        </div>
      ) : null}

      <form className="cvl-compose" onSubmit={(e) => void send(e)}>
        {askConsent ? (
          <div className="cvl-consent" role="alertdialog" aria-labelledby="cvl-consent-text">
            <p id="cvl-consent-text">La dictée passe par le service vocal de ton navigateur (Google pour Chrome, Apple pour Safari) : ta voix part chez lui pour être transcrite. Kairo ne reçoit que le texte, que tu relis avant de l&apos;envoyer.</p>
            <div className="cvl-consent-acts">
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => (setAskConsent(false), input.current?.focus())}>
                Écrire plutôt
              </button>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => {
                  dictation.consent();
                  setAskConsent(false);
                  // Dans le clic même : le navigateur n'ouvre le micro que sur un geste de la personne.
                  dictation.start(true);
                }}
              >
                Dicter quand même
              </button>
            </div>
          </div>
        ) : null}
        <label htmlFor={`cvl-input-${line.id}`} className="sr-only">
          Ta réponse à Kairo
        </label>
        <div className="cvl-field">
          <textarea
            id={`cvl-input-${line.id}`}
            ref={input}
            className="cvl-input"
            rows={2}
            maxLength={MAX_MESSAGE}
            placeholder={dictation.listening ? "J'écoute…" : "Réponds à Kairo…"}
            value={draft}
            onChange={(e) => setDraft(e.currentTarget.value)}
            onKeyDown={onKey}
            aria-describedby={`cvl-hint-${line.id}`}
          />
          <div className="cvl-field-acts">
            {dictation.supported ? (
              <button
                type="button"
                className={`iconbtn cvl-mic${dictation.listening ? " is-on" : ""}`}
                onClick={mic}
                aria-pressed={dictation.listening}
                aria-label={dictation.listening ? "Arrêter la dictée" : "Dicter ta réponse"}
                title={dictation.listening ? "Arrêter la dictée" : "Dicter"}
              >
                <Icon name="mic" size={16} />
              </button>
            ) : null}
            <button type="submit" className="btn btn-primary btn-sm cvl-send" disabled={!draft.trim() || sending} aria-label="Envoyer à Kairo">
              <Icon name="send" size={14} />
            </button>
          </div>
        </div>
        <p id={`cvl-hint-${line.id}`} className="cvl-hint" aria-live="polite">
          {dictation.error
            ? dictation.error
            : dictation.listening
              ? `J'écoute${dictation.where === "local" ? ", sur ton appareil" : ""}… ${dictation.interim ? `« ${dictation.interim} »` : "parle, puis clique sur le micro pour arrêter."}`
              : "Entrée pour envoyer · Maj + Entrée pour aller à la ligne"}
        </p>
      </form>
    </div>
  );
}

function Message({ m, onRemove }: { m: ChatMessage; onRemove: (() => void) | null }) {
  const [open, setOpen] = useState(false);
  const long = m.author === "claude" && m.body.length > 420;
  return (
    <li className={`cvl-msg is-${m.author}`} id={`cvl-m-${m.id}`}>
      <p className="cvl-who">
        {authorOf(m)}
        {m.title ? <span className="cvl-title-src"> « {m.title} »</span> : null}
      </p>
      <p className={`cvl-body${long && !open ? " is-clamped" : ""}`}>{m.body}</p>
      <div className="cvl-msg-acts">
        {long ? (
          <button type="button" className="btn btn-text btn-sm" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
            {open ? "Replier" : "Tout lire"}
          </button>
        ) : null}
        {onRemove ? (
          <button type="button" className="btn btn-text btn-sm" onClick={onRemove}>
            Retirer
          </button>
        ) : null}
      </div>
    </li>
  );
}

function LineEditor({ text, onSave, onCancel }: { text: string; onSave: (t: string) => void; onCancel: () => void }) {
  const [value, setValue] = useState(text);
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => ref.current?.focus(), []);
  return (
    <div className="cvl-edit">
      <label className="sr-only" htmlFor="cvl-line-edit">
        Texte de la ligne
      </label>
      <textarea id="cvl-line-edit" ref={ref} className="field-in cvl-edit-in" rows={3} value={value} onChange={(e) => setValue(e.currentTarget.value)} onKeyDown={(e) => e.key === "Escape" && (e.preventDefault(), onCancel())} />
      <div className="cvl-edit-acts">
        <button type="button" className="btn btn-ghost btn-sm" onClick={onCancel}>
          Annuler
        </button>
        <button type="button" className="btn btn-primary btn-sm" onClick={() => onSave(value)} disabled={!value.trim() || value.trim() === text.trim()}>
          Enregistrer
        </button>
      </div>
    </div>
  );
}

type Fields = { text?: string; answer?: string; say?: string; why?: string };

function FicheGroup({ part, items, onEdit, onRemove }: { part: FichePart; items: ShownItem[]; onEdit: (it: ShownItem, f: Fields) => void; onRemove: (it: ShownItem) => void }) {
  const id = `cvl-part-${part}`;
  return (
    <div className="cvl-part" role="group" aria-labelledby={id}>
      <h4 id={id}>{PART_LABEL[part]}</h4>
      <ul className={part === "stack" ? "cvl-chips" : "cvl-items"}>
        {items.map((it) => (
          <FicheItemView key={it.key} it={it} onEdit={(f) => onEdit(it, f)} onRemove={() => onRemove(it)} />
        ))}
      </ul>
    </div>
  );
}

function FicheItemView({ it, onEdit, onRemove }: { it: ShownItem; onEdit: (f: Fields) => void; onRemove: () => void }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(it.text);
  const [answer, setAnswer] = useState(it.answer ?? "");
  const first = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (editing) first.current?.focus();
  }, [editing]);
  const open = () => {
    setText(it.text);
    setAnswer(it.answer ?? "");
    setEditing(true);
  };
  const confirmWhy = it.toConfirm ? (it.missing.length ? `Aucune source ne donne ${it.missing.map((n) => `« ${n} »`).join(", ")}` : "Plus de source vérifiée pour ce fait") : "";

  if (editing) {
    return (
      <li className="cvl-item is-editing">
        <label className="sr-only" htmlFor={`${it.key}-t`}>
          {it.part === "questions" ? "La question" : "Le texte"}
        </label>
        <textarea id={`${it.key}-t`} ref={first} className="field-in cvl-edit-in" rows={2} value={text} onChange={(e) => setText(e.currentTarget.value)} />
        {it.part === "questions" ? (
          <>
            <label className="cvl-label" htmlFor={`${it.key}-a`}>
              Ta réponse
            </label>
            <textarea id={`${it.key}-a`} className="field-in cvl-edit-in" rows={3} value={answer} onChange={(e) => setAnswer(e.currentTarget.value)} />
          </>
        ) : null}
        <div className="cvl-edit-acts">
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing(false)}>
            Annuler
          </button>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={!text.trim()}
            onClick={() => {
              onEdit(it.part === "questions" ? { text: text.trim(), answer: answer.trim() } : { text: text.trim() });
              setEditing(false);
            }}
          >
            Enregistrer
          </button>
        </div>
      </li>
    );
  }

  if (it.part === "stack") {
    return (
      <li className={`cvl-chip${it.toConfirm ? " is-confirm" : ""}`}>
        <span>{it.text}</span>
        {it.toConfirm ? <span className="sr-only">, à confirmer : {confirmWhy}</span> : null}
        <button type="button" className="cvl-chip-x" onClick={onRemove} aria-label={`Retirer ${it.text}`}>
          <Icon name="x" size={11} />
        </button>
      </li>
    );
  }

  return (
    <li className="cvl-item">
      {it.part === "links" && it.url ? (
        <a className="cvl-link" href={it.url} target="_blank" rel="noopener noreferrer">
          {it.text}
          <Icon name="external" size={12} />
        </a>
      ) : it.part === "questions" ? (
        <>
          <p className="cvl-q">{it.text}</p>
          <p className={`cvl-a${it.answer?.trim() ? "" : " is-empty"}`}>{it.answer?.trim() ? it.answer : "Pas encore de réponse : dis-la à Kairo."}</p>
        </>
      ) : it.part === "pitfalls" ? (
        <>
          <p className="cvl-avoid">
            <span className="cvl-k">Éviter : </span>
            {it.text}
          </p>
          {it.say ? (
            <p className="cvl-say">
              <span className="cvl-k">Dire : </span>
              {it.say}
            </p>
          ) : null}
          {it.why ? <p className="cvl-why">{it.why}</p> : null}
        </>
      ) : (
        <p className="cvl-text">{it.text}</p>
      )}
      <div className="cvl-item-foot">
        {it.toConfirm ? (
          <span className="cv-badge cvl-confirm" title={confirmWhy}>
            À confirmer<span className="sr-only"> : {confirmWhy}</span>
          </span>
        ) : null}
        {it.sources.length ? (
          <details className="cvl-src">
            <summary>D&apos;après : {[...new Set(it.sources.map((s) => s.label))].join(", ")}</summary>
            <ul>
              {it.sources.map((s, i) => (
                <li key={i}>
                  <q>{s.quote}</q> — {s.label}
                </li>
              ))}
            </ul>
          </details>
        ) : it.by === "cv" ? (
          <span className="cvl-src-cv">Lu dans ton CV</span>
        ) : null}
        <span className="cvl-item-acts">
          {it.part !== "links" || it.by !== "cv" ? (
            <button type="button" className="btn btn-text btn-sm" onClick={open}>
              Modifier
            </button>
          ) : null}
          <button type="button" className="btn btn-text btn-sm" onClick={onRemove}>
            Retirer
          </button>
        </span>
      </div>
    </li>
  );
}
