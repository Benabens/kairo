"use client";

/**
 * Édition en place des champs d'un levier (brief du 26/10/2026 : « tout champ éditable au
 * double-clic »). Une valeur est un vrai bouton : le double-clic l'ouvre ; au clavier, Entrée,
 * Espace ou F2 ; un lecteur d'écran l'active comme tout bouton (clic sans pointeur,
 * `detail === 0`). Un simple clic de souris ne fait rien — on sélectionne du texte sans se
 * retrouver en édition par mégarde —, sauf sur le crayon qui paraît au survol ; au tactile, un
 * toucher suffit (le double-toucher zoome). Dans l'éditeur : Entrée enregistre, Échap annule, et
 * le focus revient à la valeur ; cliquer ailleurs enregistre ce qui est valide.
 */
import { useEffect, useId, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import { Icon } from "@/components/ui/icons";

/** Ferme l'éditeur ; `focusBack` = rendre le focus à la valeur (Entrée, Échap), pas après un clic ailleurs. */
export type Close = (focusBack: boolean) => void;

const PENCIL = (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M4 20h4L19 9l-4-4L4 16v4Z" />
    <path d="m14 6 4 4" />
  </svg>
);

function coarsePointer(): boolean {
  return typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches;
}

/** Échap dans un éditeur : annule, et ne remonte pas plus haut. */
function isEscape(e: KeyboardEvent): boolean {
  if (e.key !== "Escape") return false;
  e.preventDefault();
  e.stopPropagation();
  return true;
}

export function Editable({
  label,
  children,
  empty = false,
  className = "",
  describedBy,
  editor,
}: {
  /** Le nom du champ, lu avant la valeur (« Titre : IMC Prosperity »). */
  label: string;
  children: ReactNode;
  /** La valeur est vide : le texte affiché est une invite, en retrait. */
  empty?: boolean;
  className?: string;
  /** L'aide partagée de la page (« double-clic, Entrée ou F2 pour modifier »). */
  describedBy: string;
  editor: (close: Close) => ReactNode;
}) {
  const [editing, setEditing] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const refocus = useRef(false);
  useEffect(() => {
    if (!editing && refocus.current) {
      refocus.current = false;
      btn.current?.focus();
    }
  }, [editing]);

  const close: Close = (focusBack) => {
    refocus.current = focusBack;
    setEditing(false);
  };

  function onClick(e: MouseEvent<HTMLButtonElement>) {
    const onPencil = e.target instanceof Element && e.target.closest(".lv-pencil") !== null;
    if (e.detail === 0 || e.detail >= 2 || onPencil || coarsePointer()) setEditing(true);
  }

  if (editing) return <div className={`lv-editing ${className}`}>{editor(close)}</div>;
  return (
    <button
      ref={btn}
      type="button"
      className={`lv-value ${className}${empty ? " is-empty" : ""}`}
      aria-describedby={describedBy}
      // Le double-clic ne sélectionne pas un mot de la valeur : il ouvre l'éditeur.
      onMouseDown={(e) => e.detail > 1 && e.preventDefault()}
      onClick={onClick}
      onKeyDown={(e) => {
        if (e.key === "F2") {
          e.preventDefault();
          setEditing(true);
        }
      }}
    >
      <span className="sr-only">{label} : </span>
      <span className="lv-value-text">{children}</span>
      <span className="lv-pencil" aria-hidden="true">
        {PENCIL}
      </span>
    </button>
  );
}

/** Une ligne de texte : Entrée enregistre (si valide), Échap annule, cliquer ailleurs enregistre ce qui est valide. */
export function TextEditor({
  label,
  initial,
  max,
  placeholder,
  type = "text",
  validate,
  close,
  onSave,
}: {
  label: string;
  initial: string;
  max: number;
  placeholder?: string;
  type?: "text" | "url";
  /** Le problème de la valeur, dit sous le champ ; null = valide. */
  validate?: (value: string) => string | null;
  close: Close;
  onSave: (value: string) => void;
}) {
  const [value, setValue] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const errorId = useId();
  const done = useRef(false);

  function commit(focusBack: boolean) {
    if (done.current) return;
    const next = value.trim();
    const problem = validate?.(next) ?? null;
    if (problem) {
      // Entrée : on le dit et on reste ; clic ailleurs : rien n'est écrit.
      if (focusBack) return setError(problem);
      done.current = true;
      return close(false);
    }
    done.current = true;
    if (next !== initial.trim()) onSave(next);
    close(focusBack);
  }

  return (
    <>
      <input
        className="field-in lv-in"
        type={type}
        autoFocus
        aria-label={label}
        value={value}
        maxLength={max}
        placeholder={placeholder}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
        onChange={(e) => {
          setValue(e.target.value);
          setError(null);
        }}
        onKeyDown={(e) => {
          if (isEscape(e)) {
            done.current = true;
            return close(true);
          }
          if (e.key === "Enter") {
            e.preventDefault();
            commit(true);
          }
        }}
        onBlur={() => commit(false)}
      />
      {error ? (
        <p id={errorId} className="lv-err" role="alert">
          {error}
        </p>
      ) : null}
    </>
  );
}

/** Un texte long (la note) : ⌘ / Ctrl + Entrée enregistre, Entrée va à la ligne, Échap annule. */
export function AreaEditor({ label, initial, max, placeholder, close, onSave }: { label: string; initial: string; max: number; placeholder?: string; close: Close; onSave: (value: string) => void }) {
  const [value, setValue] = useState(initial);
  const done = useRef(false);
  const hintId = useId();
  function commit(focusBack: boolean) {
    if (done.current) return;
    done.current = true;
    if (value.trim() !== initial.trim()) onSave(value.trim());
    close(focusBack);
  }
  return (
    <>
      <textarea
        className="field-in lv-in lv-area"
        autoFocus
        aria-label={label}
        aria-describedby={hintId}
        value={value}
        maxLength={max}
        placeholder={placeholder}
        rows={3}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (isEscape(e)) {
            done.current = true;
            return close(true);
          }
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            commit(true);
          }
        }}
        onBlur={() => commit(false)}
      />
      <p id={hintId} className="lv-hint">
        ⌘ / Ctrl + Entrée pour enregistrer, Échap pour annuler.
      </p>
    </>
  );
}

/** Un choix dans une liste : le choix enregistre ; Échap ou clic ailleurs ferme sans rien changer. */
export function SelectEditor<T extends string>({
  label,
  value,
  options,
  close,
  onSave,
}: {
  label: string;
  value: T;
  options: readonly { value: T; label: string }[];
  close: Close;
  onSave: (value: T) => void;
}) {
  const ref = useRef<HTMLSelectElement>(null);
  const done = useRef(false);
  useEffect(() => {
    // La liste s'ouvre d'elle-même quand le navigateur le permet (sinon : Espace ou ↓).
    try {
      ref.current?.showPicker?.();
    } catch {
      /* sans geste récent, le navigateur refuse : la liste reste fermée, focalisée */
    }
  }, []);
  return (
    <select
      ref={ref}
      className="field-in lv-in"
      autoFocus
      aria-label={label}
      defaultValue={value}
      onChange={(e) => {
        done.current = true;
        const next = e.target.value as T;
        if (next !== value) onSave(next);
        close(true);
      }}
      onKeyDown={(e) => {
        if (isEscape(e)) {
          done.current = true;
          close(true);
        }
      }}
      onBlur={() => {
        if (done.current) return;
        done.current = true;
        close(false);
      }}
    >
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

/**
 * Un groupe de champs qui s'enregistrent ensemble (prochaine échéance, sert pour, lié à) :
 * Entrée enregistre, Échap annule, quitter le groupe enregistre. `commit` rend true quand
 * l'éditeur peut se fermer.
 */
export function GroupEditor({ label, className = "", close, commit, children }: { label: string; className?: string; close: Close; commit: () => boolean; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const done = useRef(false);
  function finish(focusBack: boolean, save: boolean) {
    if (done.current) return;
    if (save && !commit()) return;
    done.current = true;
    close(focusBack);
  }
  return (
    <div
      ref={box}
      className={`lv-group-edit ${className}`}
      role="group"
      aria-label={label}
      onBlur={(e) => {
        if (!box.current?.contains(e.relatedTarget as Node | null)) finish(false, true);
      }}
      onKeyDown={(e) => {
        if (isEscape(e)) return finish(true, false);
        // Entrée dans un champ de saisie enregistre ; sur un bouton, elle l'active.
        if (e.key === "Enter" && e.target instanceof HTMLInputElement && !e.target.dataset.enter) {
          e.preventDefault();
          finish(true, true);
        }
      }}
    >
      {children}
      <div className="lv-group-foot">
        <button type="button" className="btn btn-primary btn-sm" onClick={() => finish(true, true)}>
          OK
        </button>
        <button type="button" className="btn btn-subtle btn-sm" onClick={() => finish(true, false)}>
          Annuler
        </button>
      </div>
    </div>
  );
}

/** Une puce retirable (« sert pour ») : le nom, et un bouton qui dit ce qu'il retire. */
export function Chip({ label, onRemove }: { label: string; onRemove: () => void }) {
  return (
    <span className="lv-chip">
      {label}
      <button type="button" className="lv-chip-x" aria-label={`Retirer ${label}`} onClick={onRemove}>
        <Icon name="x" size={11} strokeWidth={2.2} />
      </button>
    </span>
  );
}
