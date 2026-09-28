"use client";

import { usePathname } from "next/navigation";
import { SPACES } from "@/lib/constants";
import { formatRelative } from "@/lib/format";
import { runScan } from "@/lib/scan";
import { selectLastRun, useAppState, useAppStore } from "@/lib/store";
import { useSpace } from "@/lib/space";
import type { Space } from "@/lib/types";
import { HelpMenu } from "./help-menu";

const SPACE_ICON: Record<Space, React.ReactNode> = {
  stages: (
    <>
      <path d="M12 5 2 9.2l10 4.1 10-4.1z" />
      <path d="M6 11.2v4.3c0 1 2.7 2.4 6 2.4s6-1.4 6-2.4v-4.3" />
    </>
  ),
  jobs: (
    <>
      <rect x="3" y="7.5" width="18" height="12.5" rx="2" />
      <path d="M8.5 7.5V5.6A1.6 1.6 0 0 1 10 4h4a1.6 1.6 0 0 1 1.5 1.6v1.9" />
    </>
  ),
  programmes: <path d="m12 3 2.2 4.7L19 8.4l-3.5 3.4.8 4.9L12 14.4l-4.3 2.3.8-4.9L5 8.4l4.8-.7z" />,
};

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

  return (
    <header className="topbar">
      {global ? (
        <span className="seg-static" title="Couvre les 3 espaces" aria-label="Tous les espaces">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round">
            <path d="m12 3 9 4.5-9 4.5-9-4.5z" />
            <path d="m3 12 9 4.5 9-4.5M3 16.5 12 21l9-4.5" />
          </svg>
          <span className="label">Tous les espaces</span>
        </span>
      ) : (
        <div className="seg" role="group" aria-label="Espace">
          {SPACES.map((s) => (
            <button
              key={s.id}
              className={s.id === space ? "active" : ""}
              aria-pressed={s.id === space}
              aria-label={s.label}
              title={s.label}
              onClick={() => setSpace(s.id)}
            >
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round">
                {SPACE_ICON[s.id]}
              </svg>
              <span className="label">{s.label}</span>
            </button>
          ))}
        </div>
      )}

      <div className="spacer" />

      <button
        className="searchbtn"
        onClick={() => window.dispatchEvent(new Event("kairo:open-cmdk"))}
        aria-label="Rechercher (Cmd K)"
      >
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-4.2-4.2" />
        </svg>
        <span className="label">Rechercher…</span>
        <span className="kbd">⌘K</span>
      </button>

      <button
        className={`scanbtn${scanning ? " scanning" : ""}`}
        onClick={() => runScan(store)}
        disabled={scanning}
        aria-label="Scanner maintenant"
      >
        <span className="scan-dot" />
        <span>{scanning ? "Scan en cours…" : "Scanner"}</span>
        {lastRun && !scanning ? <time dateTime={lastRun.startedAt}>{formatRelative(lastRun.startedAt)}</time> : null}
      </button>

      <HelpMenu />
    </header>
  );
}
