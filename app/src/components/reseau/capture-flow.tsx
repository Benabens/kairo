"use client";

/**
 * Capture — « Noter une rencontre ». Une note en vrac (ou une notification
 * LinkedIn collée) → l'IA propose une fiche → Ben relit, corrige, coche →
 * rien n'est écrit avant « Enregistrer ». Même composant dans la fenêtre du
 * shell (⌘K, bouton) et sur la page /capture (téléphone, raccourci PWA).
 *
 * IA occupée (13/10/2026) : la route rend une fiche minimale et met la note en
 * file. La fiche est déjà modifiable ; l'écran suit le job et, quand la lecture
 * arrive, complète ce que la personne n'a pas touché (`mergeDraft`).
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { ReseauResult } from "@/lib/reseau/actions";
import { draftBlocker, mergeDraft, switchWouldDropTyping, type AffiliationChange, type CaptureDraft } from "@/lib/reseau/capture";
import { CAPTURE_COPY, type CaptureJobView, type CaptureReading } from "@/lib/reseau/capture-read";
import { dayMonth, shortDate } from "@/lib/reseau/dates";
import { periodLabel, RELATION_LABELS, relationLabel } from "@/lib/reseau/relations";
import type { FactKind, OrgKind, RelationKind } from "@/lib/reseau/types";
import { FACT_KINDS, ORG_KINDS, RELATION_KINDS } from "@/lib/reseau/types";
import { FACT_LABELS, ORG_KIND_LABELS, todayIso } from "@/lib/reseau/labels";
import { Icon } from "./ui";
import { Switch } from "@/components/ui/switch";
import { DictationButton } from "./dictation";
import { appendDictation, NOTE_MAX } from "@/lib/reseau/dictation";

type Phase = "write" | "reading" | "review" | "saving" | "saved";
type Source = CaptureReading["source"];

const SOURCE_LABEL: Record<Source, string> = {
  llm: "Lu par l'IA",
  notice: "Notification de changement de poste reconnue",
  fallback: "À compléter à la main",
};

/** Suivi d'une note en file : un coup d'œil toutes les 2 s, pendant une minute au plus. */
const POLL_MS = 2_000;
const WAIT_MS = 60_000;

type ReadBody = (Partial<CaptureReading> & { error?: string }) | null;

async function postNote(text: string): Promise<CaptureReading> {
  const res = await fetch("/api/reseau/extract", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text }),
  });
  const body = (await res.json().catch(() => null)) as ReadBody;
  if (!res.ok || !body?.draft) throw new Error(body?.error ?? `Réponse inattendue (${res.status})`);
  return { draft: body.draft, source: body.source ?? "llm", warning: body.warning ?? null, pending: body.pending ?? null };
}

export interface CaptureFlowProps {
  seed?: string;
  onSave: (draft: CaptureDraft) => Promise<ReseauResult>;
  onOpen: (saved: { id: string; slug: string }) => void;
  onClose?: () => void;
}

export function CaptureFlow({ seed = "", onSave, onOpen, onClose }: CaptureFlowProps) {
  const [phase, setPhase] = useState<Phase>("write");
  const [note, setNote] = useState(seed);
  const [draft, setDraft] = useState<CaptureDraft | null>(null);
  const [source, setSource] = useState<Source>("llm");
  const [warning, setWarning] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<{ id: string; slug: string; name: string; mode: CaptureDraft["mode"] } | null>(null);
  const noteRef = useRef<HTMLTextAreaElement>(null);
  const today = todayIso();
  // Note en file : le job suivi, la fiche minimale telle qu'elle a été affichée (ce qui en
  // diffère a été tapé par la personne), et ce que l'écran en dit.
  const [pending, setPending] = useState<string | null>(null);
  const [rereading, setRereading] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [canRetry, setCanRetry] = useState(false);
  // La lecture reconnaît un contact existant, mais basculer la fiche écarterait ce que la
  // personne a tapé : on le lui propose, elle décide.
  const [recognized, setRecognized] = useState<CaptureDraft | null>(null);
  const baseline = useRef<CaptureDraft | null>(null);
  const latest = useRef<CaptureDraft | null>(null);
  latest.current = draft;
  const openJob = useRef<string | null>(null);

  /** L'écran n'attend plus ce job : annulé s'il est en file, note effacée de sa ligne. */
  const closeJob = useCallback(() => {
    const id = openJob.current;
    openJob.current = null;
    setPending(null);
    if (id) void fetch(`/api/reseau/extract/${id}`, { method: "DELETE", keepalive: true }).catch(() => {});
  }, []);
  useEffect(() => closeJob, [closeJob]);

  /** Une lecture arrive après coup : elle complète, sans rien reprendre à la personne. */
  const complete = useCallback((read: CaptureDraft) => {
    const current = latest.current;
    const base = baseline.current;
    const touched = Boolean(current && base && JSON.stringify(current) !== JSON.stringify(base));
    setDraft(current && base ? mergeDraft(current, base, read) : read);
    setRecognized(current && base && switchWouldDropTyping(current, base, read) ? read : null);
    setSource("llm");
    setWarning(null);
    setCanRetry(false);
    setDone(touched ? CAPTURE_COPY.completedKept : CAPTURE_COPY.completed);
  }, []);

  /** Ce que rend la route : lue, mise en file, ou à finir à la main. */
  const settle = useCallback(
    (reading: CaptureReading) => {
      if (reading.source !== "fallback") return complete(reading.draft);
      setWarning(reading.warning);
      openJob.current = reading.pending?.id ?? null;
      setPending(openJob.current);
    },
    [complete],
  );

  useEffect(() => {
    if (!pending) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const started = Date.now();
    const giveUp = (message: string, retry: boolean) => {
      closeJob();
      setWarning(message);
      setCanRetry(retry);
    };
    const tick = async () => {
      let view: CaptureJobView | null = null;
      try {
        const res = await fetch(`/api/reseau/extract/${pending}`, { cache: "no-store" });
        if (res.ok) view = (await res.json()) as CaptureJobView;
      } catch {
        // Réseau coupé un instant : on repasse, dans la limite du délai.
      }
      if (stopped) return;
      if (view?.state === "done") {
        closeJob();
        complete(view.draft);
      } else if (view?.state === "failed") giveUp(view.message, view.retry);
      else if (Date.now() - started >= WAIT_MS) giveUp(CAPTURE_COPY.failed, true);
      else timer = setTimeout(tick, POLL_MS);
    };
    timer = setTimeout(tick, POLL_MS);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [pending, closeJob, complete]);
  // Lecture longue (IA saturée : le modèle de repli prend le relais) — on le dit au bout de 8 s.
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (phase !== "reading") return setSlow(false);
    const t = setTimeout(() => setSlow(true), 8_000);
    return () => clearTimeout(t);
  }, [phase]);

  useEffect(() => {
    setNote(seed);
  }, [seed]);

  useEffect(() => {
    if (phase === "write") {
      const el = noteRef.current;
      el?.focus();
      if (el) el.setSelectionRange(el.value.length, el.value.length);
    }
  }, [phase]);

  /** « Compléter sa fiche » : la personne choisit de basculer sur le contact reconnu. */
  function switchToRecognized() {
    if (draft && baseline.current && recognized) setDraft(mergeDraft(draft, baseline.current, recognized, { switchContact: true }));
    setRecognized(null);
  }

  async function read() {
    const text = note.trim();
    if (!text) return;
    setPhase("reading");
    setError(null);
    setDone(null);
    setCanRetry(false);
    setRecognized(null);
    try {
      const reading = await postNote(text);
      baseline.current = reading.source === "fallback" ? reading.draft : null;
      setDraft(reading.draft);
      setSource(reading.source);
      setWarning(reading.warning);
      openJob.current = reading.pending?.id ?? null;
      setPending(openJob.current);
      setPhase("review");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setPhase("write");
    }
  }

  /** « Relancer la lecture » : même note, la fiche en cours est gardée et seulement complétée. */
  async function reread() {
    if (!draft) return;
    setRereading(true);
    setWarning(null);
    setCanRetry(false);
    try {
      settle(await postNote(draft.note));
    } catch {
      setWarning(CAPTURE_COPY.failed);
      setCanRetry(true);
    } finally {
      setRereading(false);
    }
  }

  async function save() {
    if (!draft) return;
    closeJob();
    setPhase("saving");
    const r = await onSave(draft);
    if (r.ok && r.id && r.slug) {
      setSaved({ id: r.id, slug: r.slug, name: displayName(draft), mode: draft.mode });
      setPhase("saved");
    } else {
      setError(r.ok ? "Enregistrement incomplet." : r.error);
      setPhase("review");
    }
  }

  function restart() {
    closeJob();
    setNote("");
    setDraft(null);
    setSaved(null);
    setError(null);
    setWarning(null);
    setDone(null);
    setCanRetry(false);
    setRecognized(null);
    setPhase("write");
  }

  if (phase === "saved" && saved) {
    return (
      <div className="cap cap-done" role="status">
        <span className="cap-check" aria-hidden="true">
          <Icon name="check" size={18} strokeWidth={2.4} />
        </span>
        <b>{saved.mode === "new" ? `Fiche créée : ${saved.name}` : `Fiche de ${saved.name} mise à jour`}</b>
        <p>Tout ce que tu as coché est enregistré.</p>
        <div className="cap-bar">
          <button type="button" className="btn btn-primary" onClick={() => onOpen(saved)}>
            Voir la fiche
          </button>
          <button type="button" className="btn btn-ghost" onClick={restart}>
            Noter une autre rencontre
          </button>
        </div>
      </div>
    );
  }

  if (phase === "write" || phase === "reading" || !draft) {
    return (
      <form
        className="cap"
        onSubmit={(e) => {
          e.preventDefault();
          void read();
        }}
      >
        <label className="cap-label" htmlFor="cap-note">
          Qui, où, quoi — en vrac.
        </label>
        <textarea
          id="cap-note"
          ref={noteRef}
          className="field-in cap-note"
          rows={6}
          maxLength={6000}
          value={note}
          disabled={phase === "reading"}
          placeholder="Croisé Paul Martin au forum EPFL : trader chez Société Générale, stage chez Pictet en 2025. Passe son GMAT le 15 octobre."
          onChange={(e) => setNote(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              void read();
            }
          }}
        />
        <p className="cap-tip">
          Tu peux aussi coller une notification LinkedIn (« X a commencé un nouveau poste chez Y ») : la mise à jour de sa fiche te sera proposée.
        </p>
        {error ? (
          <p className="cap-error" role="alert">
            {error}
          </p>
        ) : null}
        <div className="cap-bar">
          <button type="submit" className="btn btn-primary" disabled={phase === "reading" || !note.trim()}>
            {phase === "reading" ? "Lecture…" : "Lire la note"}
          </button>
          {/* Note vocale (02/11) : la dictée du navigateur remplit la note, qui part ensuite comme du texte. */}
          <DictationButton disabled={phase === "reading"} onText={(text) => setNote((prev) => appendDictation(prev, text, NOTE_MAX))} />
          <span className="cap-hint">
            ⌘↵ · rien n&apos;est enregistré avant ta validation
          </span>
          {onClose ? (
            <button type="button" className="btn btn-subtle cap-cancel" onClick={onClose}>
              Fermer
            </button>
          ) : null}
        </div>
        {phase === "reading" && slow ? (
          <p className="cap-tip" role="status">
            {CAPTURE_COPY.slow}
          </p>
        ) : null}
        {phase === "reading" ? (
          <div className="cap-skel" aria-hidden="true">
            <span className="sk sk-line" />
            <span className="sk sk-line" />
            <span className="sk sk-line short" />
          </div>
        ) : null}
      </form>
    );
  }

  return (
    <Review
      draft={draft}
      setDraft={setDraft}
      source={source}
      warning={warning}
      waiting={pending !== null || rereading}
      done={done}
      onRetry={canRetry ? () => void reread() : null}
      recognized={recognized ? { name: recognized.personName, onSwitch: switchToRecognized } : null}
      error={error}
      busy={phase === "saving"}
      today={today}
      onSave={() => void save()}
      onBack={() => {
        closeJob();
        setDone(null);
        setRecognized(null);
        setPhase("write");
      }}
    />
  );
}

function displayName(d: CaptureDraft): string {
  if (d.mode === "existing") return d.personName;
  return [d.firstName, d.lastName].map((s) => s.trim()).filter(Boolean).join(" ") || d.descriptor.trim() || "Contact sans nom";
}

/* ------------------------------------------------------------------ */
/* Validation                                                         */
/* ------------------------------------------------------------------ */

function Review({
  draft,
  setDraft,
  source,
  warning,
  waiting,
  done,
  onRetry,
  recognized,
  error,
  busy,
  today,
  onSave,
  onBack,
}: {
  draft: CaptureDraft;
  setDraft: (d: CaptureDraft) => void;
  source: Source;
  warning: string | null;
  /** La note est encore lue par l'IA : la fiche se complétera. */
  waiting: boolean;
  /** La lecture vient d'arriver : ce qu'on en dit. */
  done: string | null;
  /** Relancer la lecture, quand cela peut aboutir. */
  onRetry: (() => void) | null;
  /** Contact existant reconnu par la lecture, non appliqué pour ne rien écarter de la saisie. */
  recognized: { name: string; onSwitch: () => void } | null;
  error: string | null;
  busy: boolean;
  today: string;
  onSave: () => void;
  onBack: () => void;
}) {
  const [tag, setTag] = useState("");
  // Fiche existante : seulement les champs que la note apporte ; le reste sur demande.
  const [allFields, setAllFields] = useState(draft.mode === "new");
  const blocker = draftBlocker(draft);
  const set = <K extends keyof CaptureDraft>(k: K, v: CaptureDraft[K]) => setDraft({ ...draft, [k]: v });
  const setChange = (key: string, patch: Partial<AffiliationChange>) =>
    set(
      "changes",
      draft.changes.map((c) => (c.key === key ? ({ ...c, ...patch } as AffiliationChange) : c)),
    );
  const input = (k: "firstName" | "lastName" | "descriptor" | "title" | "phone" | "email" | "metContext" | "city", label: string, placeholder?: string) =>
    !allFields && !draft[k].trim() ? null : (
    <label className="r-field">
      <span>{label}</span>
      <input className="field-in" value={draft[k]} placeholder={placeholder} onChange={(e) => set(k, e.target.value)} />
    </label>
  );
  const nameMissing = draft.mode === "new" && !draft.firstName.trim();

  return (
    <div className="cap cap-review">
      <div className="cap-head">
        <span className={`cap-mode ${draft.mode}`}>{draft.mode === "new" ? "Nouveau contact" : "Fiche existante"}</span>
        <b className="cap-who">{displayName(draft)}</b>
        <span className="cap-src">{waiting ? "Lecture en cours…" : SOURCE_LABEL[source]}</span>
      </div>
      {/* Toujours monté : un lecteur d'écran n'annonce que ce qui CHANGE dans une zone déjà là. */}
      <p className="cap-status" role="status" data-tone={waiting ? "active" : "ok"}>
        {waiting || done ? (
          <>
            <span className="cloud-dot" aria-hidden="true" />
            <span>{waiting ? CAPTURE_COPY.pending : done}</span>
          </>
        ) : null}
      </p>
      {recognized ? (
        <p className="cap-tip">
          C&apos;est peut-être {recognized.name}, déjà dans ton réseau.{" "}
          <button type="button" className="r-linkbtn" onClick={recognized.onSwitch}>
            Compléter sa fiche
          </button>
        </p>
      ) : null}
      {warning && !waiting ? (
        <p className="cap-warn" role="alert">
          {warning}
          {onRetry ? (
            <button type="button" className="r-linkbtn" onClick={onRetry}>
              Relancer la lecture
            </button>
          ) : null}
        </p>
      ) : null}

      <section className="cap-sect">
        <h3>Ce que j&apos;ai compris</h3>
        <textarea className="field-in" rows={3} aria-label="Résumé" value={draft.summary} onChange={(e) => set("summary", e.target.value)} />
        <details className="cap-raw">
          <summary>Note d&apos;origine</summary>
          <p>{draft.note}</p>
        </details>
      </section>

      <section className="cap-sect">
        <h3>{draft.mode === "new" ? "Fiche" : "À compléter sur la fiche"}</h3>
        <div className="r-grid">
          {draft.mode === "new" ? (
            <>
              {input("firstName", "Prénom", "Seulement s'il a été dit")}
              {input("lastName", "Nom")}
              {nameMissing ? input("descriptor", "Descripteur (sans nom)", "Recruteuse Pictet du forum") : null}
            </>
          ) : null}
          {input("title", "Poste actuel")}
          {input("phone", "Téléphone")}
          {input("email", "E-mail")}
          {input("metContext", "Rencontre", "Forum EPFL, stand UBS")}
          {input("city", "Ville")}
          {draft.birthday ? (
            <div className="r-field">
              <span>Anniversaire</span>
              <span className="cap-static">{dayMonth(draft.birthday.iso, draft.birthday.hasYear)}</span>
            </div>
          ) : null}
        </div>
        {draft.mode === "existing" ? (
          <p className="r-hint">
            Les champs déjà remplis sur la fiche ne sont jamais écrasés (sauf le poste d&apos;un nouveau poste).{" "}
            {!allFields ? (
              <button type="button" className="r-linkbtn" onClick={() => setAllFields(true)}>
                Compléter d&apos;autres champs
              </button>
            ) : null}
          </p>
        ) : null}
      </section>

      {draft.changes.length > 0 ? (
        <section className="cap-sect">
          <h3>Organisations et liens</h3>
          <ul className="cap-list">
            {draft.changes.map((ch) => (
              <ChangeRow key={ch.key} ch={ch} today={today} onChange={(p) => setChange(ch.key, p)} />
            ))}
          </ul>
        </section>
      ) : null}

      {draft.facts.length + draft.events.length > 0 ? (
        <section className="cap-sect">
          <h3>À garder en tête</h3>
          <ul className="cap-list">
            {draft.facts.map((f, i) => (
              <li key={f.key} className={`cap-item${f.include ? "" : " off"}`}>
                <input
                  type="checkbox"
                  aria-label="Garder ce fait"
                  checked={f.include}
                  onChange={(e) => set("facts", draft.facts.map((x, j) => (j === i ? { ...x, include: e.target.checked } : x)))}
                />
                <select
                  className="field-in net-select"
                  aria-label="Type de fait"
                  value={f.kind}
                  onChange={(e) => set("facts", draft.facts.map((x, j) => (j === i ? { ...x, kind: e.target.value as FactKind } : x)))}
                >
                  {FACT_KINDS.filter((k) => k !== "event_mentioned").map((k) => (
                    <option key={k} value={k}>
                      {FACT_LABELS[k]}
                    </option>
                  ))}
                </select>
                <input
                  className="field-in"
                  aria-label="Fait"
                  value={f.content}
                  onChange={(e) => set("facts", draft.facts.map((x, j) => (j === i ? { ...x, content: e.target.value } : x)))}
                />
              </li>
            ))}
            {draft.events.map((ev, i) => (
              <li key={ev.key} className={`cap-item${ev.include ? "" : " off"}`}>
                <input
                  type="checkbox"
                  aria-label="Garder cet événement"
                  checked={ev.include}
                  onChange={(e) => set("events", draft.events.map((x, j) => (j === i ? { ...x, include: e.target.checked } : x)))}
                />
                <span className="r-kind r-kind-event_mentioned">Événement</span>
                <div className="cap-ev">
                  <span>{ev.content}</span>
                  <span className="r-hint">
                    {ev.date ? shortDate(ev.date, today) : "date inconnue"}
                    {ev.reminder && ev.date && ev.date >= today ? ` · rappel : ${ev.reminder}` : ev.reminder ? " · pas de rappel sans date à venir" : ""}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="cap-sect">
        <h3>Tags</h3>
        <div className="taglist">
          {draft.tags.map((t) => (
            <span key={t} className="tag">
              {t}
              <button type="button" aria-label={`Retirer le tag ${t}`} onClick={() => set("tags", draft.tags.filter((x) => x !== t))}>
                <Icon name="close" size={10} strokeWidth={2.4} />
              </button>
            </span>
          ))}
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const v = tag.trim().toLowerCase();
            if (v && !draft.tags.includes(v)) set("tags", [...draft.tags, v]);
            setTag("");
          }}
        >
          <input className="field-in r-tagin" aria-label="Ajouter un tag" placeholder="Ajouter un tag…" value={tag} onChange={(e) => setTag(e.target.value)} />
        </form>
      </section>

      <Switch
        className="cap-inter"
        label="C'était un échange avec la personne"
        hint={draft.isInteraction ? "Le dernier échange passe à aujourd'hui." : "Info lue ailleurs : le dernier échange ne bouge pas."}
        checked={draft.isInteraction}
        onChange={(e) => set("isInteraction", e.target.checked)}
      />

      {error ? (
        <p className="cap-error" role="alert">
          {error}
        </p>
      ) : null}
      <div className="cap-bar cap-bar-sticky">
        <button type="button" className="btn btn-primary" disabled={busy || blocker !== null} onClick={onSave}>
          {busy ? "Enregistrement…" : draft.mode === "new" ? "Créer la fiche" : "Ajouter à la fiche"}
        </button>
        <button type="button" className="btn btn-ghost" disabled={busy} onClick={onBack}>
          Modifier la note
        </button>
        {blocker ? <span className="cap-blocker">{blocker}</span> : null}
      </div>
    </div>
  );
}

function ChangeRow({ ch, today, onChange }: { ch: AffiliationChange; today: string; onChange: (p: Partial<AffiliationChange>) => void }) {
  const toggle = (
    <input type="checkbox" aria-label="Appliquer ce changement" checked={ch.include} onChange={(e) => onChange({ include: e.target.checked })} />
  );
  if (ch.type === "end") {
    return (
      <li className={`cap-item cap-change${ch.include ? "" : " off"}`}>
        {toggle}
        <div className="cap-ch-body">
          <b>
            Terminer le poste chez {ch.orgName}
            <span className="r-rel r-rel-past">{RELATION_LABELS.past}</span>
          </b>
          <span className="r-hint">
            Fin le {shortDate(ch.endDate, today)} — déduit : {ch.because}. À décocher s&apos;il garde les deux.
          </span>
        </div>
      </li>
    );
  }
  if (ch.type === "retype") {
    return (
      <li className={`cap-item cap-change${ch.include ? "" : " off"}`}>
        {toggle}
        <div className="cap-ch-body">
          <b>
            {ch.orgName} : {relationLabel(ch.from)} → {relationLabel(ch.to)}
          </b>
          <span className="r-hint">{ch.endDate ? `Fin le ${shortDate(ch.endDate, today)}` : "Sans date de fin"}</span>
          {ch.evidence ? <blockquote className="r-quote">« {ch.evidence} »</blockquote> : null}
        </div>
      </li>
    );
  }
  const period = periodLabel({ startDate: ch.start, endDate: ch.end });
  return (
    <li className={`cap-item cap-change${ch.include ? "" : " off"}${ch.include && !ch.relation ? " vague" : ""}`}>
      {toggle}
      <div className="cap-ch-body">
        <b>
          {ch.orgId ? ch.name : `${ch.name} · nouvelle organisation`}
          {ch.role ? <span className="r-hint"> · {ch.role}</span> : null}
          {period ? <span className="r-hint"> · {period}</span> : null}
        </b>
        <div className="cap-ch-ctl">
          <label className="sr-only" htmlFor={`rel-${ch.key}`}>
            Lien avec {ch.name}
          </label>
          <select
            id={`rel-${ch.key}`}
            className="field-in net-select"
            value={ch.relation ?? ""}
            onChange={(e) => onChange({ relation: (e.target.value || null) as RelationKind | null })}
          >
            <option value="">À préciser</option>
            {RELATION_KINDS.map((k) => (
              <option key={k} value={k}>
                {relationLabel(k, ch.kind)}
              </option>
            ))}
          </select>
          {!ch.orgId ? (
            <select
              className="field-in net-select"
              aria-label={`Type d'organisation pour ${ch.name}`}
              value={ch.kind}
              onChange={(e) => onChange({ kind: e.target.value as OrgKind })}
            >
              {ORG_KINDS.map((k) => (
                <option key={k} value={k}>
                  {ORG_KIND_LABELS[k]}
                </option>
              ))}
            </select>
          ) : null}
        </div>
        {ch.evidence ? (
          <blockquote className="r-quote">« {ch.evidence} »</blockquote>
        ) : (
          <span className="r-hint">La note ne dit pas ce lien. Choisis-le ici, ou plus tard dans sa fiche.</span>
        )}
      </div>
    </li>
  );
}
