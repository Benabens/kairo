"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { SPACES } from "@/lib/constants";
import { formatCount, formatDateShort, formatRelative } from "@/lib/format";
import { runScan } from "@/lib/scan";
import {
  selectInboxCount,
  selectLastRun,
  selectTracked,
  useAppState,
  useAppStore,
} from "@/lib/store";
import { useSpace } from "@/lib/space";
import { supabaseConfigured } from "@/lib/supabase";
import { KairoMark, KairoWordmark } from "./brand";

// Icônes monolignes 24×24 (trait 1.7 à 16 px). `pipeline` et `settings`
// reprennent les glyphes Lucide `workflow` et `settings` (licence ISC) :
// deux étapes reliées pour le suivi de candidatures, un engrenage classique
// pour les réglages — choisis sur rendu à 16 px (brief 17/09).
const ICON = {
  today: (
    <path d="M3 18h18M7.5 18a4.5 4.5 0 0 1 9 0M12 3.5v2.5M4.6 8.6l1.6 1.6M19.4 8.6l-1.6 1.6" />
  ),
  inbox: <path d="M4 13h4l2 3h4l2-3h4M5 5h14l2 8v5a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-5z" />,
  pipeline: (
    <>
      <rect x="3" y="3" width="8" height="8" rx="2" />
      <path d="M7 11v4a2 2 0 0 0 2 2h4" />
      <rect x="13" y="13" width="8" height="8" rx="2" />
    </>
  ),
  settings: (
    <>
      <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
};

export function Sidebar() {
  const pathname = usePathname();
  const state = useAppState();
  const store = useAppStore();
  const { space } = useSpace();

  const inboxCount = selectInboxCount(state, space);
  const spaceLabel = SPACES.find((s) => s.id === space)?.label ?? space;
  const pipelineCount = selectTracked(state, space).length;
  const lastRun = selectLastRun(state);

  const isActive = (href: string) =>
    href === "/" ? pathname === "/" : pathname.startsWith(href);

  return (
    <aside className="sidebar">
      <Link className="brand" href="/" aria-label="Kairo — accueil">
        <KairoMark className="mark" size={40} />
        <KairoWordmark className="wordmark" height={26} />
      </Link>

      <nav className="side-sec" aria-label="Navigation">
        <Link className={`side-link${isActive("/") ? " active" : ""}`} href="/" aria-current={isActive("/") ? "page" : undefined}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">{ICON.today}</svg>
          <span>Aujourd&apos;hui</span>
        </Link>
        <Link className={`side-link${isActive("/inbox") ? " active" : ""}`} href="/inbox" aria-current={isActive("/inbox") ? "page" : undefined}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">{ICON.inbox}</svg>
          <span>Inbox</span>
          <span className="side-count" title={`${formatCount(inboxCount)} à trier dans ${spaceLabel} — la page Aujourd'hui compte les 3 espaces`}>{formatCount(inboxCount)}</span>
        </Link>
        <Link className={`side-link${isActive("/pipeline") ? " active" : ""}`} href="/pipeline" aria-current={isActive("/pipeline") ? "page" : undefined}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">{ICON.pipeline}</svg>
          <span>Pipeline</span>
          <span className="side-count">{formatCount(pipelineCount)}</span>
        </Link>
      </nav>

      <div className="side-sec">
        <div className="side-eyebrow">Général</div>
        <Link className={`side-link${isActive("/reglages") ? " active" : ""}`} href="/reglages" aria-current={isActive("/reglages") ? "page" : undefined}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">{ICON.settings}</svg>
          <span>Réglages</span>
        </Link>
      </div>

      <div className="side-foot">
        <div className="scan-mini">
          <div className="row1">
            <span className="live"><span className="scan-dot"></span><span className="txt">Scraper</span></span>
            <button className="go" onClick={() => runScan(store)} aria-label="Scanner maintenant" title="Scanner maintenant">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 12a9 9 0 1 1-3-6.7" /><path d="M21 4v5h-5" /></svg>
            </button>
          </div>
          <div className="row2 txt">
            Dernier scan{" "}
            <span className="mono">{lastRun ? formatDateShort(lastRun.startedAt) : "—"}</span>
            {lastRun ? ` · ${formatRelative(lastRun.startedAt)}` : ""}
          </div>
        </div>
        <div className="side-user">
          <span className="avatar">BA</span>
          <span className="who"><b>Benjamin A.</b><span>Bachelor EPFL · SC</span></span>
          {supabaseConfigured ? (
            <a
              className="iconbtn side-logout"
              href="/auth/signout"
              aria-label="Se déconnecter"
              title="Se déconnecter"
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                <path d="M16 17l5-5-5-5" />
                <path d="M21 12H9" />
              </svg>
            </a>
          ) : null}
        </div>
      </div>
    </aside>
  );
}
