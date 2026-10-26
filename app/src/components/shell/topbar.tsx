"use client";

/**
 * Topbar (refonte « Kravio », 17/10/2026) : fil d'Ariane « espace / écran » à gauche ; à droite le
 * sélecteur d'espace (GlassMenu, gardé) et « Scanner » (propriétaire). Ni cloche ni engrenage (choix
 * de Ben) : Aujourd'hui dit ce qui t'attend, Réglages vit dans la sidebar. La recherche aussi.
 */
import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { SPACES } from "@/lib/constants";
import { formatRelative } from "@/lib/format";
import { runScan } from "@/lib/scan";
import { selectLastRun, useAppState, useAppStore } from "@/lib/store";
import { useSpace } from "@/lib/space";
import { useNetworkState } from "@/lib/reseau/store";
import { Icon } from "@/components/ui/icons";
import { GlassMenu } from "./glass-menu";

const PAGE_NAMES: [string, string][] = [
  ["/inbox", "Inbox"],
  ["/pipeline", "Pipeline"],
  ["/entreprises", "Entreprises"],
  ["/entretiens", "Entretiens"],
  ["/leviers", "Leviers"],
  ["/reseau/chemins", "Chemins"],
  ["/reseau", "Réseau"],
  ["/capture", "Capture"],
  ["/courrier", "Courrier"],
  ["/cv", "Mon CV"],
  ["/reglages", "Réglages"],
  ["/aide", "Aide"],
  ["/offres", "Offre"],
];

export function Topbar() {
  const pathname = usePathname();
  const { space, setSpace } = useSpace();
  const state = useAppState();
  const store = useAppStore();

  const lastRun = selectLastRun(state);
  const scanning = state.scanning;
  // Réglages, Réseau, Capture, Entretiens, Leviers, Courrier, Mon CV et Entreprises sont transversaux aux 3 espaces :
  // Aujourd'hui suit l'espace choisi (Stages par défaut), comme l'Inbox et le Pipeline.
  // La page d'une offre aussi : l'offre a son espace, le sélecteur n'y changerait rien.
  const global = ["/reglages", "/reseau", "/capture", "/entretiens", "/leviers", "/courrier", "/cv", "/offres", "/entreprises"].some((p) => pathname.startsWith(p));
  const { openId } = useNetworkState();
  const spaceLabel = SPACES.find((s) => s.id === space)?.label ?? space;
  const pageName = PAGE_NAMES.find(([p]) => pathname.startsWith(p))?.[1] ?? "Aujourd'hui";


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
    </header>
  );
}
