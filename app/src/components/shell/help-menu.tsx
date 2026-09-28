"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { useAppState } from "@/lib/store";
import { useNetworkState } from "@/lib/reseau/store";

/**
 * Aide contextuelle globale : un seul « ? » dans la topbar, ouvert au clic ou
 * sur la touche ?. Les raccourcis de l'écran courant d'abord, puis ceux qui
 * valent partout (⌘K, Échap). La touche ? est ignorée dans un champ de saisie
 * et quand la fiche est ouverte (le shell est alors `inert`).
 */
interface Shortcut {
  keys: string[];
  label: string;
}

/** Dans une fiche d'offre (valables sur tous les écrans). */
const FICHE: Shortcut[] = [
  { keys: ["[", "]"], label: "Fiche d'une candidature : la déplacer d'une colonne" },
  { keys: ["Double-clic"], label: "Dossier : corriger une réponse (ou Entrée / F2 sur la réponse)" },
  { keys: ["Échap"], label: "Annuler une correction, puis fermer la fiche" },
];

const EVERYWHERE: Shortcut[] = [
  { keys: ["⌘K"], label: "Rechercher une offre ou un contact, naviguer, noter une rencontre" },
  { keys: ["1", "2", "3"], label: "Changer d'espace : Stages, Jobs, Programmes (Aujourd'hui, Inbox, Pipeline)" },
  { keys: ["n"], label: "Noter une rencontre (page Capture)" },
  { keys: ["↵"], label: "Ouvrir la fiche de la ligne active" },
  { keys: ["Échap"], label: "Fermer la fiche ou un menu" },
  { keys: ["?"], label: "Cette aide" },
];

const BY_SCREEN: { match: (path: string) => boolean; title: string; items: Shortcut[] }[] = [
  {
    match: (p) => p === "/",
    title: "Aujourd'hui",
    items: [
      { keys: ["Tab"], label: "Parcourir échéances, prochaines actions et signaux" },
      { keys: ["↵"], label: "Ouvrir la fiche · sur le titre : l'annonce" },
    ],
  },
  {
    match: (p) => p.startsWith("/inbox"),
    title: "Inbox",
    items: [
      { keys: ["j", "k"], label: "Signal suivant / précédent" },
      { keys: ["s"], label: "Ajouter à la Wishlist" },
      { keys: ["e"], label: "Ignorer le signal" },
      { keys: ["o"], label: "Ouvrir l'annonce" },
    ],
  },
  {
    match: (p) => p.startsWith("/pipeline"),
    title: "Pipeline",
    items: [
      { keys: ["[", "]"], label: "Déplacer la candidature active d'une colonne (ou glisser la carte)" },
      { keys: ["Tab"], label: "Parcourir les candidatures" },
    ],
  },
  {
    match: (p) => p.startsWith("/reseau"),
    title: "Réseau",
    items: [
      { keys: ["j", "k"], label: "Contact suivant / précédent" },
      { keys: ["↵"], label: "Ouvrir la fiche du contact" },
      { keys: ["/"], label: "Rechercher un contact" },
    ],
  },
  {
    match: (p) => p.startsWith("/capture"),
    title: "Capture",
    items: [
      { keys: ["⌘", "↵"], label: "Lire la note" },
      { keys: ["n"], label: "Revenir au champ de la note" },
    ],
  },
  {
    match: (p) => p.startsWith("/reglages"),
    title: "Réglages",
    items: [
      { keys: ["↵"], label: "Ajouter le mot-clé saisi" },
      { keys: ["Tab"], label: "Champ suivant · tout est enregistré automatiquement" },
    ],
  },
];

export function HelpMenu() {
  const pathname = usePathname();
  const { drawerId } = useAppState();
  const { openId } = useNetworkState();
  const modalOpen = drawerId !== null || openId !== null;
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const screen = BY_SCREEN.find((s) => s.match(pathname));

  // Touche ? (hors saisie, fiche fermée) ; Échap referme et rend le focus au bouton.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const el = e.target as HTMLElement;
      if (el.matches("input, textarea, select, [contenteditable]")) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "?" && !modalOpen) {
        e.preventDefault();
        setOpen((v) => !v);
      } else if (e.key === "Escape" && open) {
        setOpen(false);
        buttonRef.current?.focus();
      }
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, modalOpen]);

  // Clic en dehors : fermeture.
  useEffect(() => {
    if (!open) return;
    function onDoc(e: MouseEvent) {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("click", onDoc);
    return () => document.removeEventListener("click", onDoc);
  }, [open]);

  // Ouvert : le dialogue prend le focus (lecture d'écran, Échap).
  useEffect(() => {
    if (open) dialogRef.current?.focus();
  }, [open]);

  return (
    <div className="dd help" ref={rootRef}>
      <button
        ref={buttonRef}
        className="iconbtn"
        aria-label="Raccourcis clavier"
        title="Raccourcis clavier (?)"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
      >
        ?
      </button>
      {open ? (
        <div className="menu" role="dialog" aria-label="Raccourcis clavier" tabIndex={-1} ref={dialogRef}>
          <div className="help-title">Raccourcis clavier</div>
          {screen ? (
            <>
              <div className="help-sub">{screen.title}</div>
              {screen.items.map((s) => <Row key={s.label} s={s} />)}
            </>
          ) : null}
          <div className="help-sub">Fiche d&apos;une offre</div>
          {FICHE.map((s) => <Row key={s.label} s={s} />)}
          <div className="help-sub">Partout</div>
          {EVERYWHERE.map((s) => <Row key={s.label} s={s} />)}
        </div>
      ) : null}
    </div>
  );
}

function Row({ s }: { s: Shortcut }) {
  return (
    <div className="help-row">
      <span>{s.label}</span>
      <span className="keys">
        {s.keys.map((k) => (
          <span className="kbd" key={k}>{k}</span>
        ))}
      </span>
    </div>
  );
}
