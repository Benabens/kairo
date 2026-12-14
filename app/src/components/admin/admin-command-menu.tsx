"use client";

import { useEffect, useState } from "react";
import { preloadNow } from "@/lib/idle-preload";
import type { PaletteAccount } from "@/lib/admin/palette";
import { Icon } from "@/components/ui/icons";

/**
 * Les actions rapides de l'administration (⌘K / Ctrl K). Monté une fois par la mise en page, ce fichier
 * ne porte que l'ouverture : la palette (cmdk, recherche, aperçu) est un fichier à part, téléchargé
 * seulement quand on la demande (⌘K, clic, ou survol / focus d'un bouton qui l'ouvre), jamais au
 * chargement de la page ni sur une touche seule. Fermée, elle est démontée.
 *
 * Qui l'ouvre : la ligne « Chercher ou agir » de la sidebar et la loupe du titre au téléphone
 * (`PALETTE_TRIGGER`), une page déjà posée sur un compte (`openAdminPalette`, Support › Trouver un
 * compte), et « ? » qui l'ouvre sur la liste des raccourcis (`openAdminShortcuts`).
 */
const OPEN_EVENT = "kairo:admin-palette";
const HELP_EVENT = "kairo:admin-shortcuts";

/** Ouvre la palette ; avec un compte, elle ne propose que les gestes sur ce compte. */
export function openAdminPalette(account?: PaletteAccount): void {
  window.dispatchEvent(new CustomEvent<PaletteAccount | null>(OPEN_EVENT, { detail: account ?? null }));
}

/** Ouvre la palette sur la liste des raccourcis clavier. */
export function openAdminShortcuts(): void {
  window.dispatchEvent(new Event(HELP_EVENT));
}

const loadPalette = () => import("./admin-palette");
type PaletteModule = Awaited<ReturnType<typeof loadPalette>>;

const preload = () => preloadNow(loadPalette);

/** Ce que porte un bouton qui ouvre la palette : elle se télécharge à l'intention, s'ouvre au clic. */
export const PALETTE_TRIGGER = {
  "aria-haspopup": "dialog",
  onPointerEnter: preload,
  onFocus: preload,
  onClick: () => {
    preload();
    openAdminPalette();
  },
} as const;

/** La loupe à droite du titre d'une page, au téléphone seulement (la sidebar y est une barre du bas). */
export function AdminSearchButton() {
  return (
    <button type="button" className="adm-head-search" aria-label="Chercher ou agir" {...PALETTE_TRIGGER}>
      <Icon name="search" size={20} />
    </button>
  );
}

export function AdminCommandMenu({ billing }: { billing: boolean }) {
  const [open, setOpen] = useState(false);
  const [scope, setScope] = useState<PaletteAccount | null>(null);
  const [help, setHelp] = useState(false);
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
        setHelp(false);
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
    function onHelp() {
      // Déjà ouverte (sur un aperçu, par exemple) : « ? » ne la déplace pas.
      setOpen((was) => {
        if (!was) setHelp(true);
        return true;
      });
    }
    document.addEventListener("keydown", onKey);
    window.addEventListener(OPEN_EVENT, onAsk);
    window.addEventListener(HELP_EVENT, onHelp);
    return () => {
      document.removeEventListener("keydown", onKey);
      window.removeEventListener(OPEN_EVENT, onAsk);
      window.removeEventListener(HELP_EVENT, onHelp);
    };
  }, []);

  function close() {
    setOpen(false);
    setScope(null);
    setHelp(false);
  }

  return open && palette ? <palette.AdminPalette billing={billing} initialAccount={scope} initialHelp={help} onClose={close} /> : null;
}
