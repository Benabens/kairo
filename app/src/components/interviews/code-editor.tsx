"use client";

/**
 * Éditeur de code de « S'entraîner » : une zone de saisie native (rien à charger, la frappe reste
 * instantanée), numéros de ligne, indentation Python (Tab, Maj+Tab, Entrée), ⌘ Entrée lance les
 * tests. Échap puis Tab sort de l'éditeur (le clavier n'y est jamais piégé). Pas de coloration.
 */
import { useRef, type KeyboardEvent } from "react";
import { indent, newline, outdent, type Edit } from "@/lib/interviews/editing";

/** Applique une modification en gardant l'historique d'annulation du navigateur. */
function apply(el: HTMLTextAreaElement, edit: Edit) {
  el.setSelectionRange(edit.from, edit.to);
  const inserted = typeof document.execCommand === "function" && document.execCommand("insertText", false, edit.text);
  if (!inserted) {
    el.setRangeText(edit.text, edit.from, edit.to, "end");
    el.dispatchEvent(new Event("input", { bubbles: true }));
  }
  el.setSelectionRange(edit.selStart, edit.selEnd);
}

export function CodeEditor({
  id,
  label,
  value,
  onChange,
  onRun,
  describedBy,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  onRun: () => void;
  describedBy?: string;
}) {
  const escaped = useRef(false);
  const lines = value.split("\n").length;

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    const el = e.currentTarget;
    if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
      e.preventDefault();
      onRun();
      return;
    }
    if (e.key === "Escape") {
      escaped.current = true;
      return;
    }
    if (e.key === "Tab") {
      if (escaped.current) {
        escaped.current = false;
        return; // laisse le focus partir
      }
      e.preventDefault();
      const edit = e.shiftKey ? outdent(el.value, el.selectionStart, el.selectionEnd) : indent(el.value, el.selectionStart, el.selectionEnd);
      if (edit) apply(el, edit);
      return;
    }
    escaped.current = false;
    if (e.key === "Enter" && !e.shiftKey && !e.altKey && el.selectionStart === el.selectionEnd) {
      e.preventDefault();
      apply(el, newline(el.value, el.selectionStart));
    }
  }

  return (
    <div className="code-ed">
      <div className="gutter" aria-hidden="true">
        {Array.from({ length: lines }, (_, i) => i + 1).join("\n")}
      </div>
      <textarea
        id={id}
        aria-label={label}
        aria-describedby={describedBy}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={onKeyDown}
        rows={Math.max(lines, 16)}
        wrap="off"
        spellCheck={false}
        autoCapitalize="off"
        autoComplete="off"
        autoCorrect="off"
        data-gramm="false"
      />
    </div>
  );
}
