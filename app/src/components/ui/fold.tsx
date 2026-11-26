"use client";

/**
 * Un pli qui s'ouvre et se referme en glissant (chantier fluidité, tour 2) : sa hauteur va de rien
 * au contenu par `grid-template-rows` (0fr → 1fr), et la suite de la page suit au lieu de sauter.
 * C'est la seule propriété de mise en page animée de l'app (DESIGN.md, Motion) ; le Pipeline n'en a
 * pas (il n'anime rien).
 *
 * Le contenu n'est monté qu'ouvert ; à la fermeture, il glisse tel qu'il était, puis il est
 * démonté. Fermé ou en train de se fermer, il est `inert` (ni focus, ni lecteur d'écran). Ouvert dès
 * le premier rendu, il ne bouge pas. Le pli coupe ce qui déborde pendant qu'il glisse, et plus du
 * tout une fois ouvert (menus, anneaux de focus). Mouvement réduit : immédiat.
 */
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";

/** Filet de sécurité si `transitionend` n'arrive pas (onglet en arrière-plan) : au-delà de `--t-med`. */
const SETTLE_AFTER_MS = 400;

/** Fermé (démonté), en train de s'ouvrir, ouvert, en train de se fermer. */
type Stage = "shut" | "opening" | "open" | "closing";

/** La fin de la glissade : ouvert, ou démonté. */
const settle = (s: Stage): Stage => (s === "opening" ? "open" : s === "closing" ? "shut" : s);

export function Fold({ open, children }: { open: boolean; children: ReactNode }) {
  const [state, setState] = useState(() => ({ open, stage: (open ? "open" : "shut") as Stage }));
  if (state.open !== open) setState({ open, stage: open ? "opening" : "closing" });
  const { stage } = state;
  const moving = stage === "opening" || stage === "closing";
  // Le dernier contenu montré ouvert (rendu validé), pour glisser en se fermant : l'appelant peut ne
  // plus le rendre (un groupe replié de l'Inbox n'a plus de lignes).
  const lastOpen = useRef(children);
  useLayoutEffect(() => {
    if (open) lastOpen.current = children;
  });

  useEffect(() => {
    if (!moving) return;
    const t = window.setTimeout(() => setState((s) => ({ ...s, stage: settle(s.stage) })), SETTLE_AFTER_MS);
    return () => window.clearTimeout(t);
  }, [moving, stage]);

  if (stage === "shut") return null;
  return (
    <div
      className="fold"
      data-open={open ? "" : undefined}
      data-moving={moving ? "" : undefined}
      data-settled={stage === "open" ? "" : undefined}
      inert={!open}
      onTransitionEnd={(e) => {
        if (e.target === e.currentTarget && e.propertyName === "grid-template-rows") setState((s) => ({ ...s, stage: settle(s.stage) }));
      }}
    >
      <div className="fold-in">{open ? children : lastOpen.current}</div>
    </div>
  );
}
