"use client";

/**
 * « Copier » des pages publiques (/mcp) : copie le texte, dit « Copié » deux secondes (annoncé aux
 * lecteurs d'écran). Presse-papiers fermé : le texte reste sélectionnable à côté (`user-select: all`).
 */
import { useEffect, useRef, useState } from "react";

export function CopyButton({ text, label = "Copier", what }: { text: string; label?: string; what?: string }) {
  const [state, setState] = useState<"idle" | "done" | "failed">("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setState("done");
    } catch {
      setState("failed");
    }
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setState("idle"), 2000);
  };
  return (
    <button type="button" className="btn btn-sm btn-ghost mcp-copy" onClick={copy} aria-label={what ? `${label} ${what}` : label}>
      <span aria-live="polite">{state === "done" ? "Copié" : state === "failed" ? "Sélectionne à la main" : label}</span>
    </button>
  );
}
