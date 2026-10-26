"use client";

/**
 * En-tête de page (DA « AIApply », choix de Ben du 26/10 — docs/refonte-aiapply/RAPPORT.md). La barre
 * du haut disparaît : comme dans la référence, chaque page porte son en-tête, et à droite ses outils
 * (`PageTools`) : le quota de l'IA du compte (les « crédits » de la référence ; rien pour le
 * propriétaire), le sélecteur d'espace (GlassMenu, gardé) et « Scanner » en pilule (propriétaire).
 * `Topbar` ne rend plus rien : il garde les raccourcis 1 · 2 · 3 des espaces, partout dans le shell.
 */
import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { SPACES } from "@/lib/constants";
import { fetchBillingSummary, type BillingSummary } from "@/lib/data-actions";
import { runScan } from "@/lib/scan";
import { useAppState, useAppStore } from "@/lib/store";
import { useSpace } from "@/lib/space";
import { useNetworkState } from "@/lib/reseau/store";
import { Icon } from "@/components/ui/icons";
import { GlassMenu } from "./glass-menu";

/** Écrans transversaux aux trois espaces : le sélecteur n'y changerait rien. */
const GLOBAL_PATHS = ["/reglages", "/reseau", "/capture", "/entretiens", "/entrainement", "/leviers", "/courrier", "/cv", "/offres", "/entreprises", "/labos"];

export function Topbar() {
  const pathname = usePathname();
  const { setSpace } = useSpace();
  const state = useAppState();
  const global = GLOBAL_PATHS.some((p) => pathname.startsWith(p));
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

  return null;
}

/**
 * Quota de l'IA du compte (les « crédits » de la référence) : ce qui reste de notations aujourd'hui.
 * Propriétaire : rien (abonnement Claude, aucun quota). Illisible : rien non plus — Réglages › Abonnement le dit.
 */
function QuotaChip() {
  const state = useAppState();
  const [s, setS] = useState<BillingSummary | null>(null);
  useEffect(() => {
    if (state.owner) return;
    let alive = true;
    void fetchBillingSummary().then((v) => alive && setS(v)).catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [state.owner]);
  const q = s?.quota;
  if (state.owner || !q) return null;
  const left = Math.max(0, q.limits.llm_scores_per_day - q.usage.scoresToday);
  const out = q.capReached || q.exhausted.includes("llm_scores_per_day");
  return (
    <Link className={`quota-chip${out ? " out" : ""}`} href="/reglages#abonnement" title={`${q.usage.scoresToday} / ${q.limits.llm_scores_per_day} offres notées par l'IA aujourd'hui`}>
      <Icon name="zap" size={14} />
      {out ? (
        "Quota de l'IA atteint · reprise demain"
      ) : (
        <>
          Il te reste <b>{left}</b> notation{left > 1 ? "s" : ""} aujourd&apos;hui
        </>
      )}
    </Link>
  );
}

/** Outils d'en-tête d'une page : quota, sélecteur d'espace, « Scanner ». */
export function PageTools({ spaces = true, scan = true }: { spaces?: boolean; scan?: boolean }) {
  const { space, setSpace } = useSpace();
  const state = useAppState();
  const store = useAppStore();
  const scanning = state.scanning;
  return (
    <div className="page-tools">
      <QuotaChip />
      {spaces ? (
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
      ) : null}
      {scan && state.owner ? (
        <button className={`btn btn-primary btn-pill scan-pill${scanning ? " scanning" : ""}`} onClick={() => runScan(store)} disabled={scanning} title="Relire toutes les sources maintenant">
          <Icon name="radar" size={15} />
          {scanning ? "Scan en cours…" : "Scanner"}
        </button>
      ) : null}
    </div>
  );
}
