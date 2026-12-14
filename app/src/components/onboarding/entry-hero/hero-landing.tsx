"use client";

import { useRef } from "react";
import { useBackdrop } from "./backdrop";
import { VerreFrame } from "./frame";

/** Option 1 : la scène 3D de kairocareer.app (lame, bille, soie), la même, chargée après l'affichage de la carte. */
export function HeroLanding() {
  const copy = useRef<HTMLDivElement>(null);
  const { canvas, live } = useBackdrop(() => import("./landing/scene").then((m) => m.startLanding), copy);
  return (
    <VerreFrame bg="1" live={live} copyRef={copy}>
      <canvas ref={canvas} className="eh-full eh-canvas" aria-hidden="true" />
    </VerreFrame>
  );
}
