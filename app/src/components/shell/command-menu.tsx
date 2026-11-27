"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { preloadNow, useIdleModule } from "@/lib/idle-preload";

/**
 * La palette de commandes (⌘K / Ctrl K, ou l'événement `kairo:open-cmdk` du bouton Chercher) et le
 * raccourci « n ». Ce fichier, monté sur chaque écran, ne porte que l'ouverture : la palette (cmdk,
 * recherche, résultats) est un fichier à part, téléchargé au repos du navigateur après l'affichage
 * (`useIdleModule`), ou tout de suite si l'on presse ⌘ / Ctrl avant. Fermée, elle est démontée :
 * chaque ouverture repart propre (requête, résultats, cache de la recherche).
 */
const loadPalette = () => import("./command-palette");

export function CommandMenu() {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  const palette = useIdleModule(loadPalette, open);
  // Ouverte mais pas encore arrivée, la palette n'est pas dans la page : le raccourci « n » doit quand même se taire.
  const openRef = useRef(open);
  openRef.current = open;

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Meta" || e.key === "Control") preloadNow(loadPalette);
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        preloadNow(loadPalette);
        setOpen((v) => !v);
        return;
      }
      // « n » partout : noter une rencontre (page Capture) — hors saisie, fenêtre ou palette ouverte.
      const el = e.target as HTMLElement;
      if (e.key !== "n" || e.metaKey || e.ctrlKey || e.altKey) return;
      if (el.matches("input, textarea, select, [contenteditable]")) return;
      if (openRef.current || document.querySelector(".modal-wrap.open, .cmdk")) return;
      e.preventDefault();
      if (window.location.pathname === "/capture") document.getElementById("cap-note")?.focus();
      else router.push("/capture");
    }
    function onOpen() {
      // Après un chargement raté, le bouton Chercher réessaie.
      preloadNow(loadPalette);
      setOpen(true);
    }
    document.addEventListener("keydown", onKey);
    window.addEventListener("kairo:open-cmdk", onOpen);
    return () => {
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("kairo:open-cmdk", onOpen);
    };
  }, [router]);

  return open && palette ? <palette.CommandPalette onClose={() => setOpen(false)} /> : null;
}
