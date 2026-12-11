"use client";

import { useEffect, useState } from "react";
import { preloadNow } from "@/lib/idle-preload";

/**
 * Les actions rapides de l'administration (⌘K / Ctrl K, ou le bouton de la barre). Ce fichier, monté
 * sur chaque onglet, ne porte que l'ouverture : la palette (cmdk, recherche, aperçu) est un fichier à
 * part, téléchargé seulement quand on la demande — dès que ⌘ / Ctrl est pressé, ou au survol du bouton —
 * jamais au chargement de la page. Fermée, elle est démontée.
 */
const loadPalette = () => import("./admin-palette");
type PaletteModule = Awaited<ReturnType<typeof loadPalette>>;

export function AdminCommandMenu({ billing }: { billing: boolean }) {
  const [open, setOpen] = useState(false);
  const [palette, setPalette] = useState<PaletteModule | null>(null);

  // Pas de préchargement au repos (`useIdleModule`) : rien ne part avant la demande.
  useEffect(() => {
    if (!open || palette) return;
    let live = true;
    loadPalette().then(
      (m) => live && setPalette(m),
      () => live && setOpen(false),
    );
    return () => {
      live = false;
    };
  }, [open, palette]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Meta" || e.key === "Control") preloadNow(loadPalette);
      if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        preloadNow(loadPalette);
        setOpen((v) => !v);
      }
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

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
      {open && palette ? <palette.AdminPalette billing={billing} onClose={() => setOpen(false)} /> : null}
    </>
  );
}
