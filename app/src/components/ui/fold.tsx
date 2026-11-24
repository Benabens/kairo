"use client";

/**
 * Un pli qui s'ouvre et se referme en glissant (chantier fluidité, tour 2) : sa hauteur va de rien
 * au contenu par `grid-template-rows` (0fr → 1fr), et la suite de la page suit au lieu de sauter.
 * C'est la seule propriété de mise en page animée de l'app (DESIGN.md, Motion).
 *
 * Le contenu n'est monté qu'ouvert ; à la fermeture, il reste affiché tel qu'il était le temps de
 * glisser, puis il est démonté. Fermé ou en train de se fermer, il est `inert` (ni focus, ni lecteur
 * d'écran). Ouvert dès le premier rendu, il ne bouge pas. Le pli coupe ce qui déborde pendant qu'il
 * glisse, et plus du tout une fois ouvert (menus, anneaux de focus). Mouvement réduit : immédiat.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";

/** Filet de sécurité si `transitionend` n'arrive pas (onglet en arrière-plan, propriété non animée). */
const SETTLE_AFTER_MS = 400;

type Phase = { open: boolean; mounted: boolean; moved: boolean; settled: boolean };

export function Fold({ open, id, className, children }: { open: boolean; id?: string; className?: string; children: ReactNode }) {
  const [phase, setPhase] = useState<Phase>(() => ({ open, mounted: open, moved: false, settled: open }));
  if (phase.open !== open) setPhase({ open, mounted: true, moved: true, settled: false });
  // Ce qui était montré ouvert, gardé pour la fermeture (l'appelant peut ne plus le rendre).
  const shown = useRef(children);
  if (open) shown.current = children;

  useEffect(() => {
    if (phase.settled || !phase.mounted) return;
    const t = window.setTimeout(() => setPhase((p) => (p.open ? { ...p, settled: true } : { ...p, mounted: false })), SETTLE_AFTER_MS);
    return () => window.clearTimeout(t);
  }, [phase]);

  if (!phase.mounted) return null;
  return (
    <div
      id={id}
      className={className ? `fold ${className}` : "fold"}
      data-open={open ? "" : undefined}
      data-moved={phase.moved ? "" : undefined}
      data-settled={phase.settled ? "" : undefined}
      inert={!open}
      onTransitionEnd={(e) => {
        if (e.target !== e.currentTarget || e.propertyName !== "grid-template-rows") return;
        setPhase((p) => (p.open ? { ...p, settled: true } : { ...p, mounted: false }));
      }}
    >
      <div className="fold-in">{open ? children : shown.current}</div>
    </div>
  );
}
