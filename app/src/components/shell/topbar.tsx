"use client";

/**
 * Topbar (refonte « Kravio », 17/10/2026) : fil d'Ariane « espace / écran » à gauche ; à droite le
 * sélecteur d'espace (GlassMenu, gardé), « Scanner » (propriétaire), la cloche des actions du jour
 * (en retard + aujourd'hui, vers Aujourd'hui) et les Réglages. La recherche vit dans la sidebar.
 */
import { useEffect, useMemo } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { SPACES } from "@/lib/constants";
import { dueActions, dueNowCount } from "@/lib/dashboard";
import { formatCount, formatRelative, referenceNowMs } from "@/lib/format";
import { runScan } from "@/lib/scan";
import { selectLastRun, useAppState, useAppStore } from "@/lib/store";
import { useSpace } from "@/lib/space";
import { useNetworkState } from "@/lib/reseau/store";
import { venueOf } from "@/lib/user";
import { Icon } from "@/components/ui/icons";
import { GlassMenu } from "./glass-menu";

const PAGE_NAMES: [string, string][] = [
  ["/inbox", "Inbox"],
  ["/pipeline", "Pipeline"],
  ["/reseau", "Réseau"],
  ["/capture", "Capture"],
  ["/reglages", "Réglages"],
  ["/aide", "Aide"],
];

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
  const spaceLabel = SPACES.find((s) => s.id === space)?.label ?? space;
  const pageName = PAGE_NAMES.find(([p]) => pathname.startsWith(p))?.[1] ?? "Aujourd'hui";

  // La cloche : actions en retard ou du jour, toutes candidatures confondues (comme Aujourd'hui).
  const todayIso = new Date(referenceNowMs()).toISOString().slice(0, 10);
  const { applications, events, opportunities, owner } = state;
  const dueNow = useMemo(
    () => dueNowCount(dueActions(applications, events, opportunities, todayIso, venueOf({ owner }))),
    [applications, events, opportunities, todayIso, owner],
  );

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
      <nav className="crumbs" aria-label="Fil d'Ariane">
        <Icon name="grid" size={14} className="crumb-ico" />
        <span className="crumb">{global ? "Tous les espaces" : spaceLabel}</span>
        <span className="slash" aria-hidden="true">/</span>
        <b className="crumb" aria-current="page">{pageName}</b>
      </nav>

      <div className="spacer" />

      {global ? null : (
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

      {state.owner ? (
        <button className={`scanbtn${scanning ? " scanning" : ""}`} onClick={() => runScan(store)} disabled={scanning} title="Scanner maintenant">
          <span className="scan-dot" aria-hidden="true" />
          <span>{scanning ? "Scan en cours…" : "Scanner"}</span>
          {lastRun && !scanning ? <time dateTime={lastRun.startedAt}>{formatRelative(lastRun.startedAt)}</time> : null}
        </button>
      ) : lastRun ? (
        // Le scan tourne chaque matin pour tout le monde : un autre compte en lit la date, il ne le déclenche pas.
        <p className="scanbtn scan-info">
          <span className="scan-dot" aria-hidden="true" />
          <span>Dernier scan</span>
          <time dateTime={lastRun.startedAt}>{formatRelative(lastRun.startedAt)}</time>
        </p>
      ) : null}

      {/* La cloche dit ce qui t'attend aujourd'hui et mène au tableau (section « Candidatures en cours »). */}
      <Link className="iconbtn bell" href="/#candidatures" aria-label={dueNow ? `${formatCount(dueNow)} action${dueNow > 1 ? "s" : ""} à mener aujourd'hui` : "Aucune action en attente aujourd'hui"} title={dueNow ? `${formatCount(dueNow)} action${dueNow > 1 ? "s" : ""} à mener aujourd'hui` : "Rien d'urgent aujourd'hui"}>
        <Icon name="bell" size={16} />
        {dueNow ? <span className="badge" aria-hidden="true">{dueNow > 9 ? "9+" : dueNow}</span> : null}
      </Link>
      <Link className="iconbtn" href="/reglages" aria-label="Réglages" title="Réglages">
        <Icon name="settings" size={16} />
      </Link>
    </header>
  );
}
