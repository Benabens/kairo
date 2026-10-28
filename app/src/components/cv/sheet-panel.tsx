"use client";

/**
 * La Fiche d'une Ligne : ce que tu sais, l'histoire, les chiffres, les liens, le diagramme, les
 * questions probables, les pièges et ce qu'il ne faut pas affirmer. Ton texte passe toujours
 * devant la proposition du modèle ; une proposition se garde, se modifie ou s'écarte, et dit
 * sa source — ou « à confirmer » quand elle n'en a pas.
 *
 * Trois onglets (choix de Ben du 28/10, labo cv-ux) : Raconter (ce que tu sais, histoire, chiffres,
 * liens, diagramme) · Questions · Pièges (pièges et « à ne pas affirmer »). L'onglet ouvert reste
 * le même d'une ligne à l'autre ; un point dit qu'un onglet contient des propositions à relire.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Icon } from "@/components/ui/icons";
import type { CvRow } from "@/lib/cv/db";
import { PRO_ONLY } from "@/lib/paywall";
import {
  dismiss,
  editItem,
  keep,
  LINK_KINDS,
  PROFILE_REF,
  QUESTION_KINDS,
  removeItem,
  setDiagram,
  setNotes,
  setStory,
  sheetView,
  STORY_LABEL,
  STORY_PARTS,
  firstLine,
  newItemId,
  LIMITS,
  type DontClaim,
  type Figure,
  type Link,
  type LinkKind,
  type Pitfall,
  type Question,
  type QuestionKind,
  type SectionName,
  type SectionValues,
  type Sheet,
  type Shown,
  type StoryPart,
} from "@/lib/cv/sheet";
import { tabKeys } from "@/components/ui/tab-keys";
import { MermaidView } from "./mermaid";
import { KIND_LABEL } from "./split-editor";
import { isPending } from "./use-cv";

const STORY_HINT: Record<StoryPart, string> = {
  situation: "Le contexte, en une ou deux phrases.",
  goal: "Ce qu'il fallait obtenir.",
  action: "Ce que tu as fait, toi.",
  result: "Ce que ça a donné, mesuré si possible.",
};
export const QUESTION_LABEL: Record<QuestionKind, string> = { technical: "Technique", behavioral: "Comportementale" };
const LINK_LABEL: Record<LinkKind, string> = { code: "Dépôt de code", demo: "Démo", article: "Article", company: "Entreprise", other: "Autre" };
const FRDATE = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long" });
type SheetTab = "raconter" | "questions" | "pieges";
const TABS: [SheetTab, string][] = [
  ["raconter", "Raconter"],
  ["questions", "Questions"],
  ["pieges", "Pièges"],
];
/** À relire : ce qui ne vient pas de toi (proposition du modèle, lien lu dans le CV). */
const toReview = (list: (Shown<unknown> | null | undefined)[]): boolean => list.some((x) => x && x.by !== "you");

const newId = newItemId;

/** Un texte qui s'enregistre quand on quitte le champ (et seulement s'il a changé). */
function SavedText({ value, onSave, label, placeholder, rows = 2, className = "" }: { value: string; onSave: (v: string) => void; label: string; placeholder?: string; rows?: number; className?: string }) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  return (
    <textarea
      className={`field-in cv-text ${className}`}
      value={draft}
      rows={Math.max(rows, Math.min(10, draft.split("\n").length + Math.floor(draft.length / 80)))}
      aria-label={label}
      placeholder={placeholder}
      onChange={(e) => setDraft(e.currentTarget.value)}
      onBlur={() => {
        if (draft !== value) onSave(draft);
      }}
    />
  );
}

/** Qui a écrit quoi, et d'où vient un fait proposé. */
function Marks({ shown, lines, self }: { shown: Shown<unknown>; lines: CvRow[]; self: string }) {
  if (shown.by === "you") return null;
  if (shown.by === "cv") return <p className="cv-src">Lu dans ton CV</p>;
  const g = shown.grounding;
  const label = (ref: string) => {
    if (ref === PROFILE_REF) return "ton profil candidat";
    if (ref.startsWith("notes:")) return ref === `notes:${self}` ? "tes notes" : "tes notes d'une autre ligne";
    if (ref === self) return "cette ligne";
    const line = lines.find((l) => l.id === ref);
    return line ? `ta ligne « ${firstLine(line.text).slice(0, 48)}${firstLine(line.text).length > 48 ? "…" : ""} »` : "ton CV";
  };
  return (
    <div className="cv-marks">
      <span className="cv-badge">Proposition</span>
      {g.toConfirm ? (
        <span className="cv-badge cv-badge-confirm" title="Vérifie ce fait avant de le dire">
          À confirmer
        </span>
      ) : null}
      {g.toConfirm ? (
        <span className="cv-why">
          {g.missingNumbers.length ? `${g.missingNumbers.join(", ")} : aucune source ne donne ce chiffre` : "Aucune source vérifiée"}
        </span>
      ) : null}
      {g.sources.map((s, i) => (
        <span key={i} className="cv-src">
          Source : {label(s.ref)} — <q>{s.quote}</q>
        </span>
      ))}
    </div>
  );
}

function Acts({ children }: { children: ReactNode }) {
  return <div className="cv-acts">{children}</div>;
}

/** Les gestes sur un élément : proposition (garder, modifier, écarter) ou le tien (modifier, supprimer). */
function ItemActs({ shown, onKeep, onEdit, onDismiss, onRemove, what }: { shown: Shown<unknown>; onKeep: () => void; onEdit: () => void; onDismiss: () => void; onRemove?: () => void; what: string }) {
  if (shown.by === "you")
    return (
      <Acts>
        <button type="button" className="btn btn-subtle btn-sm" onClick={onEdit} aria-label={`Modifier ${what}`}>
          Modifier
        </button>
        {onRemove ? (
          <button type="button" className="btn btn-subtle btn-sm cv-danger" onClick={onRemove} aria-label={`Supprimer ${what}`}>
            Supprimer
          </button>
        ) : null}
      </Acts>
    );
  // Un fait sans source vérifiée ne se « garde » pas d'un clic : la personne le confirme, il devient le sien.
  const unsourced = shown.by === "model" && shown.grounding.toConfirm;
  return (
    <Acts>
      <button
        type="button"
        className="btn btn-ghost btn-sm"
        onClick={onKeep}
        aria-label={unsourced ? `Je confirme ${what} et le garde` : `Garder ${what}`}
        title={unsourced ? "Tu affirmes que c'est exact : le texte devient le tien et sert de source." : undefined}
      >
        <Icon name="check" size={14} />
        {unsourced ? "Je confirme" : "Garder"}
      </button>
      {shown.by === "model" ? (
        <button type="button" className="btn btn-subtle btn-sm" onClick={onEdit} aria-label={`Modifier ${what}`}>
          Modifier
        </button>
      ) : null}
      <button type="button" className="btn btn-subtle btn-sm" onClick={onDismiss} aria-label={`Écarter ${what}`}>
        Écarter
      </button>
    </Acts>
  );
}

/** Le titre d'une section reçoit le focus quand l'élément actionné disparaît (gardé, écarté, formulaire fermé). */
const headingId = (name: string) => `cv-sec-${name}`;
function focusSection(name: string) {
  requestAnimationFrame(() => document.getElementById(headingId(name))?.focus());
}

function Section({ name, title, hint, children, action }: { name: string; title: string; hint?: string; children: ReactNode; action?: ReactNode }) {
  const id = headingId(name);
  return (
    <section className="cv-sec" aria-labelledby={id}>
      <div className="cv-sec-head">
        <h3 id={id} tabIndex={-1}>{title}</h3>
        {action}
      </div>
      {hint ? <p className="cv-hint">{hint}</p> : null}
      {children}
    </section>
  );
}

type Editing = { section: SectionName | "diagram"; id: string } | null;

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="cv-field">
      <span>{label}</span>
      {children}
    </label>
  );
}

function EditBox({ onSave, onCancel, children, valid = true }: { onSave: () => void; onCancel: () => void; children: ReactNode; valid?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  // À l'ouverture, le focus va au premier champ (le bouton qui l'a ouvert vient de disparaître).
  useEffect(() => {
    box.current?.querySelector<HTMLElement>("input, textarea, select")?.focus();
  }, []);
  return (
    <div
      className="cv-edit"
      ref={box}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          onCancel();
        }
      }}
    >
      {children}
      <div className="cv-edit-foot">
        <button type="button" className="btn btn-ghost btn-sm" onClick={onCancel}>
          Annuler
        </button>
        <button type="button" className="btn btn-primary btn-sm" onClick={onSave} disabled={!valid}>
          Enregistrer
        </button>
      </div>
    </div>
  );
}

function FigureForm({ initial, onSave, onCancel }: { initial: Figure; onSave: (f: Figure) => void; onCancel: () => void }) {
  const [f, setF] = useState(initial);
  return (
    <EditBox onSave={() => onSave(f)} onCancel={onCancel} valid={f.value.trim() !== ""}>
      <div className="cv-grid">
        <Field label="Chiffre">
          <input className="field-in" value={f.value} maxLength={LIMITS.value} onChange={(e) => setF({ ...f, value: e.currentTarget.value })} />
        </Field>
        <Field label="Ce qu'il mesure">
          <input className="field-in" value={f.what} maxLength={LIMITS.short} onChange={(e) => setF({ ...f, what: e.currentTarget.value })} />
        </Field>
      </div>
      <Field label="Comment le défendre">
        <textarea className="field-in cv-text" rows={2} value={f.defend} maxLength={LIMITS.defend} onChange={(e) => setF({ ...f, defend: e.currentTarget.value })} />
      </Field>
    </EditBox>
  );
}

function LinkForm({ initial, onSave, onCancel }: { initial: Link; onSave: (l: Link) => void; onCancel: () => void }) {
  const [l, setL] = useState(initial);
  const valid = /^https?:\/\/\S+\.\S+/i.test(l.url.trim());
  return (
    <EditBox onSave={() => onSave({ ...l, url: l.url.trim() })} onCancel={onCancel} valid={valid}>
      <Field label="Adresse">
        <input className="field-in" type="url" inputMode="url" placeholder="https://" value={l.url} maxLength={LIMITS.url} onChange={(e) => setL({ ...l, url: e.currentTarget.value })} />
      </Field>
      <div className="cv-grid">
        <Field label="Libellé">
          <input className="field-in" value={l.label} maxLength={LIMITS.label} onChange={(e) => setL({ ...l, label: e.currentTarget.value })} />
        </Field>
        <Field label="Type">
          <select className="field-in" value={l.kind} onChange={(e) => setL({ ...l, kind: e.currentTarget.value as LinkKind })}>
            {LINK_KINDS.map((k) => (
              <option key={k} value={k}>
                {LINK_LABEL[k]}
              </option>
            ))}
          </select>
        </Field>
      </div>
    </EditBox>
  );
}

function QuestionForm({ initial, onSave, onCancel }: { initial: Question; onSave: (q: Question) => void; onCancel: () => void }) {
  const [q, setQ] = useState(initial);
  return (
    <EditBox onSave={() => onSave(q)} onCancel={onCancel} valid={q.question.trim() !== ""}>
      <div className="cv-grid cv-grid-q">
        <Field label="Question">
          <input className="field-in" value={q.question} maxLength={LIMITS.question} onChange={(e) => setQ({ ...q, question: e.currentTarget.value })} />
        </Field>
        <Field label="Type">
          <select className="field-in" value={q.kind} onChange={(e) => setQ({ ...q, kind: e.currentTarget.value as QuestionKind })}>
            {QUESTION_KINDS.map((k) => (
              <option key={k} value={k}>
                {QUESTION_LABEL[k]}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <Field label="Ta réponse">
        <textarea className="field-in cv-text" rows={3} value={q.answer} maxLength={LIMITS.answer} onChange={(e) => setQ({ ...q, answer: e.currentTarget.value })} />
      </Field>
    </EditBox>
  );
}

function PitfallForm({ initial, onSave, onCancel }: { initial: Pitfall; onSave: (p: Pitfall) => void; onCancel: () => void }) {
  const [p, setP] = useState(initial);
  return (
    <EditBox onSave={() => onSave(p)} onCancel={onCancel} valid={p.avoid.trim() !== ""}>
      <div className="cv-grid">
        <Field label="Ne dis pas">
          <input className="field-in" value={p.avoid} maxLength={LIMITS.short} onChange={(e) => setP({ ...p, avoid: e.currentTarget.value })} />
        </Field>
        <Field label="Dis plutôt">
          <input className="field-in" value={p.say} maxLength={LIMITS.short} onChange={(e) => setP({ ...p, say: e.currentTarget.value })} />
        </Field>
      </div>
      <Field label="Pourquoi">
        <input className="field-in" value={p.why} maxLength={LIMITS.why} onChange={(e) => setP({ ...p, why: e.currentTarget.value })} />
      </Field>
    </EditBox>
  );
}

function DontClaimForm({ initial, onSave, onCancel }: { initial: DontClaim; onSave: (d: DontClaim) => void; onCancel: () => void }) {
  const [d, setD] = useState(initial);
  return (
    <EditBox onSave={() => onSave(d)} onCancel={onCancel} valid={d.text.trim() !== ""}>
      <Field label="Affirmation">
        <input className="field-in" value={d.text} maxLength={LIMITS.short * 2} onChange={(e) => setD({ ...d, text: e.currentTarget.value })} />
      </Field>
      <Field label="Pourquoi">
        <input className="field-in" value={d.why} maxLength={LIMITS.why} onChange={(e) => setD({ ...d, why: e.currentTarget.value })} />
      </Field>
    </EditBox>
  );
}

function DiagramForm({ initial, onSave, onCancel }: { initial: { title: string; mermaid: string }; onSave: (d: { title: string; mermaid: string }) => void; onCancel: () => void }) {
  const [d, setD] = useState(initial);
  return (
    <EditBox onSave={() => onSave(d)} onCancel={onCancel} valid={d.mermaid.trim() !== ""}>
      <Field label="Titre">
        <input className="field-in" value={d.title} maxLength={LIMITS.label} onChange={(e) => setD({ ...d, title: e.currentTarget.value })} />
      </Field>
      <Field label="Diagramme, en Mermaid">
        <textarea className="field-in cv-text cv-mono" rows={6} value={d.mermaid} maxLength={LIMITS.mermaid} spellCheck={false} onChange={(e) => setD({ ...d, mermaid: e.currentTarget.value })} />
      </Field>
      {d.mermaid.trim() ? <MermaidView source={d.mermaid} title={d.title} /> : null}
    </EditBox>
  );
}

function proposalStatus(line: CvRow): string | null {
  if (isPending(line)) return "En file : la fiche arrive dans quelques minutes, tu peux quitter la page.";
  switch (line.proposalError) {
    case "quota":
      return `Quota du mois atteint${line.proposalRetryAt ? ` : de nouvelles propositions à partir du ${FRDATE.format(new Date(line.proposalRetryAt))}` : ""}. Tu peux écrire ta fiche toi-même.`;
    case "cap":
      return "Propositions en pause pour tout Kairo. Réessaie demain ; tu peux écrire ta fiche toi-même.";
    case "closed":
      return "Les propositions ne sont pas ouvertes sur ton compte pour l'instant. Tu peux écrire ta fiche toi-même.";
    case "paywall":
      return `${PRO_ONLY} : les propositions de fiche en font partie. Tu peux écrire ta fiche toi-même.`;
    case "error":
      return "La proposition a échoué. Réessaie ; si ça recommence, écris ta fiche toi-même.";
    default:
      return null;
  }
}

export function SheetPanel({
  line,
  lines,
  demo,
  onSave,
  onRequest,
  onUpdateText,
  onDelete,
  onClose,
}: {
  line: CvRow;
  lines: CvRow[];
  demo: boolean;
  onSave: (sheet: Sheet) => void;
  onRequest: () => void;
  onUpdateText: (text: string) => void;
  onDelete: () => void;
  /** Ferme la fiche (le bouton ✕ ; la page s'occupe d'Échap). */
  onClose?: () => void;
}) {
  const view = sheetView(line, line.proposal, lines);
  const sheet = line.sheet;
  const [editing, setEditing] = useState<Editing>(null);
  const [adding, setAdding] = useState<SectionName | "diagram" | null>(null);
  const [editingText, setEditingText] = useState(false);
  const [tab, setTab] = useState<SheetTab>("raconter");
  useEffect(() => {
    setEditing(null);
    setAdding(null);
    setEditingText(false);
  }, [line.id]);
  const parent = line.parentId ? lines.find((l) => l.id === line.parentId) : null;
  const status = proposalStatus(line);
  const save = (next: Sheet) => onSave(next);
  const tabInfo: Record<SheetTab, { count: number | null; review: boolean }> = {
    raconter: { count: null, review: toReview([...STORY_PARTS.map((p) => view.story[p]), ...view.figures, ...view.links, view.diagram]) },
    questions: { count: view.questions.length, review: toReview(view.questions) },
    pieges: { count: view.pitfalls.length + view.dontClaim.length, review: toReview([...view.pitfalls, ...view.dontClaim]) },
  };

  /** Un élément modifié : le tien est remplacé ; une proposition devient la tienne et ne revient plus. */
  function close(section: string) {
    setEditing(null);
    setAdding(null);
    focusSection(section);
  }
  function keepAs<S extends SectionName>(shown: Shown<unknown>, section: S, value: SectionValues[S]) {
    if (shown.by === "you") save(editItem(sheet, section, value));
    else save(editItem(dismiss(sheet, shown.key), section, { ...value, id: newId() }));
    close(section);
  }
  function add<S extends SectionName>(section: S, value: SectionValues[S]) {
    save(editItem(sheet, section, value));
    close(section);
  }

  const listActs = <S extends SectionName>(s: Shown<{ id: string }>, section: S, what: string) => (
    <ItemActs
      shown={s}
      what={what}
      onKeep={() => (save(keep(sheet, s)), focusSection(section))}
      onEdit={() => setEditing({ section, id: s.key })}
      onDismiss={() => (save(dismiss(sheet, s.key)), focusSection(section))}
      onRemove={() => (save(removeItem(sheet, section, s.value.id)), focusSection(section))}
    />
  );
  const isEditing = (section: SectionName | "diagram", key: string) => editing?.section === section && editing.id === key;
  const addButton = (section: SectionName | "diagram", label: string) => (
    <button type="button" className="btn btn-subtle btn-sm" onClick={() => setAdding(section)} disabled={adding === section}>
      <Icon name="plus" size={14} />
      {label}
    </button>
  );

  return (
    <article className="dcard cv-sheet" aria-label={`Fiche : ${firstLine(line.text)}`}>
      <header className="cv-sheet-head">
        <div className="cv-crumb-row">
          <p className="cv-crumb">
            {KIND_LABEL[line.kind]}
            {line.section ? <span className="sep" aria-hidden="true">·</span> : null}
            {line.section}
            {line.retiredAt ? <span className="cv-badge cv-badge-muted">Hors du CV actuel</span> : null}
          </p>
          {onClose ? (
            <button type="button" className="iconbtn" onClick={onClose} aria-label="Fermer la fiche" title="Fermer (Échap)">
              <Icon name="x" size={15} />
            </button>
          ) : null}
        </div>
        {editingText ? (
          <EditBox
            onCancel={() => setEditingText(false)}
            onSave={() => {
              const el = document.getElementById(`cv-text-${line.id}`) as HTMLTextAreaElement | null;
              if (el && el.value.trim()) onUpdateText(el.value);
              setEditingText(false);
            }}
          >
            <Field label="Texte de la ligne, tel qu'il est dans ton CV">
              <textarea id={`cv-text-${line.id}`} className="field-in cv-text" rows={3} defaultValue={line.text} maxLength={2000} />
            </Field>
          </EditBox>
        ) : (
          <div className="cv-title-row">
            <h2 className="cv-title">{line.text}</h2>
            <button type="button" className="iconbtn" onClick={() => setEditingText(true)} aria-label="Modifier le texte de la ligne" title="Modifier le texte de la ligne">
              <Icon name="pen" size={15} />
            </button>
          </div>
        )}
        {parent ? <p className="cv-parent">Sous : {firstLine(parent.text)}</p> : null}
        <div className="cv-propose">
          <button type="button" className="btn btn-ghost btn-sm" onClick={onRequest} disabled={demo || isPending(line) || Boolean(line.retiredAt)} title={demo ? "La démonstration ne demande pas de proposition à l'IA." : undefined}>
            <Icon name="zap" size={14} />
            {line.proposal ? "Proposer à nouveau" : "Proposer une fiche"}
          </button>
          <p className="cv-hint">L&apos;IA ne lit que les lignes de ton CV, ce que tu écris ici et ton profil candidat (sans tes notes). Chaque fait cite sa source ; un chiffre qu&apos;aucune source ne donne est écarté.</p>
        </div>
        {status ? (
          <p className={`cv-status${line.proposalError ? " is-warn" : ""}`} role="status">
            <Icon name={line.proposalError ? "flag" : "clock"} size={14} />
            {status}
          </p>
        ) : null}
      </header>

      <div className="jp-trays cv-tabs" role="tablist" aria-label="Parties de la fiche" onKeyDown={tabKeys}>
        {TABS.map(([key, label]) => (
          <button key={key} type="button" role="tab" id={`cv-tab-${key}`} aria-controls="cv-tabpanel" aria-selected={tab === key} tabIndex={tab === key ? 0 : -1} onClick={() => setTab(key)}>
            {label}
            {tabInfo[key].count ? <span className="jp-tray-n">{tabInfo[key].count}</span> : null}
            {tabInfo[key].review ? (
              <>
                <span className="cv-tab-dot" aria-hidden="true" />
                <span className="sr-only"> (à relire)</span>
              </>
            ) : null}
          </button>
        ))}
      </div>

      <div className="cv-tabpanel" id="cv-tabpanel" role="tabpanel" aria-labelledby={`cv-tab-${tab}`}>
        {tab === "raconter" ? (
          <>
            <Section name="notes" title="Ce que tu sais" hint="Ce qui n'est pas sur le CV : contexte, chiffres exacts, ce que tu as fait toi, ce qui a raté. L'IA s'en sert comme source.">
              <SavedText value={sheet.notes} label="Ce que tu sais sur cette ligne" placeholder="Écris en vrac, pour toi." rows={3} className="cv-notes" onSave={(v) => save(setNotes(sheet, v))} />
            </Section>

            <Section name="story" title="Histoire" hint="Situation, objectif, ce que tu as fait, résultat : de quoi raconter la ligne en une minute.">
              <dl className="cv-story">
                {STORY_PARTS.map((part) => {
                  const s = view.story[part];
                  return (
                    <div key={part} className="cv-story-row">
                      <dt>{STORY_LABEL[part]}</dt>
                      <dd>
                        {s && s.by === "model" ? (
                          <div className="cv-item is-model">
                            <p className="cv-prose">{s.value}</p>
                            <Marks shown={s} lines={lines} self={line.id} />
                            <ItemActs
                              shown={s}
                              what={STORY_LABEL[part]}
                              onKeep={() => (save(keep(sheet, s)), focusSection("story"))}
                              onEdit={() => save(keep(sheet, s))}
                              onDismiss={() => (save(dismiss(sheet, s.key)), focusSection("story"))}
                            />
                          </div>
                        ) : (
                          <SavedText value={s?.value ?? ""} label={STORY_LABEL[part]} placeholder={STORY_HINT[part]} onSave={(v) => save(setStory(sheet, part, v))} />
                        )}
                      </dd>
                    </div>
                  );
                })}
              </dl>
            </Section>

            <Section name="figures" title="Chiffres à savoir défendre" action={addButton("figures", "Ajouter un chiffre")}>
              {view.figures.length === 0 && adding !== "figures" ? <p className="cv-empty">Aucun chiffre sur cette ligne pour l&apos;instant.</p> : null}
              <ul className="cv-items">
                {view.figures.map((f) => (
                  <li key={f.key} className={`cv-item${f.by === "model" ? " is-model" : ""}`}>
                    {isEditing("figures", f.key) ? (
                      <FigureForm initial={f.value} onCancel={() => close("figures")} onSave={(v) => keepAs(f, "figures", v)} />
                    ) : (
                      <>
                        <p className="cv-fig">
                          <b>{f.value.value}</b>
                          {f.value.what ? <> — {f.value.what}</> : null}
                        </p>
                        {f.value.defend ? <p className="cv-prose cv-sub">Pour le défendre : {f.value.defend}</p> : null}
                        <Marks shown={f} lines={lines} self={line.id} />
                        {listActs(f, "figures", `le chiffre ${f.value.value}`)}
                      </>
                    )}
                  </li>
                ))}
              </ul>
              {adding === "figures" ? <FigureForm initial={{ id: newId(), value: "", what: "", defend: "" }} onCancel={() => close("figures")} onSave={(v) => add("figures", v)} /> : null}
            </Section>

            <Section name="links" title="Liens" hint="Kairo ne propose que les liens écrits dans ton CV." action={addButton("links", "Ajouter un lien")}>
              {view.links.length === 0 && adding !== "links" ? <p className="cv-empty">Aucun lien : dépôt de code, démo, article, page de l&apos;entreprise.</p> : null}
              <ul className="cv-items">
                {view.links.map((l) => (
                  <li key={l.key} className={`cv-item${l.by !== "you" ? " is-model" : ""}`}>
                    {isEditing("links", l.key) ? (
                      <LinkForm initial={l.value} onCancel={() => close("links")} onSave={(v) => keepAs(l, "links", v)} />
                    ) : (
                      <>
                        <p className="cv-link">
                          <a href={l.value.url} target="_blank" rel="noopener noreferrer">
                            {l.value.label || l.value.url}
                          </a>
                          <span className="cv-kind">{LINK_LABEL[l.value.kind]}</span>
                        </p>
                        <Marks shown={l} lines={lines} self={line.id} />
                        {listActs(l, "links", `le lien ${l.value.label || l.value.url}`)}
                      </>
                    )}
                  </li>
                ))}
              </ul>
              {adding === "links" ? <LinkForm initial={{ id: newId(), url: "", label: "", kind: "other" }} onCancel={() => close("links")} onSave={(v) => add("links", v)} /> : null}
            </Section>

            <Section name="diagram" title="Diagramme" action={view.diagram ? null : addButton("diagram", "Ajouter un diagramme")}>
              {view.diagram && !isEditing("diagram", view.diagram.key) ? (
                <div className={`cv-item${view.diagram.by === "model" ? " is-model" : ""}`}>
                  {view.diagram.value.title ? <p className="cv-fig">{view.diagram.value.title}</p> : null}
                  <MermaidView source={view.diagram.value.mermaid} title={view.diagram.value.title} />
                  <Marks shown={view.diagram} lines={lines} self={line.id} />
                  <ItemActs
                    shown={view.diagram}
                    what="le diagramme"
                    onKeep={() => (save(keep(sheet, view.diagram!)), focusSection("diagram"))}
                    onEdit={() => setEditing({ section: "diagram", id: view.diagram!.key })}
                    onDismiss={() => (save(dismiss(sheet, view.diagram!.key)), focusSection("diagram"))}
                    onRemove={() => (save(setDiagram(sheet, null)), focusSection("diagram"))}
                  />
                </div>
              ) : null}
              {view.diagram && isEditing("diagram", view.diagram.key) ? (
                <DiagramForm
                  initial={view.diagram.value}
                  onCancel={() => close("diagram")}
                  onSave={(d) => {
                    save(setDiagram(view.diagram!.by === "model" ? dismiss(sheet, view.diagram!.key) : sheet, d));
                    close("diagram");
                  }}
                />
              ) : null}
              {!view.diagram && adding !== "diagram" ? <p className="cv-empty">Utile pour l&apos;architecture d&apos;un projet ou le déroulé d&apos;un événement.</p> : null}
              {adding === "diagram" ? (
                <DiagramForm initial={{ title: "", mermaid: "flowchart LR\n  A[Début] --> B[Étape] --> C[Résultat]" }} onCancel={() => close("diagram")} onSave={(d) => {
                    save(setDiagram(sheet, d));
                    close("diagram");
                  }} />
              ) : null}
            </Section>
          </>
        ) : null}
        {tab === "questions" ? (
          <>
            <Section name="questions" title="Questions probables" action={addButton("questions", "Ajouter une question")}>
              {view.questions.length === 0 && adding !== "questions" ? <p className="cv-empty">Les questions qu&apos;un recruteur poserait sur cette ligne, avec ta réponse.</p> : null}
              <ul className="cv-items">
                {view.questions.map((q) => (
                  <li key={q.key} className={`cv-item${q.by === "model" ? " is-model" : ""}`}>
                    {isEditing("questions", q.key) ? (
                      <QuestionForm initial={q.value} onCancel={() => close("questions")} onSave={(v) => keepAs(q, "questions", v)} />
                    ) : (
                      <>
                        <p className="cv-q">
                          {q.value.question}
                          <span className="cv-kind">{QUESTION_LABEL[q.value.kind]}</span>
                        </p>
                        {q.value.answer.trim() ? <p className="cv-prose cv-sub">{q.value.answer}</p> : <p className="cv-empty">Pas encore de réponse préparée.</p>}
                        <Marks shown={q} lines={lines} self={line.id} />
                        {listActs(q, "questions", `la question « ${q.value.question} »`)}
                      </>
                    )}
                  </li>
                ))}
              </ul>
              {adding === "questions" ? (
                <QuestionForm initial={{ id: newId(), kind: "technical", question: "", answer: "" }} onCancel={() => close("questions")} onSave={(v) => add("questions", v)} />
              ) : null}
            </Section>
          </>
        ) : null}
        {tab === "pieges" ? (
          <>
            <Section name="pitfalls" title="Pièges" action={addButton("pitfalls", "Ajouter un piège")}>
              {view.pitfalls.length === 0 && adding !== "pitfalls" ? <p className="cv-empty">Les mots à éviter, et ceux à dire à la place.</p> : null}
              <ul className="cv-items">
                {view.pitfalls.map((p) => (
                  <li key={p.key} className={`cv-item${p.by === "model" ? " is-model" : ""}`}>
                    {isEditing("pitfalls", p.key) ? (
                      <PitfallForm initial={p.value} onCancel={() => close("pitfalls")} onSave={(v) => keepAs(p, "pitfalls", v)} />
                    ) : (
                      <>
                        <p className="cv-prose">
                          Ne dis pas « {p.value.avoid} »{p.value.say ? <>, dis « {p.value.say} »</> : null}.
                        </p>
                        {p.value.why ? <p className="cv-prose cv-sub">{p.value.why}</p> : null}
                        <Marks shown={p} lines={lines} self={line.id} />
                        {listActs(p, "pitfalls", `le piège « ${p.value.avoid} »`)}
                      </>
                    )}
                  </li>
                ))}
              </ul>
              {adding === "pitfalls" ? <PitfallForm initial={{ id: newId(), avoid: "", say: "", why: "" }} onCancel={() => close("pitfalls")} onSave={(v) => add("pitfalls", v)} /> : null}
            </Section>

            <Section name="dontClaim" title="À ne pas affirmer" action={addButton("dontClaim", "Ajouter")}>
              {view.dontClaim.length === 0 && adding !== "dontClaim" ? <p className="cv-empty">Ce que tu serais tenté de dire mais que rien ne permet d&apos;affirmer.</p> : null}
              <ul className="cv-items">
                {view.dontClaim.map((d) => (
                  <li key={d.key} className={`cv-item${d.by === "model" ? " is-model" : ""}`}>
                    {isEditing("dontClaim", d.key) ? (
                      <DontClaimForm initial={d.value} onCancel={() => close("dontClaim")} onSave={(v) => keepAs(d, "dontClaim", v)} />
                    ) : (
                      <>
                        <p className="cv-prose">{d.value.text}</p>
                        {d.value.why ? <p className="cv-prose cv-sub">{d.value.why}</p> : null}
                        <Marks shown={d} lines={lines} self={line.id} />
                        {listActs(d, "dontClaim", `« ${d.value.text} »`)}
                      </>
                    )}
                  </li>
                ))}
              </ul>
              {adding === "dontClaim" ? <DontClaimForm initial={{ id: newId(), text: "", why: "" }} onCancel={() => close("dontClaim")} onSave={(v) => add("dontClaim", v)} /> : null}
            </Section>
          </>
        ) : null}
      </div>

      {line.retiredAt ? (
        <footer className="cv-sheet-foot">
          <p className="cv-hint">Cette ligne n&apos;est plus dans ton CV : sa fiche est gardée tant que tu ne la supprimes pas.</p>
          <button type="button" className="btn btn-ghost btn-sm cv-danger" onClick={onDelete}>
            Supprimer avec sa fiche
          </button>
        </footer>
      ) : null}
    </article>
  );
}
