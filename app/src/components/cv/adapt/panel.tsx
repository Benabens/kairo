"use client";

/**
 * Les morceaux du panneau du jury : le verdict de chaque Juge (qui sert aussi de filtre), la
 * Demande en plus, l'inspecteur d'une ligne choisie dans le CV (correction à la main), celui de
 * l'en-tête du PDF, et la barre de fin de parcours (progression, PDF). Textes : docs/cv-jury/COPY.md.
 */
import { useEffect, useState, type ReactNode } from "react";
import { Icon } from "@/components/ui/icons";
import { contactsOf, MAX_REQUESTS, type AdaptedLine, type BaseLine, type BattleShown, type Header, type JuryStatus, type Judge, type ManualCorrection, type Scope, type Verdict } from "@/lib/cv/adapt";
import { JUDGE_LABEL, JUDGE_ROLE, quote, SEVERITY_LABEL } from "./card";

const newId = (): string => `m${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;
/** Le nom d'un Juge dans le bandeau des verdicts (son rôle complet est dans l'infobulle). */
const SHORT: Record<Judge, string> = { ats: "Filtre ATS", recruiter: "Recruteur", manager: "Manager technique", request: "Ta demande" };

function verdictWord(v: Verdict, status: JuryStatus | null): { text: string; tone: "danger" | "warn" | "ok" | "idle" } {
  if (v.judge === "request") return { text: plural(v.total, "correction", "corrections"), tone: "idle" };
  if (status === "queued") return { text: "Lit ton CV…", tone: "idle" };
  if (status !== "done") return { text: "Pas de lecture cette fois", tone: "idle" };
  if (v.worst === "blocking") return { text: "Te rejetterait en l'état", tone: "danger" };
  if (v.worst === "important") return { text: "Hésiterait", tone: "warn" };
  if (v.worst === "minor") return { text: "Passerait, à des détails près", tone: "ok" };
  return { text: "Rien à redire", tone: "ok" };
}

function verdictCount(v: Verdict, status: JuryStatus | null): string {
  if (v.judge !== "request" && status !== "done") return "";
  if (v.open > 0) return `${v.open} à décider`;
  if (v.decided > 0) return "Tout est décidé";
  if (v.total > 0) return "Rien à décider";
  return "Aucune objection";
}

/** Le ton d'un verdict : celui de la Gravité la plus haute du Juge (la couleur dit la gravité, le texte dit le reste). */
function verdictTone(v: Verdict, status: JuryStatus | null): "danger" | "warn" | "ok" | "idle" {
  if (v.judge === "request" || status !== "done") return "idle";
  return v.worst === "blocking" ? "danger" : v.worst === "important" ? "warn" : "ok";
}

/**
 * Le verdict de chaque Juge en une phrase — la sienne quand il l'a dite (« Passe, mais de justesse sur
 * les mots-clés »), sinon celle de sa Gravité ; jamais un score. Un clic filtre le panneau sur ce Juge.
 */
export function VerdictBand({ verdicts, status, judge, onJudge }: { verdicts: Verdict[]; status: JuryStatus | null; judge: Judge | null; onJudge: (j: Judge | null) => void }) {
  return (
    <div className="jv" role="group" aria-label="Le verdict de chaque juge. Choisir un juge filtre ses objections.">
      {verdicts.map((v) => {
        const fallback = verdictWord(v, status);
        const word = v.said && status === "done" ? { text: v.said, tone: verdictTone(v, status) } : fallback;
        const count = verdictCount(v, status);
        const on = judge === v.judge;
        return (
          <button
            key={v.judge}
            type="button"
            className="jv-cell"
            aria-pressed={on}
            disabled={status !== "done" && v.judge !== "request"}
            onClick={() => onJudge(on ? null : v.judge)}
            title={v.judge !== "request" ? `${JUDGE_LABEL[v.judge]} : ${JUDGE_ROLE[v.judge].toLowerCase()}` : undefined}
          >
            <span className="jv-who">{SHORT[v.judge]}</span>
            {v.said && status === "done" ? (
              // Sa phrase, en texte courant ; la pastille dit la gravité (et le mot, pour un lecteur d'écran).
              <span className="jv-word is-said">
                <span className="jv-dot" data-tone={word.tone} aria-hidden="true" />
                {word.text}
                <span className="sr-only"> ({fallback.text})</span>
              </span>
            ) : (
              <span className="jv-word" data-tone={word.tone}>
                {word.text}
              </span>
            )}
            {count ? <span className="jv-count">{count}</span> : null}
          </button>
        );
      })}
    </div>
  );
}

/** « Ce que je veux en plus » : un texte libre que l'IA traduit en Corrections (sous « Ta demande »). */
export function AskBox({
  value,
  onChange,
  onSend,
  canAsk,
  sending,
  demo,
  juryStatus,
  requestStatus,
  requestCount,
}: {
  value: string;
  onChange: (v: string) => void;
  onSend: () => void;
  canAsk: boolean;
  sending: boolean;
  demo: boolean;
  juryStatus: JuryStatus | null;
  requestStatus: JuryStatus | null;
  requestCount: number;
}) {
  const left = MAX_REQUESTS - requestCount;
  const hint = demo
    ? "Démonstration : la demande ne part pas à l'IA."
    : juryStatus !== "done"
      ? "La demande suit un jury lu. En attendant, corrige à la main : choisis une ligne dans le CV."
      : requestStatus === "queued"
        ? "L'IA lit ta demande…"
        : left <= 0
          ? "Deux demandes par passe : relance le jury pour en faire une autre."
          : `Avec tes mots (« mets Jan 2028 ») ; ce que tu écris vaut source. Encore ${plural(left, "demande", "demandes")} sur cette passe.`;
  return (
    <form
      className="ja"
      onSubmit={(e) => {
        e.preventDefault();
        if (canAsk && value.trim()) onSend();
      }}
    >
      <label className="ja-label" htmlFor="ja-text">
        Ce que je veux en plus
      </label>
      <div className="ja-row">
        <textarea
          id="ja-text"
          className="field-in cv-text ja-text"
          rows={1}
          maxLength={2000}
          value={value}
          placeholder="« remonte ce projet »"
          aria-describedby="ja-hint"
          disabled={!canAsk}
          onChange={(e) => onChange(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              if (canAsk && value.trim()) onSend();
            }
          }}
        />
        <button type="submit" className="btn btn-ghost btn-sm" disabled={!canAsk || sending || !value.trim()}>
          {sending ? "Envoi…" : "Traduire en corrections"}
        </button>
      </div>
      <p id="ja-hint" className="ja-hint" role={requestStatus === "queued" ? "status" : undefined}>
        {hint}
        {requestStatus && requestStatus !== "queued" && requestStatus !== "done" ? " La dernière n'a pas pu être lue : corrige à la main." : ""}
      </p>
    </form>
  );
}

/** Les frères d'une Ligne dans la Version adaptée (puces d'une entrée, entrées d'une rubrique). */
function siblings(version: AdaptedLine[], line: AdaptedLine): AdaptedLine[] {
  return line.kind === "bullet" ? version.filter((l) => l.kind === "bullet" && l.parentId === line.parentId) : version.filter((l) => l.kind !== "bullet" && l.section === line.section);
}

/**
 * Une ligne choisie dans le CV : la corriger à la main (modifier, monter, descendre, retirer,
 * remettre) — possible hors quota et sans jury —, puis ce que le jury en dit (`children`).
 */
export function LineInspector({
  lineId,
  base,
  version,
  manual,
  onManual,
  onRestore,
  onClose,
  children,
}: {
  lineId: string;
  base: BaseLine[];
  version: AdaptedLine[];
  manual: ManualCorrection[];
  onManual: (m: ManualCorrection) => void;
  onRestore: (lineId: string) => void;
  onClose: () => void;
  children: ReactNode;
}) {
  const shown = version.find((l) => l.id === lineId);
  const original = base.find((l) => l.id === lineId);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  useEffect(() => setEditing(false), [lineId]);
  if (!original) return null;
  const sibs = shown ? siblings(version, shown) : [];
  const at = shown ? sibs.findIndex((s) => s.id === shown.id) : -1;
  const mine = manual.some((m) => m.line === lineId);
  return (
    <section className="jl" aria-labelledby="jl-title">
      <div className="jl-top">
        <button type="button" className="btn btn-subtle btn-sm jl-back" onClick={onClose}>
          <Icon name="arrow" size={14} className="cv-back-ico" />
          Toutes les objections
        </button>
      </div>
      <h3 id="jl-title" className="jl-title">
        La ligne choisie
      </h3>
      <p className="jl-quote">{shown ? shown.text : original.text}</p>
      {!shown ? <p className="jc-note">Retirée de la version adaptée.</p> : shown.text !== original.text ? <p className="jc-note">Dans ton CV de base : « {quote(original.text, 140)} »</p> : null}
      {editing ? (
        <div className="jc-edit">
          <label className="cv-field">
            <span>Ta version de la ligne</span>
            <textarea className="field-in cv-text" rows={3} value={draft} autoFocus onChange={(e) => setDraft(e.currentTarget.value)} />
          </label>
          <div className="jc-acts is-end">
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing(false)}>
              Annuler
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={!draft.trim()}
              onClick={() => {
                onManual({ id: newId(), line: lineId, correction: { action: "rewrite", text: draft.trim(), unsourced: [], from: {} } });
                setEditing(false);
              }}
            >
              Enregistrer
            </button>
          </div>
        </div>
      ) : (
        <div className="jl-tools" role="group" aria-label="Corriger la ligne à la main">
          {shown ? (
            <>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => (setDraft(shown.text), setEditing(true))}>
                <Icon name="pen" size={14} />
                Modifier la ligne
              </button>
              <button type="button" className="btn btn-subtle btn-sm" disabled={at <= 0} onClick={() => onManual({ id: newId(), line: lineId, correction: { action: "move", before: sibs[at - 1].id, after: null, scope: "line" } })}>
                <Icon name="arrow" size={14} className="cv-up" />
                Monter
              </button>
              <button type="button" className="btn btn-subtle btn-sm" disabled={at < 0 || at >= sibs.length - 1} onClick={() => onManual({ id: newId(), line: lineId, correction: { action: "move", before: null, after: sibs[at + 1].id, scope: "line" } })}>
                <Icon name="arrow" size={14} className="jl-down" />
                Descendre
              </button>
              <button type="button" className="btn btn-subtle btn-sm cv-danger" onClick={() => onManual({ id: newId(), line: lineId, correction: { action: "remove" } })}>
                <Icon name="trash" size={14} />
                Retirer
              </button>
            </>
          ) : null}
          {mine || !shown ? (
            <button type="button" className="btn btn-subtle btn-sm" onClick={() => onRestore(lineId)}>
              {shown ? "Annuler mes corrections de cette ligne" : "Remettre la ligne"}
            </button>
          ) : null}
        </div>
      )}
      <h3 className="jl-title">Ce que le jury en dit</h3>
      {children}
    </section>
  );
}

/** L'en-tête du PDF : nom et coordonnées, jamais lus par l'IA. */
export function HeaderInspector({ header, onSave, onFromCv, onClose }: { header: Header; onSave: (h: Header) => void; onFromCv: (() => void) | null; onClose: () => void }) {
  const [name, setName] = useState(header.name);
  const [contacts, setContacts] = useState(header.contacts.join(" · "));
  useEffect(() => {
    setName(header.name);
    setContacts(header.contacts.join(" · "));
  }, [header]);
  const save = () => {
    const next = { name: name.trim(), contacts: contactsOf(contacts) };
    if (next.name !== header.name || next.contacts.join("·") !== header.contacts.join("·")) onSave(next);
  };
  return (
    <section className="jl" aria-labelledby="jh-title">
      <div className="jl-top">
        <button type="button" className="btn btn-subtle btn-sm jl-back" onClick={onClose}>
          <Icon name="arrow" size={14} className="cv-back-ico" />
          Toutes les objections
        </button>
      </div>
      <h3 id="jh-title" className="jl-title">
        En-tête du PDF
      </h3>
      <p className="jc-note">Ton nom et tes coordonnées ne partent jamais à l&apos;IA : ils ne servent qu&apos;au PDF.</p>
      <label className="cv-field">
        <span>Nom</span>
        <input className="field-in" value={name} maxLength={120} onChange={(e) => setName(e.currentTarget.value)} onBlur={save} autoComplete="name" />
      </label>
      <label className="cv-field">
        <span>Coordonnées, séparées par « · »</span>
        <input className="field-in" value={contacts} onChange={(e) => setContacts(e.currentTarget.value)} onBlur={save} />
      </label>
      {onFromCv ? (
        <div className="jl-tools">
          <button type="button" className="btn btn-ghost btn-sm" onClick={onFromCv}>
            Reprendre l&apos;en-tête de mon CV
          </button>
        </div>
      ) : null}
    </section>
  );
}

/** Fin de parcours : où en sont les décisions, puis le PDF (rattaché à l'offre, joint par le copilote). */
export function PdfBar({
  decided,
  total,
  hasPdf,
  stale,
  overflow,
  busy,
  canCompose,
  onCompose,
  onDownload,
  className,
}: {
  decided: number;
  total: number;
  hasPdf: boolean;
  stale: boolean;
  overflow: string | null;
  busy: boolean;
  canCompose: boolean;
  onCompose: () => void;
  onDownload: () => void;
  className?: string;
}) {
  const left = total - decided;
  const note = overflow
    ? null
    : stale
      ? "Le PDF ne suit plus tes dernières décisions."
      : hasPdf
        ? "Le copilote joindra ce PDF à ta candidature à cette offre, à la place de ton CV."
        : left > 0
          ? `Ce qui n'est pas décidé reste tel quel dans le PDF.`
          : total > 0
            ? "Tout est décidé : le PDF montrera exactement l'aperçu."
            : "Le PDF montrera exactement l'aperçu.";
  return (
    <div className={`jf${className ? ` ${className}` : ""}`}>
      <div className="jf-row">
        {total > 0 ? (
          <div className="jf-progress">
            <span className="jf-count">
              <b>{decided}</b> décidée{decided > 1 ? "s" : ""} sur {total}
            </span>
            <progress className="jf-bar" max={total} value={decided} aria-label={`${decided} corrections décidées sur ${total}`} />
          </div>
        ) : null}
        <div className="jf-acts">
          {hasPdf ? (
            <button type="button" className="btn btn-ghost btn-sm" onClick={onDownload}>
              Télécharger
            </button>
          ) : null}
          <button type="button" className="btn btn-primary btn-sm" onClick={onCompose} disabled={busy || !canCompose}>
            <Icon name="printer" size={14} />
            {busy ? "Génération…" : hasPdf ? "Régénérer le PDF" : "Générer le PDF"}
          </button>
        </div>
      </div>
      <p className={`jf-note${stale || overflow ? " is-warn" : ""}${left > 0 && !hasPdf && !stale && !overflow ? " is-quiet" : ""}`} role={overflow ? "alert" : undefined}>
        {overflow ?? note}
      </p>
    </div>
  );
}

const SCOPE_LABEL: Record<Scope, Record<"everywhere" | "here", string>> = {
  offer: { everywhere: "Toutes tes candidatures", here: "Cette offre" },
  base: { everywhere: "Toutes tes candidatures", here: "Tes cibles" },
};

/**
 * L'ordre de bataille du chef du jury : les corrections à faire d'abord, de la plus rentable à la moins
 * rentable, et si chacune vaut partout ou seulement ici. Une étape mène à sa carte et à sa ligne.
 */
export function BattleOrder({ steps, scope, base, onGo }: { steps: BattleShown[]; scope: Scope; base: BaseLine[]; onGo: (objectionId: string, line: string | null) => void }) {
  if (steps.length === 0) return null;
  const left = steps.filter((s) => !s.decided).length;
  return (
    <section className="jb" aria-labelledby="jb-title">
      <div className="jb-head">
        <h3 id="jb-title">Ordre de bataille</h3>
        <p>{left === 0 ? "Tout est décidé." : "Les corrections les plus rentables d'abord."}</p>
      </div>
      <ol className="jb-list">
        {steps.map((step, i) => {
          const o = step.objection;
          const line = o.line ? base.find((b) => b.id === o.line) : undefined;
          return (
            <li key={o.id} className={step.decided ? "is-done" : undefined}>
              <button type="button" className="jb-step" onClick={() => onGo(o.id, o.line)}>
                <span className="jb-n" aria-hidden="true">
                  {step.decided ? <Icon name="check" size={12} strokeWidth={2.4} /> : i + 1}
                </span>
                <span className="jb-body">
                  <span className="jb-line">
                    {o.severity ? <span className="jb-sev" data-sev={o.severity}>{SEVERITY_LABEL[o.severity]}</span> : null}
                    {line ? `« ${quote(line.text, 70)} »` : "Tout le CV"}
                  </span>
                  {step.why ? <span className="jb-why">{step.why}</span> : null}
                  <span className="jb-meta">
                    {step.scope ? <span className="jb-scope">{SCOPE_LABEL[scope][step.scope]}</span> : null}
                    {step.decided ? <span className="sr-only">, décidée</span> : null}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

const dayFr = (iso: string): string => new Date(iso).toLocaleDateString("fr-FR", { day: "numeric", month: "long" });

/**
 * La fin de parcours du Crible : ce qui est décidé, puis « Appliquer à mon CV de base » (confirmation
 * explicite, posée par la page) ; une fois appliqué, la trace et « Annuler l'application ».
 */
export function ApplyBar({
  decided,
  total,
  changes,
  appliedAt,
  revision,
  busy,
  onApply,
  onRevert,
  className,
}: {
  decided: number;
  total: number;
  changes: number;
  appliedAt: string | null;
  revision: { id: string; createdAt: string; revertedAt: string | null } | null;
  busy: boolean;
  onApply: () => void;
  onRevert: () => void;
  className?: string;
}) {
  // « Annuler » suit la Révision : un jury relancé après une application la laisse annulable.
  const open = Boolean(revision && !revision.revertedAt);
  const applied = Boolean(appliedAt) && open;
  const note = applied
    ? `Appliqué à ton CV le ${dayFr(revision!.createdAt)}. Tu peux revenir à l'avant : ce que tu as changé depuis reste.`
    : changes === 0
      ? "Garde au moins une correction pour changer ton CV."
      : `${changes} ligne${changes > 1 ? "s" : ""} de ton CV changeront. Rien ne change avant que tu confirmes.`;
  return (
    <div className={`jf${className ? ` ${className}` : ""}`}>
      <div className="jf-row">
        {total > 0 ? (
          <div className="jf-progress">
            <span className="jf-count">
              <b>{decided}</b> décidée{decided > 1 ? "s" : ""} sur {total}
            </span>
            <progress className="jf-bar" max={total} value={decided} aria-label={`${decided} corrections décidées sur ${total}`} />
          </div>
        ) : null}
        <div className="jf-acts">
          {open ? (
            <button type="button" className="btn btn-ghost btn-sm" onClick={onRevert} disabled={busy}>
              <Icon name="undo" size={14} />
              {busy ? "Annulation…" : applied ? "Annuler l'application" : `Annuler l'application du ${dayFr(revision!.createdAt)}`}
            </button>
          ) : null}
          {applied ? null : (
            <button type="button" className="btn btn-primary btn-sm" onClick={onApply} disabled={busy || changes === 0}>
              <Icon name="check" size={14} />
              {busy ? "Application…" : "Appliquer à mon CV de base"}
            </button>
          )}
        </div>
      </div>
      <p className={`jf-note${changes === 0 && !applied ? " is-quiet" : ""}`}>{note}</p>
    </div>
  );
}
