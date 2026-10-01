"use client";

/**
 * Édition en place d'une réponse du dossier (épure du 28/09, demande de Ben). Une
 * réponse modifiable a l'allure d'un champ (choix de Ben, labo épure) et se comporte
 * comme tel : un clic l'ouvre, comme Entrée, Espace ou F2 quand elle a le focus ; le
 * crayon reste au survol (toujours visible au tactile). Entrée ou clic dehors
 * enregistre, Échap annule (sans fermer la fiche). Texte long : ⌘/Ctrl+Entrée.
 * Listes : les options du formulaire, avec recherche ; ≤ 4 options = boutons (Oui / Non
 * des questions sensibles fermées compris) : un groupe de boutons radio au clavier — un seul
 * arrêt de tabulation, les flèches parcourent sans choisir, Entrée ou Espace enregistre.
 * Le statut du champ (« À compléter »…) est rattaché à l'éditeur (`aria-describedby`).
 */
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { isEmptyValue } from "@/lib/dossier";
import type { DossierField } from "@/lib/types";

type Value = DossierField["value"];

export type EditorKind = "text" | "area" | "chips" | "pick" | "multi";

export function editorKind(f: DossierField, options: string[]): EditorKind {
  if (f.type === "multi_value_multi_select" || Array.isArray(f.value)) return options.length ? "multi" : "text";
  if (options.length && options.length <= 4) return "chips";
  if (options.length) return "pick";
  return f.kind === "free_text" || f.type === "textarea" ? "area" : "text";
}

const PENCIL = (
  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M4 20h4L19 9l-4-4L4 16v4Z" />
    <path d="m14 6 4 4" />
  </svg>
);

/** Échap dans un éditeur : annule, et ne remonte pas jusqu'à la fiche (qui se fermerait). */
function stopEscape(e: KeyboardEvent, cancel: () => void) {
  if (e.key !== "Escape") return false;
  e.preventDefault();
  e.stopPropagation();
  cancel();
  return true;
}

export function InlineField({
  labelId,
  label,
  field,
  display,
  options,
  editable,
  required = false,
  describedBy,
  autoEdit,
  openSignal = 0,
  onSave,
}: {
  labelId: string;
  label: string;
  field: DossierField;
  display: ReactNode;
  options: string[];
  editable: boolean;
  required?: boolean;
  /** Id du statut affiché sous le champ : lu avec lui par un lecteur d'écran. */
  describedBy?: string;
  /** Requis et vide : l'éditeur est ouvert d'emblée (sans voler le focus). */
  autoEdit: boolean;
  /** Change quand l'action principale de la fiche vise ce champ : l'éditeur s'ouvre et prend le focus. */
  openSignal?: number;
  onSave: (value: Value) => void;
}) {
  const [editing, setEditing] = useState(false);
  const valueRef = useRef<HTMLDivElement>(null);
  const kind = editorKind(field, options);
  const open = editable && (editing || autoEdit);

  function start() {
    if (editable) setEditing(true);
  }
  useEffect(() => {
    if (openSignal > 0 && editable) setEditing(true);
  }, [openSignal, editable]);
  function done(refocus: boolean) {
    setEditing(false);
    if (refocus) requestAnimationFrame(() => valueRef.current?.focus());
  }
  function save(v: Value) {
    const same = JSON.stringify(v) === JSON.stringify(field.value);
    if (!same && !(isEmptyValue(v) && isEmptyValue(field.value))) onSave(v);
    done(!autoEdit || !isEmptyValue(v));
  }

  if (open) {
    const common = { labelId, describedBy, required, value: field.value, onSave: save, onCancel: () => done(true), autoFocus: editing };
    if (kind === "chips") return <ChoiceChips {...common} options={options} />;
    if (kind === "pick" || kind === "multi") return <OptionPicker {...common} options={options} multi={kind === "multi"} />;
    return <TextEditor {...common} multiline={kind === "area"} />;
  }

  return (
    <div className="df-view">
      <div
        ref={valueRef}
        className={`df-value${editable ? " editable" : ""}`}
        {...(editable
          ? {
              tabIndex: 0,
              role: "button",
              "aria-label": `${label} : ${typeof display === "string" && display ? display : "vide"}. Entrée pour modifier.`,
              "aria-describedby": describedBy,
              onClick: () => {
                // Un glisser pour copier la réponse n'ouvre pas l'éditeur.
                if (!window.getSelection()?.toString()) start();
              },
              onKeyDown: (e: KeyboardEvent<HTMLDivElement>) => {
                if (e.key === "Enter" || e.key === " " || e.key === "F2") {
                  e.preventDefault();
                  start();
                }
              },
            }
          : {})}
      >
        {display}
      </div>
      {editable ? (
        // Doublon souris / tactile du clic sur la réponse : le clavier passe par la réponse elle-même.
        <button type="button" className="df-edit" tabIndex={-1} aria-hidden="true" title="Modifier" onClick={start}>
          {PENCIL}
        </button>
      ) : null}
    </div>
  );
}

/** Ce que chaque éditeur reçoit pour se nommer et se décrire. */
interface EditorA11y {
  labelId: string;
  describedBy?: string;
  required: boolean;
}

function TextEditor({
  labelId,
  describedBy,
  required,
  value,
  multiline,
  autoFocus,
  onSave,
  onCancel,
}: EditorA11y & {
  value: Value;
  multiline: boolean;
  autoFocus: boolean;
  onSave: (v: Value) => void;
  onCancel: () => void;
}) {
  const [draft, setDraft] = useState(Array.isArray(value) ? value.join(", ") : String(value ?? ""));
  const cancelled = useRef(false);
  const ref = useRef<HTMLTextAreaElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  // Un éditeur déjà ouvert (requis et vide) reçoit le focus quand l'action principale le vise.
  useEffect(() => {
    if (autoFocus) (ref.current ?? inputRef.current)?.focus();
  }, [autoFocus]);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight + 2}px`;
  }, [draft]);
  const commit = () => {
    if (!cancelled.current) onSave(draft.trim());
  };
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    if (stopEscape(e, () => { cancelled.current = true; onCancel(); })) return;
    if (e.key === "Enter" && (!multiline || e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      (e.currentTarget as HTMLElement).blur();
    }
  };
  return multiline ? (
    <div className="df-editor">
      <textarea
        ref={ref}
        className="field-in df-area"
        aria-labelledby={labelId}
        aria-describedby={describedBy}
        aria-required={required || undefined}
        value={draft}
        rows={4}
        autoFocus={autoFocus}
        autoComplete="off"
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={onKeyDown}
        onBlur={commit}
      />
      <p className="df-hint">⌘ Entrée ou clic dehors pour enregistrer · Échap pour annuler</p>
    </div>
  ) : (
    <input
      ref={inputRef}
      className="field-in df-input"
      aria-labelledby={labelId}
      aria-describedby={describedBy}
      aria-required={required || undefined}
      value={draft}
      autoFocus={autoFocus}
      autoComplete="off"
      placeholder="À compléter…"
      onChange={(e) => setDraft(e.target.value)}
      onKeyDown={onKeyDown}
      onBlur={commit}
    />
  );
}

const CHECK = (
  <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="m5 13 4 4L19 7" />
  </svg>
);

/**
 * Deux à quatre options (Oui / Non…) : un groupe de boutons radio. Un seul arrêt de
 * tabulation (l'option cochée, sinon la première) ; les flèches, Début et Fin déplacent le
 * focus SANS choisir — une réponse ne change pas par mégarde ; Entrée, Espace ou un clic
 * enregistre. L'option cochée porte une coche (jamais la couleur seule).
 */
function ChoiceChips({
  labelId,
  describedBy,
  required,
  value,
  options,
  autoFocus,
  onSave,
  onCancel,
}: EditorA11y & {
  value: Value;
  options: string[];
  autoFocus: boolean;
  onSave: (v: Value) => void;
  onCancel: () => void;
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const checked = options.findIndex((o) => o === value);
  const [stop, setStop] = useState(checked >= 0 ? checked : 0);
  useEffect(() => {
    if (autoFocus) refs.current[checked >= 0 ? checked : 0]?.focus();
  }, [autoFocus]); // eslint-disable-line react-hooks/exhaustive-deps

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (stopEscape(e, onCancel)) return;
    const last = options.length - 1;
    let next = -1;
    if (e.key === "ArrowRight" || e.key === "ArrowDown") next = stop === last ? 0 : stop + 1;
    else if (e.key === "ArrowLeft" || e.key === "ArrowUp") next = stop === 0 ? last : stop - 1;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = last;
    if (next < 0) return;
    // Les flèches restent dans le groupe : ni défilement, ni raccourci de la fiche.
    e.preventDefault();
    e.stopPropagation();
    setStop(next);
    refs.current[next]?.focus();
  }

  return (
    <div
      className="df-chips"
      role="radiogroup"
      aria-labelledby={labelId}
      aria-describedby={describedBy}
      aria-required={required || undefined}
      onKeyDown={onKeyDown}
    >
      {options.map((o, i) => (
        <button
          key={o}
          ref={(el) => {
            refs.current[i] = el;
          }}
          type="button"
          role="radio"
          aria-checked={value === o}
          tabIndex={i === stop ? 0 : -1}
          className={`df-chip${value === o ? " on" : ""}`}
          onFocus={() => setStop(i)}
          onClick={() => onSave(o)}
        >
          {value === o ? CHECK : null}
          {o}
        </button>
      ))}
    </div>
  );
}

/**
 * Liste avec recherche (combobox + listbox ARIA) : ↑ ↓ pour parcourir, Entrée pour
 * choisir, Échap pour annuler. Plusieurs choix : Entrée coche / décoche, « OK » enregistre.
 */
function OptionPicker({
  labelId,
  describedBy,
  required,
  value,
  options,
  multi,
  autoFocus,
  onSave,
  onCancel,
}: EditorA11y & {
  value: Value;
  options: string[];
  multi: boolean;
  autoFocus: boolean;
  onSave: (v: Value) => void;
  onCancel: () => void;
}) {
  const listId = useId();
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [picked, setPicked] = useState<string[]>(Array.isArray(value) ? value : value ? [String(value)] : []);
  const [expanded, setExpanded] = useState(autoFocus);
  const inputRef = useRef<HTMLInputElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const norm = (s: string) => s.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const shown = useMemo(() => {
    const q = norm(query.trim());
    return (q ? options.filter((o) => norm(o).includes(q)) : options).slice(0, 200);
  }, [options, query]);

  useEffect(() => {
    if (autoFocus) inputRef.current?.focus();
  }, [autoFocus]);
  useEffect(() => {
    document.getElementById(`${listId}-${active}`)?.scrollIntoView({ block: "nearest" });
  }, [active, listId]);

  function choose(o: string) {
    if (!multi) {
      onSave(o);
      return;
    }
    setPicked((p) => (p.includes(o) ? p.filter((x) => x !== o) : [...p, o]));
  }
  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (stopEscape(e, onCancel)) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      setExpanded(true);
      setActive((i) => Math.max(0, Math.min(shown.length - 1, i + (e.key === "ArrowDown" ? 1 : -1))));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (shown[active]) choose(shown[active]);
      else if (multi) onSave(picked);
    }
  }

  return (
    <div
      className="df-picker"
      ref={boxRef}
      onBlur={(e) => {
        // Clic dehors : une liste à choix multiples enregistre, une liste simple annule.
        if (boxRef.current?.contains(e.relatedTarget as Node | null)) return;
        setExpanded(false);
        if (multi && JSON.stringify(picked) !== JSON.stringify(value)) onSave(picked);
        else onCancel();
      }}
    >
      <input
        ref={inputRef}
        className="field-in df-input"
        role="combobox"
        aria-labelledby={labelId}
        aria-describedby={describedBy}
        aria-required={required || undefined}
        aria-expanded={expanded}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={expanded && shown[active] ? `${listId}-${active}` : undefined}
        autoComplete="off"
        placeholder={`Chercher parmi ${options.length} options…`}
        value={query}
        onFocus={() => setExpanded(true)}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(0);
          setExpanded(true);
        }}
        onKeyDown={onKeyDown}
      />
      {expanded ? (
        <ul className="df-options" id={listId} role="listbox" aria-labelledby={labelId} aria-multiselectable={multi || undefined}>
          {shown.length === 0 ? <li className="df-none">Aucune option ne contient « {query} »</li> : null}
          {shown.map((o, i) => {
            const on = picked.includes(o);
            return (
              <li
                key={o}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={on}
                className={`${i === active ? "active" : ""}${on ? " on" : ""}`}
                onMouseDown={(e) => e.preventDefault()}
                onMouseEnter={() => setActive(i)}
                onClick={() => choose(o)}
              >
                {multi ? (
                  <span className="df-check" aria-hidden="true">
                    {on ? <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6"><path d="m5 13 4 4L19 7" /></svg> : null}
                  </span>
                ) : null}
                {o}
              </li>
            );
          })}
        </ul>
      ) : null}
      {multi ? (
        <div className="df-picker-foot">
          <span>{picked.length ? picked.join(", ") : "Rien de coché"}</span>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => onSave(picked)}>OK</button>
        </div>
      ) : null}
    </div>
  );
}
