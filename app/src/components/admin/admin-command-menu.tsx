"use client";

import { useEffect, useState } from "react";
import { preloadNow } from "@/lib/idle-preload";
import type { PaletteAccount } from "@/lib/admin/palette";

/**
 * Les actions rapides de l'administration (⌘K / Ctrl K, ou le bouton de la barre). Ce fichier, monté
 * sur chaque onglet, ne porte que l'ouverture : la palette (cmdk, recherche, aperçu) est un fichier à
 * part, téléchargé seulement quand on la demande (⌘K, clic, ou survol / focus du bouton qui l'ouvre),
 * jamais au chargement de la page ni sur une touche seule. Fermée, elle est démontée.
 *
 * Une page peut l'ouvrir déjà posée sur un compte (`openAdminPalette`, Support › Trouver un compte) :
 * les gestes restent ceux de la palette, aperçu et confirmation compris.
 */
const OPEN_EVENT = "kairo:admin-palette";

/** Ouvre la palette ; avec un compte, elle ne propose que les gestes sur ce compte. */
export function openAdminPalette(account?: PaletteAccount): void {
  window.dispatchEvent(new CustomEvent<PaletteAccount | null>(OPEN_EVENT, { detail: account ?? null }));
}

const loadPalette = () => import("./admin-palette");
type PaletteModule = Awaited<ReturnType<typeof loadPalette>>;

export function AdminCommandMenu({ billing }: { billing: boolean }) {
  const [open, setOpen] = useState(false);
  const [scope, setScope] = useState<PaletteAccount | null>(null);
  const [palette, setPalette] = useState<PaletteModule | null>(null);

  // Pas de préchargement au repos (`useIdleModule`) : rien ne part avant la demande.
  useEffect(() => {
    if (!open || palette) return;
    let live = true;
    loadPalette().then(
      (m) => live && setPalette(m),
      () => {
        if (!live) return;
        // Pas de palette cette fois : le compte demandé ne reste pas posé pour le prochain ⌘K.
        setOpen(false);
        setScope(null);
      },
    );
    return () => {
      live = false;
    };
  }, [open, palette]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      // Ouverte, c'est la palette qui reçoit ⌘K (et ne se ferme pas pendant une action).
      if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen(true);
      }
    }
    function onAsk(e: Event) {
      setScope((e as CustomEvent<PaletteAccount | null>).detail ?? null);
      setOpen(true);
    }
    document.addEventListener("keydown", onKey);
    window.addEventListener(OPEN_EVENT, onAsk);
    return () => {
      document.removeEventListener("keydown", onKey);
      window.removeEventListener(OPEN_EVENT, onAsk);
    };
  }, []);

  function close() {
    setOpen(false);
    setScope(null);
  }

  return (
    <>
      <button
        type="button"
        className="btn btn-ghost btn-sm apal-open"
        aria-haspopup="dialog"
        aria-keyshortcuts="Meta+K Control+K"
        onPointerEnter={() => preloadNow(loadPalette)}
        onFocus={() => preloadNow(loadPalette)}
        onClick={() => {
          preloadNow(loadPalette);
          setOpen(true);
        }}
      >
        Actions rapides <kbd aria-hidden="true">⌘K</kbd>
      </button>
      {open && palette ? <palette.AdminPalette billing={billing} initialAccount={scope} onClose={close} /> : null}
    </>
  );
}
