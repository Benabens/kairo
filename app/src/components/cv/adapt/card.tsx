"use client";

/**
 * Une Objection du Jury dans le panneau : la ligne citée (un clic la montre dans le CV), le(s)
 * Juge(s), la Gravité, la raison, la Correction en diff (barré → nouveau texte) et les gestes
 * Garder / Modifier / Écarter (« Je confirme » quand un mot n'a pas de source). Un Conflit réunit
 * les Corrections de Juges qui tirent en sens contraires sur la même ligne : la personne tranche.
 * Textes : docs/cv-jury/COPY.md.
 */
import { useState } from "react";
import { Icon } from "@/components/ui/icons";
import {
  isText,
  needsConfirm,
  readyToKeep,
  sameShare,
  stillUnsourced,
  wordDiff,
  worstOf,
  type BaseLine,
  type Correction,
  type Decision,
  type Judge,
  type Objection,
  type Severity,
} from "@/lib/cv/adapt";
import { firstLine } from "@/lib/cv/sheet";

export const JUDGE_LABEL: Record<Judge, string> = { ats: "Filtre ATS", recruiter: "Recruteur, 10 secondes", manager: "Manager technique", request: "Ta demande" };
export const JUDGE_ROLE: Record<Exclude<Judge, "request">, string> = {
  ats: "Les mots-clés de l'offre, les intitulés, les dates.",
  recruiter: "Ce qu'il voit d'abord, ce qui le fait passer au suivant.",
  manager: "Ce qu'il creusera en entretien.",
};
export const SEVERITY_LABEL: Record<Severity, string> = { blocking: "Bloquant", important: "Important", minor: "Mineur" };
const ACTION_LABEL: Record<Correction["action"], string> = { rewrite: "Reformuler", clarify: "Préciser", move: "Déplacer", remove: "Retirer" };

export const quote = (text: string, max = 90): string => {
  const one = firstLine(text).replace(/\s+/g, " ").trim();
  return one.length > max ? `${one.slice(0, max - 1)}…` : one;
};

export function droppedText(o: Objection): string {
  const terms = o.dropped?.terms.map((t) => `« ${t} »`).join(", ") ?? "";
  switch (o.dropped?.why) {
    case "number":
      return `La correction ajoutait ${terms}, qu'aucune source ne donne.`;
    case "skill":
      return `La correction ajoutait ${terms} à tes compétences, sans preuve dans ton CV.`;
    case "link":
      return "La correction ajoutait un lien qui n'est pas dans ton CV.";
    case "grade":
      return "La correction touchait à une note scolaire : Kairo ne la réécrit jamais.";
    case "move":
      return "Le déplacement proposé ne tient pas dans ton CV : une puce reste dans son entrée, et une entrée ne se range pas au milieu des puces d'une autre.";
    case "contact":
      return "La correction ajoutait une coordonnée : elles ne vont que dans l'en-tête du PDF.";
    default:
      return o.line ? "" : "Elle vise tout le CV : aucune ligne à corriger d'un geste.";
  }
}

function moveText(c: Extract<Correction, { action: "move" }>, line: BaseLine | undefined, base: BaseLine[]): string {
  const anchor = base.find((b) => b.id === (c.before ?? c.after));
  if (!anchor) return "Déplacer cette ligne.";
  if (c.scope === "section") return `Toute la rubrique ${line?.section ?? ""} ${c.before ? "avant" : "après"} ${anchor.section ?? ""}.`;
  return `${c.before ? "Avant" : "Après"} « ${quote(anchor.text, 70)} ».`;
}

/** L'ancien texte et le nouveau : mot à mot quand ils se ressemblent, l'un sous l'autre sinon. */
export function Diff({ before, after }: { before: string; after: string }) {
  const parts = wordDiff(before, after);
  if (after && sameShare(parts) < 1 / 3) {
    return (
      <p className="jd jd-blocks">
        <del>
          <span className="sr-only">Avant : </span>
          {before}
        </del>
        <ins>
          <span className="sr-only">Après : </span>
          {after}
        </ins>
      </p>
    );
  }
  return (
    <p className="jd">
      {parts.map((p, i) =>
        p.kind === "same" ? (
          <span key={i}>{p.text}</span>
        ) : p.kind === "del" ? (
          <del key={i}>
            <span className="sr-only">[retiré : </span>
            {p.text}
            <span className="sr-only">]</span>
          </del>
        ) : (
          <ins key={i}>
            <span className="sr-only">[ajouté : </span>
            {p.text}
            <span className="sr-only">]</span>
          </ins>
        ),
      )}
    </p>
  );
}

/** La Correction proposée (ou la version de la personne), en diff sur la ligne citée. */
function CorrectionView({ o, line, base, decision }: { o: Objection; line: BaseLine | undefined; base: BaseLine[]; decision: Decision | undefined }) {
  const c = o.correction;
  if (!c) return null;
  const edited = decision?.choice === "edit" && decision.text;
  return (
    <div className="jc-corr">
      <span className="jc-kind">{edited ? "Ta version" : ACTION_LABEL[c.action]}</span>
      {edited ? <Diff before={line?.text ?? ""} after={decision.text!} /> : null}
      {!edited && isText(c) ? <Diff before={line?.text ?? ""} after={c.text} /> : null}
      {c.action === "move" ? <p className="jc-prose">{moveText(c, line, base)}</p> : null}
      {c.action === "remove" ? (
        <>
          {line ? <Diff before={line.text} after="" /> : null}
          <p className="jc-note">Retirer cette ligne{line && line.kind !== "bullet" && base.some((b) => b.parentId === line.id) ? " et ses puces" : ""}.</p>
        </>
      ) : null}
      {!edited && isText(c) && needsConfirm(o) ? (
        <p className="jc-marks">
          <span className="cv-badge cv-badge-confirm">À confirmer</span>
          <span className="jc-why">Mots absents de tes sources : {c.unsourced.join(", ")}.</span>
        </p>
      ) : null}
      {!edited && isText(c) && Object.keys(c.from).length ? <p className="jc-note">Repris de ton CV, de tes notes ou de ta demande : {Object.keys(c.from).join(", ")}.</p> : null}
    </div>
  );
}

export type CardState = "open" | "kept" | "edited" | "dismissed";
export function stateOf(o: Objection, d: Decision | undefined): CardState {
  if (!d) return "open";
  if (d.choice === "dismiss") return "dismissed";
  if (d.choice === "edit") return "edited";
  return readyToKeep(o, d) ? "kept" : "open";
}

function Head({ o }: { o: Objection }) {
  const judges = o.judges.filter((j) => j !== "request");
  return (
    <p className="jc-head">
      {o.severity ? <span className={`cv-badge jc-sev is-${o.severity}`}>{SEVERITY_LABEL[o.severity]}</span> : <span className="jc-judges">Tiré de ta demande</span>}
      {judges.length ? <span className="jc-judges">{judges.map((j) => JUDGE_LABEL[j]).join(" · ")}</span> : null}
    </p>
  );
}

function LineQuote({ line, onShow }: { line: BaseLine | undefined; onShow: () => void }) {
  if (!line) return <p className="jc-line is-all">Tout le CV</p>;
  return (
    <button type="button" className="jc-line" onClick={onShow} aria-label={`Montrer dans le CV : « ${quote(line.text, 140)} »`}>
      <span aria-hidden="true">« {quote(line.text, 140)} »</span>
      <Icon name="arrow" size={12} className="jc-line-go" />
    </button>
  );
}

function Reasons({ o }: { o: Objection }) {
  return (
    <ul className="jc-reasons">
      {o.reasons.map((r, i) => (
        <li key={i}>
          {o.reasons.length > 1 ? <span className="jc-who">{JUDGE_LABEL[r.judge]} : </span> : null}
          {r.reason}
        </li>
      ))}
    </ul>
  );
}

/** « Ta version de la ligne » : la garder, ou la confirmer si un mot sans source y reste. */
function EditForm({ o, initial, onKeep, onCancel }: { o: Objection; initial: string; onKeep: (d: Decision) => void; onCancel: () => void }) {
  const [draft, setDraft] = useState(initial);
  const remaining = stillUnsourced(o, draft);
  return (
    <div className="jc-edit">
      <label className="cv-field">
        <span>Ta version de la ligne</span>
        <textarea className="field-in cv-text" rows={3} value={draft} autoFocus onChange={(e) => setDraft(e.currentTarget.value)} />
      </label>
      {remaining.length ? (
        <p className="jc-marks">
          <span className="cv-badge cv-badge-confirm">À confirmer</span>
          <span className="jc-why">Toujours absents de tes sources : {remaining.join(", ")}.</span>
        </p>
      ) : null}
      <div className="jc-acts is-end">
        <button type="button" className="btn btn-ghost btn-sm" onClick={onCancel}>
          Annuler
        </button>
        <button type="button" className="btn btn-primary btn-sm" disabled={!draft.trim()} onClick={() => onKeep({ choice: "edit", text: draft.trim(), ...(remaining.length ? { confirmed: true } : {}) })}>
          {remaining.length ? "Je confirme ma version" : "Garder ma version"}
        </button>
      </div>
      {remaining.length ? <p className="jc-note">Tu affirmes que c&apos;est vrai : ta version devient la tienne.</p> : null}
    </div>
  );
}

const initialText = (o: Objection, line: BaseLine | undefined, d: Decision | undefined): string => d?.text ?? (isText(o.correction) ? o.correction.text : (line?.text ?? ""));

/** Garder / Modifier / Écarter, ou la décision prise et « Annuler ». */
function Acts({ o, line, decision, state, onDecide, editing, setEditing }: { o: Objection; line: BaseLine | undefined; decision: Decision | undefined; state: CardState; onDecide: (d: Decision | null) => void; editing: boolean; setEditing: (on: boolean) => void }) {
  const c = o.correction;
  const toConfirm = needsConfirm(o);
  if (editing) {
    return (
      <EditForm
        o={o}
        initial={initialText(o, line, decision)}
        onCancel={() => setEditing(false)}
        onKeep={(d) => {
          onDecide(d);
          setEditing(false);
        }}
      />
    );
  }
  if (!c || !o.line) return null;
  if (state === "open") {
    return (
      <div className="jc-acts">
        {/* « Je confirme » n'a pas de raccourci : une attestation se donne au bouton, jamais d'une lettre. */}
        <button type="button" className="btn btn-ghost btn-sm" data-act={toConfirm ? "confirm" : "keep"} onClick={() => onDecide(toConfirm ? { choice: "keep", confirmed: true } : { choice: "keep" })}>
          <Icon name="check" size={14} />
          {toConfirm ? "Je confirme" : "Garder"}
        </button>
        <button type="button" className="btn btn-subtle btn-sm" data-act="edit" onClick={() => setEditing(true)}>
          <Icon name="pen" size={14} />
          Modifier
        </button>
        <button type="button" className="btn btn-subtle btn-sm" data-act="dismiss" onClick={() => onDecide({ choice: "dismiss" })}>
          <Icon name="x" size={14} />
          Écarter
        </button>
        {toConfirm ? <span className="jc-note jc-confirm-why">« Je confirme » : tu affirmes que c&apos;est vrai.</span> : null}
      </div>
    );
  }
  return (
    <div className="jc-acts">
      <span className="jc-decided" data-state={state}>
        {state === "dismissed" ? null : <Icon name="check" size={14} />}
        {state === "kept" ? (decision?.confirmed ? "Confirmée et gardée" : "Gardée") : state === "edited" ? "Ta version est gardée" : decision?.replacedBy ? "Remplacée par une autre correction de cette ligne" : "Écartée"}
      </span>
      {state === "edited" ? (
        <button type="button" className="btn btn-subtle btn-sm" data-act="edit" onClick={() => setEditing(true)}>
          Modifier
        </button>
      ) : null}
      <button type="button" className="btn btn-subtle btn-sm" onClick={() => onDecide(null)}>
        Annuler
      </button>
    </div>
  );
}

interface CardProps {
  o: Objection;
  decision: Decision | undefined;
  base: BaseLine[];
  hot: boolean;
  /** Sous le titre « Ta demande » : l'en-tête de la carte le redirait. */
  hideHead?: boolean;
  /** Les autres objections de cette ligne (hors conflit) : la carte mène à la ligne. */
  others?: number;
  onOthers?: () => void;
  onDecide: (d: Decision | null) => void;
  onHover: (line: string | null) => void;
  onShow: (line: string) => void;
}

/** Une Objection. Décidée, elle se replie sur sa décision (la ligne du CV a déjà changé). */
export function ObjectionCard({ o, decision, base, hot, hideHead, others = 0, onOthers, onDecide, onHover, onShow }: CardProps) {
  const line = base.find((b) => b.id === o.line);
  const state = stateOf(o, decision);
  const [editing, setEditing] = useState(false);
  const folded = state !== "open" && !editing;
  return (
    <li
      className="jc"
      data-card={o.id}
      data-state={state}
      data-hot={hot || undefined}
      tabIndex={-1}
      aria-label={`${o.severity ? SEVERITY_LABEL[o.severity] : "Ta demande"}${line ? ` : « ${quote(line.text, 60)} »` : ""}`}
      onMouseEnter={() => onHover(o.line)}
      onMouseLeave={() => onHover(null)}
      onFocus={() => onHover(o.line)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) onHover(null);
      }}
    >
      {hideHead ? null : <Head o={o} />}
      <LineQuote line={line} onShow={() => o.line && onShow(o.line)} />
      {folded ? null : (
        <>
          <Reasons o={o} />
          {o.correction ? (
            <CorrectionView o={o} line={line} base={base} decision={decision} />
          ) : (
            <p className="jc-dropped">
              {droppedText(o)}
              {o.line ? " Si c'est vrai, écris-le dans la fiche de la ligne (Mon CV), ou corrige la ligne toi-même." : ""}
            </p>
          )}
        </>
      )}
      {folded && state === "edited" ? <CorrectionView o={o} line={line} base={base} decision={decision} /> : null}
      <Acts o={o} line={line} decision={decision} state={state} onDecide={onDecide} editing={editing} setEditing={setEditing} />
      {others > 0 && onOthers ? (
        <button type="button" className="jc-others" onClick={onOthers}>
          Aussi sur cette ligne : {others} autre{others > 1 ? "s" : ""} objection{others > 1 ? "s" : ""}
        </button>
      ) : null}
    </li>
  );
}

/**
 * Un Conflit : deux Juges (ou plus) tirent en sens contraires sur la même ligne. Chaque option se
 * garde d'un geste, qui écarte celles qui ne peuvent pas entrer avec elle ; « Écarter les deux »
 * laisse la ligne telle quelle.
 */
export function ConflictCard({
  members,
  decisions,
  base,
  hot,
  onSettle,
  onDecide,
  onDismissAll,
  onHover,
  onShow,
}: {
  members: Objection[];
  decisions: Record<string, Decision>;
  base: BaseLine[];
  hot: boolean;
  onSettle: (id: string, d: Decision) => void;
  onDecide: (id: string, d: Decision | null) => void;
  /** Écarter d'un geste les options pas encore décidées (une seule écriture). */
  onDismissAll: (ids: string[]) => void;
  onHover: (line: string | null) => void;
  onShow: (line: string) => void;
}) {
  const lineId = members[0].line!;
  const line = base.find((b) => b.id === lineId);
  const states = members.map((m) => stateOf(m, decisions[m.id]));
  const settled = states.every((s) => s !== "open");
  const worst = worstOf(members);
  const [editing, setEditing] = useState<string | null>(null);
  return (
    <li
      className="jc jc-conflict"
      data-card={members.map((m) => m.id).join(" ")}
      data-state={settled ? "kept" : "open"}
      data-hot={hot || undefined}
      tabIndex={-1}
      aria-label={`Conflit entre juges${line ? ` : « ${quote(line.text, 60)} »` : ""}`}
      onMouseEnter={() => onHover(lineId)}
      onMouseLeave={() => onHover(null)}
      onFocus={() => onHover(lineId)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) onHover(null);
      }}
    >
      <p className="jc-head">
        {worst ? <span className={`cv-badge jc-sev is-${worst}`}>{SEVERITY_LABEL[worst]}</span> : null}
        <span className="cv-badge jc-clash">Conflit</span>
        <span className="jc-judges">Les juges proposent des corrections qui s&apos;excluent : à toi de trancher.</span>
      </p>
      <LineQuote line={line} onShow={() => onShow(lineId)} />
      <ol className="jc-options">
        {members.map((m, i) => {
          const d = decisions[m.id];
          const st = states[i];
          const toConfirm = needsConfirm(m);
          return (
            <li key={m.id} className="jc-option" data-state={st}>
              {i > 0 ? <p className="jc-or">ou</p> : null}
              <p className="jc-option-who">{m.judges.map((j) => JUDGE_LABEL[j]).join(" · ")}</p>
              <Reasons o={m} />
              <CorrectionView o={m} line={line} base={base} decision={d} />
              {editing === m.id ? (
                <EditForm o={m} initial={initialText(m, line, d)} onCancel={() => setEditing(null)} onKeep={(nd) => (onSettle(m.id, nd), setEditing(null))} />
              ) : (
                <div className="jc-acts">
                  {st === "open" ? (
                    <>
                      {/* Pas de raccourci clavier ici : trancher, c'est choisir une option, pas « la première ». */}
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => onSettle(m.id, toConfirm ? { choice: "keep", confirmed: true } : { choice: "keep" })}>
                        <Icon name="check" size={14} />
                        {toConfirm ? "Je confirme celle-ci" : "Garder celle-ci"}
                      </button>
                      {m.correction && isText(m.correction) ? (
                        <button type="button" className="btn btn-subtle btn-sm" onClick={() => setEditing(m.id)}>
                          <Icon name="pen" size={14} />
                          Modifier
                        </button>
                      ) : null}
                    </>
                  ) : (
                    <>
                      <span className="jc-decided" data-state={st}>
                        {st === "dismissed" ? null : <Icon name="check" size={14} />}
                        {st === "kept" ? "Gardée" : st === "edited" ? "Ta version est gardée" : d?.replacedBy ? "Écartée : tu as gardé l'autre" : "Écartée"}
                      </span>
                      <button type="button" className="btn btn-subtle btn-sm" onClick={() => onDecide(m.id, null)}>
                        Annuler
                      </button>
                    </>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ol>
      {settled ? null : (
        <div className="jc-acts">
          <button
            type="button"
            className="btn btn-subtle btn-sm"
            data-act="dismiss"
            onClick={() => onDismissAll(members.filter((m) => !decisions[m.id]).map((m) => m.id))}
          >
            <Icon name="x" size={14} />
            Écarter {members.length > 2 ? "toutes" : "les deux"}
          </button>
        </div>
      )}
    </li>
  );
}
