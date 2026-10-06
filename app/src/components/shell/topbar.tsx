"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { SPACES } from "@/lib/constants";
import { formatRelative } from "@/lib/format";
import { runScan } from "@/lib/scan";
import { selectLastRun, useAppState, useAppStore } from "@/lib/store";
import { useSpace } from "@/lib/space";
import { useNetworkState } from "@/lib/reseau/store";
import { HelpMenu } from "./help-menu";
import { GlassMenu } from "./glass-menu";

export function Topbar() {
  const pathname = usePathname();
  const { space, setSpace } = useSpace();
  const state = useAppState();
  const store = useAppStore();

  const lastRun = selectLastRun(state);
  const scanning = state.scanning;
  // Réglages, Réseau et Capture sont transversaux aux 3 espaces : Aujourd'hui suit
  // l'espace choisi (Stages par défaut), comme l'Inbox et le Pipeline.
  const global = pathname.startsWith("/reglages") || pathname.startsWith("/reseau") || pathname.startsWith("/capture");
  const { openId } = useNetworkState();
  // Raccourcis 1 · 2 · 3 = espaces (les chiffres du menu verre dépoli sont réels) :
  // hors saisie, sans modificateur, fiche d'offre ou de contact fermée, écran à espace.
  const modalOpen = state.drawerId !== null || openId !== null;
  useEffect(() => {
    if (global) return;
    function onKey(e: KeyboardEvent) {
      if (e.metaKey || e.ctrlKey || e.altKey || modalOpen) return;
      const el = e.target as HTMLElement;
      if (el.matches("input, textarea, select, [contenteditable], [role=dialog] *, .cmdk *")) return;
      const i = ["1", "2", "3"].indexOf(e.key);
      if (i === -1) return;
      e.preventDefault();
      setSpace(SPACES[i].id);
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [global, modalOpen, setSpace]);

  return (
    <header className="topbar">
      {global ? (
        <span className="seg-static" title="Couvre les 3 espaces">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" aria-hidden="true">
            <path d="m12 3 9 4.5-9 4.5-9-4.5z" />
            <path d="m3 12 9 4.5 9-4.5M3 16.5 12 21l9-4.5" />
          </svg>
          <span className="label">Tous les espaces</span>
        </span>
      ) : (
        <GlassMenu
          className="space-menu"
          label="Espace"
          items={SPACES.map((s, i) => ({
            key: s.id,
            label: s.label,
            shortcut: String(i + 1),
            active: s.id === space,
            title: `${s.label} (${i + 1})`,
            onSelect: () => setSpace(s.id),
          }))}
        />
      )}

      <div className="spacer" />

      <button
        className="searchbtn"
        onClick={() => window.dispatchEvent(new Event("kairo:open-cmdk"))}
        aria-label="Rechercher (Cmd K)"
      >
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-4.2-4.2" />
        </svg>
        <span className="label">Rechercher…</span>
        <span className="kbd">⌘K</span>
      </button>

      {state.owner ? (
        <button
          className={`scanbtn${scanning ? " scanning" : ""}`}
          onClick={() => runScan(store)}
          disabled={scanning}
          title="Scanner maintenant"
        >
          <span className="scan-dot" aria-hidden="true" />
          <span>{scanning ? "Scan en cours…" : "Scanner"}</span>
          {lastRun && !scanning ? <time dateTime={lastRun.startedAt}>{formatRelative(lastRun.startedAt)}</time> : null}
        </button>
      ) : lastRun ? (
        // Le scan tourne chaque matin pour tout le monde : un autre compte en lit la date,
        // il ne le déclenche pas.
        <p className="scanbtn scan-info">
          <span className="scan-dot" aria-hidden="true" />
          <span>Dernier scan</span>
          <time dateTime={lastRun.startedAt}>{formatRelative(lastRun.startedAt)}</time>
        </p>
      ) : null}

      <HelpMenu />
    </header>
  );
}
